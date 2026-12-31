package mollu.archive.security

import jakarta.servlet.http.HttpServletRequest
import jakarta.servlet.http.HttpServletResponse
import mollu.archive.account.Role
import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken
import org.springframework.security.core.GrantedAuthority
import org.springframework.security.core.authority.AuthorityUtils
import org.springframework.security.core.context.SecurityContextHolder
import org.springframework.security.core.context.SecurityContextImpl
import org.springframework.security.web.context.SecurityContextRepository
import org.springframework.stereotype.Component

/**
 * Logs a member into the request's session (plan step 5, sections 4 and 5). What the session holds
 * about the member is the login (name = the member's number, authorities = the role), the login
 * time and nothing else (spec 11.3): Spring Security's own types, a `String` and a `Long`, so a
 * new release still reads old sessions.
 *
 * The caller has given the login a new session already (the framework's login does; sign-up calls
 * [renewSession]). The login is saved through the same [SecurityContextRepository] bean the
 * filter chain uses: since Spring Security 6 a login made in code is not saved by itself.
 */
@Component
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
class MemberLogin(
    private val logins: SecurityContextRepository,
    private val clock: AuthClock,
    private val properties: AuthProperties,
) {
    fun logIn(
        request: HttpServletRequest,
        response: HttpServletResponse,
        memberId: Long,
        role: Role,
        loginAt: Long? = null,
    ) {
        val holder = SecurityContextHolder.getContextHolderStrategy()
        val context = holder.createEmptyContext()
        // No details: the default would keep the caller's IP address in the session.
        context.authentication =
            UsernamePasswordAuthenticationToken.authenticated(memberId.toString(), null, authorities(role))
        holder.context = context
        logins.saveContext(context, request, response)

        val session = request.getSession(true)
        // A login ends any link the session had started (LinkIntent): the link handler takes it first.
        LinkIntent.clear(session)
        // MemberSessionLimitFilter ends the session this long after the login, however busy it is.
        // A link puts the member back with the login time it had, so the limit does not move.
        session.setAttribute(LOGIN_AT, loginAt ?: clock.now().toEpochMilli())
        // The idle limit of a member (decision 2), longer than the 10 minutes of a started login.
        session.maxInactiveInterval = Math.toIntExact(properties.memberSessionTimeout.toSeconds())
    }

    /**
     * The empty login, in the request and the session, and no login time of an earlier member
     * login. The session itself stays, with any pending identity in it.
     */
    fun clearLogin(
        request: HttpServletRequest,
        response: HttpServletResponse,
    ) {
        SecurityContextHolder.getContextHolderStrategy().clearContext()
        logins.saveContext(SecurityContextImpl(), request, response)
        request.getSession(false)?.removeAttribute(LOGIN_AT)
    }

    companion object {
        /** Session attribute: when the member logged in, epoch milliseconds (`Long`). */
        const val LOGIN_AT = "mollu.auth.loginAt"

        /**
         * A login's new session in place of [request]'s: its attributes and idle limit move over,
         * and the old session is deleted at once. Not `changeSessionId()`: Spring Session keeps the
         * row and renames it when the request ends, and another request of the same browser that
         * loaded the row before (the screen sends several) renames it back when it ends, so the new
         * cookie finds nothing. A deleted row stays deleted. The framework's login does the same
         * (`migrateSession()`, SecurityConfig). Nothing happens when there is no session.
         */
        fun renewSession(request: HttpServletRequest) {
            val old = request.getSession(false) ?: return
            val attributes = old.attributeNames.toList().associateWith(old::getAttribute)
            val idleLimit = old.maxInactiveInterval
            old.invalidate()
            val session = request.getSession(true)
            attributes.forEach(session::setAttribute)
            session.maxInactiveInterval = idleLimit
        }

        /** `ROLE_MEMBER`, and for an admin `ROLE_ADMIN` as well. */
        fun authorities(role: Role): List<GrantedAuthority> =
            when (role) {
                Role.MEMBER -> {
                    AuthorityUtils.createAuthorityList("ROLE_${SecurityConfig.MEMBER}")
                }

                Role.ADMIN -> {
                    AuthorityUtils.createAuthorityList(
                        "ROLE_${SecurityConfig.MEMBER}",
                        "ROLE_${SecurityConfig.ADMIN}",
                    )
                }
            }
    }
}
