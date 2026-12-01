package mollu.archive.security

import jakarta.servlet.http.HttpServletRequest
import jakarta.servlet.http.HttpServletResponse
import mollu.archive.account.PendingIdentities
import mollu.archive.account.PendingIdentity
import mollu.archive.account.PendingReason
import mollu.archive.account.Provider
import mollu.archive.account.ProviderLogin
import mollu.archive.account.ProviderLogins
import mollu.archive.account.UserIdentity
import org.slf4j.LoggerFactory
import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication
import org.springframework.security.core.Authentication
import org.springframework.security.core.AuthenticationException
import org.springframework.security.core.context.SecurityContextHolder
import org.springframework.security.core.context.SecurityContextImpl
import org.springframework.security.oauth2.client.authentication.OAuth2AuthenticationToken
import org.springframework.security.oauth2.core.OAuth2AuthenticationException
import org.springframework.security.oauth2.core.OAuth2Error
import org.springframework.security.oauth2.core.oidc.user.OidcUser
import org.springframework.security.web.authentication.AuthenticationFailureHandler
import org.springframework.security.web.authentication.AuthenticationSuccessHandler
import org.springframework.security.web.context.SecurityContextRepository
import org.springframework.session.SessionRepository
import org.springframework.stereotype.Component

/**
 * After the provider's login (plan step 5, section 5 "로그인 뒤 처리기의 판단"). The framework has
 * checked the ID token, changed the session id and saved its own login, which the shared
 * repository kept out of the session ([MemberSessionContextRepository]). Here the provider's login
 * becomes one of four things:
 *
 * - a member on the current terms: the member's login (number and role) and 14 days, then `/`
 * - a member on older terms: not logged in, the login waits for agreeing again (30 minutes), `/signup`
 * - someone new, sign-up open or the admin: not logged in, the login waits for sign-up, `/signup`
 * - someone new, sign-up closed: the session is deleted, `/signup` (which then says it is closed)
 *
 * The log gets one line with the kind only: no subject, no claim, no session or member number.
 */
@Component
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
class ProviderLoginSuccessHandler(
    private val logins: ProviderLogins,
    private val pendings: PendingIdentities,
    private val memberLogin: MemberLogin,
    private val contexts: SecurityContextRepository,
    private val sessions: SessionRepository<*>,
) : AuthenticationSuccessHandler {
    private val log = LoggerFactory.getLogger(javaClass)

    override fun onAuthenticationSuccess(
        request: HttpServletRequest,
        response: HttpServletResponse,
        authentication: Authentication,
    ) {
        // First, before the database is asked.
        val (provider, subject) = identityOf(authentication)
        when (val login = logins.decide(provider, subject)) {
            is ProviderLogin.Member -> {
                pendings.clear(request)
                memberLogin.logIn(request, response, login.memberId, login.role)
                log.info("Login with {}: member", provider.code)
                response.sendRedirect("/")
            }

            is ProviderLogin.Pending -> {
                notLoggedIn(request, response)
                pendings.put(request, PendingIdentity(provider, subject, login.reason))
                val kind = if (login.reason == PendingReason.SIGNUP) "pending" else "reconsent"
                log.info("Login with {}: {}", provider.code, kind)
                response.sendRedirect("/signup")
            }

            ProviderLogin.Closed -> {
                // Nothing of the login stays, not even the session that started it (spec 3.1). The
                // framework changed the session id in this request, and Spring Session writes the
                // new id to the table only when the request ends: invalidate() deletes by the new
                // id and leaves the row, which still has the old one. So the old id (the cookie's)
                // is read first and deleted after; invalidate() forgets it.
                val requested = request.requestedSessionId
                request.getSession(false)?.invalidate()
                requested?.let(sessions::deleteById)
                SecurityContextHolder.getContextHolderStrategy().clearContext()
                log.info("Login with {}: closed", provider.code)
                response.sendRedirect("/signup")
            }
        }
    }

    /** The empty login, in the request and the session, and no login time of an earlier member login. */
    private fun notLoggedIn(
        request: HttpServletRequest,
        response: HttpServletResponse,
    ) {
        val holder = SecurityContextHolder.getContextHolderStrategy()
        holder.clearContext()
        contexts.saveContext(SecurityContextImpl(), request, response)
        request.getSession(false)?.removeAttribute(MemberLogin.LOGIN_AT)
    }

    /**
     * The provider and the subject of the login. A subject that `user_identities.subject` cannot
     * hold fails the login here, before anything is read or written.
     */
    private fun identityOf(authentication: Authentication): Pair<Provider, String> {
        val login = authentication as OAuth2AuthenticationToken
        val provider =
            Provider.fromCode(login.authorizedClientRegistrationId)
                ?: throw OAuth2AuthenticationException(OAuth2Error(UNSUPPORTED_PROVIDER))
        val subject = (login.principal as? OidcUser)?.subject
        if (subject.isNullOrEmpty() || subject.length > UserIdentity.MAX_SUBJECT_LENGTH) {
            throw OAuth2AuthenticationException(OAuth2Error(INVALID_SUBJECT))
        }
        return provider to subject
    }

    companion object {
        /** The login's subject is empty or longer than the table takes. */
        const val INVALID_SUBJECT = "invalid_subject"

        /** A registration that is not one of [Provider]. */
        const val UNSUPPORTED_PROVIDER = "unsupported_provider"
    }
}

/**
 * A provider's login that failed: a wrong ID token, a wrong state, an error from the provider, or
 * the success handler's own check. Not the framework's default handler, which keeps the exception
 * in the session. The log gets the OAuth2 error code only: its description may quote claims.
 */
@Component
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
class ProviderLoginFailureHandler : AuthenticationFailureHandler {
    private val log = LoggerFactory.getLogger(javaClass)

    override fun onAuthenticationFailure(
        request: HttpServletRequest,
        response: HttpServletResponse,
        exception: AuthenticationException,
    ) {
        log.warn("Login failed: {}", codeOf(exception))
        response.sendRedirect("/login?error")
    }

    companion object {
        /** What the log says for an error code that is not shaped like one. */
        const val OTHER = "other"

        /**
         * The shape of every OAuth2 and OpenID Connect error code: lowercase words joined by `_`.
         * The standard ones have at most 26 characters (`account_selection_required`), the
         * framework's own and ours a few more (`authorization_request_not_found`, 31).
         */
        private val CODE = Regex("[a-z_]{1,40}")

        /**
         * The code to log. When the callback carries an `error` parameter, the framework passes it
         * on as the code, decoded and unchecked: anyone can call the callback, with line breaks and
         * made-up log lines in it. So a code that is not shaped like one is logged as [OTHER].
         */
        fun codeOf(exception: AuthenticationException): String {
            val code = (exception as? OAuth2AuthenticationException)?.error?.errorCode
            // Not an OAuth2 failure: the exception's class, which the caller cannot choose.
            return if (code == null) exception.javaClass.simpleName else code.takeIf(CODE::matches) ?: OTHER
        }
    }
}
