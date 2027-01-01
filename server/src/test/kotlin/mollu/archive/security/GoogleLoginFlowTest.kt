package mollu.archive.security

import mollu.archive.account.PendingIdentities
import mollu.archive.account.TEST_ADMIN_SUBJECT
import mollu.archive.jooq.tables.references.SPRING_SESSION_ATTRIBUTES
import mollu.archive.jooq.tables.references.USERS
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.system.CapturedOutput
import org.springframework.context.ApplicationContext
import org.springframework.security.oauth2.client.OAuth2AuthorizedClient
import org.springframework.security.oauth2.client.OAuth2AuthorizedClientService
import org.springframework.security.oauth2.client.web.OAuth2LoginAuthenticationFilter
import org.springframework.security.web.FilterChainProxy
import org.springframework.security.web.context.HttpSessionSecurityContextRepository.SPRING_SECURITY_CONTEXT_KEY
import org.springframework.test.util.ReflectionTestUtils
import java.net.URI
import java.security.MessageDigest
import java.time.Duration
import java.util.Base64
import kotlin.test.assertEquals
import kotlin.test.assertNotEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertSame
import kotlin.test.assertTrue

/**
 * The Google login from start to end, with the fake provider (plan step 5, section 9, test 8): A1,
 * A5, A6, A7 and the session's limits, through the real server and the real session tables.
 */
class GoogleLoginFlowTest : GoogleLoginTest() {
    @Autowired
    lateinit var context: ApplicationContext

    private fun memberCount(): Int = dsl.fetchCount(USERS)

    private fun onlyMemberId(): Long =
        dsl
            .select(USERS.ID)
            .from(USERS)
            .fetchSingle()
            .value1()!!

    /** `users.role` as stored, by member number. */
    private fun storedRoles(): Map<Long, String> =
        dsl
            .select(USERS.ID, USERS.ROLE)
            .from(USERS)
            .fetch()
            .associate { it.value1()!! to it.value2()!! }

    @Test
    fun `a first login waits for sign-up, not logged in, and sign-up makes the member`() {
        setSignupOpen(true)
        val browser = browser()
        browser.get("/api/v1/me").let { assertEquals(401, it.status, it.toString()) }

        // The start makes the session that keeps the authorization request, for 10 minutes.
        val start = browser.startGoogleLogin()
        val startSession = browser.sessionId()
        assertEquals(600, sessionOf(browser)!!.first)

        val login =
            browser.finishGoogleLogin(
                start,
                FakeOidcProvider.Answer("${FAKE_SUBJECT_PREFIX}first", start["nonce"]),
            )
        assertEquals(302, login.status, login.toString())
        assertEquals("/?login=signup", login.redirect)
        // A login changes the session id. The waiting login lasts 30 minutes and is no login.
        assertNotEquals(startSession, browser.sessionId())
        assertEquals(1800 to null, sessionOf(browser))
        assertEquals(0, storedLogins())
        assertEquals(0, memberCount())
        assertNoLeaksInTables()

        val pending = pendingOf(browser)!!
        assertEquals("google", pending.get("provider").asString())
        assertEquals("signup", pending.get("reason").asString())
        assertEquals(setOf("provider", "reason"), pending.propertyNames().toSet())
        browser.get("/api/v1/me").let { assertEquals(401, it.status, it.toString()) }

        // Writes need the token.
        val noToken =
            browser.send(
                "POST",
                "/api/v1/signup",
                """{"termsVersion":1,"ageConfirmed":true,"displayName":"새 회원"}""",
                csrf = false,
            )
        assertEquals(403, noToken.status)
        assertEquals("csrf", noToken.json.get("code").asString())
        assertEquals(0, memberCount())

        val pendingSession = browser.sessionId()
        val signUp = signUp(browser, displayName = "새 회원")
        assertEquals(200, signUp.status, signUp.toString())
        assertEquals("member", signUp.json.get("role").asString())
        // A new session id for the member, 14 days, and the member's number as the principal.
        assertNotEquals(pendingSession, browser.sessionId())
        assertEquals(1_209_600 to onlyMemberId().toString(), sessionOf(browser))
        // The sign-up drops the CSRF token; the next GET gets a new one.
        assertTrue(signUp.expiresCookie(CSRF_COOKIE), signUp.setCookie(CSRF_COOKIE))

        val me = browser.get("/api/v1/me")
        assertEquals(200, me.status, me.toString())
        assertEquals("새 회원", me.json.get("displayName").asString())
        assertEquals(
            "google",
            me.json
                .get("identities")
                .get(0)
                .get("provider")
                .asString(),
        )
        assertNoLeaksInTables()
    }

    @Test
    fun `a member logs in straight away, and logging out deletes the session`(output: CapturedOutput) {
        val memberId = insertMember("${FAKE_SUBJECT_PREFIX}returning")
        val browser = browser()
        val start = browser.startGoogleLogin()
        val tokenBefore = assertNotNull(browser.cookie(CSRF_COOKIE))
        val login =
            browser.finishGoogleLogin(start, FakeOidcProvider.Answer("${FAKE_SUBJECT_PREFIX}returning", start["nonce"]))
        assertEquals("/", login.redirect)
        // The framework gives a login a new CSRF token: with spa() it drops the old one and
        // writes the new one in the same answer.
        assertNotEquals(tokenBefore, assertNotNull(browser.cookie(CSRF_COOKIE)))
        assertEquals(1_209_600 to memberId.toString(), sessionOf(browser))
        // One line with the kind of login, nothing else.
        assertTrue(logOfThisTest(output).lines().any { it.endsWith("Login with google: member") })
        assertNull(pendingOf(browser))
        assertEquals(200, browser.get("/api/v1/me").status)
        assertNoLeaksInTables()

        // Logging out is a POST with the token.
        assertEquals(403, browser.send("POST", "/logout", csrf = false).status)
        assertEquals(204, browser.send("POST", "/logout").status)
        assertEquals(0, sessionRows())
        browser.get("/api/v1/me").let { assertEquals(401, it.status, it.toString()) }
        assertNoLeaksInTables()
    }

    @Test
    fun `a member session ends 14 days after the Google login, however busy it is`() {
        insertMember("${FAKE_SUBJECT_PREFIX}busy")
        val browser = browser()
        clock.freeze()
        browser.logInWithGoogle("${FAKE_SUBJECT_PREFIX}busy")

        clock.offset = Duration.ofDays(14).minusSeconds(1)
        assertEquals(200, browser.get("/api/v1/me").status)

        clock.offset = Duration.ofDays(14).plusSeconds(1)
        val me = browser.get("/api/v1/me")
        assertEquals(401, me.status, me.toString())
        assertEquals("unauthenticated", me.json.get("code").asString())
        assertTrue(me.expiresCookie("SESSION"), me.setCookie("SESSION"))
        assertEquals(0, sessionRows())
        // The visitor that remains still reads what anyone may.
        assertEquals(200, browser.get("/api/v1/health").status)
    }

    @Test
    fun `closed sign-up keeps nothing of someone new, not even the session that started the login`(
        output: CapturedOutput,
    ) {
        val browser = browser()
        val login = browser.logInWithGoogle("${FAKE_SUBJECT_PREFIX}stranger")
        assertEquals("/?login=signup", login.redirect)
        assertTrue(logOfThisTest(output).lines().any { it.endsWith("Login with google: closed") })
        assertEquals(0, sessionRows())
        assertTrue(login.expiresCookie("SESSION"), login.setCookie("SESSION"))
        assertEquals(
            false,
            browser
                .get("/api/v1/signup")
                .json
                .get("signupOpen")
                .asBoolean(),
        )
        assertNull(pendingOf(browser))
        assertEquals(0, sessionRows())
        assertEquals(0, memberCount())
    }

    @Test
    fun `closed sign-up also deletes a session that waited for an earlier sign-up`() {
        setSignupOpen(true)
        val browser = browser()
        assertEquals("/?login=signup", browser.logInWithGoogle("${FAKE_SUBJECT_PREFIX}first-try").redirect)
        assertEquals(1, sessionRows())

        setSignupOpen(false)
        assertEquals("/?login=signup", browser.logInWithGoogle("${FAKE_SUBJECT_PREFIX}second-try").redirect)
        assertEquals(0, sessionRows())
        assertNull(pendingOf(browser))
    }

    @Test
    fun `closed sign-up also deletes a member session that logs in as someone new`() {
        insertMember("${FAKE_SUBJECT_PREFIX}member")
        val browser = browser()
        assertEquals("/", browser.logInWithGoogle("${FAKE_SUBJECT_PREFIX}member").redirect)
        assertEquals(1, sessionRows())

        assertEquals("/?login=signup", browser.logInWithGoogle("${FAKE_SUBJECT_PREFIX}not-a-member").redirect)
        assertEquals(0, sessionRows())
        assertEquals(401, browser.get("/api/v1/me").status)
    }

    @Test
    fun `the admin signs up while sign-up is closed and gets the admin API`() {
        val browser = browser()
        assertEquals("/?login=signup", browser.logInWithGoogle(TEST_ADMIN_SUBJECT).redirect)
        val signUp = signUp(browser, displayName = "관리하는 사람")
        assertEquals(200, signUp.status, signUp.toString())
        assertEquals("admin", signUp.json.get("role").asString())
        val settings = browser.get("/api/v1/admin/settings")
        assertEquals(200, settings.status, settings.toString())
        assertEquals(false, settings.json.get("signupOpen").asBoolean())
    }

    @Test
    fun `with sign-up open anyone else signs up as a member, without the admin API`() {
        setSignupOpen(true)
        val browser = browser()
        browser.logInWithGoogle("${FAKE_SUBJECT_PREFIX}open")
        assertEquals("member", signUp(browser).json.get("role").asString())
        val settings = browser.get("/api/v1/admin/settings")
        assertEquals(403, settings.status)
        assertEquals("forbidden", settings.json.get("code").asString())
    }

    @Test
    fun `closed sign-up still logs a member in`() {
        // Spec 3.1: closing sign-up keeps new people out, not members.
        setSignupOpen(true)
        val first = browser()
        first.logInWithGoogle("${FAKE_SUBJECT_PREFIX}regular")
        assertEquals(200, signUp(first).status)
        assertEquals(204, first.send("POST", "/logout").status)
        setSignupOpen(false)

        val browser = browser()
        assertEquals("/", browser.logInWithGoogle("${FAKE_SUBJECT_PREFIX}regular").redirect)
        val me = browser.get("/api/v1/me")
        assertEquals(200, me.status, me.toString())
        assertEquals("member", me.json.get("role").asString())
        assertNull(pendingOf(browser))
        assertEquals(1_209_600 to onlyMemberId().toString(), sessionOf(browser))
    }

    @Test
    fun `a member login drops a sign-up that waited in the same session`() {
        setSignupOpen(true)
        insertMember("${FAKE_SUBJECT_PREFIX}member")
        val browser = browser()
        assertEquals("/?login=signup", browser.logInWithGoogle("${FAKE_SUBJECT_PREFIX}waiting").redirect)
        assertNotNull(pendingOf(browser))

        // The same browser, now as a member: the other login's subject goes.
        assertEquals("/", browser.logInWithGoogle("${FAKE_SUBJECT_PREFIX}member").redirect)
        assertEquals(MEMBER_LOGIN_ATTRIBUTES, sessionAttributesOf(browser))
        assertEquals(
            0,
            dsl.fetchCount(
                SPRING_SESSION_ATTRIBUTES,
                SPRING_SESSION_ATTRIBUTES.ATTRIBUTE_NAME.startsWith("mollu.pending."),
            ),
        )
        assertNull(pendingOf(browser))
        val signUp = signUp(browser)
        assertEquals(401, signUp.status, signUp.toString())
        assertEquals("noPendingIdentity", signUp.json.get("code").asString())
        assertEquals(1, memberCount())
    }

    @Test
    fun `a member who must agree again keeps nothing of the member login while waiting`() {
        insertMember("${FAKE_SUBJECT_PREFIX}agrees-later", termsVersion = 1)
        val browser = browser()
        assertEquals("/", browser.logInWithGoogle("${FAKE_SUBJECT_PREFIX}agrees-later").redirect)
        assertEquals(MEMBER_LOGIN_ATTRIBUTES, sessionAttributesOf(browser))

        // New terms, and the member logs in again from the same session.
        clock.termsVersionOverride = 2
        assertEquals("/?login=consent", browser.logInWithGoogle("${FAKE_SUBJECT_PREFIX}agrees-later").redirect)
        assertEquals(PENDING_ATTRIBUTES, sessionAttributesOf(browser))
        assertEquals(1800 to null, sessionOf(browser))
        assertEquals(401, browser.get("/api/v1/me").status)
    }

    @Test
    fun `a Google login sets the role from the admin settings, whatever the table said`() {
        // Spec 3.1: the admin is the member with the settings' identity, at every login.
        val adminId = insertMember(TEST_ADMIN_SUBJECT, role = "member")
        val formerAdminId = insertMember("${FAKE_SUBJECT_PREFIX}former-admin", role = "admin")

        val admin = browser()
        assertEquals("/", admin.logInWithGoogle(TEST_ADMIN_SUBJECT).redirect)
        admin.get("/api/v1/me").let {
            assertEquals(200, it.status, it.toString())
            assertEquals("admin", it.json.get("role").asString())
        }
        assertEquals(200, admin.get("/api/v1/admin/settings").status)

        val formerAdmin = browser()
        assertEquals("/", formerAdmin.logInWithGoogle("${FAKE_SUBJECT_PREFIX}former-admin").redirect)
        formerAdmin.get("/api/v1/me").let {
            assertEquals(200, it.status, it.toString())
            assertEquals("member", it.json.get("role").asString())
        }
        assertEquals(403, formerAdmin.get("/api/v1/admin/settings").status)

        assertEquals(mapOf(adminId to "admin", formerAdminId to "member"), storedRoles())
    }

    @Test
    fun `a member on older terms agrees again before being logged in`() {
        val memberId = insertMember("${FAKE_SUBJECT_PREFIX}older-terms", termsVersion = 1)
        clock.termsVersionOverride = 2
        val browser = browser()
        assertEquals("/?login=consent", browser.logInWithGoogle("${FAKE_SUBJECT_PREFIX}older-terms").redirect)
        assertEquals(1800 to null, sessionOf(browser))
        val state = browser.get("/api/v1/signup").json
        assertEquals("reconsent", state.get("pending").get("reason").asString())
        assertEquals(2, state.get("termsVersion").asInt())
        assertEquals(401, browser.get("/api/v1/me").status)

        val agree = browser.send("POST", "/api/v1/signup", """{"termsVersion":2}""")
        assertEquals(200, agree.status, agree.toString())
        assertEquals(
            2,
            dsl
                .select(USERS.TERMS_VERSION)
                .from(USERS)
                .fetchSingle()
                .value1(),
        )
        assertEquals(1_209_600 to memberId.toString(), sessionOf(browser))
        assertEquals(200, browser.get("/api/v1/me").status)
    }

    @Test
    fun `the login asks for openid only, with PKCE, and never calls UserInfo`() {
        val browser = browser()
        val start = browser.startGoogleLogin()
        assertEquals("openid", start["scope"])
        assertEquals("code", start["response_type"])
        assertEquals(FAKE_CLIENT_ID, start["client_id"])
        assertEquals("S256", start["code_challenge_method"])
        assertEquals("http://localhost:$port/login/oauth2/code/google", start["redirect_uri"])
        assertNotNull(start["nonce"])

        setSignupOpen(true)
        browser.finishGoogleLogin(start, FakeOidcProvider.Answer("${FAKE_SUBJECT_PREFIX}pkce", start["nonce"]))
        assertEquals(1, FakeOidcProvider.tokenRequests.get())
        val verifier = FakeOidcProvider.lastCodeVerifier!!
        val challenge =
            Base64.getUrlEncoder().withoutPadding().encodeToString(
                MessageDigest.getInstance("SHA-256").digest(verifier.toByteArray(Charsets.US_ASCII)),
            )
        assertEquals(start["code_challenge"], challenge)
        // The registration here has the fake UserInfo address; the user service still never calls it.
        assertEquals(0, FakeOidcProvider.userInfoRequests.get())
    }

    @Test
    fun `the access token is kept nowhere`() {
        insertMember("${FAKE_SUBJECT_PREFIX}token")
        browser().logInWithGoogle("${FAKE_SUBJECT_PREFIX}token")

        val filters =
            context
                .getBean(FilterChainProxy::class.java)
                .filterChains
                .flatMap { it.filters }
                .filterIsInstance<OAuth2LoginAuthenticationFilter>()
        assertSame(NoAuthorizedClients, ReflectionTestUtils.getField(filters.single(), "authorizedClientRepository"))
        context.getBeanProvider(OAuth2AuthorizedClientService::class.java).ifAvailable { service ->
            assertNull(service.loadAuthorizedClient<OAuth2AuthorizedClient>("google", "${FAKE_SUBJECT_PREFIX}token"))
        }
    }

    @Test
    fun `with Google sign-in on, the screen's addresses are still the screen and a visit makes no session`() {
        val browser = browser()
        // Not in the screen's table, so 404 with the same page (ScreenPages); /me is a screen.
        val statuses = listOf("/login", "/login?error", "/logout", "/signup").map { it to 404 } + ("/me" to 200)
        for ((path, expected) in statuses) {
            val page = browser.get(path)
            assertEquals(expected, page.status, "$path: $page")
            assertTrue(page.body.contains("test index"), "$path: ${page.body}")
        }
        assertEquals(200, browser.get("/api/v1/health").status)
        assertEquals(200, browser.get("/api/v1/students").status)
        assertEquals(401, browser.get("/api/v1/me").status)
        assertEquals(200, browser.get("/api/v1/signup").status)
        assertNull(browser.sessionId())
        assertEquals(0, sessionRows())
        // The start of a login is not a page of the screen.
        assertEquals(
            "/authorize",
            URI(
                browser
                    .get("/oauth2/authorization/google")
                    .headers
                    .firstValue("Location")
                    .get(),
            ).path,
        )
    }

    /**
     * A request of the same browser that loaded the start's session before the callback and ends
     * after it (the first sign-up after a cold start, when every request is slow). Its save must not
     * bring the start's id back over the waiting login's: the browser's new cookie would find nothing.
     */
    @Test
    fun `a late save of the start session after the callback keeps the waiting login`() {
        setSignupOpen(true)
        val browser = browser()
        val start = browser.startGoogleLogin()
        val startId = browser.sessionId()!!
        val late = loadedByAnotherRequest(startId)

        val answer = FakeOidcProvider.Answer("${FAKE_SUBJECT_PREFIX}late", start["nonce"])
        val login = browser.finishGoogleLogin(start, answer)
        assertEquals("/?login=signup", login.redirect)
        val pendingId = browser.sessionId()!!
        assertNotEquals(startId, pendingId)
        saveLate(late)

        // The table holds the waiting login's id only; the start's id is dead.
        assertEquals(setOf<String?>(pendingId), sessionIds(), "session ids after the late save (start $startId)")
        assertEquals(PENDING_ATTRIBUTES, sessionAttributesOf(browser))
        assertEquals(1800 to null, sessionOf(browser))
        assertEquals("signup", pendingOf(browser)!!.get("reason").asString())
    }

    /** The same for sign-up: a request that loaded the waiting session ends after sign-up. */
    @Test
    fun `a late save of the waiting session after sign-up keeps the member logged in`() {
        setSignupOpen(true)
        val browser = browser()
        assertEquals("/?login=signup", browser.logInWithGoogle("${FAKE_SUBJECT_PREFIX}late-member").redirect)
        val pendingId = browser.sessionId()!!
        // The sign-up's own token request first, so that only the sign-up loads the session after the copy.
        browser.get("/api/v1/signup")
        val late = loadedByAnotherRequest(pendingId)

        assertEquals(200, signUp(browser).status)
        val memberId = onlyMemberId().toString()
        val memberSessionId = browser.sessionId()!!
        assertNotEquals(pendingId, memberSessionId)
        saveLate(late)

        assertEquals(setOf<String?>(memberSessionId), sessionIds(), "ids after the late save (waiting $pendingId)")
        assertEquals(1_209_600 to memberId, sessionOf(browser))
        assertEquals(MEMBER_LOGIN_ATTRIBUTES, sessionAttributesOf(browser))
        browser.get("/api/v1/me").let { assertEquals(200, it.status, it.toString()) }
    }

    companion object {
        /** What a member's session holds, and nothing else ([MemberLogin]). */
        val MEMBER_LOGIN_ATTRIBUTES = setOf(SPRING_SECURITY_CONTEXT_KEY, MemberLogin.LOGIN_AT)

        /** What a session that waits for sign-up or for agreeing again holds, and nothing else. */
        val PENDING_ATTRIBUTES =
            setOf(
                PendingIdentities.PROVIDER,
                PendingIdentities.SUBJECT,
                PendingIdentities.REASON,
                PendingIdentities.EXPIRES_AT,
            )
    }
}
