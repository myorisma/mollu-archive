package mollu.archive.security

import jakarta.servlet.http.HttpServletRequest
import jakarta.servlet.http.HttpServletResponse
import mollu.archive.account.PasskeyLogin
import mollu.archive.account.PendingIdentities
import mollu.archive.account.ProviderLogins
import mollu.archive.account.UserAccountRepository
import org.slf4j.LoggerFactory
import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication
import org.springframework.boot.web.server.context.WebServerInitializedEvent
import org.springframework.context.ApplicationListener
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Configuration
import org.springframework.http.HttpStatus
import org.springframework.http.MediaType
import org.springframework.jdbc.core.JdbcOperations
import org.springframework.security.core.Authentication
import org.springframework.security.core.AuthenticationException
import org.springframework.security.core.context.SecurityContextHolder
import org.springframework.security.core.userdetails.User
import org.springframework.security.core.userdetails.UserDetailsService
import org.springframework.security.core.userdetails.UsernameNotFoundException
import org.springframework.security.web.authentication.AuthenticationFailureHandler
import org.springframework.security.web.authentication.AuthenticationSuccessHandler
import org.springframework.security.web.csrf.CsrfTokenRepository
import org.springframework.security.web.webauthn.api.ImmutablePublicKeyCredentialUserEntity
import org.springframework.security.web.webauthn.api.PublicKeyCredentialRpEntity
import org.springframework.security.web.webauthn.management.JdbcPublicKeyCredentialUserEntityRepository
import org.springframework.security.web.webauthn.management.JdbcUserCredentialRepository
import org.springframework.security.web.webauthn.management.PublicKeyCredentialUserEntityRepository
import org.springframework.security.web.webauthn.management.UserCredentialRepository
import org.springframework.security.web.webauthn.management.WebAuthnRelyingPartyOperations
import org.springframework.security.web.webauthn.management.Webauthn4JRelyingPartyOperations
import org.springframework.stereotype.Component
import org.springframework.transaction.PlatformTransactionManager
import org.springframework.transaction.support.TransactionTemplate
import java.util.Collections
import java.util.concurrent.CopyOnWriteArraySet

/**
 * Passkeys (spec 3.1, 3.2, 9.1): Spring Security's own WebAuthn support, at the framework's paths
 * (spec 8). Registration (`POST /webauthn/register/options`, `POST /webauthn/register`) is for a
 * member, from 내 정보; sign-in (`POST /webauthn/authenticate/options`, `POST /login/webauthn`)
 * starts anonymous and never makes a member. What the framework leaves to us (spec 10, step 13):
 *
 * - storage in PostgreSQL, in the framework's own tables (V23), with the member number as the user
 *   entity's name, so the same passkey finds the member whichever social login registered it;
 * - the sign-in's end ([PasskeyLoginSuccessHandler]): a new session id (the framework keeps the old
 *   one), the member's login of number and role in place of the framework's, and the terms check.
 */
@Configuration(proxyBeanMethods = false)
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
class PasskeyConfiguration {
    @Bean
    fun passkeyOrigins(auth: AuthProperties): PasskeyOrigins = PasskeyOrigins(auth.passkey)

    @Bean
    fun passkeyUserEntities(jdbc: JdbcOperations): PublicKeyCredentialUserEntityRepository =
        JdbcPublicKeyCredentialUserEntityRepository(jdbc)

    @Bean
    fun passkeyCredentials(jdbc: JdbcOperations): UserCredentialRepository = JdbcUserCredentialRepository(jdbc)

    /**
     * The relying party the configurer would make, with one change: the name the authenticator
     * shows for the passkey is the member's display name, not the member number (the user entity's
     * name). Only the options sent to the browser carry it; the stored entity keeps the number.
     */
    @Bean
    fun passkeyRelyingParty(
        userEntities: PublicKeyCredentialUserEntityRepository,
        credentials: UserCredentialRepository,
        auth: AuthProperties,
        users: UserAccountRepository,
        transactionManager: PlatformTransactionManager,
        origins: PasskeyOrigins,
    ): WebAuthnRelyingPartyOperations {
        val passkey = auth.passkey
        val rp =
            PublicKeyCredentialRpEntity
                .builder()
                .id(passkey.rpId)
                .name(passkey.rpName)
                .build()
        val operations = Webauthn4JRelyingPartyOperations(userEntities, credentials, rp, origins.set)
        val transactions = TransactionTemplate(transactionManager).apply { isReadOnly = true }
        operations.setCustomizeCreationOptions { options ->
            val name =
                SecurityContextHolder
                    .getContextHolderStrategy()
                    .context.authentication
                    ?.name
            val entity = name?.let(userEntities::findByUsername)
            val displayName =
                name?.toLongOrNull()?.let { id ->
                    transactions.execute { users.findById(id).orElse(null)?.displayName }
                }
            if (entity != null && displayName != null) {
                options.user(
                    ImmutablePublicKeyCredentialUserEntity
                        .builder()
                        .id(entity.id)
                        .name(displayName)
                        .displayName(displayName)
                        .build(),
                )
            }
        }
        return operations
    }

    companion object {
        /**
         * Turns a checked passkey's user entity name (the member number) into a login, for the
         * framework's provider. Not a bean: a [UserDetailsService] bean would also give Boot's
         * password login something to work with. The success handler decides the login itself.
         */
        fun memberDetails(users: UserAccountRepository): UserDetailsService =
            UserDetailsService { username ->
                val user =
                    username.toLongOrNull()?.let { users.findById(it).orElse(null) }
                        ?: throw UsernameNotFoundException("No member for this passkey")
                User
                    .withUsername(user.id.toString())
                    .password("")
                    .authorities(MemberLogin.authorities(user.role))
                    .build()
            }
    }
}

/**
 * After a passkey checked out (`POST /login/webauthn`). The framework kept its own login out of the
 * session ([MemberSessionContextRepository]); here, as after a provider's login:
 *
 * - a member on the current terms: a new session id, the member's login and 14 days;
 *   200 `{"authenticated":true}`
 * - a member on older terms: a new session id, not logged in, the login waits for agreeing again;
 *   200 `{"authenticated":false,"step":"consent"}`, and `GET /signup` shows the pending login
 * - no such member any more: 401 `passkeyNotAccepted`, as a passkey that did not check out
 *
 * The answer is JSON for the popup's `fetch`, never a redirect. The log gets the kind only.
 */
@Component
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
class PasskeyLoginSuccessHandler(
    private val logins: ProviderLogins,
    private val pendings: PendingIdentities,
    private val memberLogin: MemberLogin,
    private val csrfTokens: CsrfTokenRepository,
) : AuthenticationSuccessHandler {
    private val log = LoggerFactory.getLogger(javaClass)

    override fun onAuthenticationSuccess(
        request: HttpServletRequest,
        response: HttpServletResponse,
        authentication: Authentication,
    ) {
        val decision = authentication.name.toLongOrNull()?.let(logins::decidePasskey)
        // The framework does not change the session id on this login (spec 10, step 13, caution
        // 1): a session planted before the login would otherwise become the member's.
        if (request.getSession(false) != null) request.changeSessionId()
        // A new token for the new login, as after sign-up, before the answer is written. The
        // screen's next GET gets one.
        csrfTokens.saveToken(null, request, response)
        when (decision) {
            is PasskeyLogin.Member -> {
                pendings.clear(request)
                memberLogin.logIn(request, response, decision.memberId, decision.role)
                log.info("Login with passkey: member")
                write(response, """{"authenticated":true}""")
            }

            is PasskeyLogin.Reconsent -> {
                memberLogin.clearLogin(request, response)
                pendings.put(request, decision.identity)
                log.info("Login with passkey: reconsent")
                write(response, """{"authenticated":false,"step":"consent"}""")
            }

            null -> {
                memberLogin.clearLogin(request, response)
                log.info("Login with passkey: no member")
                PasskeyLoginFailureHandler.refuse(response)
            }
        }
    }

    private fun write(
        response: HttpServletResponse,
        body: String,
    ) {
        response.status = HttpStatus.OK.value()
        response.contentType = MediaType.APPLICATION_JSON_VALUE
        response.outputStream.write(body.toByteArray())
    }
}

/**
 * A passkey that did not check out: unknown or deleted, a wrong signature, a wrong origin, or no
 * sign-in options in the session. 401 problem+json `passkeyNotAccepted`. The framework's default
 * would answer 401 with no body.
 */
@Component
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
class PasskeyLoginFailureHandler : AuthenticationFailureHandler {
    private val log = LoggerFactory.getLogger(javaClass)

    override fun onAuthenticationFailure(
        request: HttpServletRequest,
        response: HttpServletResponse,
        exception: AuthenticationException,
    ) {
        // The exception's class only: its message may quote the request.
        log.warn("Login with passkey failed: {}", exception.javaClass.simpleName)
        refuse(response)
    }

    companion object {
        const val CODE = "passkeyNotAccepted"

        fun refuse(response: HttpServletResponse) =
            SecurityProblems.write(response, HttpStatus.UNAUTHORIZED, CODE, "The passkey was not accepted.")
    }
}

/**
 * The origins a passkey may be signed from: the configured ones, and with
 * [AuthProperties.Passkey.allowOwnOrigin] the server's own once its port is bound (the e2e JAR
 * binds port 0). The relying party reads [set] at each check, so a later addition counts.
 */
class PasskeyOrigins(
    private val passkey: AuthProperties.Passkey,
) : ApplicationListener<WebServerInitializedEvent> {
    private val origins = CopyOnWriteArraySet(passkey.allowedOrigins)

    /** A read-only view of the same live set: only [onApplicationEvent] adds to it. */
    val set: Set<String> = Collections.unmodifiableSet(origins)

    override fun onApplicationEvent(event: WebServerInitializedEvent) {
        if (passkey.allowOwnOrigin) origins += "http://localhost:${event.webServer.port}"
    }
}
