package mollu.archive.security

import jakarta.servlet.http.HttpServletRequest
import org.springframework.security.oauth2.client.registration.ClientRegistrationRepository
import org.springframework.security.oauth2.client.web.DefaultOAuth2AuthorizationRequestResolver
import org.springframework.security.oauth2.client.web.OAuth2AuthorizationRequestRedirectFilter
import org.springframework.security.oauth2.client.web.OAuth2AuthorizationRequestResolver
import org.springframework.security.oauth2.core.endpoint.OAuth2AuthorizationRequest
import java.net.URI
import java.net.URISyntaxException

/**
 * The one-time flag the server adds to the return address after a sign-in (spec 14 item 70). The
 * screen reads it, opens the login popup on the right step and removes it from the address at
 * once. It carries no secret and holds no state: which step shows is decided by the pending login
 * of `GET /signup`.
 */
enum class LoginFlag(
    val code: String,
) {
    /** The provider or the server failed. */
    ERROR("error"),

    /** The person cancelled on the provider's consent screen (OAuth2 `access_denied`). */
    CANCELLED("cancelled"),

    /** A first-time account: the sign-up step, or the closed notice when sign-up is closed. */
    SIGNUP("signup"),

    /** A member on older terms: the re-consent step. */
    CONSENT("consent"),
}

/**
 * Where a sign-in goes back to (spec 8 "Return address check"). The screen sends its current path
 * as `return` on the start address (`/oauth2/authorization/{provider}?return=/tactics/abc`), the
 * server keeps it in the session, and the provider's round trip ends there. Only a same-origin path
 * passes, both when it is received and when it is used; anything else becomes `/`.
 */
object ReturnAddress {
    /** The query parameter of the start address. */
    const val PARAMETER = "return"

    /** Session attribute (`String`): the checked return address of the sign-in under way. */
    const val SESSION_ATTRIBUTE = "mollu.auth.return"

    /** The flag's query parameter on the return address. */
    const val FLAG_PARAMETER = "login"

    const val HOME = "/"

    /** Longer than any address of the screen; a longer one is not ours. */
    private const val MAX_LENGTH = 2048

    /**
     * [value] when it is a path of this site, else [HOME]: it starts with exactly one `/` (never
     * `//` or `/\`), has no backslash, space or control character anywhere, and parses as a URI
     * with no scheme and no host.
     */
    fun check(value: String?): String {
        if (value.isNullOrEmpty() || value.length > MAX_LENGTH) return HOME
        if (!value.startsWith('/') || value.startsWith("//")) return HOME
        if (value.any { it == '\\' || it.isWhitespace() || it.isISOControl() }) return HOME
        val uri =
            try {
                URI(value)
            } catch (_: URISyntaxException) {
                return HOME
            }
        if (uri.scheme != null || uri.rawAuthority != null || uri.rawPath?.startsWith('/') != true) return HOME
        return value
    }

    /**
     * [address] (checked again) with [flag] as `login=<code>`, after any `login` parameter it
     * already had, and before its fragment. Null [flag]: the address without a `login` parameter.
     */
    fun withFlag(
        address: String?,
        flag: LoginFlag?,
    ): String {
        val checked = check(address)
        val hash = checked.indexOf('#')
        val fragment = if (hash >= 0) checked.substring(hash) else ""
        val beforeFragment = if (hash >= 0) checked.substring(0, hash) else checked
        val path = beforeFragment.substringBefore('?')
        val kept =
            beforeFragment
                .substringAfter('?', "")
                .split('&')
                .filter { it.isNotEmpty() && it.substringBefore('=') != FLAG_PARAMETER }
        val query = kept + listOfNotNull(flag?.let { "$FLAG_PARAMETER=${it.code}" })
        return path + (if (query.isEmpty()) "" else "?" + query.joinToString("&")) + fragment
    }

    /** Keeps the checked `return` parameter of [request] in its session (made if needed). */
    fun remember(request: HttpServletRequest) {
        request.getSession(true).setAttribute(SESSION_ATTRIBUTE, check(request.getParameter(PARAMETER)))
    }

    /** The return address of the sign-in under way, checked again, and gone from the session. */
    fun take(request: HttpServletRequest): String {
        val session = request.getSession(false) ?: return HOME
        val value = session.getAttribute(SESSION_ATTRIBUTE) as? String
        session.removeAttribute(SESSION_ATTRIBUTE)
        return check(value)
    }
}

/**
 * The framework's resolver of the sign-in start, which also keeps the screen's return address
 * ([ReturnAddress.remember]) when a sign-in starts. Its other behavior (state, nonce, PKCE) is the
 * framework's own.
 */
class ReturnAddressAuthorizationRequestResolver(
    registrations: ClientRegistrationRepository,
) : OAuth2AuthorizationRequestResolver {
    private val delegate =
        DefaultOAuth2AuthorizationRequestResolver(
            registrations,
            OAuth2AuthorizationRequestRedirectFilter.DEFAULT_AUTHORIZATION_REQUEST_BASE_URI,
        )

    override fun resolve(request: HttpServletRequest): OAuth2AuthorizationRequest? =
        delegate.resolve(request)?.also { ReturnAddress.remember(request) }

    override fun resolve(
        request: HttpServletRequest,
        clientRegistrationId: String,
    ): OAuth2AuthorizationRequest? = delegate.resolve(request, clientRegistrationId)
}
