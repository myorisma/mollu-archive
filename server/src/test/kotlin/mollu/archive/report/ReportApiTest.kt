package mollu.archive.report

import mollu.archive.account.TEST_ADMIN_SUBJECT
import mollu.archive.jooq.tables.references.CARD_PICTURES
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

/**
 * Reports and hiding (spec 8 `POST /tactics/{publicId}/reports`, `/admin/reports`,
 * `/admin/tactics/{publicId}/hide`, `/unhide`, 11.4; design standard 59; gates plan P4). Reasons
 * and the note from the user (2026-12-15): 부적절한 내용, 부적절한 그림, 저작권·초상권, 스팸·도배,
 * 기타, a note of at most 500 characters, required for 기타.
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

    private fun report(
        reason: String? = "content",
        note: String? = null,
        who: RequestPostProcessor = member(reporter),
        tactic: String = publicId,
    ): ResultActionsDsl =
        mockMvc.post("/api/v1/tactics/$tactic/reports") {
            with(who)
            with(mockMvc.withCsrf())
            contentType = MediaType.APPLICATION_JSON
            content = json.writeValueAsString(mapOf("reason" to reason, "note" to note).filterValues { it != null })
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
    fun `a member reports a tactic they can read, once while it is pending`() {
        report("other", "  같은 택틱을 여러 번 올립니다  ").andExpect { status { isCreated() } }
        val row = dsl.selectFrom(REPORTS).fetchSingle()
        assertEquals(reporter, row.reporterId)
        assertEquals(tacticId(publicId), row.tacticId)
        assertEquals("other", row.reason)
        assertEquals("같은 택틱을 여러 번 올립니다", row.note)
        assertEquals("pending", row.status)

        assertEquals("alreadyReported", code(report("spam").andExpect { status { isConflict() } }))
        // A blank note on a reason that needs none is no note.
        report("picture", "   ", who = member(other)).andExpect { status { isCreated() } }
        assertNull(dsl.fetchValue(REPORTS.NOTE, REPORTS.REPORTER_ID.eq(other)))

        // Once handled, the same member may report again.
        adminPost("reports/${reportIds().first()}/dismiss").andExpect { status { isNoContent() } }
        report("spam").andExpect { status { isCreated() } }
    }

    @Test
    fun `a report needs a known reason, and a note within 500 characters, for 기타 at all`() {
        for ((reason, note) in listOf(
            null to null,
            "rude" to null,
            "other" to null,
            "other" to " ",
            "content" to "가".repeat(501),
        )) {
            assertEquals("invalidReport", code(report(reason, note).andExpect { status { isBadRequest() } }), "$reason")
        }
        report("content", "가".repeat(500)).andExpect { status { isCreated() } }
    }

    @Test
    fun `only a tactic the reporter can read is reported, by a member who may write`() {
        val private = createTactic(author)
        assertEquals("tacticNotFound", code(report(tactic = private).andExpect { status { isNotFound() } }))
        assertEquals("tacticNotFound", code(report(tactic = "no-such-tactic").andExpect { status { isNotFound() } }))
        assertEquals("cannotReportOwn", code(report(who = member(author)).andExpect { status { isBadRequest() } }))
        mockMvc
            .post("/api/v1/tactics/$publicId/reports") {
                with(mockMvc.withCsrf())
                contentType = MediaType.APPLICATION_JSON
                content = """{"reason":"content"}"""
            }.andExpect { status { isUnauthorized() } }
        adminPost("users/$reporter/suspend", "도배").andExpect { status { isOk() } }
        assertEquals("writeSuspended", code(report().andExpect { status { isForbidden() } }))
        assertEquals(0, dsl.fetchCount(REPORTS))
    }

    @Test
    fun `the admin sees the pending reports grouped by tactic, with its live pictures`() {
        val pictureId = insertPicture(tacticId(publicId), author, state = "attached")
        insertPicture(tacticId(publicId), author, state = "removed", removedReason = "admin")
        report("picture", "얼굴 사진").andExpect { status { isCreated() } }
        clock.offset = Duration.ofMinutes(1)
        report("picture", who = member(other)).andExpect { status { isCreated() } }
        val second = createTactic(other)
        setVisibility(second, Visibility.LINK)
        clock.offset = Duration.ofMinutes(2)
        report("spam", tactic = second).andExpect { status { isCreated() } }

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
        report("picture").andExpect { status { isCreated() } }
        report("content", who = member(other)).andExpect { status { isCreated() } }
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
    fun `dismissing handles every pending report of the tactic and logs it`() {
        report("spam").andExpect { status { isCreated() } }
        report("spam", who = member(other)).andExpect { status { isCreated() } }
        assertEquals("reportNotFound", code(adminPost("reports/999999/dismiss").andExpect { status { isNotFound() } }))
        adminPost("reports/${reportIds().last()}/dismiss").andExpect { status { isNoContent() } }
        assertEquals(listOf("rejected", "rejected"), statuses())
        assertEquals(1, list("rejected")["tactics"].size())
        // Again: none pending, nothing logged.
        adminPost("reports/${reportIds().last()}/dismiss").andExpect { status { isNoContent() } }
        assertEquals(listOf("dismissReport"), actions().map { it[2] })
        assertEquals("reports 2", actions()[0][3])
    }

    @Test
    fun `a picture of the reported tactic is removed from the report with a reason`() {
        val pictureId = insertPicture(tacticId(publicId), author, state = "attached")
        val elsewhere = insertPicture(tacticId(createTactic(other)), other, state = "attached", sha256 = "b".repeat(64))
        report("picture").andExpect { status { isCreated() } }
        val id = reportIds().single()
        assertEquals(
            "invalidReason",
            code(adminPost("reports/$id/card-pictures/$pictureId/remove", "").andExpect { status { isBadRequest() } }),
        )
        assertEquals(
            "pictureNotFound",
            code(adminPost("reports/$id/card-pictures/$elsewhere/remove", "초상권").andExpect { status { isNotFound() } }),
        )
        adminPost("reports/$id/card-pictures/$pictureId/remove", "초상권").andExpect {
            status { isOk() }
            jsonPath("$.removed") { value(1) }
        }
        assertEquals("removed", dsl.fetchValue(CARD_PICTURES.STATE, CARD_PICTURES.ID.eq(pictureId)))
        assertEquals(listOf("removeCardPicture" to "초상권 · family 1"), actions().map { it[2] to it[3] })
    }

    @Test
    fun `a report stays without its reporter when they leave, and goes with the tactic`() {
        report("content").andExpect { status { isCreated() } }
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
