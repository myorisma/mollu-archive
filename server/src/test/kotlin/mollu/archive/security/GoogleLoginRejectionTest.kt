package mollu.archive.security

import mollu.archive.jooq.tables.references.USERS
import org.junit.jupiter.api.Test
import org.springframework.boot.test.system.CapturedOutput
import java.time.Duration
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

/**
 * Logins that must fail (plan step 5, section 9, test 9; A7): whatever is wrong with the
 * provider's answer, the browser goes back with `?login=error` (`?login=cancelled` when the person
 * said no on the provider's page), nobody signs up or logs in, and the log
 * has the OAuth2 error code only. Sign-up is open in all of them, so a login that got through
 * would leave a waiting sign-up.
 */
class GoogleLoginRejectionTest : GoogleLoginTest() {
    /** The login fails as a whole: no member, no waiting sign-up, no login, the code in the log. */
    private fun assertRefused(
        browser: TestBrowser,
        reply: Reply,
        code: String,
        output: CapturedOutput,
    ) {
        assertEquals(302, reply.status, reply.toString())
        val flag = if (code == ProviderLoginFailureHandler.ACCESS_DENIED) "cancelled" else "error"
        assertEquals("/?login=$flag", reply.redirect)
        assertEquals(0, dsl.fetchCount(USERS))
        assertNull(pendingOf(browser))
        assertEquals(0, storedLogins())
        val me = browser.get("/api/v1/me")
        assertEquals(401, me.status, me.toString())
        // A WARN line that ends with the code: no description, which may quote claims.
        val lines = logOfThisTest(output).lines().filter { "Login failed: " in it }
        assertTrue(lines.any { " WARN " in it && it.endsWith("Login failed: $code") }, lines.toString())
        assertTrue(lines.all { Regex("Login failed: [a-z_]+$").containsMatchIn(it) }, lines.toString())
    }

    private fun refusedAnswer(
        code: String,
        output: CapturedOutput,
        change: (FakeOidcProvider.Answer) -> FakeOidcProvider.Answer,
    ) {
        setSignupOpen(true)
        val browser = browser()
        assertRefused(browser, browser.logInWithGoogle("${FAKE_SUBJECT_PREFIX}refused", change), code, output)
    }

    @Test
    fun `an ID token signed with another key`(output: CapturedOutput) =
        refusedAnswer("invalid_id_token", output) { it.copy(otherKey = true) }

    @Test
    fun `an ID token for another client`(output: CapturedOutput) =
        refusedAnswer("invalid_id_token", output) { it.copy(audience = "another-client-id") }

    @Test
    fun `an ID token from another issuer`(output: CapturedOutput) =
        refusedAnswer("invalid_id_token", output) { it.copy(issuer = "https://accounts.example.com") }

    @Test
    fun `an ID token that expired five minutes ago`(output: CapturedOutput) =
        refusedAnswer("invalid_id_token", output) {
            it.copy(issuedAt = Duration.ofMinutes(-15), expiresAt = Duration.ofMinutes(-5))
        }

    @Test
    fun `an ID token with another login's nonce`(output: CapturedOutput) =
        refusedAnswer("invalid_nonce", output) { it.copy(nonce = "another-nonce") }

    @Test
    fun `an ID token without a nonce`(output: CapturedOutput) =
        refusedAnswer("invalid_nonce", output) { it.copy(nonce = null) }

    @Test
    fun `an error from the token endpoint`(output: CapturedOutput) =
        refusedAnswer("invalid_grant", output) { it.copy(tokenError = true) }

    @Test
    fun `a callback with another state`(output: CapturedOutput) {
        setSignupOpen(true)
        val browser = browser()
        val start = browser.startGoogleLogin()
        val reply =
            browser.finishGoogleLogin(
                start,
                FakeOidcProvider.Answer("${FAKE_SUBJECT_PREFIX}refused", start["nonce"]),
                state = "another-state",
            )
        assertRefused(browser, reply, "authorization_request_not_found", output)
        assertEquals(0, FakeOidcProvider.tokenRequests.get())
    }

    @Test
    fun `a login turned down at the provider`(output: CapturedOutput) {
        // Someone cancels on Google's page: Google sends them back with error=access_denied.
        setSignupOpen(true)
        val browser = browser()
        val reply = browser.failGoogleLogin(browser.startGoogleLogin(), "access_denied")
        assertRefused(browser, reply, "access_denied", output)
        assertEquals(0, FakeOidcProvider.tokenRequests.get())
    }

    @Test
    fun `an error parameter cannot write lines of its own into the log`(output: CapturedOutput) {
        // The callback's error parameter is whatever the caller sent: here a code, a line break
        // and a made-up line of a successful login.
        setSignupOpen(true)
        val browser = browser()
        val forged =
            "forged\n2026-11-26T00:00:00.000Z  INFO 1 --- [mollu-archive] [nio-8080-exec-1] " +
                "m.a.s.ProviderLoginSuccessHandler        : Login with google: member"
        val reply = browser.failGoogleLogin(browser.startGoogleLogin(), forged)
        assertRefused(browser, reply, ProviderLoginFailureHandler.OTHER, output)
        val log = logOfThisTest(output)
        assertFalse("forged" in log, log)
        assertFalse("Login with google" in log, log)
        assertEquals(0, FakeOidcProvider.tokenRequests.get())
    }

    @Test
    fun `a subject longer than the table takes fails in the handler, before the database`(output: CapturedOutput) {
        setSignupOpen(true)
        val browser = browser()
        val reply = browser.logInWithGoogle(FAKE_SUBJECT_PREFIX + "x".repeat(256 - FAKE_SUBJECT_PREFIX.length))
        // The framework had saved its own login before the handler ran: none of it is in the session.
        assertRefused(browser, reply, ProviderLoginSuccessHandler.INVALID_SUBJECT, output)
        assertNoLeaksInTables()
    }

    @Test
    fun `a subject of 255 characters is still a subject`() {
        setSignupOpen(true)
        val browser = browser()
        val reply = browser.logInWithGoogle(FAKE_SUBJECT_PREFIX + "x".repeat(255 - FAKE_SUBJECT_PREFIX.length))
        assertEquals("/?login=signup", reply.redirect)
        assertEquals(200, signUp(browser).status)
    }

    @Test
    fun `a failing member lookup leaves no login behind either`() {
        setSignupOpen(true)
        providerLogins.failing = true
        val browser = browser()
        val reply = browser.logInWithGoogle("${FAKE_SUBJECT_PREFIX}lookup-fails")
        // Not a login failure: the error page of the server.
        assertEquals(500, reply.status, reply.toString())
        assertEquals(0, storedLogins())
        assertNoLeaksInTables()
        providerLogins.failing = false
        assertEquals(401, browser.get("/api/v1/me").status)
        assertNull(pendingOf(browser))
    }
}
