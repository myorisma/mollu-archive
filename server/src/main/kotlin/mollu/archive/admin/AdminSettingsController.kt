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
    /** 조력자 찾기 (assist board plan 14 R2): 빌려줘요 posts a member may have per server. */
    val assistLendMax: Int,
    /** 구해요 posts a member may have per server. */
    val assistSeekMax: Int,
    /** Members with a pending report that auto-hide a post. */
    val assistReportThreshold: Int,
) {
    constructor(row: AppSettings) : this(
        signupOpen = row.signupOpen,
        assistLendMax = row.assistLendMax.toInt(),
        assistSeekMax = row.assistSeekMax.toInt(),
        assistReportThreshold = row.assistReportThreshold.toInt(),
    )
}

/**
 * Only the fields given change; null or left out keeps the value. None given is 400
 * `invalidSettings`; an assist number that is not 1 to 100 is 400 `invalidAssistSettings`.
 */
data class AdminSettingsRequest(
    val signupOpen: Boolean? = null,
    val assistLendMax: Int? = null,
    val assistSeekMax: Int? = null,
    val assistReportThreshold: Int? = null,
)

/**
 * The app's settings for the admin (plan step 5, section 6; spec 7 `/admin/settings`). Changing
 * them (`PUT`, gates plan P3) logs one `moderation_actions` row per real change: `setSignupOpen`
 * with the reason `open` or `closed`, `setAssistSetting` with "{column} {old} → {new}".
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
    fun adminSettings(): AdminSettingsResponse = AdminSettingsResponse(settings.findById(AppSettings.ID).orElseThrow())

    @PutMapping("/settings")
    @ApiResponse(
        responseCode = "200",
        description = "The settings as they are now.",
        content = [Content(schema = Schema(implementation = AdminSettingsResponse::class))],
    )
    @ApiResponse(
        responseCode = "400",
        description =
            "`code`: `invalidSettings`: no setting is given; `invalidAssistSettings`: an assist number is not a " +
                "whole number from 1 to 100. Nothing is saved.",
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
        val assist = listOf(body.assistLendMax, body.assistSeekMax, body.assistReportThreshold)
        if (body.signupOpen == null && assist.all { it == null }) throw AccountException(AccountError.INVALID_SETTINGS)
        if (assist.any { it != null && it !in 1..AppSettings.ASSIST_MAX }) {
            throw AccountException(AccountError.INVALID_ASSIST_SETTINGS)
        }
        val row = settings.findById(AppSettings.ID).orElseThrow()
        var changed = false
        val admin by lazy { current.id() ?: throw AccountException(AccountError.NOT_A_MEMBER) }
        val open = body.signupOpen
        if (open != null && row.signupOpen != open) {
            row.signupOpen = open
            changed = true
            log.untargeted(admin, SIGNUP_TEXT, SET_SIGNUP_OPEN, if (open) "open" else "closed")
        }

        /** [wanted] when it is given and differs from [now], logged; else [now]. */
        fun assistNumber(
            column: String,
            now: Short,
            wanted: Int?,
        ): Short {
            if (wanted == null || wanted == now.toInt()) return now
            changed = true
            log.untargeted(admin, ASSIST_TEXT, SET_ASSIST_SETTING, "$column $now → $wanted")
            return wanted.toShort()
        }
        row.assistLendMax = assistNumber("assist_lend_max", row.assistLendMax, body.assistLendMax)
        row.assistSeekMax = assistNumber("assist_seek_max", row.assistSeekMax, body.assistSeekMax)
        row.assistReportThreshold =
            assistNumber("assist_report_threshold", row.assistReportThreshold, body.assistReportThreshold)
        if (changed) row.updatedAt = clock.now()
        return AdminSettingsResponse(row)
    }

    private companion object {
        const val SET_SIGNUP_OPEN = "setSignupOpen"
        const val SIGNUP_TEXT = "가입"
        const val SET_ASSIST_SETTING = "setAssistSetting"
        const val ASSIST_TEXT = "조력자 찾기 설정"
    }
}
