package mollu.archive.report

import io.swagger.v3.oas.annotations.media.Content
import io.swagger.v3.oas.annotations.media.Schema
import io.swagger.v3.oas.annotations.responses.ApiResponse
import mollu.archive.account.AccountError
import mollu.archive.account.AccountException
import mollu.archive.admin.AdminMemberController
import mollu.archive.admin.SuspensionRequest
import mollu.archive.security.CurrentMember
import mollu.archive.security.SecurityConfig
import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication
import org.springframework.http.HttpStatus
import org.springframework.http.MediaType
import org.springframework.http.ProblemDetail
import org.springframework.security.access.prepost.PreAuthorize
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PathVariable
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RequestParam
import org.springframework.web.bind.annotation.ResponseStatus
import org.springframework.web.bind.annotation.RestController

private const val PROBLEM = MediaType.APPLICATION_PROBLEM_JSON_VALUE

/**
 * The admin's 지난 신고 list, read-only from Step 11k, and hiding (spec 7, 8 `/admin/reports`,
 * `/admin/tactics/{publicId}/hide`, `/unhide`, 11.4; design 59.2, 66.6): new reports are 제안/문의
 * and the admin hides from the read screen. Admins only, with CSRF, as every `/api/v1/admin` path.
 */
@RestController
@RequestMapping("/api/v1/admin")
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
@PreAuthorize("hasRole('${SecurityConfig.ADMIN}')")
class AdminReportController(
    private val reports: ReportService,
    private val current: CurrentMember,
) {
    @GetMapping("/reports")
    @ApiResponse(
        responseCode = "200",
        description = "Per tactic, its reports of the status; `hidden` lists the tactics hidden now.",
        content = [Content(schema = Schema(implementation = AdminReportsResponse::class))],
    )
    @ApiResponse(
        responseCode = "400",
        description = "`code`: `invalidFilter`.",
        content = [Content(mediaType = PROBLEM, schema = Schema(implementation = ProblemDetail::class))],
    )
    @ApiResponse(
        responseCode = "403",
        description = "`code`: `forbidden`.",
        content = [Content(mediaType = PROBLEM, schema = Schema(implementation = ProblemDetail::class))],
    )
    fun adminReports(
        @RequestParam(defaultValue = "pending") status: String,
    ): AdminReportsResponse = reports.list(status)

    @PostMapping("/tactics/{publicId}/hide")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @ApiResponse(
        responseCode = "204",
        description = "Hidden, its pending reports `hidden`; nothing changes when it was hidden already.",
    )
    @ApiResponse(
        responseCode = "400",
        description = "`code`: `invalidReason` (1-500 characters, shown to the author verbatim).",
        content = [Content(mediaType = PROBLEM, schema = Schema(implementation = ProblemDetail::class))],
    )
    @ApiResponse(
        responseCode = "404",
        description = "`code`: `tacticNotFound`: none, or a private one, which the admin does not read.",
        content = [Content(mediaType = PROBLEM, schema = Schema(implementation = ProblemDetail::class))],
    )
    fun hideTactic(
        @PathVariable publicId: String,
        @RequestBody body: SuspensionRequest,
    ) = reports.hide(publicId, adminId(), AdminMemberController.reasonOf(body))

    @PostMapping("/tactics/{publicId}/unhide")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @ApiResponse(
        responseCode = "204",
        description = "Shown again and the reason cleared; nothing changes when it was not hidden.",
    )
    @ApiResponse(
        responseCode = "404",
        description = "`code`: `tacticNotFound`.",
        content = [Content(mediaType = PROBLEM, schema = Schema(implementation = ProblemDetail::class))],
    )
    fun unhideTactic(
        @PathVariable publicId: String,
    ) = reports.unhide(publicId, adminId())

    private fun adminId(): Long = current.id() ?: throw AccountException(AccountError.NOT_A_MEMBER)
}
