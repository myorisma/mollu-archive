package mollu.archive.security

import jakarta.servlet.FilterChain
import jakarta.servlet.http.HttpServletRequest
import jakarta.servlet.http.HttpServletResponse
import org.springframework.security.oauth2.client.web.OAuth2AuthorizationRequestRedirectFilter
import org.springframework.web.filter.OncePerRequestFilter

/**
 * The start address of a provider that is off (no client set, or no such provider) goes back to
 * the screen's return address with `?login=error`, as a failed sign-in does, instead of the
 * framework's 500 or the screen's fallback. It makes no session. Not a `@Component`: Boot would
 * register it a second time as a servlet filter.
 */
class DisabledProviderStartFilter(
    private val enabled: Set<String>,
) : OncePerRequestFilter() {
    override fun shouldNotFilter(request: HttpServletRequest): Boolean {
        val path = request.requestURI.removePrefix(request.contextPath)
        if (!path.startsWith(PREFIX)) return true
        val id = path.removePrefix(PREFIX)
        return id in enabled
    }

    override fun doFilterInternal(
        request: HttpServletRequest,
        response: HttpServletResponse,
        filterChain: FilterChain,
    ) {
        response.sendRedirect(ReturnAddress.withFlag(request.getParameter(ReturnAddress.PARAMETER), LoginFlag.ERROR))
    }

    private companion object {
        const val PREFIX = OAuth2AuthorizationRequestRedirectFilter.DEFAULT_AUTHORIZATION_REQUEST_BASE_URI + "/"
    }
}
