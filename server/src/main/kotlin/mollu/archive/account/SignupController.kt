package mollu.archive.account

import io.swagger.v3.oas.annotations.media.Content
import io.swagger.v3.oas.annotations.media.Schema
import io.swagger.v3.oas.annotations.responses.ApiResponse
import jakarta.servlet.http.HttpServletRequest
import jakarta.servlet.http.HttpServletResponse
import mollu.archive.security.AuthClock
import mollu.archive.security.MemberLogin
import mollu.archive.security.SignInProviders
import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication
import org.springframework.http.HttpStatus
import org.springframework.http.MediaType
import org.springframework.http.ProblemDetail
import org.springframework.security.web.csrf.CsrfTokenRepository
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
) {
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
    fun signupStatus(request: HttpServletRequest): SignupStatusResponse =
        SignupStatusResponse(
            signupOpen = signups.signupOpen(),
            termsVersion = clock.termsVersion(),
            pending = pendings.get(request)?.let { PendingIdentityResponse(it.provider, it.reason) },
            providers = providers.enabled,
        )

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
        request.changeSessionId()
        memberLogin.logIn(request, response, member.id!!, member.role)
        // A new token for the new login. The screen's next GET gets one.
        csrfTokens.saveToken(null, request, response)
        return members.me(member.id!!)!!
    }
}
