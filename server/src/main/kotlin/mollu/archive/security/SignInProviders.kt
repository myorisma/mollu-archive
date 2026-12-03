package mollu.archive.security

import mollu.archive.account.Provider
import org.slf4j.LoggerFactory
import org.springframework.security.oauth2.client.registration.ClientRegistration
import org.springframework.stereotype.Component

/**
 * The social sign-ins this server offers (spec 3): Google and Discord, each on only when its client
 * is set. Without one the app still starts (development, the tests, the browser test, and Discord
 * in production until its app exists), the start address of that provider goes back with
 * `?login=error` ([DisabledProviderStartFilter]), and `GET /signup` leaves it out of `providers`,
 * which the login popup reads.
 */
@Component
class SignInProviders(
    auth: AuthProperties,
) {
    private val log = LoggerFactory.getLogger(javaClass)

    /** In the order of the popup's buttons. */
    val registrations: List<ClientRegistration> =
        listOfNotNull(GoogleSignIn.registration(auth.google), DiscordSignIn.registration(auth.discord))

    /** The providers that are on, in the order of the popup's buttons. */
    val enabled: List<Provider> = registrations.mapNotNull { Provider.fromCode(it.registrationId) }

    init {
        if (!auth.google.enabled) {
            log.info("Google sign-in is off: GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are not both set")
        }
        if (!auth.discord.enabled) {
            log.info("Discord sign-in is off: DISCORD_CLIENT_ID and DISCORD_CLIENT_SECRET are not both set")
        }
    }
}
