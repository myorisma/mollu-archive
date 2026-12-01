package mollu.archive.account

import io.swagger.v3.oas.annotations.media.Content
import io.swagger.v3.oas.annotations.media.Schema
import io.swagger.v3.oas.annotations.responses.ApiResponse
import mollu.archive.security.CurrentMember
import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication
import org.springframework.http.MediaType
import org.springframework.http.ProblemDetail
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PatchMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RestController

/** The logged-in member's own account (plan step 5, section 6). Members only (SecurityConfig). */
@RestController
@RequestMapping("/api/v1")
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
class MeController(
    private val members: MemberService,
    private val current: CurrentMember,
) {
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
        description = "The display name is changed.",
        content = [Content(schema = Schema(implementation = MeResponse::class))],
    )
    @ApiResponse(
        responseCode = "400",
        description = "`code`: `invalidDisplayName`. Without a `code`: the body is not readable.",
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
    ): MeResponse = members.rename(memberId(), body.displayName) ?: throw AccountException(AccountError.NOT_A_MEMBER)

    private fun memberId(): Long = current.id() ?: throw AccountException(AccountError.NOT_A_MEMBER)
}
