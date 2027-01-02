package mollu.archive.account

import mollu.archive.jooq.tables.references.SPRING_SESSION
import mollu.archive.jooq.tables.references.SPRING_SESSION_ATTRIBUTES
import mollu.archive.jooq.tables.references.USERS
import mollu.archive.security.CSRF_COOKIE
import mollu.archive.security.SecurityConfig
import mollu.archive.security.SecurityProblems
import mollu.archive.security.problem
import mollu.archive.security.withCsrf
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.extension.ExtendWith
import org.springframework.boot.test.system.CapturedOutput
import org.springframework.boot.test.system.OutputCaptureExtension
import org.springframework.http.MediaType
import org.springframework.mock.web.MockHttpServletResponse
import org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user
import org.springframework.test.json.JsonCompareMode
import org.springframework.test.web.servlet.get
import org.springframework.test.web.servlet.patch
import org.springframework.test.web.servlet.post
import org.springframework.test.web.servlet.request.RequestPostProcessor
import tools.jackson.databind.JsonNode
import tools.jackson.databind.json.JsonMapper
import java.time.Duration
import java.time.Instant
import kotlin.test.assertEquals
import kotlin.test.assertNotEquals
import kotlin.test.assertNotNull
import kotlin.test.assertTrue

/**
 * The account and admin API through MockMvc and the security filters (plan step 5, section 9,
 * test 6). Writes carry the CSRF token the way the screen sends it ([withCsrf]). A member request
 * is `user(<number of a member row this test made>)`, never a fixed number.
 */
class AccountApiTest : AccountDbTest() {
    private val json = JsonMapper.builder().build()

    private fun member(id: Long): RequestPostProcessor = user(id.toString()).roles(SecurityConfig.MEMBER)

    private fun admin(id: Long): RequestPostProcessor =
        user(id.toString()).roles(SecurityConfig.MEMBER, SecurityConfig.ADMIN)

    private fun body(response: MockHttpServletResponse): JsonNode =
        json.readTree(response.getContentAsString(Charsets.UTF_8))

    private fun signUpBody(
        displayName: String? = "새 선생",
        ageConfirmed: Boolean? = true,
        termsVersion: Int = 1,
    ): String =
        json.writeValueAsString(
            mapOf("termsVersion" to termsVersion, "ageConfirmed" to ageConfirmed, "displayName" to displayName),
        )

    @Test
    fun `me shows the display name, role, join time and the providers, and no numbers`() {
        val joined = clock.now().minus(Duration.ofDays(3))
        val id = insertMember("me-subject", displayName = "선생", at = joined)

        val response =
            mockMvc
                .get("/api/v1/me") { with(member(id)) }
                .andExpect { status { isOk() } }
                .andReturn()
                .response
        val me = body(response)
        assertEquals(
            setOf(
                "displayName",
                "role",
                "joinedAt",
                "identities",
                "namecardBackground",
                "namecardLineMode",
            ),
            me.propertyNames().toSet(),
        )
        assertEquals("선생", me["displayName"].asString())
        assertEquals("member", me["role"].asString())
        assertEquals(joined, Instant.parse(me["joinedAt"].asString()))
        assertEquals(1, me["identities"].size())
        assertEquals(setOf("provider"), me["identities"][0].propertyNames().toSet())
        assertEquals("google", me["identities"][0]["provider"].asString())
        // Neither the subject nor the member's number anywhere in the answer.
        val text = response.getContentAsString(Charsets.UTF_8)
        assertTrue("me-subject" !in text, text)
        assertTrue("\"id\"" !in text, text)

        val adminId = insertMember(TEST_ADMIN_SUBJECT, role = "admin")
        mockMvc.get("/api/v1/me") { with(admin(adminId)) }.andExpect {
            status { isOk() }
            jsonPath("$.role") { value("admin") }
        }
    }

    @Test
    fun `a member login without its member row is 401`() {
        mockMvc.get("/api/v1/me") { with(member(9_999)) }.andExpect { problem(401, SecurityProblems.UNAUTHENTICATED) }
        mockMvc
            .patch("/api/v1/me") {
                with(member(9_999))
                with(mockMvc.withCsrf())
                contentType = MediaType.APPLICATION_JSON
                content = """{"displayName":"새 이름"}"""
            }.andExpect { problem(401, SecurityProblems.UNAUTHENTICATED) }
    }

    @Test
    fun `PATCH me changes the display name, under the sign-up rule`() {
        val id = insertMember("rename-subject", displayName = "옛 이름")

        mockMvc
            .patch("/api/v1/me") {
                with(member(id))
                with(mockMvc.withCsrf())
                contentType = MediaType.APPLICATION_JSON
                content = """{"displayName":"  새 이름 "}"""
            }.andExpect {
                status { isOk() }
                jsonPath("$.displayName") { value("새 이름") }
                jsonPath("$.role") { value("member") }
            }
        mockMvc.get("/api/v1/me") { with(member(id)) }.andExpect { jsonPath("$.displayName") { value("새 이름") } }

        for (name in listOf("관리자", "   ", "가".repeat(17), "이름" + Char(0x200B))) {
            mockMvc
                .patch("/api/v1/me") {
                    with(member(id))
                    with(mockMvc.withCsrf())
                    contentType = MediaType.APPLICATION_JSON
                    content = json.writeValueAsString(mapOf("displayName" to name))
                }.andExpect { problem(400, AccountError.INVALID_DISPLAY_NAME.code) }
        }
        assertEquals(
            "새 이름",
            dsl
                .select(USERS.DISPLAY_NAME)
                .from(USERS)
                .fetchSingle()
                .value1(),
        )
    }

    @Test
    fun `a name stored under the earlier limit of 30 stays, and cannot be sent again`() {
        val old = "가".repeat(30)
        val id = insertMember("long-name-subject", displayName = old)

        mockMvc.get("/api/v1/me") { with(member(id)) }.andExpect { jsonPath("$.displayName") { value(old) } }
        mockMvc
            .patch("/api/v1/me") {
                with(member(id))
                with(mockMvc.withCsrf())
                contentType = MediaType.APPLICATION_JSON
                content = json.writeValueAsString(mapOf("displayName" to old))
            }.andExpect { problem(400, AccountError.INVALID_DISPLAY_NAME.code) }
        mockMvc.get("/api/v1/me") { with(member(id)) }.andExpect { jsonPath("$.displayName") { value(old) } }
    }

    @Test
    fun `the admin reads the settings`() {
        val id = insertMember(TEST_ADMIN_SUBJECT, role = "admin")
        mockMvc.get("/api/v1/admin/settings") { with(admin(id)) }.andExpect {
            status { isOk() }
            content { json("""{"signupOpen":false,$ASSIST_DEFAULTS}""", JsonCompareMode.STRICT) }
        }
        setSignupOpen(true)
        mockMvc.get("/api/v1/admin/settings") { with(admin(id)) }.andExpect {
            content { json("""{"signupOpen":true,$ASSIST_DEFAULTS}""", JsonCompareMode.STRICT) }
        }
    }

    @Test
    fun `the sign-up state without a pending login, closed and open, makes no session`() {
        mockMvc.get("/api/v1/signup").andExpect {
            status { isOk() }
            content {
                json(
                    """{"signupOpen":false,"termsVersion":1,"pending":null,"providers":[]}""",
                    JsonCompareMode.STRICT,
                )
            }
        }
        setSignupOpen(true)
        clock.termsVersionOverride = 2
        mockMvc.get("/api/v1/signup").andExpect {
            content {
                json(
                    """{"signupOpen":true,"termsVersion":2,"pending":null,"providers":[]}""",
                    JsonCompareMode.STRICT,
                )
            }
        }
        assertEquals(0, sessionRows())
    }

    @Test
    fun `the sign-up state shows the pending login's provider and reason, not its subject`() {
        val signup = pendingSessionCookie(PendingReason.SIGNUP, "pending-subject")
        val response =
            mockMvc
                .get("/api/v1/signup") { cookie(signup) }
                .andExpect {
                    content {
                        json(
                            """{"signupOpen":false,"termsVersion":1,"pending":{"provider":"google","reason":"signup"},"providers":[]}""",
                            JsonCompareMode.STRICT,
                        )
                    }
                }.andReturn()
                .response
        assertTrue("pending-subject" !in response.getContentAsString(Charsets.UTF_8))

        val reconsent = pendingSessionCookie(PendingReason.RECONSENT, "member-subject")
        mockMvc.get("/api/v1/signup") { cookie(reconsent) }.andExpect {
            jsonPath("$.pending.provider") { value("google") }
            jsonPath("$.pending.reason") { value("reconsent") }
        }
    }

    @Test
    @ExtendWith(OutputCaptureExtension::class)
    fun `a session cookie without a pending login, sign-up open, logs one warning without ids`(output: CapturedOutput) {
        val warning = "Sign-up open but no pending login"
        setSignupOpen(true)

        // A pending login found, and a member: no warning.
        val pending = pendingSessionCookie(PendingReason.SIGNUP, "kept-subject")
        mockMvc.get("/api/v1/signup") { cookie(pending) }.andExpect { jsonPath("$.pending.reason") { value("signup") } }
        mockMvc.get("/api/v1/signup") { cookie(memberSessionCookie(insertMember("diag-member"), Role.MEMBER)) }
        assertTrue(warning !in output.out, output.out)

        val unknown = sessionCookie("no-such-session-id")
        mockMvc.get("/api/v1/signup") { cookie(unknown) }.andExpect { jsonPath("$.pending") { value(null) } }
        val partial = pendingSessionCookie(PendingReason.SIGNUP, "lost-subject")
        dsl
            .deleteFrom(SPRING_SESSION_ATTRIBUTES)
            .where(SPRING_SESSION_ATTRIBUTES.ATTRIBUTE_NAME.eq(PendingIdentities.SUBJECT))
            .execute()
        mockMvc.get("/api/v1/signup") { cookie(partial) }.andExpect { jsonPath("$.pending") { value(null) } }
        // Found with nothing missing: the pending login expired.
        val expired =
            pendingSessionCookie(PendingReason.SIGNUP, "old-subject", expiresAt = clock.now().minusSeconds(1))
        mockMvc.get("/api/v1/signup") { cookie(expired) }.andExpect { jsonPath("$.pending") { value(null) } }

        val lines = output.out.lines().filter { warning in it }
        assertEquals(3, lines.size, output.out)
        assertTrue(
            lines[0].endsWith(
                "sessionFound=false, missing=[mollu.pending.provider, mollu.pending.subject, " +
                    "mollu.pending.reason, mollu.pending.expiresAt]",
            ),
            lines[0],
        )
        assertTrue(lines[1].endsWith("sessionFound=true, missing=[mollu.pending.subject]"), lines[1])
        assertTrue(lines[2].endsWith("sessionFound=true, missing=[]"), lines[2])
        val secrets = listOf(unknown, partial, expired).flatMap { listOf(it.value, sessionId(it)) }
        for (secret in secrets + listOf("lost-subject", "old-subject")) {
            assertTrue(lines.none { secret in it }, "$secret in $lines")
        }
    }

    @Test
    fun `an expired pending login is gone from the session`() {
        val expired =
            pendingSessionCookie(PendingReason.SIGNUP, "late-subject", expiresAt = clock.now().minusSeconds(1))

        mockMvc.get("/api/v1/signup") { cookie(expired) }.andExpect {
            content {
                json(
                    """{"signupOpen":false,"termsVersion":1,"pending":null,"providers":[]}""",
                    JsonCompareMode.STRICT,
                )
            }
        }
        // Read once after it expired, and the subject is deleted, not just hidden.
        assertEquals(
            emptyList(),
            dsl
                .select(SPRING_SESSION_ATTRIBUTES.ATTRIBUTE_NAME)
                .from(SPRING_SESSION_ATTRIBUTES)
                .where(SPRING_SESSION_ATTRIBUTES.ATTRIBUTE_NAME.startsWith("mollu.pending."))
                .fetch(SPRING_SESSION_ATTRIBUTES.ATTRIBUTE_NAME),
        )
        mockMvc
            .post("/api/v1/signup") {
                cookie(expired)
                with(mockMvc.withCsrf())
                contentType = MediaType.APPLICATION_JSON
                content = signUpBody()
            }.andExpect { problem(401, AccountError.NO_PENDING_IDENTITY.code) }
    }

    @Test
    fun `sign-up without a pending login is 401`() {
        mockMvc
            .post("/api/v1/signup") {
                with(mockMvc.withCsrf())
                contentType = MediaType.APPLICATION_JSON
                content = signUpBody()
            }.andExpect { problem(401, AccountError.NO_PENDING_IDENTITY.code) }
        assertEquals(0, dsl.fetchCount(USERS))
        assertEquals(0, sessionRows())
    }

    @Test
    fun `sign-up logs the new member in with a new session id and drops the CSRF token`() {
        setSignupOpen(true)
        val pending = pendingSessionCookie(PendingReason.SIGNUP, "new-subject")

        val response =
            mockMvc
                .post("/api/v1/signup") {
                    cookie(pending)
                    with(mockMvc.withCsrf())
                    contentType = MediaType.APPLICATION_JSON
                    content = signUpBody(displayName = " 새 선생 ")
                }.andExpect {
                    status { isOk() }
                    jsonPath("$.displayName") { value("새 선생") }
                    jsonPath("$.role") { value("member") }
                    jsonPath("$.identities[0].provider") { value("google") }
                    // A new token for the new login: the screen's next GET gets one.
                    cookie { maxAge(CSRF_COOKIE, 0) }
                }.andReturn()
                .response

        val memberId =
            dsl
                .select(USERS.ID)
                .from(USERS)
                .fetchSingle()
                .value1()!!
        val session = assertNotNull(response.getCookie(SESSION_COOKIE), "no new SESSION cookie")
        assertNotEquals(sessionId(pending), sessionId(session))
        // The same row, under the new id: the member's number as principal, the member's limit.
        val row = dsl.selectFrom(SPRING_SESSION).fetchSingle()
        assertEquals(sessionId(session), row.sessionId)
        assertEquals(memberId.toString(), row.principalName)
        assertEquals(Duration.ofDays(14).toSeconds().toInt(), row.maxInactiveInterval)
        val attributes =
            dsl
                .select(SPRING_SESSION_ATTRIBUTES.ATTRIBUTE_NAME)
                .from(SPRING_SESSION_ATTRIBUTES)
                .fetch(SPRING_SESSION_ATTRIBUTES.ATTRIBUTE_NAME)
                .toSet()
        assertEquals(setOf("SPRING_SECURITY_CONTEXT", "mollu.auth.loginAt"), attributes)

        // The old id is gone; the new one is a member.
        mockMvc.get("/api/v1/me") { cookie(pending) }.andExpect { problem(401, SecurityProblems.UNAUTHENTICATED) }
        mockMvc.get("/api/v1/me") { cookie(session) }.andExpect {
            status { isOk() }
            jsonPath("$.displayName") { value("새 선생") }
        }
    }

    @Test
    fun `the admin signs up while sign-up is closed and gets the admin API`() {
        val pending = pendingSessionCookie(PendingReason.SIGNUP, TEST_ADMIN_SUBJECT)

        val session =
            mockMvc
                .post("/api/v1/signup") {
                    cookie(pending)
                    with(mockMvc.withCsrf())
                    contentType = MediaType.APPLICATION_JSON
                    content = signUpBody()
                }.andExpect {
                    status { isOk() }
                    jsonPath("$.role") { value("admin") }
                }.andReturn()
                .response
                .getCookie(SESSION_COOKIE)!!
        mockMvc.get("/api/v1/admin/settings") { cookie(session) }.andExpect { status { isOk() } }
    }

    @Test
    fun `closed sign-up turns away anyone else and drops the pending login`() {
        val pending = pendingSessionCookie(PendingReason.SIGNUP, "late-comer")

        mockMvc
            .post("/api/v1/signup") {
                cookie(pending)
                with(mockMvc.withCsrf())
                contentType = MediaType.APPLICATION_JSON
                content = signUpBody()
            }.andExpect { problem(403, AccountError.SIGNUP_CLOSED.code) }

        assertEquals(0, dsl.fetchCount(USERS))
        mockMvc.get("/api/v1/signup") { cookie(pending) }.andExpect {
            content {
                json(
                    """{"signupOpen":false,"termsVersion":1,"pending":null,"providers":[]}""",
                    JsonCompareMode.STRICT,
                )
            }
        }
        assertEquals(
            0,
            dsl.fetchCount(
                SPRING_SESSION_ATTRIBUTES,
                SPRING_SESSION_ATTRIBUTES.ATTRIBUTE_NAME.startsWith("mollu.pending."),
            ),
        )
    }

    @Test
    fun `sign-up checks the terms version, the age confirmation and the display name`() {
        setSignupOpen(true)
        val pending = pendingSessionCookie(PendingReason.SIGNUP, "careful-subject")
        val cases =
            listOf(
                signUpBody(termsVersion = 2) to AccountError.TERMS_VERSION_CHANGED,
                signUpBody(ageConfirmed = false) to AccountError.AGE_NOT_CONFIRMED,
                signUpBody(ageConfirmed = null) to AccountError.AGE_NOT_CONFIRMED,
                signUpBody(displayName = null) to AccountError.INVALID_DISPLAY_NAME,
                signUpBody(displayName = "운영자") to AccountError.INVALID_DISPLAY_NAME,
            )
        for ((request, error) in cases) {
            mockMvc
                .post("/api/v1/signup") {
                    cookie(pending)
                    with(mockMvc.withCsrf())
                    contentType = MediaType.APPLICATION_JSON
                    content = request
                }.andExpect { problem(error.status.value(), error.code) }
        }
        // The pending login is still there for the next try.
        mockMvc.get("/api/v1/signup") { cookie(pending) }.andExpect { jsonPath("$.pending.reason") { value("signup") } }
        assertEquals(0, dsl.fetchCount(USERS))
    }

    @Test
    fun `agreeing to new terms changes the terms only and logs the member in`() {
        val id = insertMember("old-terms-subject", displayName = "오래된 회원")
        clock.termsVersionOverride = 2
        val pending = pendingSessionCookie(PendingReason.RECONSENT, "old-terms-subject")

        val session =
            mockMvc
                .post("/api/v1/signup") {
                    cookie(pending)
                    with(mockMvc.withCsrf())
                    contentType = MediaType.APPLICATION_JSON
                    content = """{"termsVersion":2}"""
                }.andExpect {
                    status { isOk() }
                    jsonPath("$.displayName") { value("오래된 회원") }
                }.andReturn()
                .response
                .getCookie(SESSION_COOKIE)!!

        val row = dsl.selectFrom(USERS).fetchSingle()
        assertEquals(id, row.id)
        assertEquals(2, row.termsVersion)
        mockMvc.get("/api/v1/me") { cookie(session) }.andExpect { status { isOk() } }
    }

    @Test
    fun `a member session ends 14 days after the login, however busy it is`() {
        val id = insertMember("busy-subject")
        val loginAt = clock.freeze()
        val cookie = memberSessionCookie(id, Role.MEMBER, loginAt)

        clock.offset = Duration.ofDays(14).minusSeconds(1)
        mockMvc.get("/api/v1/me") { cookie(cookie) }.andExpect { status { isOk() } }

        clock.offset = Duration.ofDays(14).plusSeconds(1)
        // A public read still answers, as a visitor's; the session is deleted on the way.
        mockMvc.get("/api/v1/health") { cookie(cookie) }.andExpect {
            status { isOk() }
            cookie { maxAge(SESSION_COOKIE, 0) }
        }
        assertEquals(0, sessionRows())
        mockMvc.get("/api/v1/me") { cookie(cookie) }.andExpect { problem(401, SecurityProblems.UNAUTHENTICATED) }

        // A member API ends it the same way.
        val again = memberSessionCookie(id, Role.MEMBER, loginAt)
        mockMvc.get("/api/v1/me") { cookie(again) }.andExpect {
            problem(401, SecurityProblems.UNAUTHENTICATED)
            cookie { maxAge(SESSION_COOKIE, 0) }
        }
        assertEquals(0, sessionRows())
    }

    @Test
    fun `a session without a login time is not ended by the absolute limit`() {
        // A pending login's session has no mollu.auth.loginAt: its own 30 minutes apply.
        val pending =
            pendingSessionCookie(
                PendingReason.SIGNUP,
                "waiting-subject",
                expiresAt = clock.now().plus(Duration.ofDays(365)),
            )
        clock.offset = Duration.ofDays(30)
        mockMvc.get("/api/v1/signup") { cookie(pending) }.andExpect { jsonPath("$.pending.reason") { value("signup") } }
        assertEquals(1, sessionRows())
    }
}

/** The 조력자 찾기 numbers as V102 makes them. */
private const val ASSIST_DEFAULTS = "\"assistLendMax\":10,\"assistSeekMax\":5,\"assistReportThreshold\":5"
