package mollu.archive.security

import org.junit.jupiter.api.Test
import org.springframework.security.oauth2.client.oidc.userinfo.OidcUserRequest
import org.springframework.security.oauth2.core.ClientAuthenticationMethod
import org.springframework.security.oauth2.core.OAuth2AccessToken
import org.springframework.security.oauth2.core.oidc.OidcIdToken
import org.springframework.security.oauth2.core.oidc.StandardClaimNames
import org.springframework.test.util.ReflectionTestUtils
import java.time.Instant
import java.util.function.Predicate
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** The Google registration as production builds it (plan step 5, section 9, test 3). No database. */
class GoogleRegistrationTest {
    private val google = AuthProperties.Google("an-id", "a-secret")

    @Test
    fun `without both values there is no Google sign-in`() {
        assertNull(GoogleSignIn.registration(AuthProperties.Google()))
        assertNull(GoogleSignIn.registration(AuthProperties.Google(clientId = "an-id")))
        assertNull(GoogleSignIn.registration(AuthProperties.Google(clientSecret = "a-secret")))
    }

    @Test
    fun `the registration asks Google for openid only, with PKCE, and has no UserInfo address`() {
        val registration = GoogleSignIn.registration(google.copy(clientId = " an-id "))!!
        assertEquals("google", registration.registrationId)
        assertEquals("an-id", registration.clientId)
        assertEquals(setOf("openid"), registration.scopes)
        assertNull(registration.providerDetails.userInfoEndpoint.uri)
        assertEquals("{baseUrl}/{action}/oauth2/code/{registrationId}", registration.redirectUri)
        assertTrue(registration.clientSettings.isRequireProofKey)
        assertEquals(ClientAuthenticationMethod.CLIENT_SECRET_BASIC, registration.clientAuthenticationMethod)
        // Google's own addresses, and the issuer the ID token is checked against.
        assertEquals(GOOGLE_ISSUER, registration.providerDetails.issuerUri)
        assertEquals("https://accounts.google.com/o/oauth2/v2/auth", registration.providerDetails.authorizationUri)
        assertEquals("https://www.googleapis.com/oauth2/v4/token", registration.providerDetails.tokenUri)
        assertEquals("https://www.googleapis.com/oauth2/v3/certs", registration.providerDetails.jwkSetUri)
        assertEquals(StandardClaimNames.SUB, registration.providerDetails.userInfoEndpoint.userNameAttributeName)
    }

    @Test
    fun `a test's addresses replace Google's, and an empty one does not`() {
        val registration =
            GoogleSignIn.registration(
                google.copy(
                    authorizationUri = "http://localhost:1/authorize",
                    tokenUri = "http://localhost:1/token",
                    jwkSetUri = "",
                    userInfoUri = "http://localhost:1/userinfo",
                ),
            )!!
        assertEquals("http://localhost:1/authorize", registration.providerDetails.authorizationUri)
        assertEquals("http://localhost:1/token", registration.providerDetails.tokenUri)
        assertEquals("https://www.googleapis.com/oauth2/v3/certs", registration.providerDetails.jwkSetUri)
        assertEquals("http://localhost:1/userinfo", registration.providerDetails.userInfoEndpoint.uri)
        // The issuer stays Google's: the ID token must still say it comes from Google.
        assertEquals(GOOGLE_ISSUER, registration.providerDetails.issuerUri)
    }

    @Test
    fun `the user service reads the ID token alone, even with a UserInfo address`() {
        val registration = GoogleSignIn.registration(google.copy(userInfoUri = "http://localhost:1/userinfo"))!!
        val now = Instant.now()
        val request =
            OidcUserRequest(
                registration,
                OAuth2AccessToken(OAuth2AccessToken.TokenType.BEARER, "a-token", now, now.plusSeconds(60)),
                OidcIdToken("an-id-token", now, now.plusSeconds(60), mapOf("sub" to "a-subject")),
            )

        @Suppress("UNCHECKED_CAST")
        val retrieveUserInfo =
            ReflectionTestUtils.getField(GoogleSignIn.idTokenOnly(), "retrieveUserInfo") as Predicate<OidcUserRequest>
        assertFalse(retrieveUserInfo.test(request))
    }
}
