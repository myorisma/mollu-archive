package mollu.archive.admin

import io.swagger.v3.oas.annotations.media.Schema
import io.swagger.v3.oas.annotations.responses.ApiResponse
import mollu.archive.assets.AssetsProperties
import mollu.archive.schedule.BaselinesRequest
import mollu.archive.schedule.BaselinesResponse
import mollu.archive.schedule.MainStoryPictures
import mollu.archive.schedule.ScheduleAdminProblem
import mollu.archive.schedule.ScheduleBaselines
import mollu.archive.schedule.ScheduleDraft
import mollu.archive.schedule.ScheduleDraftCheck
import mollu.archive.schedule.ScheduleEntries
import mollu.archive.schedule.ScheduleException
import mollu.archive.schedule.ScheduleJsonErrors
import mollu.archive.schedule.ScheduleNames
import mollu.archive.schedule.ScheduleNotice
import mollu.archive.schedule.ScheduleProblemCode
import mollu.archive.schedule.UpdateNoticeRequest
import mollu.archive.schedule.UpdateNoticeView
import mollu.archive.schedule.UpdateNotices
import mollu.archive.schedule.entryView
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
import org.springframework.web.bind.annotation.DeleteMapping
import org.springframework.web.bind.annotation.ExceptionHandler
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PathVariable
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.PutMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RequestParam
import org.springframework.web.bind.annotation.ResponseStatus
import org.springframework.web.bind.annotation.RestController
import org.springframework.web.method.HandlerMethod
import java.time.Instant
import java.time.temporal.ChronoUnit
import io.swagger.v3.oas.annotations.media.Content as MediaContent

data class SchedulePreviewResponse(
    val notice: ScheduleNotice,
    val names: ScheduleNames,
)

data class ScheduleSaveResponse(
    val notice: ScheduleNotice,
    val names: ScheduleNames,
    /** The entries of the same address that the save replaced; 0 for a new notice. */
    val replaced: Int,
)

data class ScheduleListResponse(
    /** By notice: the newest notice date first, then by address. */
    val notices: List<ScheduleNotice>,
    val names: ScheduleNames,
    /** Rows this app could not read (an unknown kind, details of another shape); each is an ERROR line. */
    val unreadable: Int,
)

/** A main story chapter key art an entry's `pictureKey` may name (spec 8, 11.1). */
data class MainStoryPictureResponse(
    /** `stories/main-chapter/<name>`, the value of `pictureKey`. */
    val key: String,
    val url: String,
)

/**
 * The confirmed schedule admin screen's API (plan 2026-11-29-future-schedule, section 5; spec 7
 * `/admin/schedule`): check a pasted draft, save it (all entries of the notice address replaced),
 * list and delete the saved ones by notice, the Japan base dates, and the update notices of the home's
 * 업데이트 소식 (plan 2026-12-22-home-update-news, 3.2). Admins only, with CSRF on
 * the writes: the request rules allow `/api/v1/admin` to admins, and method security says it a
 * second time here.
 *
 * The bodies are read by the strict mapper (ScheduleJsonBody); the pasted text is never stored,
 * only the checked values.
 */
@RestController
@RequestMapping("/api/v1/admin/schedule")
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
@PreAuthorize("hasRole('${SecurityConfig.ADMIN}')")
class AdminScheduleController(
    private val dsl: DSLContext,
    private val assets: AssetsProperties,
) {
    private val check = ScheduleDraftCheck(dsl)
    private val entries = ScheduleEntries(dsl)
    private val baselines = ScheduleBaselines(dsl)
    private val notices = UpdateNotices(dsl)

    @PostMapping("/preview")
    @ApiResponse(
        responseCode = "200",
        description = "The draft as it would be stored, with the names it points at. Nothing is stored.",
        content = [MediaContent(schema = Schema(implementation = SchedulePreviewResponse::class))],
    )
    @ApiResponse(
        responseCode = "400",
        description = "`code`: `scheduleRejected`, with `errors`.",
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
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    fun previewSchedule(
        @RequestBody body: ScheduleDraft,
    ): SchedulePreviewResponse {
        val notice = check.check(body)
        val details = notice.entries.map { it.details }
        return SchedulePreviewResponse(
            ScheduleNotice(
                sourceUrl = notice.sourceUrl,
                noticeDate = notice.noticeDate.toString(),
                region = notice.region,
                savedAt = null,
                entries =
                    notice.entries
                        .sortedBy {
                            it.startsAt
                        }.map { entryView(it.startsAt, it.endsAt, it.afterMaintenance, it.details) },
            ),
            entries.names(details),
        )
    }

    @PutMapping
    @ApiResponse(
        responseCode = "200",
        description = "Saved: every entry of the same `sourceUrl` was replaced by the draft's.",
        content = [MediaContent(schema = Schema(implementation = ScheduleSaveResponse::class))],
    )
    @ApiResponse(
        responseCode = "400",
        description = "`code`: `scheduleRejected`, with `errors`. Nothing changed.",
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
    fun saveSchedule(
        @RequestBody body: ScheduleDraft,
    ): ScheduleSaveResponse {
        entries.lock()
        val notice = check.check(body)
        val now = now()
        val replaced = entries.replace(notice, now)
        return ScheduleSaveResponse(
            ScheduleNotice(
                sourceUrl = notice.sourceUrl,
                noticeDate = notice.noticeDate.toString(),
                region = notice.region,
                savedAt = now,
                entries =
                    notice.entries
                        .sortedBy {
                            it.startsAt
                        }.map { entryView(it.startsAt, it.endsAt, it.afterMaintenance, it.details) },
            ),
            entries.names(notice.entries.map { it.details }),
            replaced,
        )
    }

    @GetMapping
    @ApiResponse(
        responseCode = "200",
        description = "Every saved entry, by notice.",
        content = [MediaContent(schema = Schema(implementation = ScheduleListResponse::class))],
    )
    @ApiResponse(
        responseCode = "403",
        description = "`code`: `forbidden`. Not the admin.",
        content = [MediaContent(mediaType = PROBLEM_JSON, schema = Schema(implementation = ProblemDetail::class))],
    )
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    fun listSchedule(): ScheduleListResponse {
        val rows = entries.read()
        val notices =
            rows
                .groupBy { it.sourceUrl }
                .values
                .map { group ->
                    val first = group.first()
                    ScheduleNotice(
                        sourceUrl = first.sourceUrl,
                        noticeDate = first.noticeDate.toString(),
                        region = first.region,
                        savedAt = group.maxOf { it.createdAt }.toInstant(),
                        entries = group.map { entryView(it.startsAt, it.endsAt, it.afterMaintenance, it.details) },
                    )
                }
        return ScheduleListResponse(notices, entries.names(rows.map { it.details }), entries.count() - rows.size)
    }

    @DeleteMapping
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @ApiResponse(responseCode = "204", description = "The notice's entries are deleted.")
    @ApiResponse(
        responseCode = "404",
        description = "`code`: `scheduleNoticeNotFound`. No entry has that `sourceUrl`.",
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
    fun deleteSchedule(
        @RequestParam sourceUrl: String,
    ) {
        entries.lock()
        if (entries.delete(sourceUrl) == 0) throw ScheduleException(ScheduleProblemCode.NOTICE_NOT_FOUND)
    }

    @GetMapping("/main-story-pictures")
    @ApiResponse(
        responseCode = "200",
        description = "The uploaded main story chapter key art a main story entry's `pictureKey` may name, by key.",
    )
    @ApiResponse(
        responseCode = "403",
        description = "`code`: `forbidden`. Not the admin.",
        content = [MediaContent(mediaType = PROBLEM_JSON, schema = Schema(implementation = ProblemDetail::class))],
    )
    @Transactional(readOnly = true)
    fun mainStoryPictures(): List<MainStoryPictureResponse> =
        MainStoryPictures.uploaded(dsl).map { (key, stored) -> MainStoryPictureResponse(key, assets.urlOf(stored)!!) }

    @GetMapping("/baselines")
    @ApiResponse(
        responseCode = "200",
        description = "The Japan base dates of the three kinds forecast from the record.",
        content = [MediaContent(schema = Schema(implementation = BaselinesResponse::class))],
    )
    @ApiResponse(
        responseCode = "403",
        description = "`code`: `forbidden`. Not the admin.",
        content = [MediaContent(mediaType = PROBLEM_JSON, schema = Schema(implementation = ProblemDetail::class))],
    )
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    fun scheduleBaselines(): BaselinesResponse = baselines.view()

    @PutMapping("/baselines")
    @ApiResponse(
        responseCode = "200",
        description = "Saved; the base dates as they are now.",
        content = [MediaContent(schema = Schema(implementation = BaselinesResponse::class))],
    )
    @ApiResponse(
        responseCode = "400",
        description = "`code`: `baselinesRejected`, with `errors`. Nothing changed.",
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
    fun saveScheduleBaselines(
        @RequestBody body: BaselinesRequest,
    ): BaselinesResponse {
        entries.lock()
        baselines.update(body, now())
        return baselines.view()
    }

    @GetMapping("/notices")
    @ApiResponse(
        responseCode = "200",
        description = "The update notices of the home's 업데이트 소식: the newest notice date first, then the later entered.",
    )
    @ApiResponse(
        responseCode = "403",
        description = "`code`: `forbidden`. Not the admin.",
        content = [MediaContent(mediaType = PROBLEM_JSON, schema = Schema(implementation = ProblemDetail::class))],
    )
    @Transactional(readOnly = true)
    fun listUpdateNotices(): List<UpdateNoticeView> = notices.list()

    @PostMapping("/notices")
    @ResponseStatus(HttpStatus.CREATED)
    @ApiResponse(
        responseCode = "201",
        description = "Added.",
        content = [MediaContent(schema = Schema(implementation = UpdateNoticeView::class))],
    )
    @ApiResponse(
        responseCode = "400",
        description = "`code`: `updateNoticeRejected`, with `errors`. Nothing changed.",
        content = [
            MediaContent(
                mediaType = PROBLEM_JSON,
                schema = Schema(implementation = ScheduleAdminProblem::class),
            ),
        ],
    )
    @ApiResponse(
        responseCode = "409",
        description = "`code`: `updateNoticeDuplicate`, with the stored notice of that address as `existing`.",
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
    fun createUpdateNotice(
        @RequestBody body: UpdateNoticeRequest,
    ): UpdateNoticeView {
        notices.lock()
        return notices.create(body, now())
    }

    @PutMapping("/notices/{id}")
    @ApiResponse(
        responseCode = "200",
        description = "Saved.",
        content = [MediaContent(schema = Schema(implementation = UpdateNoticeView::class))],
    )
    @ApiResponse(
        responseCode = "400",
        description = "`code`: `updateNoticeRejected`, with `errors`. Nothing changed.",
        content = [
            MediaContent(
                mediaType = PROBLEM_JSON,
                schema = Schema(implementation = ScheduleAdminProblem::class),
            ),
        ],
    )
    @ApiResponse(
        responseCode = "409",
        description = "`code`: `updateNoticeDuplicate`: another notice has that address, as `existing`.",
        content = [
            MediaContent(
                mediaType = PROBLEM_JSON,
                schema = Schema(implementation = ScheduleAdminProblem::class),
            ),
        ],
    )
    @ApiResponse(
        responseCode = "404",
        description = "`code`: `updateNoticeNotFound`.",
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
    fun updateUpdateNotice(
        @PathVariable id: Long,
        @RequestBody body: UpdateNoticeRequest,
    ): UpdateNoticeView {
        notices.lock()
        return notices.update(id, body, now())
    }

    @DeleteMapping("/notices/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @ApiResponse(responseCode = "204", description = "Deleted.")
    @ApiResponse(
        responseCode = "404",
        description = "`code`: `updateNoticeNotFound`.",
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
    fun deleteUpdateNotice(
        @PathVariable id: Long,
    ) {
        notices.lock()
        notices.delete(id)
    }

    @ExceptionHandler(ScheduleException::class)
    fun scheduleProblem(error: ScheduleException): ResponseEntity<ScheduleAdminProblem> =
        problem(ScheduleAdminProblem.of(error.code, error.errors, error.existing))

    /** The strict mapper refused the body: one error, as the tactic API answers it. */
    @ExceptionHandler(HttpMessageNotReadableException::class)
    fun unreadableBody(
        error: HttpMessageNotReadableException,
        handler: HandlerMethod,
    ): ResponseEntity<ScheduleAdminProblem> {
        val code =
            when (handler.method.name) {
                BASELINES_HANDLER -> ScheduleProblemCode.BASELINES_REJECTED
                in NOTICE_HANDLERS -> ScheduleProblemCode.UPDATE_NOTICE_REJECTED
                else -> ScheduleProblemCode.SCHEDULE_REJECTED
            }
        return problem(ScheduleAdminProblem.of(code, listOf(ScheduleJsonErrors.errorOf(error.cause))))
    }

    private fun problem(body: ScheduleAdminProblem): ResponseEntity<ScheduleAdminProblem> =
        ResponseEntity
            .status(body.status)
            .contentType(MediaType.APPLICATION_PROBLEM_JSON)
            .body(body)

    /** To the microsecond PostgreSQL keeps. */
    private fun now(): Instant = Instant.now().truncatedTo(ChronoUnit.MICROS)

    private companion object {
        const val PROBLEM_JSON = MediaType.APPLICATION_PROBLEM_JSON_VALUE

        val BASELINES_HANDLER: String = AdminScheduleController::saveScheduleBaselines.name
        val NOTICE_HANDLERS: Set<String> =
            setOf(AdminScheduleController::createUpdateNotice.name, AdminScheduleController::updateUpdateNotice.name)
    }
}
