package mollu.archive.inquiry

import mollu.archive.account.TEST_ADMIN_SUBJECT
import mollu.archive.admin.RecordRetention
import mollu.archive.jooq.tables.references.INQUIRIES
import mollu.archive.picture.CardPictureDbTest
import mollu.archive.security.SecurityConfig
import mollu.archive.security.withCsrf
import mollu.archive.tactic.Visibility
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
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
 * 제안/문의 (spec 6.2 `inquiries`, 8 `POST /inquiries`, `GET /me/inquiries`, `/admin/inquiries`,
 * 11.3, 11.4, Step 11k; design standard 66).
 */
class InquiryApiTest : CardPictureDbTest() {
    @Autowired
    lateinit var retention: RecordRetention

    private var adminId = 0L
    private var sender = 0L
    private var other = 0L

    /** An address of the service: the test server's own origin is a passkey origin. */
    private val own = "http://localhost:8080/tactics/AbC123"

    @BeforeEach
    fun setUp() {
        adminId = insertMember(TEST_ADMIN_SUBJECT, role = "admin")
        sender = insertMember("inquiry-sender", displayName = "보낸이")
        other = insertMember("inquiry-other", displayName = "다른회원")
    }

    private fun admin(): RequestPostProcessor =
        user(adminId.toString()).roles(SecurityConfig.MEMBER, SecurityConfig.ADMIN)

    private fun send(
        fields: Map<String, String?>,
        who: RequestPostProcessor = member(sender),
    ): ResultActionsDsl =
        mockMvc.post("/api/v1/inquiries") {
            with(who)
            with(mockMvc.withCsrf())
            contentType = MediaType.APPLICATION_JSON
            content = json.writeValueAsString(fields.filterValues { it != null })
        }

    private fun answer(actions: ResultActionsDsl): JsonNode = body(actions.andReturn().response)

    private fun errors(actions: ResultActionsDsl): List<Pair<String, String>> {
        val body = answer(actions.andExpect { status { isBadRequest() } })
        assertEquals("invalidInquiry", body["code"].asString())
        return body["errors"].values().map { it["path"].asString() to it["reason"].asString() }
    }

    private fun mine(
        who: RequestPostProcessor = member(sender),
        page: Int = 0,
    ): JsonNode =
        answer(
            mockMvc
                .get("/api/v1/me/inquiries") {
                    with(who)
                    param("page", page.toString())
                }.andExpect { status { isOk() } },
        )

    private fun adminList(status: String = "received"): JsonNode =
        answer(
            mockMvc
                .get("/api/v1/admin/inquiries") {
                    with(admin())
                    param("status", status)
                }.andExpect { status { isOk() } },
        )

    private fun received(): Int =
        answer(mockMvc.get("/api/v1/admin/inquiries/summary") { with(admin()) })["received"].asInt()

    private fun handle(id: Long): ResultActionsDsl =
        mockMvc.post("/api/v1/admin/inquiries/$id/handle") {
            with(admin())
            with(mockMvc.withCsrf())
        }

    @Test
    fun `a member sends each kind, stored with the page they came from`() {
        for (kind in listOf("suggestion", "bug", "data_error", "rights", "privacy", "other")) {
            send(mapOf("kind" to kind, "body" to "  $kind 내용  ", "fromPath" to "/tactics?boss=x")).andExpect {
                status { isCreated() }
                jsonPath("$.kind") { value(kind) }
                jsonPath("$.body") { value("$kind 내용") }
                jsonPath("$.status") { value("received") }
            }
        }
        send(
            mapOf(
                "kind" to "content_report",
                "reportReason" to "picture",
                "url" to own,
                "replyEmail" to "me@example.com",
            ),
        ).andExpect {
            status { isCreated() }
            jsonPath("$.body") { value("") }
            jsonPath("$.reportReason") { value("picture") }
            jsonPath("$.replyEmail") { doesNotExist() }
        }
        val row = dsl.selectFrom(INQUIRIES).where(INQUIRIES.KIND.eq("content_report")).fetchSingle()
        assertEquals(sender, row.userId)
        assertEquals(own, row.url)
        assertEquals("me@example.com", row.replyEmail)
        assertEquals("/tactics?boss=x", dsl.fetchValue(INQUIRIES.FROM_PATH, INQUIRIES.KIND.eq("bug")))
        assertEquals(7, dsl.fetchCount(INQUIRIES))
    }

    @Test
    fun `every problem of a refused inquiry is named`() {
        assertEquals(listOf("/kind" to "missing", "/body" to "missing"), errors(send(mapOf())))
        assertEquals(
            listOf(
                "/kind" to "invalid",
                "/body" to "tooLong",
                "/url" to "invalid",
                "/replyEmail" to "invalid",
                "/fromPath" to "invalid",
            ),
            errors(
                send(
                    mapOf(
                        "kind" to "praise",
                        "body" to "가".repeat(2001),
                        "url" to "javascript:alert(1)",
                        "replyEmail" to "a@b.com, c@d.com",
                        "fromPath" to "https://elsewhere.example/",
                    ),
                ),
            ),
        )
        // A reason on another kind; a content report without an address or a reason.
        assertEquals(
            listOf("/reportReason" to "notAllowed"),
            errors(send(mapOf("kind" to "bug", "body" to "x", "reportReason" to "spam"))),
        )
        assertEquals(
            listOf("/reportReason" to "missing", "/body" to "missing", "/url" to "missing"),
            errors(send(mapOf("kind" to "content_report"))),
        )
        // 기타 needs a body, as the old reports did; another reason does not.
        assertEquals(
            listOf("/body" to "missing"),
            errors(send(mapOf("kind" to "content_report", "reportReason" to "other", "url" to own))),
        )
        // A browser reads "/\\host" as another site, so the admin's 보낸 곳 link must never be one.
        assertEquals(
            listOf("/fromPath" to "invalid"),
            errors(send(mapOf("kind" to "bug", "body" to "x", "fromPath" to "/\\evil.example/"))),
        )
        assertEquals(0, dsl.fetchCount(INQUIRIES))
        send(mapOf("kind" to "bug", "body" to "가".repeat(2000), "url" to "https://elsewhere.example/x")).andExpect {
            status { isCreated() }
        }
    }

    @Test
    fun `a content report needs an address of the service`() {
        assertEquals(
            listOf("/url" to "notOwnSite"),
            errors(
                send(
                    mapOf(
                        "kind" to "content_report",
                        "reportReason" to "spam",
                        "url" to "https://elsewhere.example/tactics/AbC123",
                    ),
                ),
            ),
        )
        assertEquals(0, dsl.fetchCount(INQUIRIES))
    }

    @Test
    fun `a second 접수 report of the same address is refused, until it is handled`() {
        val report = mapOf("kind" to "content_report", "reportReason" to "spam", "url" to own)
        send(report).andExpect { status { isCreated() } }
        assertEquals(
            "alreadyReported",
            answer(
                send(report + ("reportReason" to "content")).andExpect { status { isConflict() } },
            )["code"].asString(),
        )
        // Another member, and another address, may.
        send(report, member(other)).andExpect { status { isCreated() } }
        send(report + ("url" to "$own?step=2")).andExpect { status { isCreated() } }
        handle(dsl.fetchValue(INQUIRIES.ID, INQUIRIES.USER_ID.eq(sender).and(INQUIRIES.URL.eq(own)))!!)
            .andExpect { status { isNoContent() } }
        send(report).andExpect { status { isCreated() } }
    }

    @Test
    fun `a write-suspended member can send, a visitor cannot`() {
        mockMvc
            .post("/api/v1/admin/users/$sender/suspend") {
                with(admin())
                with(mockMvc.withCsrf())
                contentType = MediaType.APPLICATION_JSON
                content = """{"reason":"도배"}"""
            }.andExpect { status { isOk() } }
        send(mapOf("kind" to "other", "body" to "정지에 대한 이의입니다")).andExpect { status { isCreated() } }
        mockMvc
            .post("/api/v1/inquiries") {
                with(mockMvc.withCsrf())
                contentType = MediaType.APPLICATION_JSON
                content = """{"kind":"bug","body":"x"}"""
            }.andExpect { status { isUnauthorized() } }
        mockMvc.get("/api/v1/me/inquiries").andExpect { status { isUnauthorized() } }
    }

    @Test
    fun `a member reads only their own, newest first, 20 a page`() {
        for (i in 1..21) {
            clock.offset = Duration.ofMinutes(i.toLong())
            send(mapOf("kind" to "suggestion", "body" to "제안 $i")).andExpect { status { isCreated() } }
        }
        send(mapOf("kind" to "bug", "body" to "남의 것"), member(other)).andExpect { status { isCreated() } }
        val first = mine()
        assertEquals(20, first["items"].size())
        assertEquals("제안 21", first["items"][0]["body"].asString())
        assertEquals(true, first["hasMore"].asBoolean())
        val second = mine(page = 1)
        assertEquals(listOf("제안 1"), second["items"].values().map { it["body"].asString() })
        assertEquals(false, second["hasMore"].asBoolean())
        assertEquals(1, mine(member(other))["items"].size())
    }

    @Test
    fun `the admin lists by status, marks one handled and the count drops`() {
        send(
            mapOf(
                "kind" to "content_report",
                "reportReason" to "rights",
                "url" to own,
                "fromPath" to "/tactics/AbC123",
                "replyEmail" to "me@example.com",
            ),
        ).andExpect { status { isCreated() } }
        clock.offset = Duration.ofMinutes(1)
        send(mapOf("kind" to "bug", "body" to "버그"), member(other)).andExpect { status { isCreated() } }
        assertEquals(2, received())

        val list = adminList()["items"]
        assertEquals(listOf("bug", "content_report"), list.values().map { it["kind"].asString() })
        val report = list[1]
        assertEquals("보낸이", report["displayName"].asString())
        assertEquals(sender, report["memberId"].asLong())
        assertEquals("/tactics/AbC123", report["fromPath"].asString())
        assertEquals("rights", report["reportReason"].asString())
        assertEquals("me@example.com", report["replyEmail"].asString())

        val id = report["id"].asLong()
        handle(id).andExpect { status { isNoContent() } }
        handle(id).andExpect { status { isNoContent() } }
        assertEquals(1, received())
        assertEquals(listOf(id), adminList("handled")["items"].values().map { it["id"].asLong() })
        assertEquals(adminId, dsl.fetchValue(INQUIRIES.HANDLER_ID, INQUIRIES.ID.eq(id)))
        assertEquals("handled", mine()["items"][0]["status"].asString())
        handle(999999).andExpect { status { isNotFound() } }

        mockMvc.get("/api/v1/admin/inquiries") { with(member(sender)) }.andExpect { status { isForbidden() } }
        mockMvc
            .get("/api/v1/admin/inquiries") {
                with(admin())
                param("status", "all")
            }.andExpect { status { isBadRequest() } }
    }

    @Test
    fun `withdrawal deletes the member's inquiries`() {
        send(
            mapOf("kind" to "bug", "body" to "x", "replyEmail" to "me@example.com"),
        ).andExpect { status { isCreated() } }
        send(mapOf("kind" to "bug", "body" to "y"), member(other)).andExpect { status { isCreated() } }
        mockMvc
            .delete("/api/v1/me") {
                with(member(sender))
                with(mockMvc.withCsrf())
            }.andExpect { status { isNoContent() } }
        assertEquals(listOf(other), dsl.fetch(INQUIRIES).map { it.userId })
    }

    @Test
    fun `the daily job deletes a handled one after a year and empties its reply email after 30 days`() {
        for (body in listOf("old", "month", "fresh", "open")) {
            send(mapOf("kind" to "bug", "body" to body, "replyEmail" to "me@example.com")).andExpect {
                status { isCreated() }
            }
        }
        val now = clock.now().atOffset(java.time.ZoneOffset.UTC)

        fun handledAt(
            body: String,
            at: java.time.OffsetDateTime,
        ) = dsl
            .update(INQUIRIES)
            .set(INQUIRIES.STATUS, "handled")
            .set(INQUIRIES.HANDLED_AT, at)
            .where(INQUIRIES.BODY.eq(body))
            .execute()
        handledAt("old", now.minusYears(1).minusSeconds(1))
        handledAt("month", now.minusDays(30).minusSeconds(1))
        handledAt("fresh", now.minusDays(30).plusSeconds(1))

        assertEquals(1 to 1, retention.purgeInquiries(clock.now()))

        val rows = dsl.selectFrom(INQUIRIES).orderBy(INQUIRIES.ID).fetch()
        assertEquals(listOf("month", "fresh", "open"), rows.map { it.body })
        assertNull(rows[0].replyEmail)
        assertEquals(listOf("me@example.com", "me@example.com"), rows.drop(1).map { it.replyEmail })
    }

    @Test
    fun `the read screen gives an admin the author's member ID, and no one else`() {
        val publicId = createTactic(other)
        setVisibility(publicId, Visibility.PUBLIC)
        mockMvc.get("/api/v1/tactics/$publicId") { with(admin()) }.andExpect {
            jsonPath("$.author.id") { value(other) }
        }
        mockMvc.get("/api/v1/tactics/$publicId") { with(member(sender)) }.andExpect {
            jsonPath("$.author.id") { doesNotExist() }
        }
    }
}
