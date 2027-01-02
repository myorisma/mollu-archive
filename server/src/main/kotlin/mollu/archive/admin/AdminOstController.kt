package mollu.archive.admin

import io.swagger.v3.oas.annotations.media.Schema
import io.swagger.v3.oas.annotations.responses.ApiResponse
import mollu.archive.ost.OstDraft
import mollu.archive.ost.OstDrafts
import mollu.archive.ost.OstHiddenRequest
import mollu.archive.ost.OstListResponse
import mollu.archive.ost.OstSaveResponse
import mollu.archive.schedule.ScheduleAdminProblem
import mollu.archive.schedule.ScheduleException
import mollu.archive.schedule.ScheduleJsonErrors
import mollu.archive.schedule.ScheduleProblemCode
import mollu.archive.security.SecurityConfig
import org.jooq.DSLContext
import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication
import org.springframework.http.HttpStatus
import org.springframework.http.MediaType
import org.springframework.http.ProblemDetail
import org.springframework.http.ResponseEntity
import org.springframework.http.converter.HttpMessageNotReadableException
import org.springframework.security.access.prepost.PreAuthorize
import org.springframework.transaction.annotation.Isolation
import org.springframework.transaction.annotation.Transactional
import org.springframework.transaction.interceptor.TransactionAspectSupport
import org.springframework.web.bind.annotation.DeleteMapping
import org.springframework.web.bind.annotation.ExceptionHandler
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PathVariable
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.PutMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.ResponseStatus
import org.springframework.web.bind.annotation.RestController
import java.time.Instant
import java.time.temporal.ChronoUnit
import io.swagger.v3.oas.annotations.media.Content as MediaContent

/**
 * The OST entry (plan 2026-12-26-ost-menu 8, 11 O1): check a pasted draft (one album or one group of
 * songs), save it, list and delete the saved ones by name, and hide one album, track or video, or all of
 * MO2's at once. Admins only, with CSRF on the writes, as AdminScheduleController. The bodies are read by
 * the strict schedule mapper; only the checked values are stored.
 */
@RestController
@RequestMapping("/api/v1/admin/ost")
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
@PreAuthorize("hasRole('${SecurityConfig.ADMIN}')")
class AdminOstController(
    dsl: DSLContext,
) {
    private val drafts = OstDrafts(dsl)

    @PostMapping("/preview")
    @ApiResponse(
        responseCode = "200",
        description =
            "The draft as a save would store it, with the ids and hidden marks a draft of the same name keeps. " +
                "Nothing is stored.",
        content = [MediaContent(schema = Schema(implementation = OstSaveResponse::class))],
    )
    @ApiResponse(
        responseCode = "400",
        description = "`code`: `ostRejected`, with `errors`.",
        content = [
            MediaContent(
                mediaType = PROBLEM_JSON,
                schema = Schema(implementation = ScheduleAdminProblem::class),
            ),
        ],
    )
    @ApiResponse(
        responseCode = "403",
        description = "`code`: `forbidden` (not the admin) or `csrf`.",
        content = [MediaContent(mediaType = PROBLEM_JSON, schema = Schema(implementation = ProblemDetail::class))],
    )
    @Transactional
    fun previewOst(
        @RequestBody body: OstDraft,
    ): OstSaveResponse {
        val answer = store(body)
        // The save ran only to show its result.
        TransactionAspectSupport.currentTransactionStatus().setRollbackOnly()
        return answer
    }

    @PutMapping
    @ApiResponse(
        responseCode = "200",
        description =
            "Saved: the draft of the same `name` was updated in place (tracks by position, videos by ID); " +
                "its hidden marks and daily rows stay.",
        content = [MediaContent(schema = Schema(implementation = OstSaveResponse::class))],
    )
    @ApiResponse(
        responseCode = "400",
        description = "`code`: `ostRejected`, with `errors`. Nothing changed.",
        content = [
            MediaContent(
                mediaType = PROBLEM_JSON,
                schema = Schema(implementation = ScheduleAdminProblem::class),
            ),
        ],
    )
    @ApiResponse(
        responseCode = "403",
        description = "`code`: `forbidden` (not the admin) or `csrf`.",
        content = [MediaContent(mediaType = PROBLEM_JSON, schema = Schema(implementation = ProblemDetail::class))],
    )
    @Transactional
    fun saveOst(
        @RequestBody body: OstDraft,
    ): OstSaveResponse = store(body)

    @GetMapping
    @ApiResponse(
        responseCode = "200",
        description = "Every saved draft, by name, and the MO2 switch.",
        content = [MediaContent(schema = Schema(implementation = OstListResponse::class))],
    )
    @ApiResponse(
        responseCode = "403",
        description = "`code`: `forbidden`. Not the admin.",
        content = [MediaContent(mediaType = PROBLEM_JSON, schema = Schema(implementation = ProblemDetail::class))],
    )
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    fun listOst(): OstListResponse = OstListResponse(drafts.groups(), drafts.mo2Hidden())

    @DeleteMapping("/groups/{name}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @ApiResponse(
        responseCode = "204",
        description = "The draft, its tracks and videos are deleted; past daily rows stay, with no track.",
    )
    @ApiResponse(
        responseCode = "404",
        description = "`code`: `ostNotFound`.",
        content = [
            MediaContent(
                mediaType = PROBLEM_JSON,
                schema = Schema(implementation = ScheduleAdminProblem::class),
            ),
        ],
    )
    @ApiResponse(
        responseCode = "403",
        description = "`code`: `forbidden` (not the admin) or `csrf`.",
        content = [MediaContent(mediaType = PROBLEM_JSON, schema = Schema(implementation = ProblemDetail::class))],
    )
    @Transactional
    fun deleteOst(
        @PathVariable name: String,
    ) {
        drafts.lock()
        if (!drafts.delete(name)) throw ScheduleException(ScheduleProblemCode.OST_NOT_FOUND)
    }

    @PutMapping("/groups/{name}/hidden")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @ApiResponse(responseCode = "204", description = "The album or group of songs is hidden or shown.")
    @ApiResponse(
        responseCode = "404",
        description = "`code`: `ostNotFound`.",
        content = [
            MediaContent(
                mediaType = PROBLEM_JSON,
                schema = Schema(implementation = ScheduleAdminProblem::class),
            ),
        ],
    )
    @ApiResponse(
        responseCode = "403",
        description = "`code`: `forbidden` (not the admin) or `csrf`.",
        content = [MediaContent(mediaType = PROBLEM_JSON, schema = Schema(implementation = ProblemDetail::class))],
    )
    @Transactional
    fun hideOstGroup(
        @PathVariable name: String,
        @RequestBody body: OstHiddenRequest,
    ) = drafts.hideGroup(name, body.hidden)

    @PutMapping("/tracks/{id}/hidden")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @ApiResponse(responseCode = "204", description = "The track is hidden or shown.")
    @ApiResponse(
        responseCode = "404",
        description = "`code`: `ostNotFound`.",
        content = [
            MediaContent(
                mediaType = PROBLEM_JSON,
                schema = Schema(implementation = ScheduleAdminProblem::class),
            ),
        ],
    )
    @ApiResponse(
        responseCode = "403",
        description = "`code`: `forbidden` (not the admin) or `csrf`.",
        content = [MediaContent(mediaType = PROBLEM_JSON, schema = Schema(implementation = ProblemDetail::class))],
    )
    @Transactional
    fun hideOstTrack(
        @PathVariable id: Long,
        @RequestBody body: OstHiddenRequest,
    ) = drafts.hideTrack(id, body.hidden)

    @PutMapping("/videos/{id}/hidden")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @ApiResponse(responseCode = "204", description = "The video is hidden or shown.")
    @ApiResponse(
        responseCode = "404",
        description = "`code`: `ostNotFound`.",
        content = [
            MediaContent(
                mediaType = PROBLEM_JSON,
                schema = Schema(implementation = ScheduleAdminProblem::class),
            ),
        ],
    )
    @ApiResponse(
        responseCode = "403",
        description = "`code`: `forbidden` (not the admin) or `csrf`.",
        content = [MediaContent(mediaType = PROBLEM_JSON, schema = Schema(implementation = ProblemDetail::class))],
    )
    @Transactional
    fun hideOstVideo(
        @PathVariable id: Long,
        @RequestBody body: OstHiddenRequest,
    ) = drafts.hideVideo(id, body.hidden)

    @PutMapping("/mo2-hidden")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @ApiResponse(
        responseCode = "204",
        description = "All of MO2's videos are hidden or shown at once; each video's own mark stays.",
    )
    @ApiResponse(
        responseCode = "403",
        description = "`code`: `forbidden` (not the admin) or `csrf`.",
        content = [MediaContent(mediaType = PROBLEM_JSON, schema = Schema(implementation = ProblemDetail::class))],
    )
    @Transactional
    fun hideOstMo2(
        @RequestBody body: OstHiddenRequest,
    ) = drafts.hideMo2(body.hidden, now())

    private fun store(body: OstDraft): OstSaveResponse {
        drafts.lock()
        drafts.check(body)
        val replaced = drafts.save(body, now())
        return OstSaveResponse(drafts.group(body.name)!!, replaced)
    }

    @ExceptionHandler(ScheduleException::class)
    fun ostProblem(error: ScheduleException): ResponseEntity<ScheduleAdminProblem> =
        problem(ScheduleAdminProblem.of(error.code, error.errors))

    /** The strict mapper refused the body: one error. */
    @ExceptionHandler(HttpMessageNotReadableException::class)
    fun unreadableBody(error: HttpMessageNotReadableException): ResponseEntity<ScheduleAdminProblem> =
        problem(
            ScheduleAdminProblem.of(ScheduleProblemCode.OST_REJECTED, listOf(ScheduleJsonErrors.errorOf(error.cause))),
        )

    private fun problem(body: ScheduleAdminProblem): ResponseEntity<ScheduleAdminProblem> =
        ResponseEntity
            .status(body.status)
            .contentType(MediaType.APPLICATION_PROBLEM_JSON)
            .body(body)

    /** To the microsecond PostgreSQL keeps. */
    private fun now(): Instant = Instant.now().truncatedTo(ChronoUnit.MICROS)

    private companion object {
        const val PROBLEM_JSON = MediaType.APPLICATION_PROBLEM_JSON_VALUE
    }
}
