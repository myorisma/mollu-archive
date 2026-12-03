package mollu.archive.security

import mollu.archive.security.GoogleLoginFlowTest.Companion.MEMBER_LOGIN_ATTRIBUTES
import mollu.archive.security.GoogleLoginFlowTest.Companion.PENDING_ATTRIBUTES
import org.junit.jupiter.api.Test
import java.net.URLEncoder
import java.nio.charset.StandardCharsets
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

/**
 * The sign-in's way back to the screen (spec 8 "Return address check", spec 14 item 70): the
 * `return` of the start, the `login` flag, a provider that is off, and cancelling a waiting
 * sign-up. Google is on here and Discord is off (no client set).
 */
class SignInReturnTest : GoogleLoginTest() {
    private fun TestBrowser.start(
        provider: String,
        back: String?,
    ): Reply =
        get(
            "/oauth2/authorization/$provider" +
                (back?.let { "?return=" + URLEncoder.encode(it, StandardCharsets.UTF_8) } ?: ""),
        )

    private fun TestBrowser.logIn(
        subject: String,
        back: String?,
    ): Reply {
        val start = start("google", back)
        assertEquals(302, start.status, start.toString())
        val query = start.redirectQuery
        return finishGoogleLogin(query, FakeOidcProvider.Answer(subject, query["nonce"]))
    }

    @Test
    fun `a sign-in goes back to the screen's address with the step's flag`() {
        setSignupOpen(true)
        val browser = browser()
        val login = browser.logIn("${FAKE_SUBJECT_PREFIX}new", "/tactics/abc?sort=likes")
        assertEquals("/tactics/abc?sort=likes&login=signup", login.redirect)
        // The address is gone from the session with the sign-in.
        assertEquals(PENDING_ATTRIBUTES, sessionAttributesOf(browser))
    }

    @Test
    fun `a member goes back with no flag, and an old flag in the address is dropped`() {
        insertMember("${FAKE_SUBJECT_PREFIX}member")
        val browser = browser()
        assertEquals("/raids/3", browser.logIn("${FAKE_SUBJECT_PREFIX}member", "/raids/3?login=error").redirect)
        assertEquals(MEMBER_LOGIN_ATTRIBUTES, sessionAttributesOf(browser))
    }

    @Test
    fun `an address of another site, or none, goes home`() {
        for (back in listOf(null, "//evil.example/x", "/\\evil.example", "https://evil.example/", "tactics")) {
            insertMember("${FAKE_SUBJECT_PREFIX}m")
            val browser = browser()
            assertEquals("/", browser.logIn("${FAKE_SUBJECT_PREFIX}m", back).redirect, "for $back")
            clearAccounts()
        }
    }

    @Test
    fun `a sign-in that failed or was cancelled goes back with its flag`() {
        val browser = browser()
        val start = browser.start("google", "/tactics/abc").redirectQuery
        assertEquals("/tactics/abc?login=cancelled", browser.failGoogleLogin(start, "access_denied").redirect)

        val again = browser.start("google", "/tactics/abc").redirectQuery
        assertEquals("/tactics/abc?login=error", browser.failGoogleLogin(again, "server_error").redirect)
        assertEquals(0, storedLogins())
    }

    @Test
    fun `the start of a provider that is off goes back with the error flag and makes no session`() {
        for (provider in listOf("discord", "github")) {
            val browser = browser()
            val start = browser.start(provider, "/tactics/abc")
            assertEquals(302, start.status, start.toString())
            assertEquals("/tactics/abc?login=error", start.redirect)
            assertNull(browser.sessionId())
            assertEquals("/?login=error", browser.start(provider, "//evil.example").redirect)
        }
        assertEquals(0, sessionRows())
    }

    @Test
    fun `the sign-up state names the providers that are on`() {
        val providers = browser().get("/api/v1/signup").json.get("providers")
        assertEquals(listOf("google"), (0 until providers.size()).map { providers.get(it).asString() })
    }

    @Test
    fun `cancelling a waiting sign-up drops it, and needs the CSRF token`() {
        setSignupOpen(true)
        val browser = browser()
        assertEquals("/?login=signup", browser.logIn("${FAKE_SUBJECT_PREFIX}leaves", null).redirect)
        assertNotNull(pendingOf(browser))

        val refused = browser.send("DELETE", "/api/v1/signup", csrf = false)
        assertEquals(403, refused.status, refused.toString())
        assertNotNull(pendingOf(browser))

        val cancelled = browser.send("DELETE", "/api/v1/signup")
        assertEquals(204, cancelled.status, cancelled.toString())
        assertNull(pendingOf(browser))
        assertTrue(sessionAttributesOf(browser).none { it.startsWith("mollu.pending.") })
        assertEquals(0, storedLogins())

        // Nothing waits: still 204.
        assertEquals(204, browser.send("DELETE", "/api/v1/signup").status)
        assertEquals(204, browser().send("DELETE", "/api/v1/signup").status)
    }
}
