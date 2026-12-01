package mollu.archive.security

import jakarta.servlet.http.HttpServletRequest
import jakarta.servlet.http.HttpServletResponse
import mollu.archive.account.Provider
import org.springframework.security.config.oauth2.client.CommonOAuth2Provider
import org.springframework.security.core.Authentication
import org.springframework.security.oauth2.client.OAuth2AuthorizedClient
import org.springframework.security.oauth2.client.oidc.userinfo.OidcUserService
import org.springframework.security.oauth2.client.registration.ClientRegistration
import org.springframework.security.oauth2.client.web.OAuth2AuthorizedClientRepository

/**
 * Google sign-in (plan step 5, section 4 "Google 등록 정보"; spec 10, step 5, caution 2). The scope
 * is `openid` alone: the ID token's `sub` is all the app keeps. Google's UserInfo is never called,
 * and the access token is dropped as soon as the login is done.
 */
object GoogleSignIn {
    /** The registration id; it is also the provider's code and the last part of the callback path. */
    val REGISTRATION_ID = Provider.GOOGLE.code

    /**
     * The registration, or null without a client id and secret: then the app starts without
     * Google sign-in (development, the tests, the browser test). Built here and not from Boot's
     * `spring.security.oauth2.client.*`, which stops the start on an empty client id.
     *
     * PKCE is on: Spring Security 7.2 asks for a proof key for every registration by default.
     */
    fun registration(google: AuthProperties.Google): ClientRegistration? {
        if (!google.enabled) return null
        val builder =
            CommonOAuth2Provider.GOOGLE
                .getBuilder(REGISTRATION_ID)
                .clientId(google.clientId.trim())
                .clientSecret(google.clientSecret.trim())
                // Google's default here is openid, profile and email.
                .scope("openid")
                // Never call UserInfo. A test gives the fake provider's address back, to show that
                // the user service below does not call it either.
                .userInfoUri(null)
        // Tests only (production refuses these keys, AuthProperties).
        google.authorizationUri?.takeIf { it.isNotBlank() }?.let(builder::authorizationUri)
        google.tokenUri?.takeIf { it.isNotBlank() }?.let(builder::tokenUri)
        google.jwkSetUri?.takeIf { it.isNotBlank() }?.let(builder::jwkSetUri)
        google.userInfoUri?.takeIf { it.isNotBlank() }?.let(builder::userInfoUri)
        return builder.build()
    }

    /**
     * Reads the login from the ID token alone. Spring Security 7.2 calls UserInfo after every
     * OIDC login when the registration has its address; this one never does.
     */
    fun idTokenOnly(): OidcUserService = OidcUserService().apply { setRetrieveUserInfo { false } }
}

/**
 * The OAuth2 login keeps the provider's access token (the "authorized client") by default, in
 * memory. The app never uses it, so it is dropped here instead.
 */
object NoAuthorizedClients : OAuth2AuthorizedClientRepository {
    override fun <T : OAuth2AuthorizedClient> loadAuthorizedClient(
        clientRegistrationId: String,
        principal: Authentication,
        request: HttpServletRequest,
    ): T? = null

    override fun saveAuthorizedClient(
        authorizedClient: OAuth2AuthorizedClient,
        principal: Authentication,
        request: HttpServletRequest,
        response: HttpServletResponse,
    ) = Unit

    override fun removeAuthorizedClient(
        clientRegistrationId: String,
        principal: Authentication,
        request: HttpServletRequest,
        response: HttpServletResponse,
    ) = Unit
}
