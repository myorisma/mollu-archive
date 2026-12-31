package mollu.archive.account

import io.swagger.v3.oas.annotations.media.Content
import io.swagger.v3.oas.annotations.media.Schema
import io.swagger.v3.oas.annotations.responses.ApiResponse
import jakarta.servlet.http.HttpServletRequest
import jakarta.servlet.http.HttpServletResponse
import mollu.archive.security.AuthClock
import mollu.archive.security.MemberLogin
import mollu.archive.security.SignInProviders
import org.slf4j.LoggerFactory
import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication
import org.springframework.http.HttpStatus
import org.springframework.http.MediaType
import org.springframework.http.ProblemDetail
import org.springframework.security.web.csrf.CsrfTokenRepository
import org.springframework.session.FindByIndexNameSessionRepository
import org.springframework.session.Session
import org.springframework.web.bind.annotation.DeleteMapping
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.ResponseStatus
import org.springframework.web.bind.annotation.RestController

/**
 * Sign-up (plan step 5, sections 5 and 6). Open to anyone: the controller itself checks that the
 * session holds a provider's login that waits for it.
 */
@RestController
@RequestMapping("/api/v1")
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
class SignupController(
    private val signups: SignupService,
    private val members: MemberService,
    private val pendings: PendingIdentities,
    private val memberLogin: MemberLogin,
    private val csrfTokens: CsrfTokenRepository,
    private val clock: AuthClock,
    private val providers: SignInProviders,
    private val settings: AccountSettings,
    private val sessions: FindByIndexNameSessionRepository<out Session>,
) {
    private val log = LoggerFactory.getLogger(javaClass)

    /**
     * The login popup tells its steps apart by this answer alone (spec 7, 14 item 70): the
     * `?login=signup` and `?login=consent` flags only say to look. It makes no session.
     */
    @GetMapping("/signup")
    @ApiResponse(
        responseCode = "200",
        description = "Whether sign-up is open, the terms version, and the login waiting in this session.",
        content = [Content(schema = Schema(implementation = SignupStatusResponse::class))],
    )
    fun signupStatus(request: HttpServletRequest): SignupStatusResponse {
        val open = signups.signupOpen()
        // Temporary, until the lost pending login on the first sign-up after a cold start is found; then
        // removed. Routine for visitors with old or cancelled sessions and for bots. sessionFound=true
        // with missing=[] means the pending login expired or was unreadable. Read before get(), which clears.
        val watch = open && request.requestedSessionId != null && request.userPrincipal == null
        val missing = if (watch) pendings.missingAttributes(request) else emptyList()
        val pending = pendings.get(request)
        if (watch && pending == null) {
            log.warn(
                "Sign-up open but no pending login for a request with a session cookie: sessionFound={}, missing={}",
                request.isRequestedSessionIdValid,
                missing,
            )
        }
        return SignupStatusResponse(
            signupOpen = open,
            termsVersion = clock.termsVersion(),
            pending = pending?.let { PendingIdentityResponse(it.provider, it.reason) },
            providers = providers.enabled,
        )
    }

    /**
     * The popup's 취소 on the sign-up or re-consent step (spec 14 item 70): the waiting login is
     * dropped, and the person stays a visitor on the same page. Nothing to drop is fine too.
     */
    @DeleteMapping("/signup")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @ApiResponse(responseCode = "204", description = "No login waits in this session any more.")
    @ApiResponse(
        responseCode = "403",
        description = "`code`: `csrf`.",
        content = [
            Content(
                mediaType = MediaType.APPLICATION_PROBLEM_JSON_VALUE,
                schema = Schema(implementation = ProblemDetail::class),
            ),
        ],
    )
    fun cancelSignup(request: HttpServletRequest) = pendings.clear(request)

    /**
     * 탈퇴 at the re-consent step (spec 3.1, 8; 2026-12-15): a member who does not agree to the new
     * terms leaves without signing in. The deletion is the one of `DELETE /me`, and so are the
     * sessions: this one ends, and the member's others with it.
     */
    @DeleteMapping("/signup/member")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @ApiResponse(responseCode = "204", description = "The member and their data are deleted; the session ends.")
    @ApiResponse(
        responseCode = "403",
        description = "`code`: `adminCannotWithdraw` (the admin's account stays), or `csrf`.",
        content = [
            Content(
                mediaType = MediaType.APPLICATION_PROBLEM_JSON_VALUE,
                schema = Schema(implementation = ProblemDetail::class),
            ),
        ],
    )
    @ApiResponse(
        responseCode = "404",
        description = "`code`: `noPendingReconsent`. Nothing waits here to agree to new terms.",
        content = [
            Content(
                mediaType = MediaType.APPLICATION_PROBLEM_JSON_VALUE,
                schema = Schema(implementation = ProblemDetail::class),
            ),
        ],
    )
    fun withdrawAtReconsent(
        request: HttpServletRequest,
        response: HttpServletResponse,
    ) {
        val pending =
            pendings.get(request)?.takeIf { it.reason == PendingReason.RECONSENT }
                ?: throw AccountException(AccountError.NO_PENDING_RECONSENT)
        val memberId = settings.withdrawAtReconsent(pending.provider, pending.subject)
        // As DELETE /me: this session first, then the member's sessions elsewhere.
        request.getSession(false)?.invalidate()
        sessions.findByPrincipalName(memberId.toString()).keys.forEach(sessions::deleteById)
        csrfTokens.saveToken(null, request, response)
        log.info("Member left the service at the re-consent step")
    }

    @PostMapping("/signup")
    @ApiResponse(
        responseCode = "200",
        description = "Signed up, or agreed to the new terms, and logged in as the member.",
        content = [Content(schema = Schema(implementation = MeResponse::class))],
    )
    @ApiResponse(
        responseCode = "400",
        description = "`code`: `ageNotConfirmed` or `invalidDisplayName`. Without a `code`: the body is not readable.",
        content = [
            Content(
                mediaType = MediaType.APPLICATION_PROBLEM_JSON_VALUE,
                schema = Schema(implementation = ProblemDetail::class),
            ),
        ],
    )
    @ApiResponse(
        responseCode = "401",
        description = "`code`: `noPendingIdentity`. No login waits in this session, or it has expired.",
        content = [
            Content(
                mediaType = MediaType.APPLICATION_PROBLEM_JSON_VALUE,
                schema = Schema(implementation = ProblemDetail::class),
            ),
        ],
    )
    @ApiResponse(
        responseCode = "403",
        description = "`code`: `signupClosed` (the waiting login is dropped), or `csrf`.",
        content = [
            Content(
                mediaType = MediaType.APPLICATION_PROBLEM_JSON_VALUE,
                schema = Schema(implementation = ProblemDetail::class),
            ),
        ],
    )
    @ApiResponse(
        responseCode = "409",
        description = "`code`: `termsVersionChanged` (read the state again) or `alreadyRegistered`.",
        content = [
            Content(
                mediaType = MediaType.APPLICATION_PROBLEM_JSON_VALUE,
                schema = Schema(implementation = ProblemDetail::class),
            ),
        ],
    )
    fun signUp(
        @RequestBody body: SignUpRequest,
        request: HttpServletRequest,
        response: HttpServletResponse,
    ): MeResponse {
        val pending = pendings.get(request) ?: throw AccountException(AccountError.NO_PENDING_IDENTITY)
        val member =
            try {
                signups.complete(pending, body.termsVersion, body.ageConfirmed, body.displayName)
            } catch (e: AccountException) {
                // Closed: nobody but the admin may sign up, so the subject is not kept (spec 3.1).
                if (e.error == AccountError.SIGNUP_CLOSED) pendings.clear(request)
                throw e
            }

        // What the framework does after a login, in the same order (plan step 5, section 5).
        pendings.clear(request)
        MemberLogin.renewSession(request)
        memberLogin.logIn(request, response, member.id!!, member.role)
        // A new token for the new login. The screen's next GET gets one.
        csrfTokens.saveToken(null, request, response)
        return members.me(member.id!!)!!
    }
}
