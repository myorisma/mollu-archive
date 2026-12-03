package mollu.archive.security

import mollu.archive.account.Provider
import org.springframework.security.oauth2.client.registration.ClientRegistration
import org.springframework.security.oauth2.client.userinfo.DefaultOAuth2UserService
import org.springframework.security.oauth2.client.userinfo.OAuth2UserRequest
import org.springframework.security.oauth2.client.userinfo.OAuth2UserService
import org.springframework.security.oauth2.core.AuthorizationGrantType
import org.springframework.security.oauth2.core.ClientAuthenticationMethod
import org.springframework.security.oauth2.core.OAuth2AuthenticationException
import org.springframework.security.oauth2.core.OAuth2Error
import org.springframework.security.oauth2.core.user.DefaultOAuth2User
import org.springframework.security.oauth2.core.user.OAuth2User

/**
 * Discord sign-in (spec 3, 11.3; operations guide 9a). Discord is plain OAuth2, not OpenID Connect:
 * the scope is `identify` alone and the person's id comes from `GET /users/@me` with the access
 * token, which is then dropped like Google's ([NoAuthorizedClients]). Of that answer only `id` is
 * kept; the name and the avatar it also carries are thrown away at once ([idOnly]).
 */
object DiscordSignIn {
    /** The registration id; also the provider's code and the last part of the callback path. */
    val REGISTRATION_ID = Provider.DISCORD.code

    /** Discord's user id, a snowflake in a JSON string. */
    const val ID_ATTRIBUTE = "id"

    /** Discord's OAuth2 addresses (discord.com/developers/docs/topics/oauth2). */
    private const val AUTHORIZATION_URI = "https://discord.com/oauth2/authorize"
    private const val TOKEN_URI = "https://discord.com/api/oauth2/token"
    private const val USER_INFO_URI = "https://discord.com/api/users/@me"

    /** The registration, or null without a client id and secret: then Discord sign-in is off. */
    fun registration(discord: AuthProperties.Discord): ClientRegistration? {
        if (!discord.enabled) return null
        return ClientRegistration
            .withRegistrationId(REGISTRATION_ID)
            .clientId(discord.clientId.trim())
            .clientSecret(discord.clientSecret.trim())
            .clientAuthenticationMethod(ClientAuthenticationMethod.CLIENT_SECRET_BASIC)
            .authorizationGrantType(AuthorizationGrantType.AUTHORIZATION_CODE)
            .redirectUri("{baseUrl}/{action}/oauth2/code/{registrationId}")
            .scope("identify")
            .authorizationUri(discord.authorizationUri?.takeIf { it.isNotBlank() } ?: AUTHORIZATION_URI)
            .tokenUri(discord.tokenUri?.takeIf { it.isNotBlank() } ?: TOKEN_URI)
            .userInfoUri(discord.userInfoUri?.takeIf { it.isNotBlank() } ?: USER_INFO_URI)
            .userNameAttributeName(ID_ATTRIBUTE)
            .clientName("Discord")
            .build()
    }

    /**
     * Reads Discord's user and keeps its id alone. The framework's login (which the session never
     * gets, [MemberSessionContextRepository]) then holds nothing else of the profile either.
     */
    fun idOnly(): OAuth2UserService<OAuth2UserRequest, OAuth2User> {
        val users = DefaultOAuth2UserService()
        return OAuth2UserService { request ->
            val user = users.loadUser(request)
            val id = user.attributes[ID_ATTRIBUTE]?.toString()
            if (id.isNullOrBlank()) {
                // The answer's text stays out of the error: it may hold the profile.
                throw OAuth2AuthenticationException(OAuth2Error("invalid_user_info_response"))
            }
            DefaultOAuth2User(emptyList(), mapOf(ID_ATTRIBUTE to id), ID_ATTRIBUTE)
        }
    }
}
