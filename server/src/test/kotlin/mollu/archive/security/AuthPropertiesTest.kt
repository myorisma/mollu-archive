package mollu.archive.security

import mollu.archive.account.Provider
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.extension.ExtendWith
import org.springframework.boot.SpringApplication
import org.springframework.boot.WebApplicationType
import org.springframework.boot.test.system.CapturedOutput
import org.springframework.boot.test.system.OutputCaptureExtension
import java.time.Duration
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

/**
 * The account settings (plan step 5, section 8; section 9, test 2). No database. A message names
 * keys, never a value.
 */
@ExtendWith(OutputCaptureExtension::class)
class AuthPropertiesTest {
    private fun refused(properties: () -> AuthProperties): String =
        assertFailsWith<IllegalArgumentException> { properties() }.message!!

    private val google = AuthProperties.Google("secret-client-id", "secret-client-secret")
    private val admin = AuthProperties.Admin("google", "secret-subject")
    private val discord = AuthProperties.Discord("secret-client-id", "secret-client-secret")
    private val prodPasskey =
        AuthProperties.Passkey("mollu.example", "몰루 아카이브", setOf("https://mollu.example"))

    private fun assertNoValue(message: String) {
        for (value in listOf("secret-client-id", "secret-client-secret", "secret-subject", "secret-address")) {
            assertFalse(value in message, message)
        }
    }

    @Test
    fun `the defaults have no admin, no Google, terms version 1, 14 days and 30 minutes`() {
        val properties = AuthProperties()
        assertFalse(properties.required)
        assertNull(properties.adminIdentity)
        assertFalse(properties.google.enabled)
        assertEquals(1, properties.termsVersion)
        assertEquals(Duration.ofDays(14), properties.memberSessionTimeout)
        assertEquals(Duration.ofMinutes(30), properties.pendingTimeout)
    }

    @Test
    fun `the admin is a google subject, set together with its provider`() {
        val properties = AuthProperties(admin = AuthProperties.Admin(" google ", " the-subject "))
        assertEquals(AdminIdentity(Provider.GOOGLE, "the-subject"), properties.adminIdentity)
        assertTrue("the-subject" !in properties.toString())
    }

    @Test
    fun `one of the two admin values alone stops the start, naming the keys only`() {
        val subjectOnly = refused { AuthProperties(admin = AuthProperties.Admin(subject = "secret-subject")) }
        assertTrue("ADMIN_PROVIDER" in subjectOnly && "ADMIN_SUBJECT" in subjectOnly, subjectOnly)
        assertNoValue(subjectOnly)
        refused { AuthProperties(admin = AuthProperties.Admin(provider = "google")) }
    }

    @Test
    fun `an admin provider other than google stops the start`() {
        for (provider in listOf("discord", "GOOGLE", "github")) {
            assertNoValue(refused { AuthProperties(admin = AuthProperties.Admin(provider, "secret-subject")) })
        }
    }

    @Test
    fun `the terms version starts at 1 and the limits are positive`() {
        refused { AuthProperties(termsVersion = 0) }
        refused { AuthProperties(memberSessionTimeout = Duration.ZERO) }
        refused { AuthProperties(pendingTimeout = Duration.ofMinutes(-1)) }
    }

    @Test
    fun `Google sign-in is on only with both values`() {
        assertTrue(google.enabled)
        assertFalse(AuthProperties.Google().enabled)
        assertFalse(AuthProperties.Google(clientId = "an-id").enabled)
        assertFalse(AuthProperties.Google(clientSecret = "a-secret").enabled)
        assertFalse(AuthProperties.Google(" ", "a-secret").enabled)
        // Outside production one value alone only leaves Google sign-in out.
        assertFalse(AuthProperties(google = AuthProperties.Google(clientId = "an-id")).google.enabled)
        assertNoValue(AuthProperties(google = google, admin = admin).toString())
    }

    @Test
    fun `production needs the Google client and the admin, and names the missing keys only`() {
        AuthProperties(required = true, google = google, admin = admin, passkey = prodPasskey)
        // Discord stays optional in production: the user sets its app up later (operations 9a).
        assertFalse(
            AuthProperties(required = true, google = google, admin = admin, passkey = prodPasskey).discord.enabled,
        )

        val nothing = refused { AuthProperties(required = true) }
        for (key in listOf("GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "ADMIN_PROVIDER", "ADMIN_SUBJECT")) {
            assertTrue(key in nothing, nothing)
        }

        val noSecret =
            refused {
                AuthProperties(
                    required = true,
                    google = google.copy(clientSecret = " "),
                    admin = admin,
                    passkey = prodPasskey,
                )
            }
        assertTrue("mollu.auth.google.client-secret (GOOGLE_CLIENT_SECRET)" in noSecret, noSecret)
        assertFalse("GOOGLE_CLIENT_ID" in noSecret || "ADMIN_" in noSecret, noSecret)
        assertNoValue(noSecret)

        val noAdmin = refused { AuthProperties(required = true, google = google, passkey = prodPasskey) }
        assertTrue("ADMIN_PROVIDER" in noAdmin && "ADMIN_SUBJECT" in noAdmin, noAdmin)
        assertFalse("GOOGLE_" in noAdmin, noAdmin)
        assertNoValue(noAdmin)
    }

    @Test
    fun `production refuses every test-only address, even an empty one, naming the key only`() {
        val addresses =
            mapOf<String, (String) -> AuthProperties.Google>(
                "mollu.auth.google.authorization-uri" to { google.copy(authorizationUri = it) },
                "mollu.auth.google.token-uri" to { google.copy(tokenUri = it) },
                "mollu.auth.google.jwk-set-uri" to { google.copy(jwkSetUri = it) },
                "mollu.auth.google.user-info-uri" to { google.copy(userInfoUri = it) },
            )
        for ((key, withAddress) in addresses) {
            for (value in listOf("http://secret-address/", "")) {
                val message =
                    refused {
                        AuthProperties(
                            required = true,
                            google = withAddress(value),
                            admin = admin,
                            passkey = prodPasskey,
                        )
                    }
                assertTrue(key in message, message)
                assertEquals(listOf(key), withAddress(value).testOnlyKeys)
                assertNoValue(message)
            }
            // Outside production a test may point Google sign-in to a fake provider.
            AuthProperties(google = withAddress("http://localhost/"), admin = admin)
        }
    }

    @Test
    fun `Discord sign-in is on only with both values, and its test-only addresses are refused in production`() {
        assertTrue(discord.enabled)
        assertFalse(AuthProperties().discord.enabled)
        assertFalse(AuthProperties.Discord(clientId = "an-id").enabled)
        assertFalse(AuthProperties.Discord(" ", "a-secret").enabled)
        assertNoValue(discord.toString())
        val message =
            refused {
                AuthProperties(
                    required = true,
                    google = google,
                    discord = discord.copy(tokenUri = "http://secret-address/"),
                    admin = admin,
                    passkey = prodPasskey,
                )
            }
        assertTrue("mollu.auth.discord.token-uri" in message, message)
        assertNoValue(message)
    }

    @Test
    fun `production needs the passkey relying party of its own https domain`() {
        val local = refused { AuthProperties(required = true, google = google, admin = admin) }
        assertTrue("mollu.auth.passkey.rp-id" in local, local)
        val http = prodPasskey.copy(allowedOrigins = setOf("https://mollu.example", "http://mollu.example"))
        refused { AuthProperties(required = true, google = google, admin = admin, passkey = http) }
        // The e2e JAR's own origin, never in production.
        val own = prodPasskey.copy(allowOwnOrigin = true)
        refused { AuthProperties(required = true, google = google, admin = admin, passkey = own) }
        refused { AuthProperties(passkey = prodPasskey.copy(rpId = " ")) }
        refused { AuthProperties(passkey = prodPasskey.copy(allowedOrigins = emptySet())) }
    }

    @Test
    fun `a refused start shows the keys and no value`(output: CapturedOutput) {
        // Boot reports the failure itself, and its report can show the value of the property it
        // was binding. A check in the constructor gets the message alone (spring-boot 4.2.0).
        val application = SpringApplication(AuthConfiguration::class.java)
        application.setWebApplicationType(WebApplicationType.NONE)
        assertFailsWith<Exception> {
            application.run(
                "--mollu.auth.required=true",
                "--mollu.auth.google.client-id=secret-client-id",
                "--mollu.auth.google.client-secret=secret-client-secret",
                "--mollu.auth.google.token-uri=http://secret-address/",
                "--mollu.auth.admin.provider=google",
                "--mollu.auth.admin.subject=secret-subject",
            )
        }
        assertTrue("remove the test-only mollu.auth.google.token-uri" in output.all, output.all)
        assertNoValue(output.all)
    }
}
