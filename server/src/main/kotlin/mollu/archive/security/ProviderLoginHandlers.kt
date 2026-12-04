package mollu.archive.security

import jakarta.servlet.http.HttpServletRequest
import jakarta.servlet.http.HttpServletResponse
import mollu.archive.account.AccountSettings
import mollu.archive.account.LinkResult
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
 * - a member on the current terms: the member's login (number and role) and 14 days
 * - a member on older terms: not logged in, the login waits for agreeing again (30 minutes),
 *   `?login=consent`
 * - someone new, sign-up open or the admin: not logged in, the login waits for sign-up,
 *   `?login=signup`
 * - someone new, sign-up closed: the session is deleted, `?login=signup` (the popup then finds no
 *   pending login and sign-up closed, and shows the closed notice)
 *
 * Each goes back to the page that opened the login popup ([ReturnAddress], spec 8), with the flag
 * of spec 14 item 70.
 *
 * A session with a link intent ([LinkIntent], spec 8) is no sign-in: the provider account is
 * attached to the member who started the link, that member's login is put back (the framework
 * emptied it), and the browser goes to 내 정보 with the `link` flag ([linkReturn]).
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
    private val settings: AccountSettings,
    private val clock: AuthClock,
) : AuthenticationSuccessHandler {
    private val log = LoggerFactory.getLogger(javaClass)

    override fun onAuthenticationSuccess(
        request: HttpServletRequest,
        response: HttpServletResponse,
        authentication: Authentication,
    ) {
        // First, before the database is asked.
        val (provider, subject) = identityOf(authentication)
        // Read before anything changes the session: the closed case deletes it.
        val back = ReturnAddress.take(request)
        val link = LinkIntent.take(request, clock.now())
        if (link != null) {
            finishLink(request, response, link, provider, subject)
            return
        }
        when (val login = logins.decide(provider, subject)) {
            is ProviderLogin.Member -> {
                pendings.clear(request)
                memberLogin.logIn(request, response, login.memberId, login.role)
                log.info("Login with {}: member", provider.code)
                response.sendRedirect(ReturnAddress.withFlag(back, null))
            }

            is ProviderLogin.Pending -> {
                notLoggedIn(request, response)
                pendings.put(request, PendingIdentity(provider, subject, login.reason))
                val kind = if (login.reason == PendingReason.SIGNUP) "pending" else "reconsent"
                log.info("Login with {}: {}", provider.code, kind)
                val flag = if (login.reason == PendingReason.SIGNUP) LoginFlag.SIGNUP else LoginFlag.CONSENT
                response.sendRedirect(ReturnAddress.withFlag(back, flag))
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
                response.sendRedirect(ReturnAddress.withFlag(back, LoginFlag.SIGNUP))
            }
        }
    }

    /**
     * The end of a link's round trip. The member stays who they were whatever happens (an expired
     * intent included, direction.md 5.10b): never the provider account's member.
     */
    private fun finishLink(
        request: HttpServletRequest,
        response: HttpServletResponse,
        link: LinkIntent,
        provider: Provider,
        subject: String,
    ) {
        val loginAt = request.getSession(false)?.getAttribute(MemberLogin.LOGIN_AT) as? Long
        val outcome =
            if (link.expired || link.provider != provider) {
                null
            } else {
                settings.link(link.memberId, provider, subject, clock.now())
            }
        val result = outcome?.result ?: LinkResult.ERROR
        val role = if (outcome != null) outcome.role else settings.roleOf(link.memberId)
        pendings.clear(request)
        if (role != null) {
            memberLogin.logIn(request, response, link.memberId, role, loginAt)
        } else {
            // The member is gone (left in another tab): nobody is signed in.
            notLoggedIn(request, response)
        }
        log.info("Link with {}: {}", provider.code, result.code)
        response.sendRedirect(linkReturn(result, link.provider))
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
        // Google: the ID token's `sub`. Discord: the user's `id`, the login's name (DiscordSignIn).
        val principal = login.principal
        val subject = if (principal is OidcUser) principal.subject else principal?.name
        if (subject.isNullOrEmpty() || subject.length > UserIdentity.MAX_SUBJECT_LENGTH) {
            throw OAuth2AuthenticationException(OAuth2Error(INVALID_SUBJECT))
        }
        return provider to subject
    }

    companion object {
        /** 내 정보 with the one-time `link` flag (spec 8). */
        fun linkReturn(
            result: LinkResult,
            provider: Provider,
        ): String = "/me?link=${result.code}&provider=${provider.code}"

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
class ProviderLoginFailureHandler(
    private val clock: AuthClock,
) : AuthenticationFailureHandler {
    private val log = LoggerFactory.getLogger(javaClass)

    override fun onAuthenticationFailure(
        request: HttpServletRequest,
        response: HttpServletResponse,
        exception: AuthenticationException,
    ) {
        val code = codeOf(exception)
        log.warn("Login failed: {}", code)
        val back = ReturnAddress.take(request)
        // A link that failed: the member's login was never touched (the framework changes the
        // session only on success), so only the flag goes back, to 내 정보 (spec 8).
        val link = LinkIntent.take(request, clock.now())
        if (link != null) {
            val result = if (code == ACCESS_DENIED) LinkResult.CANCELLED else LinkResult.ERROR
            log.info("Link with {}: {}", link.provider.code, result.code)
            response.sendRedirect(ProviderLoginSuccessHandler.linkReturn(result, link.provider))
            return
        }
        // Back to the page that opened the popup, which says why in one line (spec 14 item 70).
        val flag = if (code == ACCESS_DENIED) LoginFlag.CANCELLED else LoginFlag.ERROR
        response.sendRedirect(ReturnAddress.withFlag(back, flag))
    }

    companion object {
        /** What the log says for an error code that is not shaped like one. */
        const val OTHER = "other"

        /** The provider's answer when the person said no on its consent screen (RFC 6749 4.1.2.1). */
        const val ACCESS_DENIED = "access_denied"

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
