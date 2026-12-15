package mollu.archive.report

import io.swagger.v3.oas.annotations.media.Content
import io.swagger.v3.oas.annotations.media.Schema
import io.swagger.v3.oas.annotations.responses.ApiResponse
import mollu.archive.account.AccountError
import mollu.archive.account.AccountException
import mollu.archive.admin.AdminMemberController
import mollu.archive.admin.RemoveCardPictureResponse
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

/** A member's report (spec 8 `POST /tactics/{publicId}/reports`, 11.4). */
@RestController
@RequestMapping("/api/v1/tactics")
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
class ReportController(
    private val reports: ReportService,
    private val current: CurrentMember,
) {
    @PostMapping("/{publicId}/reports")
    @ResponseStatus(HttpStatus.CREATED)
    @ApiResponse(responseCode = "201", description = "Reported. The author is never told who reported.")
    @ApiResponse(
        responseCode = "400",
        description =
            "`code`: `invalidReport` (no known reason, a note over 500, or `other` without a note), " +
                "or `cannotReportOwn` (the author's own tactic).",
        content = [Content(mediaType = PROBLEM, schema = Schema(implementation = ProblemDetail::class))],
    )
    @ApiResponse(
        responseCode = "403",
        description = "`code`: `writeSuspended` or `csrf`.",
        content = [Content(mediaType = PROBLEM, schema = Schema(implementation = ProblemDetail::class))],
    )
    @ApiResponse(
        responseCode = "404",
        description = "`code`: `tacticNotFound`: no tactic the member may read.",
        content = [Content(mediaType = PROBLEM, schema = Schema(implementation = ProblemDetail::class))],
    )
    @ApiResponse(
        responseCode = "409",
        description = "`code`: `alreadyReported`: the member's report on it is still pending.",
        content = [Content(mediaType = PROBLEM, schema = Schema(implementation = ProblemDetail::class))],
    )
    fun reportTactic(
        @PathVariable publicId: String,
        @RequestBody body: ReportRequest,
    ) {
        val viewer = current.viewer() ?: throw AccountException(AccountError.NOT_A_MEMBER)
        reports.report(publicId, viewer, body)
    }
}

/**
 * The admin's 신고 screen (spec 7, 8 `/admin/reports`, `/admin/tactics/{publicId}/hide`,
 * `/unhide`, 11.4; design 59.2). Admins only, with CSRF, as every `/api/v1/admin` path.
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

    @PostMapping("/reports/{id}/dismiss")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @ApiResponse(
        responseCode = "204",
        description = "Every pending report of that tactic is `rejected`; logged when any was.",
    )
    @ApiResponse(
        responseCode = "404",
        description = "`code`: `reportNotFound`.",
        content = [Content(mediaType = PROBLEM, schema = Schema(implementation = ProblemDetail::class))],
    )
    fun dismissReport(
        @PathVariable id: Long,
    ) = reports.dismiss(id, adminId())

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

    @PostMapping("/reports/{id}/card-pictures/{pictureId}/remove")
    @ApiResponse(
        responseCode = "200",
        description = "Removed with its family, as `/admin/card-pictures/remove`; the reason is logged with the count.",
        content = [Content(schema = Schema(implementation = RemoveCardPictureResponse::class))],
    )
    @ApiResponse(
        responseCode = "400",
        description = "`code`: `invalidReason`.",
        content = [Content(mediaType = PROBLEM, schema = Schema(implementation = ProblemDetail::class))],
    )
    @ApiResponse(
        responseCode = "404",
        description = "`code`: `reportNotFound` or `pictureNotFound` (no live picture of the reported tactic).",
        content = [Content(mediaType = PROBLEM, schema = Schema(implementation = ProblemDetail::class))],
    )
    fun removeReportedPicture(
        @PathVariable id: Long,
        @PathVariable pictureId: String,
        @RequestBody body: SuspensionRequest,
    ): RemoveCardPictureResponse =
        RemoveCardPictureResponse(reports.removePicture(id, pictureId, adminId(), AdminMemberController.reasonOf(body)))

    private fun adminId(): Long = current.id() ?: throw AccountException(AccountError.NOT_A_MEMBER)
}
