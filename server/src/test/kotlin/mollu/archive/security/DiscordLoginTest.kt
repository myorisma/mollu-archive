package mollu.archive.security

import mollu.archive.jooq.tables.references.USER_IDENTITIES
import mollu.archive.security.GoogleLoginFlowTest.Companion.MEMBER_LOGIN_ATTRIBUTES
import mollu.archive.security.GoogleLoginFlowTest.Companion.PENDING_ATTRIBUTES
import org.junit.jupiter.api.Test
import org.springframework.boot.test.system.CapturedOutput
import org.springframework.test.context.DynamicPropertyRegistry
import org.springframework.test.context.DynamicPropertySource
import org.springframework.test.context.TestPropertySource
import java.net.URI
import java.net.URLEncoder
import java.nio.charset.StandardCharsets
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

/**
 * Discord sign-in with a fake Discord (spec 3, 11.3): plain OAuth2 with scope `identify`, the id
 * from `/users/@me`, and nothing else of that answer kept anywhere. Discord's client is set here,
 * so this class has a context of its own.
 */
@TestPropertySource(
    properties = [
        "mollu.auth.discord.client-id=fake-discord-client",
        "mollu.auth.discord.client-secret=fake-discord-secret",
    ],
)
class DiscordLoginTest : GoogleLoginTest() {
    private fun TestBrowser.startDiscord(back: String? = null): Map<String, String> {
        val start =
            get(
                "/oauth2/authorization/discord" +
                    (back?.let { "?return=" + URLEncoder.encode(it, StandardCharsets.UTF_8) } ?: ""),
            )
        assertEquals(302, start.status, start.toString())
        assertEquals("/discord/authorize", URI(start.headers.firstValue("Location").get()).path)
        return start.redirectQuery
    }

    private fun TestBrowser.finishDiscord(
        start: Map<String, String>,
        id: String?,
    ): Reply {
        FakeOidcProvider.discordId = id
        val callback = URI(start.getValue("redirect_uri")).path
        return get(
            "$callback?code=fake-code&state=${URLEncoder.encode(start.getValue("state"), StandardCharsets.UTF_8)}",
        )
    }

    @Test
    fun `the start asks Discord for identify alone, with state and PKCE`() {
        val start = browser().startDiscord()
        assertEquals("identify", start["scope"])
        assertEquals("fake-discord-client", start["client_id"])
        assertEquals("/login/oauth2/code/discord", URI(start.getValue("redirect_uri")).path)
        assertTrue(start.getValue("state").isNotBlank())
        assertEquals("S256", start["code_challenge_method"])
        assertNull(start["nonce"])
    }

    @Test
    fun `a first Discord login waits for sign-up and keeps only the id`(output: CapturedOutput) {
        setSignupOpen(true)
        val browser = browser()
        val id = "${FAKE_SUBJECT_PREFIX}80351110224678912"
        val login = browser.finishDiscord(browser.startDiscord("/tactics/abc"), id)
        assertEquals(302, login.status, login.toString())
        assertEquals("/tactics/abc?login=signup", login.redirect)
        assertEquals(1, FakeOidcProvider.discordUserRequests.get())
        assertEquals(PENDING_ATTRIBUTES, sessionAttributesOf(browser))
        val pending = pendingOf(browser)!!
        assertEquals("discord", pending.get("provider").asString())
        assertEquals("signup", pending.get("reason").asString())

        assertEquals(200, signUp(browser, displayName = "디코회원").status)
        assertEquals(MEMBER_LOGIN_ATTRIBUTES, sessionAttributesOf(browser))
        assertEquals(
            "discord" to id,
            dsl
                .select(USER_IDENTITIES.PROVIDER, USER_IDENTITIES.SUBJECT)
                .from(USER_IDENTITIES)
                .fetchSingle()
                .let { it.value1() to it.value2() },
        )
        // The name and the e-mail are checked in every table after each test (the base class).
        assertEquals(-1, logOfThisTest(output).indexOf("leak-avatar-hash"))

        // The same Discord account again: the member, straight back.
        val again = browser()
        assertEquals("/", again.finishDiscord(again.startDiscord(), id).redirect)
        assertEquals(MEMBER_LOGIN_ATTRIBUTES, sessionAttributesOf(again))
    }

    @Test
    fun `Discord and Google are separate identities`() {
        val google = insertMember("${FAKE_SUBJECT_PREFIX}same")
        val browser = browser()
        // The same text as a Google subject is another person on Discord.
        assertEquals(
            "/?login=signup",
            browser.finishDiscord(browser.startDiscord(), "${FAKE_SUBJECT_PREFIX}same").redirect,
        )
        assertEquals(401, browser.get("/api/v1/me").status)
        assertTrue(google > 0)
    }

    @Test
    fun `a failed or cancelled Discord login goes back with its flag`() {
        val browser = browser()
        assertEquals("/raids/1?login=error", browser.finishDiscord(browser.startDiscord("/raids/1"), null).redirect)
        val start = browser.startDiscord("/raids/1")
        val callback = URI(start.getValue("redirect_uri")).path
        val cancelled =
            browser.get(
                "$callback?error=access_denied&state=${URLEncoder.encode(
                    start.getValue("state"),
                    StandardCharsets.UTF_8,
                )}",
            )
        assertEquals("/raids/1?login=cancelled", cancelled.redirect)
        assertEquals(0, storedLogins())
    }

    @Test
    fun `the sign-up state names both providers`() {
        val providers = browser().get("/api/v1/signup").json.get("providers")
        assertEquals(listOf("google", "discord"), (0 until providers.size()).map { providers.get(it).asString() })
    }

    companion object {
        @JvmStatic
        @DynamicPropertySource
        fun fakeDiscord(registry: DynamicPropertyRegistry) {
            registry.add("mollu.auth.discord.authorization-uri") { FakeOidcProvider.baseUrl + "/discord/authorize" }
            registry.add("mollu.auth.discord.token-uri") { FakeOidcProvider.baseUrl + "/discord/token" }
            registry.add("mollu.auth.discord.user-info-uri") { FakeOidcProvider.baseUrl + "/discord/users/@me" }
        }
    }
}
