package mollu.archive.report

import mollu.archive.account.TEST_ADMIN_SUBJECT
import mollu.archive.jooq.tables.references.MODERATION_ACTIONS
import mollu.archive.jooq.tables.references.REPORTS
import mollu.archive.jooq.tables.references.TACTICS
import mollu.archive.picture.CardPictureDbTest
import mollu.archive.security.SecurityConfig
import mollu.archive.security.withCsrf
import mollu.archive.tactic.Visibility
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNotNull
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.springframework.http.MediaType
import org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user
import org.springframework.test.web.servlet.ResultActionsDsl
import org.springframework.test.web.servlet.delete
import org.springframework.test.web.servlet.get
import org.springframework.test.web.servlet.post
import org.springframework.test.web.servlet.request.RequestPostProcessor
import tools.jackson.databind.JsonNode
import java.time.Duration
import java.time.ZoneOffset

/**
 * The reports of Steps 14 to 11k, read-only since (spec 8 `/admin/reports`, 11.4; design standard
 * 59, 66.6), and hiding (`/admin/tactics/{publicId}/hide`, `/unhide`; gates plan P4). New reports
 * are 제안/문의 (InquiryApiTest); the reports here are written as the old endpoint wrote them.
 */
class ReportApiTest : CardPictureDbTest() {
    private var adminId = 0L
    private var author = 0L
    private var reporter = 0L
    private var other = 0L
    private lateinit var publicId: String

    @BeforeEach
    fun setUp() {
        dsl.deleteFrom(MODERATION_ACTIONS).execute()
        adminId = insertMember(TEST_ADMIN_SUBJECT, role = "admin")
        author = insertMember("report-author", displayName = "작성자")
        reporter = insertMember("report-reporter", displayName = "신고자")
        other = insertMember("report-other", displayName = "다른회원")
        publicId = createTactic(author)
        setVisibility(publicId, Visibility.PUBLIC)
    }

    private fun admin(): RequestPostProcessor =
        user(adminId.toString()).roles(SecurityConfig.MEMBER, SecurityConfig.ADMIN)

    /** A pending report, as `POST /tactics/{publicId}/reports` wrote one until Step 11k. */
    private fun report(
        reason: String = "content",
        note: String? = null,
        who: Long = reporter,
        tactic: String = publicId,
    ) {
        dsl
            .insertInto(REPORTS)
            .set(REPORTS.TACTIC_ID, tacticId(tactic))
            .set(REPORTS.REPORTER_ID, who)
            .set(REPORTS.REASON, reason)
            .set(REPORTS.NOTE, note)
            .set(REPORTS.STATUS, "pending")
            .set(REPORTS.CREATED_AT, clock.now().atOffset(ZoneOffset.UTC))
            .execute()
    }

    private fun adminPost(
        path: String,
        reason: String? = null,
        who: RequestPostProcessor = admin(),
    ): ResultActionsDsl =
        mockMvc.post("/api/v1/admin/$path") {
            with(who)
            with(mockMvc.withCsrf())
            contentType = MediaType.APPLICATION_JSON
            content = if (reason == null) "{}" else json.writeValueAsString(mapOf("reason" to reason))
        }

    private fun code(actions: ResultActionsDsl): String? {
        val response = actions.andReturn().response
        return if (response.contentType?.contains("json") == true) body(response).get("code")?.asString() else null
    }

    private fun list(status: String = "pending"): JsonNode =
        body(
            mockMvc
                .get("/api/v1/admin/reports") {
                    with(admin())
                    param("status", status)
                }.andExpect { status { isOk() } }
                .andReturn()
                .response,
        )

    private fun reportIds(): List<Long> =
        dsl.select(REPORTS.ID).from(REPORTS).orderBy(REPORTS.ID).fetch(REPORTS.ID).map {
            it!!
        }

    private fun statuses(): List<String> =
        dsl
            .select(REPORTS.STATUS)
            .from(REPORTS)
            .orderBy(REPORTS.ID)
            .fetch(REPORTS.STATUS)
            .map { it!! }

    private fun actions() =
        dsl
            .select(
                MODERATION_ACTIONS.TARGET_KIND,
                MODERATION_ACTIONS.TARGET_TEXT,
                MODERATION_ACTIONS.ACTION,
                MODERATION_ACTIONS.REASON,
            ).from(MODERATION_ACTIONS)
            .orderBy(MODERATION_ACTIONS.ID)
            .fetch()
            .map { it.intoList() }

    private fun read(who: RequestPostProcessor): ResultActionsDsl =
        mockMvc.get("/api/v1/tactics/$publicId") { with(who) }

    @Test
    fun `a member can no longer report a tactic, nor the admin dismiss or remove from a report`() {
        mockMvc
            .post("/api/v1/tactics/$publicId/reports") {
                with(member(reporter))
                with(mockMvc.withCsrf())
                contentType = MediaType.APPLICATION_JSON
                content = """{"reason":"content"}"""
            }.andExpect { status { isForbidden() } }
        report("spam")
        val id = dsl.fetchValue(REPORTS.ID)!!
        adminPost("reports/$id/dismiss").andExpect { status { isNotFound() } }
        assertEquals(listOf("pending"), statuses())
    }

    @Test
    fun `the admin sees the pending reports grouped by tactic, with its live pictures`() {
        val pictureId = insertPicture(tacticId(publicId), author, state = "attached")
        insertPicture(tacticId(publicId), author, state = "removed", removedReason = "admin")
        report("picture", "얼굴 사진")
        clock.offset = Duration.ofMinutes(1)
        report("picture", who = other)
        val second = createTactic(other)
        setVisibility(second, Visibility.LINK)
        clock.offset = Duration.ofMinutes(2)
        report("spam", tactic = second)

        val answer = list()
        assertEquals(2, answer["pendingTactics"].asInt())
        val tactics = answer["tactics"]
        // The latest report first.
        assertEquals(listOf(second, publicId), (0 until tactics.size()).map { tactics[it]["publicId"].asString() })
        val first = tactics[1]
        assertEquals("보스 alpha", first["bossName"].asString())
        assertEquals(author, first["authorId"].asLong())
        assertEquals("작성자", first["authorName"].asString())
        assertEquals(2, first["reports"].size())
        assertEquals("picture", first["reports"][0]["reason"].asString())
        assertNull(first["reports"][0].get("note"))
        assertEquals("얼굴 사진", first["reports"][1]["note"].asString())
        assertEquals(1, first["pictures"].size())
        assertEquals(pictureId, first["pictures"][0]["pictureId"].asString())
        assertNotNull(first["pictures"][0]["thumbUrl"].asString())
        // Reporters are never named to anyone.
        assertNull(first["reports"][0].get("reporterId"))

        mockMvc.get("/api/v1/admin/reports") { with(member(other)) }.andExpect { status { isForbidden() } }
        assertEquals(
            "invalidFilter",
            code(
                mockMvc.get("/api/v1/admin/reports") {
                    with(admin())
                    param("status", "all")
                },
            ),
        )
    }

    @Test
    fun `hiding takes the tactic from others, handles its pending reports and tells the author why`() {
        report("picture")
        report("content", who = other)
        assertEquals(
            "invalidReason",
            code(adminPost("tactics/$publicId/hide", " ").andExpect { status { isBadRequest() } }),
        )
        assertEquals(
            "tacticNotFound",
            code(adminPost("tactics/no-such-tactic/hide", "이유").andExpect { status { isNotFound() } }),
        )

        adminPost("tactics/$publicId/hide", "부적절한 그림").andExpect { status { isNoContent() } }
        assertEquals(listOf("hidden", "hidden"), statuses())
        assertEquals(adminId, dsl.fetchValue(REPORTS.HANDLER_ID, REPORTS.ID.eq(reportIds().first())))
        read(member(other)).andExpect { status { isNotFound() } }
        read(member(author)).andExpect {
            status { isOk() }
            jsonPath("$.hidden") { value(true) }
            jsonPath("$.hiddenReason") { value("부적절한 그림") }
        }
        mockMvc.get("/api/v1/tactics/$publicId/edit") { with(member(author)) }.andExpect {
            jsonPath("$.hiddenReason") { value("부적절한 그림") }
        }
        mockMvc.get("/api/v1/me/tactics") { with(member(author)) }.andExpect {
            jsonPath("$.items[0].hiddenReason") { value("부적절한 그림") }
        }
        assertEquals(0, list()["pendingTactics"].asInt())
        val hidden = list("hidden")["tactics"]
        assertEquals(publicId, hidden[0]["publicId"].asString())
        assertEquals("부적절한 그림", hidden[0]["hiddenReason"].asString())
        assertEquals(2, hidden[0]["reports"].size())

        // Again: nothing changes and nothing more is logged.
        adminPost("tactics/$publicId/hide", "다른 이유").andExpect { status { isNoContent() } }
        adminPost("tactics/$publicId/unhide").andExpect { status { isNoContent() } }
        read(member(other)).andExpect { status { isOk() } }
        assertNull(dsl.fetchValue(TACTICS.HIDDEN_REASON, TACTICS.PUBLIC_ID.eq(publicId)))
        assertEquals(0, list("hidden")["tactics"].size())
        val text = "$publicId ${dsl.fetchValue(TACTICS.TITLE, TACTICS.PUBLIC_ID.eq(publicId))}"
        assertEquals(
            listOf(
                listOf("tactic", text, "hideTactic", "부적절한 그림"),
                listOf("tactic", text, "unhideTactic", ""),
            ),
            actions(),
        )
    }

    @Test
    fun `a report stays without its reporter when they leave, and goes with the tactic`() {
        report("content")
        mockMvc
            .delete("/api/v1/me") {
                with(member(reporter))
                with(mockMvc.withCsrf())
            }.andExpect { status { isNoContent() } }
        assertNull(dsl.fetchValue(REPORTS.REPORTER_ID, REPORTS.ID.eq(reportIds().single())))
        assertEquals(1, list()["tactics"][0]["reports"].size())
        mockMvc
            .delete("/api/v1/tactics/$publicId") {
                with(member(author))
                with(mockMvc.withCsrf())
            }.andExpect { status { isNoContent() } }
        assertEquals(0, dsl.fetchCount(REPORTS))
    }

    @Test
    fun `only a shared tactic is hidden, as the admin may not read a private one`() {
        val private = createTactic(author)
        assertEquals(
            "tacticNotFound",
            code(adminPost("tactics/$private/hide", "이유").andExpect { status { isNotFound() } }),
        )
        assertEquals(0, dsl.fetchCount(TACTICS, TACTICS.PUBLIC_ID.eq(private).and(TACTICS.HIDDEN_AT.isNotNull)))
        val link = createTactic(author)
        setVisibility(link, Visibility.LINK)
        adminPost("tactics/$link/hide", "이유").andExpect { status { isNoContent() } }
    }

    @Test
    fun `a tactic made private shows only its public ID and reports until it is shared again`() {
        insertPicture(tacticId(publicId), author, state = "attached")
        report("picture", "얼굴 사진")
        setVisibility(publicId, Visibility.PRIVATE)

        val row = list()["tactics"][0]
        assertEquals(publicId, row["publicId"].asString())
        assertEquals("private", row["visibility"].asString())
        assertNull(row.get("title"))
        assertNull(row.get("bossName"))
        assertNull(row.get("authorId"))
        assertNull(row.get("authorName"))
        assertEquals(0, row["pictures"].size())
        assertEquals("얼굴 사진", row["reports"][0]["note"].asString())

        setVisibility(publicId, Visibility.PUBLIC)
        val again = list()["tactics"][0]
        assertNotNull(again.get("title"))
        assertEquals("보스 alpha", again["bossName"].asString())
        assertEquals(1, again["pictures"].size())
    }

    @Test
    fun `the suspended list carries each member's latest reason`() {
        adminPost("users/$author/suspend", "처음 사유").andExpect { status { isOk() } }
        adminPost("users/$author/unsuspend", "풀어 줌").andExpect { status { isNoContent() } }
        adminPost("users/$author/suspend", "같은 글 도배").andExpect { status { isOk() } }
        clock.offset = clock.offset.plusSeconds(1)
        adminPost("users/$other/suspend", "욕설").andExpect { status { isOk() } }
        mockMvc.get("/api/v1/admin/users/suspended") { with(admin()) }.andExpect {
            jsonPath("$[0].id") { value(other) }
            jsonPath("$[0].reason") { value("욕설") }
            jsonPath("$[1].reason") { value("같은 글 도배") }
        }
    }
}
