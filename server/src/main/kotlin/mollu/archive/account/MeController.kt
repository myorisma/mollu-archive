package mollu.archive.account

import io.swagger.v3.oas.annotations.media.Content
import io.swagger.v3.oas.annotations.media.Schema
import io.swagger.v3.oas.annotations.responses.ApiResponse
import jakarta.servlet.http.HttpServletRequest
import jakarta.servlet.http.HttpServletResponse
import mollu.archive.security.AuthClock
import mollu.archive.security.CurrentMember
import mollu.archive.security.LinkIntent
import mollu.archive.security.ReturnAddress
import org.slf4j.LoggerFactory
import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication
import org.springframework.http.HttpStatus
import org.springframework.http.MediaType
import org.springframework.http.ProblemDetail
import org.springframework.security.core.context.SecurityContextHolder
import org.springframework.security.web.csrf.CsrfTokenRepository
import org.springframework.session.FindByIndexNameSessionRepository
import org.springframework.session.Session
import org.springframework.web.bind.annotation.DeleteMapping
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PatchMapping
import org.springframework.web.bind.annotation.PathVariable
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.PutMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.ResponseStatus
import org.springframework.web.bind.annotation.RestController

/**
 * The logged-in member's own account (plan step 5, section 6; spec 8, step 13): the display name
 * and the 명함's fields, linking and unlinking a social account, and leaving the service. Members
 * only (SecurityConfig).
 */
@RestController
@RequestMapping("/api/v1")
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
class MeController(
    private val members: MemberService,
    private val settings: AccountSettings,
    private val current: CurrentMember,
    private val clock: AuthClock,
    private val sessions: FindByIndexNameSessionRepository<out Session>,
    private val csrfTokens: CsrfTokenRepository,
) {
    private val log = LoggerFactory.getLogger(javaClass)

    @GetMapping("/me")
    @ApiResponse(
        responseCode = "200",
        description = "The member's display name, role, join time and linked logins.",
        content = [Content(schema = Schema(implementation = MeResponse::class))],
    )
    @ApiResponse(
        responseCode = "401",
        description = "`code`: `unauthenticated`. Not logged in as a member.",
        content = [
            Content(
                mediaType = MediaType.APPLICATION_PROBLEM_JSON_VALUE,
                schema = Schema(implementation = ProblemDetail::class),
            ),
        ],
    )
    fun me(): MeResponse = members.me(memberId()) ?: throw AccountException(AccountError.NOT_A_MEMBER)

    @PatchMapping("/me")
    @ApiResponse(
        responseCode = "200",
        description = "The fields sent are changed; the others are as they were.",
        content = [Content(schema = Schema(implementation = MeResponse::class))],
    )
    @ApiResponse(
        responseCode = "400",
        description =
            "`code`: `invalidDisplayName`, `invalidMemberCode`, `invalidNamecardLine` or " +
                "`studentNotFound` (the first field that breaks its rule; nothing is changed). Without a `code`: " +
                "the body is not readable (an unknown background or line mode included).",
        content = [
            Content(
                mediaType = MediaType.APPLICATION_PROBLEM_JSON_VALUE,
                schema = Schema(implementation = ProblemDetail::class),
            ),
        ],
    )
    @ApiResponse(
        responseCode = "401",
        description = "`code`: `unauthenticated`. Not logged in as a member.",
        content = [
            Content(
                mediaType = MediaType.APPLICATION_PROBLEM_JSON_VALUE,
                schema = Schema(implementation = ProblemDetail::class),
            ),
        ],
    )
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
    fun updateMe(
        @RequestBody body: UpdateMeRequest,
    ): MeResponse = members.update(memberId(), body) ?: throw AccountException(AccountError.NOT_A_MEMBER)

    /**
     * Saves fields of one server's game profile (plan 2026-12-22 5.1). Refused under 쓰기 정지, as the
     * board shows them to others (WriteSuspensionFilter).
     */
    @PutMapping("/me/game-profiles/{server}")
    @ApiResponse(
        responseCode = "200",
        description = "The fields sent are saved; the others are as they were.",
        content = [Content(schema = Schema(implementation = MeResponse::class))],
    )
    @ApiResponse(
        responseCode = "400",
        description = "`code`: `invalidFriendCode` or `invalidIngameNickname` (nothing is changed).",
        content = [
            Content(
                mediaType = MediaType.APPLICATION_PROBLEM_JSON_VALUE,
                schema = Schema(implementation = ProblemDetail::class),
            ),
        ],
    )
    @ApiResponse(
        responseCode = "401",
        description = "`code`: `unauthenticated`. Not logged in as a member.",
        content = [
            Content(
                mediaType = MediaType.APPLICATION_PROBLEM_JSON_VALUE,
                schema = Schema(implementation = ProblemDetail::class),
            ),
        ],
    )
    @ApiResponse(
        responseCode = "403",
        description = "`code`: `writeSuspended` or `csrf`.",
        content = [
            Content(
                mediaType = MediaType.APPLICATION_PROBLEM_JSON_VALUE,
                schema = Schema(implementation = ProblemDetail::class),
            ),
        ],
    )
    @ApiResponse(
        responseCode = "404",
        description = "`code`: `gameProfileNotFound`. The server is not `kr` or `jp`.",
        content = [
            Content(
                mediaType = MediaType.APPLICATION_PROBLEM_JSON_VALUE,
                schema = Schema(implementation = ProblemDetail::class),
            ),
        ],
    )
    fun putGameProfile(
        @PathVariable server: String,
        @RequestBody body: GameProfileRequest,
    ): MeResponse =
        members.putGameProfile(memberId(), server, body) ?: throw AccountException(AccountError.NOT_A_MEMBER)

    /** Empties one field of a game profile; open under 쓰기 정지, as it only shows less (plan 14, R12). */
    @DeleteMapping("/me/game-profiles/{server}/{field}")
    @ApiResponse(
        responseCode = "200",
        description = "The field is empty now, also when it was.",
        content = [Content(schema = Schema(implementation = MeResponse::class))],
    )
    @ApiResponse(
        responseCode = "401",
        description = "`code`: `unauthenticated`. Not logged in as a member.",
        content = [
            Content(
                mediaType = MediaType.APPLICATION_PROBLEM_JSON_VALUE,
                schema = Schema(implementation = ProblemDetail::class),
            ),
        ],
    )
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
    @ApiResponse(
        responseCode = "404",
        description =
            "`code`: `gameProfileNotFound`. The server is not `kr` or `jp`, or the field not " +
                "`friendCode` or `ingameNickname`.",
        content = [
            Content(
                mediaType = MediaType.APPLICATION_PROBLEM_JSON_VALUE,
                schema = Schema(implementation = ProblemDetail::class),
            ),
        ],
    )
    fun clearGameProfileField(
        @PathVariable server: String,
        @PathVariable field: String,
    ): MeResponse =
        members.clearGameProfileField(memberId(), server, field) ?: throw AccountException(AccountError.NOT_A_MEMBER)

    /** Turns 프로필 공개 on (plan 5.1, D9); refused under 쓰기 정지 (WriteSuspensionFilter). */
    @PutMapping("/me/profile-public")
    @ApiResponse(
        responseCode = "200",
        description = "프로필 공개 is on, also when it was.",
        content = [Content(schema = Schema(implementation = MeResponse::class))],
    )
    @ApiResponse(
        responseCode = "401",
        description = "`code`: `unauthenticated`. Not logged in as a member.",
        content = [
            Content(
                mediaType = MediaType.APPLICATION_PROBLEM_JSON_VALUE,
                schema = Schema(implementation = ProblemDetail::class),
            ),
        ],
    )
    @ApiResponse(
        responseCode = "403",
        description = "`code`: `writeSuspended` or `csrf`.",
        content = [
            Content(
                mediaType = MediaType.APPLICATION_PROBLEM_JSON_VALUE,
                schema = Schema(implementation = ProblemDetail::class),
            ),
        ],
    )
    fun turnProfilePublicOn(): MeResponse =
        members.setProfilePublic(memberId(), true) ?: throw AccountException(AccountError.NOT_A_MEMBER)

    /** Turns 프로필 공개 off; open under 쓰기 정지, as it only shows less (plan 14, R12). */
    @DeleteMapping("/me/profile-public")
    @ApiResponse(
        responseCode = "200",
        description = "프로필 공개 is off, also when it was.",
        content = [Content(schema = Schema(implementation = MeResponse::class))],
    )
    @ApiResponse(
        responseCode = "401",
        description = "`code`: `unauthenticated`. Not logged in as a member.",
        content = [
            Content(
                mediaType = MediaType.APPLICATION_PROBLEM_JSON_VALUE,
                schema = Schema(implementation = ProblemDetail::class),
            ),
        ],
    )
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
    fun turnProfilePublicOff(): MeResponse =
        members.setProfilePublic(memberId(), false) ?: throw AccountException(AccountError.NOT_A_MEMBER)

    /** Closes the 닉네임 초기화 notice (spec 8, 11.4); open under 쓰기 정지, as it changes no name. */
    @DeleteMapping("/me/display-name-reset")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @ApiResponse(responseCode = "204", description = "No reset notice waits now, also when none did.")
    @ApiResponse(
        responseCode = "401",
        description = "`code`: `unauthenticated`. Not logged in as a member.",
        content = [
            Content(
                mediaType = MediaType.APPLICATION_PROBLEM_JSON_VALUE,
                schema = Schema(implementation = ProblemDetail::class),
            ),
        ],
    )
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
    fun closeDisplayNameReset() = members.closeDisplayNameReset(memberId())

    /**
     * Starts linking a social account (spec 8): records the link intent in the session and gives
     * the start address, which the screen opens in the same tab. A POST with the CSRF header, never
     * a GET: a GET would let another site link its own provider account to the visitor's account.
     */
    @PostMapping("/me/identities/{provider}/link")
    @ApiResponse(
        responseCode = "200",
        description = "The link intent is recorded (10 minutes, one use); `location` starts it.",
        content = [Content(schema = Schema(implementation = LinkStartResponse::class))],
    )
    @ApiResponse(
        responseCode = "400",
        description = "`code`: `providerOff`. The provider is not on (or is no provider).",
        content = [
            Content(
                mediaType = MediaType.APPLICATION_PROBLEM_JSON_VALUE,
                schema = Schema(implementation = ProblemDetail::class),
            ),
        ],
    )
    @ApiResponse(
        responseCode = "401",
        description = "`code`: `unauthenticated`. Not logged in as a member.",
        content = [
            Content(
                mediaType = MediaType.APPLICATION_PROBLEM_JSON_VALUE,
                schema = Schema(implementation = ProblemDetail::class),
            ),
        ],
    )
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
    @ApiResponse(
        responseCode = "409",
        description = "`code`: `providerAlreadyLinked`. The member has a login of this provider already.",
        content = [
            Content(
                mediaType = MediaType.APPLICATION_PROBLEM_JSON_VALUE,
                schema = Schema(implementation = ProblemDetail::class),
            ),
        ],
    )
    fun startLink(
        @PathVariable provider: String,
        request: HttpServletRequest,
    ): LinkStartResponse {
        val memberId = memberId()
        val chosen = settings.checkLinkStart(memberId, provider)
        LinkIntent.remember(request, chosen, memberId, clock.now())
        return LinkStartResponse("/oauth2/authorization/${chosen.code}?${ReturnAddress.PARAMETER}=$LINK_PAGE")
    }

    @DeleteMapping("/me/identities/{provider}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @ApiResponse(responseCode = "204", description = "The login is unlinked. The session stays.")
    @ApiResponse(
        responseCode = "401",
        description = "`code`: `unauthenticated`. Not logged in as a member.",
        content = [
            Content(
                mediaType = MediaType.APPLICATION_PROBLEM_JSON_VALUE,
                schema = Schema(implementation = ProblemDetail::class),
            ),
        ],
    )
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
    @ApiResponse(
        responseCode = "404",
        description = "`code`: `identityNotFound`. The member has no login of this provider.",
        content = [
            Content(
                mediaType = MediaType.APPLICATION_PROBLEM_JSON_VALUE,
                schema = Schema(implementation = ProblemDetail::class),
            ),
        ],
    )
    @ApiResponse(
        responseCode = "409",
        description =
            "`code`: `lastSocialAccount`, the last social login stays (passkeys do not count); " +
                "`adminIdentity`, the login that makes the admin stays.",
        content = [
            Content(
                mediaType = MediaType.APPLICATION_PROBLEM_JSON_VALUE,
                schema = Schema(implementation = ProblemDetail::class),
            ),
        ],
    )
    fun unlink(
        @PathVariable provider: String,
    ) = settings.unlink(memberId(), provider)

    /**
     * Leaves the service (spec 6.6). Every session of the member ends, this one included, and the
     * CSRF token goes with it.
     */
    @DeleteMapping("/me")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @ApiResponse(responseCode = "204", description = "The member and their data are deleted; the session ends.")
    @ApiResponse(
        responseCode = "401",
        description = "`code`: `unauthenticated`. Not logged in as a member.",
        content = [
            Content(
                mediaType = MediaType.APPLICATION_PROBLEM_JSON_VALUE,
                schema = Schema(implementation = ProblemDetail::class),
            ),
        ],
    )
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
    fun withdraw(
        request: HttpServletRequest,
        response: HttpServletResponse,
    ) {
        val memberId = memberId()
        settings.withdraw(memberId)
        // This session first, through the request, so that it is not written back when the request
        // ends; then the member's sessions elsewhere.
        request.getSession(false)?.invalidate()
        sessions.findByPrincipalName(memberId.toString()).keys.forEach(sessions::deleteById)
        SecurityContextHolder.getContextHolderStrategy().clearContext()
        csrfTokens.saveToken(null, request, response)
        log.info("Member left the service")
    }

    private fun memberId(): Long = current.id() ?: throw AccountException(AccountError.NOT_A_MEMBER)

    companion object {
        /** Where a link comes back to: 내 정보 (spec 8). */
        const val LINK_PAGE = "/me"
    }
}
