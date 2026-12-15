package mollu.archive.admin

import io.swagger.v3.oas.annotations.media.Content
import io.swagger.v3.oas.annotations.media.Schema
import io.swagger.v3.oas.annotations.responses.ApiResponse
import mollu.archive.account.AccountError
import mollu.archive.account.AccountException
import mollu.archive.account.AppSettings
import mollu.archive.account.AppSettingsRepository
import mollu.archive.security.AuthClock
import mollu.archive.security.CurrentMember
import mollu.archive.security.SecurityConfig
import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication
import org.springframework.http.MediaType
import org.springframework.http.ProblemDetail
import org.springframework.security.access.prepost.PreAuthorize
import org.springframework.transaction.annotation.Transactional
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PutMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RestController

data class AdminSettingsResponse(
    val signupOpen: Boolean,
)

data class AdminSettingsRequest(
    /** Required: null or left out is 400 `invalidSettings`. */
    val signupOpen: Boolean? = null,
)

/**
 * The app's settings for the admin (plan step 5, section 6; spec 7 `/admin/settings`). Changing
 * them (`PUT`, gates plan P3) logs one `moderation_actions` row per real change, `setSignupOpen`
 * with the reason `open` or `closed`.
 *
 * The request rules allow every path under `/api/v1/admin` to admins only already. Method security says it a
 * second time here, so a mistake in one of the two does not open it.
 */
@RestController
@RequestMapping("/api/v1/admin")
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
@PreAuthorize("hasRole('${SecurityConfig.ADMIN}')")
class AdminSettingsController(
    private val settings: AppSettingsRepository,
    private val current: CurrentMember,
    private val clock: AuthClock,
    private val log: ModerationLog,
) {
    @GetMapping("/settings")
    @ApiResponse(
        responseCode = "200",
        description = "The settings.",
        content = [Content(schema = Schema(implementation = AdminSettingsResponse::class))],
    )
    @ApiResponse(
        responseCode = "401",
        description = "`code`: `unauthenticated`.",
        content = [
            Content(
                mediaType = MediaType.APPLICATION_PROBLEM_JSON_VALUE,
                schema = Schema(implementation = ProblemDetail::class),
            ),
        ],
    )
    @ApiResponse(
        responseCode = "403",
        description = "`code`: `forbidden`. Not the admin.",
        content = [
            Content(
                mediaType = MediaType.APPLICATION_PROBLEM_JSON_VALUE,
                schema = Schema(implementation = ProblemDetail::class),
            ),
        ],
    )
    fun adminSettings(): AdminSettingsResponse =
        AdminSettingsResponse(signupOpen = settings.findById(AppSettings.ID).orElseThrow().signupOpen)

    @PutMapping("/settings")
    @ApiResponse(
        responseCode = "200",
        description = "The settings as they are now.",
        content = [Content(schema = Schema(implementation = AdminSettingsResponse::class))],
    )
    @ApiResponse(
        responseCode = "400",
        description = "`code`: `invalidSettings`: `signupOpen` is left out or null.",
        content = [
            Content(
                mediaType = MediaType.APPLICATION_PROBLEM_JSON_VALUE,
                schema = Schema(implementation = ProblemDetail::class),
            ),
        ],
    )
    @ApiResponse(
        responseCode = "403",
        description = "`code`: `forbidden` (not the admin) or `csrf`.",
        content = [
            Content(
                mediaType = MediaType.APPLICATION_PROBLEM_JSON_VALUE,
                schema = Schema(implementation = ProblemDetail::class),
            ),
        ],
    )
    @Transactional
    fun changeAdminSettings(
        @RequestBody body: AdminSettingsRequest,
    ): AdminSettingsResponse {
        val open = body.signupOpen ?: throw AccountException(AccountError.INVALID_SETTINGS)
        val row = settings.findById(AppSettings.ID).orElseThrow()
        if (row.signupOpen != open) {
            row.signupOpen = open
            row.updatedAt = clock.now()
            val admin = current.id() ?: throw AccountException(AccountError.NOT_A_MEMBER)
            log.untargeted(admin, SIGNUP_TEXT, SET_SIGNUP_OPEN, if (open) "open" else "closed")
        }
        return AdminSettingsResponse(signupOpen = row.signupOpen)
    }

    private companion object {
        const val SET_SIGNUP_OPEN = "setSignupOpen"
        const val SIGNUP_TEXT = "가입"
    }
}
