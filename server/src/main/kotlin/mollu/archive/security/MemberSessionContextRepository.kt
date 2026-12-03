package mollu.archive.security

import jakarta.servlet.http.HttpServletRequest
import jakarta.servlet.http.HttpServletResponse
import org.springframework.security.core.context.DeferredSecurityContext
import org.springframework.security.core.context.SecurityContext
import org.springframework.security.core.context.SecurityContextImpl
import org.springframework.security.oauth2.client.authentication.OAuth2AuthenticationToken
import org.springframework.security.web.context.DelegatingSecurityContextRepository
import org.springframework.security.web.context.HttpRequestResponseHolder
import org.springframework.security.web.context.HttpSessionSecurityContextRepository
import org.springframework.security.web.context.RequestAttributeSecurityContextRepository
import org.springframework.security.web.context.SecurityContextRepository
import org.springframework.security.web.webauthn.authentication.WebAuthnAuthentication

/**
 * The app's one [SecurityContextRepository] (a bean): the filter chain loads and saves through it,
 * and so does the code that logs a member in. Apart from one case it is Spring Security's default,
 * the request attribute plus the session.
 *
 * The one case keeps a provider's login out of the session (spec 10, step 5, caution 1). When
 * Google answers, the framework saves its own login, an [OAuth2AuthenticationToken] that holds the
 * ID token, its claims and the caller's IP address, **before** it calls the success handler. Here
 * that save reaches the request only, and the session gets an empty login instead, which also
 * drops an earlier login of the same session. So even when the handler fails halfway, nothing of
 * the provider's answer reaches spring_session. The member login the handler then makes (the
 * member's number and role) goes to the request and the session as usual.
 *
 * A passkey's login is kept out the same way: the framework's [WebAuthnAuthentication] holds the
 * passkey's user entity, and the passkey's success handler puts the member's login in its place.
 */
class MemberSessionContextRepository : SecurityContextRepository {
    private val inRequest = RequestAttributeSecurityContextRepository()
    private val inSession = HttpSessionSecurityContextRepository()
    private val both = DelegatingSecurityContextRepository(inRequest, inSession)

    override fun loadDeferredContext(request: HttpServletRequest): DeferredSecurityContext =
        both.loadDeferredContext(request)

    @Deprecated("Spring Security loads through loadDeferredContext.")
    @Suppress("DEPRECATION")
    override fun loadContext(requestResponseHolder: HttpRequestResponseHolder): SecurityContext =
        both.loadContext(requestResponseHolder)

    override fun saveContext(
        context: SecurityContext,
        request: HttpServletRequest,
        response: HttpServletResponse,
    ) {
        val authentication = context.authentication
        if (authentication is OAuth2AuthenticationToken || authentication is WebAuthnAuthentication) {
            inRequest.saveContext(context, request, response)
            // An empty login removes the session's login, if there is a session. It never makes one.
            inSession.saveContext(SecurityContextImpl(), request, response)
        } else {
            both.saveContext(context, request, response)
        }
    }

    override fun containsContext(request: HttpServletRequest): Boolean = both.containsContext(request)
}
