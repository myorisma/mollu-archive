package mollu.archive.schedule

import mollu.archive.account.TEST_ADMIN_SUBJECT
import mollu.archive.security.SecurityConfig
import mollu.archive.security.SecurityProblems
import mollu.archive.security.problem
import mollu.archive.security.withCsrf
import mollu.archive.tactic.TacticDbTest
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.springframework.http.MediaType
import org.springframework.mock.web.MockHttpServletResponse
import org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user
import org.springframework.test.web.servlet.ResultActionsDsl
import org.springframework.test.web.servlet.delete
import org.springframework.test.web.servlet.get
import org.springframework.test.web.servlet.post
import org.springframework.test.web.servlet.put
import org.springframework.test.web.servlet.request.RequestPostProcessor
import tools.jackson.databind.JsonNode
import tools.jackson.databind.json.JsonMapper
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import kotlin.test.assertEquals

/**
 * The update notices admin API (plan 2026-12-22-home-update-news, 3.2): add, list, edit and delete
 * the official notices the home's 업데이트 소식 shows. Made-up titles and addresses only.
 */
class AdminUpdateNoticesApiTest : TacticDbTest() {
    private val json = JsonMapper.builder().build()
    private var adminId = 0L

    @BeforeEach
    fun clearNotices() {
        dsl.execute("truncate table update_notices, schedule_entries restart identity")
        adminId = insertMember(TEST_ADMIN_SUBJECT, role = "admin")
    }

    private fun admin(): RequestPostProcessor =
        user(adminId.toString()).roles(SecurityConfig.MEMBER, SecurityConfig.ADMIN)

    private fun JsonNode.items(): List<JsonNode> = (0 until size()).map { get(it) }

    private fun body(response: MockHttpServletResponse): JsonNode =
        json.readTree(response.getContentAsString(Charsets.UTF_8))

    private fun create(content: String): ResultActionsDsl =
        mockMvc.post(NOTICES) {
            with(admin())
            with(mockMvc.withCsrf())
            contentType = MediaType.APPLICATION_JSON
            this.content = content
        }

    private fun edit(
        id: Long,
        content: String,
    ): ResultActionsDsl =
        mockMvc.put("$NOTICES/$id") {
            with(admin())
            with(mockMvc.withCsrf())
            contentType = MediaType.APPLICATION_JSON
            this.content = content
        }

    private fun list(): List<JsonNode> =
        body(
            mockMvc
                .get(NOTICES) { with(admin()) }
                .andExpect { status { isOk() } }
                .andReturn()
                .response,
        ).items()

    private fun count(): Int = dsl.fetchCount(dsl.selectFrom("update_notices"))

    /** The refused fields of a 400, as `reason path`. */
    private fun refusals(actions: ResultActionsDsl): List<String> {
        val response = actions.andExpect { problem(400, "updateNoticeRejected") }.andReturn().response
        return body(response)["errors"].items().map { "${it["reason"].asString()} ${it["path"].asString()}" }
    }

    @Test
    fun `an admin adds a notice, and the list has the newest notice date first`() {
        val created =
            body(
                create(notice(KR_URL, title = "12월 3일 업데이트 안내", date = "2026-12-03"))
                    .andExpect { status { isCreated() } }
                    .andReturn()
                    .response,
            )
        assertEquals("12월 3일 업데이트 안내", created["title"].asString())
        assertEquals("kr", created["region"].asString())
        assertEquals("2026-12-03", created["noticeDate"].asString())
        assertEquals(KR_URL, created["sourceUrl"].asString())
        create(notice(JP_URL, region = "jp", title = "メンテナンスのお知らせ", date = "2026-12-10"))
            .andExpect { status { isCreated() } }

        val listed = list()
        assertEquals(listOf(JP_URL, KR_URL), listed.map { it["sourceUrl"].asString() })
        assertEquals(listOf("jp", "kr"), listed.map { it["region"].asString() })
        assertEquals("メンテナンスのお知らせ", listed[0]["title"].asString())
    }

    @Test
    fun `the list counts each notice's schedule entries under the same address and region`() {
        create(notice(KR_URL, title = "일정 둘")).andExpect { status { isCreated() } }
        create(notice(KR_URL_2, title = "일정 없음", date = "2026-12-02")).andExpect { status { isCreated() } }
        create(notice(JP_URL, region = "jp", title = "日本", date = "2026-12-03")).andExpect { status { isCreated() } }
        entry(KR_URL, "kr")
        entry(KR_URL, "kr")
        // The same address in the other region, and one that differs by a trailing "/": not counted.
        entry(KR_URL, "jp")
        entry("$KR_URL_2/", "kr")
        entry(JP_URL, "jp")

        val counts = list().associate { it["sourceUrl"].asString() to it["itemCount"].asInt() }
        assertEquals(mapOf(KR_URL to 2, KR_URL_2 to 0, JP_URL to 1), counts)
    }

    private fun entry(
        url: String,
        region: String,
    ) {
        dsl.execute(
            "insert into schedule_entries (source_url, notice_date, region, kind, starts_at, ends_at, " +
                "after_maintenance, details, created_at) values (?, date '2026-12-01', ?, 'maintenance', " +
                "timestamptz '2026-12-02T02:00:00Z', timestamptz '2026-12-02T06:00:00Z', false, '{}'::jsonb, now())",
            url,
            region,
        )
    }

    @Test
    fun `the same address again is refused, names the stored row and changes nothing`() {
        create(notice(KR_URL, title = "처음 제목")).andExpect { status { isCreated() } }
        val response =
            create(notice(KR_URL, title = "다른 제목", date = "2026-12-05"))
                .andExpect { problem(409, "updateNoticeDuplicate") }
                .andReturn()
                .response
        val existing = body(response)["existing"]
        assertEquals(KR_URL, existing["sourceUrl"].asString())
        assertEquals("처음 제목", existing["title"].asString())
        assertEquals(1, count())
        assertEquals("처음 제목", list().single()["title"].asString())
    }

    @Test
    fun `the newest date allowed is today in Korea, not in UTC`() {
        val notices = UpdateNotices(dsl)

        fun save(
            date: String,
            now: String,
            url: String,
        ): String =
            try {
                notices.create(UpdateNoticeRequest("제목", ScheduleRegion.KR, date, url), Instant.parse(now))
                "saved"
            } catch (refused: ScheduleException) {
                refused.errors.orEmpty().joinToString { "${it.reason.code} ${it.path}" }
            }
        // 23:59:59 on 12월 4일 in Korea: the 4th is today, the 5th is ahead.
        assertEquals("saved", save("2026-12-04", "2026-12-04T14:59:59Z", KR_URL))
        assertEquals("futureDate /noticeDate", save("2026-12-05", "2026-12-04T14:59:59Z", KR_URL_2))
        // 00:00 on 12월 5일 in Korea, still the 4th in UTC: the 5th is today, the 6th is ahead.
        assertEquals("saved", save("2026-12-05", "2026-12-04T15:00:00Z", KR_URL_2))
        assertEquals("futureDate /noticeDate", save("2026-12-06", "2026-12-04T15:00:00Z", KR_URL_3))
    }

    @Test
    fun `the check refuses every broken field at once`() {
        val tomorrow = LocalDate.now(ZoneId.of("Asia/Seoul")).plusDays(1).toString()
        assertEquals(
            listOf("invalidSourceUrl /sourceUrl", "futureDate /noticeDate", "invalidText /title"),
            // A Japanese address on a Korean notice, a date ahead of today, a title over 200.
            refusals(create(notice(JP_URL, date = tomorrow, title = "가".repeat(201)))),
        )
        assertEquals(
            listOf("invalidSourceUrl /sourceUrl", "invalidDate /noticeDate", "invalidText /title"),
            // Not https, not a real day, an empty title.
            refusals(
                create(
                    notice("http://forum.nexon.com/bluearchive/board_view?thread=1", date = "2026-02-30", title = ""),
                ),
            ),
        )
        // A wiki address is for Japanese main story drafts only (main story plan 3), never an update notice.
        assertEquals(
            listOf("invalidSourceUrl /sourceUrl"),
            refusals(create(notice("https://namu.wiki/w/test", region = "jp"))),
        )
        // Only kr and jp; the strict reading refuses another region and an unknown field.
        assertEquals(listOf("invalidValue /region"), refusals(create(notice(KR_URL, region = "global"))))
        assertEquals(
            listOf("unknownProperty /body"),
            refusals(create(notice(KR_URL).dropLast(1) + ""","body":"x"}""")),
        )
        assertEquals(0, count())
        // A line break is refused; 1 and 200 characters are fine.
        assertEquals(listOf("invalidText /title"), refusals(create(notice(KR_URL, title = "가\\n나"))))
        create(notice(KR_URL, title = "가")).andExpect { status { isCreated() } }
        create(notice(KR_URL_2, title = "가".repeat(200))).andExpect { status { isCreated() } }
        assertEquals(setOf(1, 200), list().map { it["title"].asString().length }.toSet())
    }

    @Test
    fun `the table itself refuses a title of 0 or 201 characters`() {
        for (title in listOf("", "가".repeat(201))) {
            val refused =
                runCatching {
                    dsl.execute(
                        "insert into update_notices (source_url, region, notice_date, title, created_at, updated_at) " +
                            "values (?, 'kr', date '2026-12-01', ?, now(), now())",
                        KR_URL,
                        title,
                    )
                }.isFailure
            assertEquals(true, refused, "title of ${title.length}")
        }
        assertEquals(0, count())
    }

    @Test
    fun `an edit changes the row, may not take another row's address, and a delete removes it`() {
        create(notice(KR_URL, title = "제목 하나")).andExpect { status { isCreated() } }
        create(notice(KR_URL_2, title = "제목 둘", date = "2026-12-02")).andExpect { status { isCreated() } }
        val (second, first) = list().map { it["id"].asLong() }

        edit(first, notice(KR_URL, title = "고친 제목", date = "2026-12-04")).andExpect {
            status { isOk() }
            jsonPath("$.title") { value("고친 제목") }
        }
        assertEquals(listOf("고친 제목", "제목 둘"), list().map { it["title"].asString() })
        edit(second, notice(KR_URL)).andExpect { problem(409, "updateNoticeDuplicate") }
        assertEquals("제목 둘", list()[1]["title"].asString())
        edit(999, notice(KR_URL_2)).andExpect { problem(404, "updateNoticeNotFound") }

        mockMvc
            .delete("$NOTICES/$first") {
                with(admin())
                with(mockMvc.withCsrf())
            }.andExpect { status { isNoContent() } }
        assertEquals(listOf(second), list().map { it["id"].asLong() })
        mockMvc
            .delete("$NOTICES/$first") {
                with(admin())
                with(mockMvc.withCsrf())
            }.andExpect { problem(404, "updateNoticeNotFound") }
    }

    @Test
    fun `only the admin may use it, and writes need the CSRF token`() {
        val member = user(insertMember("notice-member").toString()).roles(SecurityConfig.MEMBER)
        mockMvc.get(NOTICES) { with(member) }.andExpect { problem(403, SecurityProblems.FORBIDDEN) }
        mockMvc.get(NOTICES).andExpect { problem(401, SecurityProblems.UNAUTHENTICATED) }
        mockMvc
            .post(NOTICES) {
                with(admin())
                contentType = MediaType.APPLICATION_JSON
                content = notice(KR_URL)
            }.andExpect { problem(403, SecurityProblems.CSRF) }
        assertEquals(0, count())
    }

    private fun notice(
        url: String,
        region: String = "kr",
        title: String = "업데이트 안내",
        date: String = "2026-12-01",
    ) = """{"title":"$title","region":"$region","noticeDate":"$date","sourceUrl":"$url"}"""

    private companion object {
        const val NOTICES = "/api/v1/admin/schedule/notices"
        const val KR_URL = "https://forum.nexon.com/bluearchive/board_view?board=1076&thread=1"
        const val KR_URL_2 = "https://forum.nexon.com/bluearchive/board_view?board=1076&thread=2"
        const val KR_URL_3 = "https://forum.nexon.com/bluearchive/board_view?board=1076&thread=3"
        const val JP_URL = "https://bluearchive.jp/news/newsJump/1"
    }
}
