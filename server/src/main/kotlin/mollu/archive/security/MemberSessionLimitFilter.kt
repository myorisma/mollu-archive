package mollu.archive.security

import jakarta.servlet.FilterChain
import jakarta.servlet.http.HttpServletRequest
import jakarta.servlet.http.HttpServletResponse
import org.springframework.web.filter.OncePerRequestFilter
import java.time.Duration
import java.time.Instant

/**
 * The absolute limit of a member's session (decision 2): [limit] after the login, the session is
 * deleted, however often it was used. The idle limit alone grows with every request, so a copied
 * cookie used once every few days would never end.
 *
 * It sits in the security filter chain before the login is loaded (SecurityConfig), so the rest
 * of the request runs as a visitor: a member API answers 401, a public one still answers. Not a
 * `@Component`: Boot would register it a second time as a servlet filter.
 */
class MemberSessionLimitFilter(
    private val clock: AuthClock,
    private val limit: Duration,
) : OncePerRequestFilter() {
    override fun doFilterInternal(
        request: HttpServletRequest,
        response: HttpServletResponse,
        filterChain: FilterChain,
    ) {
        val session = request.getSession(false)
        val loginAt = session?.getAttribute(MemberLogin.LOGIN_AT) as? Long
        if (loginAt != null && Instant.ofEpochMilli(loginAt).plus(limit).isBefore(clock.now())) {
            // Deletes the row; Spring Session expires the cookie when the response is written.
            session.invalidate()
        }
        filterChain.doFilter(request, response)
    }
}
