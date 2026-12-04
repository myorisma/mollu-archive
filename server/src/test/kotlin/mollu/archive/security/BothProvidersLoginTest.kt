package mollu.archive.security

import org.springframework.test.context.DynamicPropertyRegistry
import org.springframework.test.context.DynamicPropertySource
import org.springframework.test.context.TestPropertySource
import java.net.URI
import java.net.URLEncoder
import java.nio.charset.StandardCharsets
import kotlin.test.assertEquals

/**
 * Base of the login tests with Discord on as well as Google, each with its fake (spec 3, 11.3).
 * Its subclasses share one context of their own.
 */
@TestPropertySource(
    properties = [
        "mollu.auth.discord.client-id=fake-discord-client",
        "mollu.auth.discord.client-secret=fake-discord-secret",
    ],
)
abstract class BothProvidersLoginTest : GoogleLoginTest() {
    /** The start of a Discord login, from its start address [path]: the redirect's query. */
    fun TestBrowser.startDiscord(
        back: String? = null,
        path: String = "/oauth2/authorization/discord",
    ): Map<String, String> {
        val start =
            get(path + (back?.let { "?return=" + URLEncoder.encode(it, StandardCharsets.UTF_8) } ?: ""))
        assertEquals(302, start.status, start.toString())
        assertEquals("/discord/authorize", URI(start.headers.firstValue("Location").get()).path)
        return start.redirectQuery
    }

    /** Discord's way back with [id] as the user's id (null: Discord answers no id). */
    fun TestBrowser.finishDiscord(
        start: Map<String, String>,
        id: String?,
    ): Reply {
        FakeOidcProvider.discordId = id
        val callback = URI(start.getValue("redirect_uri")).path
        return get(
            "$callback?code=fake-code&state=${URLEncoder.encode(start.getValue("state"), StandardCharsets.UTF_8)}",
        )
    }

    /** Discord's way back when the person said no on its page. */
    fun TestBrowser.cancelDiscord(start: Map<String, String>): Reply {
        val callback = URI(start.getValue("redirect_uri")).path
        return get(
            "$callback?error=access_denied&state=${URLEncoder.encode(start.getValue("state"), StandardCharsets.UTF_8)}",
        )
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
