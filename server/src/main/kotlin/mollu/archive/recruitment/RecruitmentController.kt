package mollu.archive.recruitment

import io.swagger.v3.oas.annotations.media.Content
import io.swagger.v3.oas.annotations.media.Schema
import io.swagger.v3.oas.annotations.responses.ApiResponse
import mollu.archive.account.AccountError
import mollu.archive.account.AccountException
import mollu.archive.security.CurrentMember
import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication
import org.springframework.http.HttpStatus
import org.springframework.http.MediaType
import org.springframework.http.ProblemDetail
import org.springframework.web.bind.annotation.DeleteMapping
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PathVariable
import org.springframework.web.bind.annotation.PutMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RequestParam
import org.springframework.web.bind.annotation.ResponseStatus
import org.springframework.web.bind.annotation.RestController

/**
 * 내 모집 기록 (recruitment record plan 7; spec 8): members only, own records only (SecurityConfig).
 * Warnings never make a 4xx (plan 5.3).
 */
@RestController
@RequestMapping("/api/v1/me/recruitment")
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
class RecruitmentController(
    private val service: RecruitmentService,
    private val current: CurrentMember,
) {
    @GetMapping
    @ApiResponse(
        responseCode = "200",
        description = "The member's records by period, newest first, with the stacks and the stats.",
        content = [Content(schema = Schema(implementation = RecruitmentResponse::class))],
    )
    @ApiResponse(
        responseCode = "401",
        description = "`code`: `unauthenticated`.",
        content = [Content(mediaType = PROBLEM, schema = Schema(implementation = ProblemDetail::class))],
    )
    fun list(): RecruitmentResponse = service.list(memberId())

    @GetMapping("/banners")
    @ApiResponse(
        responseCode = "200",
        description =
            "The banner picker: started banners by period, newest first, 10 periods a page. `q` " +
                "matches a pickup student's name or alias, or the event name; `type` one banner type.",
        content = [Content(schema = Schema(implementation = RecruitmentBannersResponse::class))],
    )
    @ApiResponse(
        responseCode = "400",
        description = "`code`: `invalidFilter`, an unknown `type`.",
        content = [Content(mediaType = PROBLEM, schema = Schema(implementation = ProblemDetail::class))],
    )
    @ApiResponse(
        responseCode = "401",
        description = "`code`: `unauthenticated`.",
        content = [Content(mediaType = PROBLEM, schema = Schema(implementation = ProblemDetail::class))],
    )
    fun banners(
        @RequestParam(required = false) q: String?,
        @RequestParam(required = false) type: String?,
        @RequestParam(defaultValue = "0") page: Int,
    ): RecruitmentBannersResponse = service.banners(memberId(), q, type, page)

    @GetMapping("/records/{bannerId}")
    @ApiResponse(
        responseCode = "200",
        description = "The banner, its start stack prefill, and the member's record of it (null when none).",
        content = [Content(schema = Schema(implementation = RecruitmentRecordPage::class))],
    )
    @ApiResponse(
        responseCode = "401",
        description = "`code`: `unauthenticated`.",
        content = [Content(mediaType = PROBLEM, schema = Schema(implementation = ProblemDetail::class))],
    )
    @ApiResponse(
        responseCode = "404",
        description =
            "`code`: `bannerNotFound`, no such banner or it has not started; `recordNotFound`, the member has " +
                "no record at `movedFrom`.",
        content = [Content(mediaType = PROBLEM, schema = Schema(implementation = ProblemDetail::class))],
    )
    @ApiResponse(
        responseCode = "409",
        description = "`code`: `bannerRecorded`, with `movedFrom`: the member already recorded this banner.",
        content = [Content(mediaType = PROBLEM, schema = Schema(implementation = ProblemDetail::class))],
    )
    fun record(
        @PathVariable bannerId: Long,
        // The saved banner of a record moving here (plan 4.4): the prefill leaves that record out.
        @RequestParam(required = false) movedFrom: Long?,
    ): RecruitmentRecordPage = service.page(memberId(), bannerId, movedFrom)

    @PutMapping("/records/{bannerId}")
    @ApiResponse(
        responseCode = "200",
        description = "Saved (created or replaced), with the derived values and warnings.",
        content = [Content(schema = Schema(implementation = RecruitmentRecordPage::class))],
    )
    @ApiResponse(
        responseCode = "400",
        description =
            "`code`: `invalidPulls`, `invalidStar3Count`, `invalidStack`, `invalidStudents`, `studentNotFound`, " +
                "`invalidHalfFailures` or `invalidMemo`; nothing is saved. Without a `code`: the body is not " +
                "readable (an unknown tag included).",
        content = [Content(mediaType = PROBLEM, schema = Schema(implementation = ProblemDetail::class))],
    )
    @ApiResponse(
        responseCode = "401",
        description = "`code`: `unauthenticated`.",
        content = [Content(mediaType = PROBLEM, schema = Schema(implementation = ProblemDetail::class))],
    )
    @ApiResponse(
        responseCode = "403",
        description = "`code`: `csrf`.",
        content = [Content(mediaType = PROBLEM, schema = Schema(implementation = ProblemDetail::class))],
    )
    @ApiResponse(
        responseCode = "404",
        description = "`code`: `bannerNotFound`; `recordNotFound`, the member has no record at `movedFrom`.",
        content = [Content(mediaType = PROBLEM, schema = Schema(implementation = ProblemDetail::class))],
    )
    @ApiResponse(
        responseCode = "409",
        description =
            "`code`: `bannerRecorded`, with `movedFrom`: the member already recorded this banner; nothing moves.",
        content = [Content(mediaType = PROBLEM, schema = Schema(implementation = ProblemDetail::class))],
    )
    fun save(
        @PathVariable bannerId: Long,
        // The record's saved banner: the save moves that record here, in one transaction (plan 4.4).
        @RequestParam(required = false) movedFrom: Long?,
        @RequestBody body: RecruitmentRecordRequest,
    ): RecruitmentRecordPage = service.save(memberId(), bannerId, body, movedFrom)

    @PutMapping("/periods/{periodId}/exchanges")
    @ApiResponse(
        responseCode = "200",
        description =
            "The old rule's exchanges of a period before 2026-11-10 11:00 KST, replaced (empty clears them), with " +
                "the period's points and warnings.",
        content = [Content(schema = Schema(implementation = RecruitmentPeriodExchanges::class))],
    )
    @ApiResponse(
        responseCode = "400",
        description =
            "`code`: `noExchange`, a period from the rule change; `invalidExchange`, a student who is no pickup " +
                "of the period, or more than 100; nothing is saved.",
        content = [Content(mediaType = PROBLEM, schema = Schema(implementation = ProblemDetail::class))],
    )
    @ApiResponse(
        responseCode = "401",
        description = "`code`: `unauthenticated`.",
        content = [Content(mediaType = PROBLEM, schema = Schema(implementation = ProblemDetail::class))],
    )
    @ApiResponse(
        responseCode = "403",
        description = "`code`: `csrf`.",
        content = [Content(mediaType = PROBLEM, schema = Schema(implementation = ProblemDetail::class))],
    )
    @ApiResponse(
        responseCode = "404",
        description = "`code`: `periodNotFound`, no such period or it has not started.",
        content = [Content(mediaType = PROBLEM, schema = Schema(implementation = ProblemDetail::class))],
    )
    fun exchanges(
        @PathVariable periodId: Long,
        @RequestBody body: RecruitmentExchangesRequest,
    ): RecruitmentPeriodExchanges = service.exchanges(memberId(), periodId, body)

    @PutMapping("/periods/{periodId}/split")
    @ApiResponse(
        responseCode = "200",
        description =
            "The member's own 청휘석, ticket and free pulls of a period from 2026-11-10 11:00 KST (직접 고치기), " +
                "saved in place of the computed split; three counts that do not add up to the period's pulls " +
                "only set `overrideMismatch`. The answer is the whole list, as the later periods and the stats " +
                "follow.",
        content = [Content(schema = Schema(implementation = RecruitmentResponse::class))],
    )
    @ApiResponse(
        responseCode = "400",
        description =
            "`code`: `invalidSplit`, a count below 0 or above 99999; `noSplit`, a period before the rule change " +
                "or one without a record of the member; nothing is saved. Without a `code`: the body is not " +
                "readable (a count missing included).",
        content = [Content(mediaType = PROBLEM, schema = Schema(implementation = ProblemDetail::class))],
    )
    @ApiResponse(
        responseCode = "401",
        description = "`code`: `unauthenticated`.",
        content = [Content(mediaType = PROBLEM, schema = Schema(implementation = ProblemDetail::class))],
    )
    @ApiResponse(
        responseCode = "403",
        description = "`code`: `csrf`.",
        content = [Content(mediaType = PROBLEM, schema = Schema(implementation = ProblemDetail::class))],
    )
    @ApiResponse(
        responseCode = "404",
        description = "`code`: `periodNotFound`, no such period or it has not started.",
        content = [Content(mediaType = PROBLEM, schema = Schema(implementation = ProblemDetail::class))],
    )
    fun split(
        @PathVariable periodId: Long,
        @RequestBody body: RecruitmentPeriodSplit,
    ): RecruitmentResponse = service.split(memberId(), periodId, body)

    @DeleteMapping("/periods/{periodId}/split")
    @ApiResponse(
        responseCode = "200",
        description =
            "The member's split of the period cleared (none is no error): the computed one comes back. The " +
                "answer is the whole list.",
        content = [Content(schema = Schema(implementation = RecruitmentResponse::class))],
    )
    @ApiResponse(
        responseCode = "401",
        description = "`code`: `unauthenticated`.",
        content = [Content(mediaType = PROBLEM, schema = Schema(implementation = ProblemDetail::class))],
    )
    @ApiResponse(
        responseCode = "403",
        description = "`code`: `csrf`.",
        content = [Content(mediaType = PROBLEM, schema = Schema(implementation = ProblemDetail::class))],
    )
    @ApiResponse(
        responseCode = "404",
        description = "`code`: `periodNotFound`, no such period or it has not started.",
        content = [Content(mediaType = PROBLEM, schema = Schema(implementation = ProblemDetail::class))],
    )
    fun clearSplit(
        @PathVariable periodId: Long,
    ): RecruitmentResponse = service.clearSplit(memberId(), periodId)

    @DeleteMapping("/records/{bannerId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @ApiResponse(responseCode = "204", description = "Deleted; the later start stack prefills follow.")
    @ApiResponse(
        responseCode = "401",
        description = "`code`: `unauthenticated`.",
        content = [Content(mediaType = PROBLEM, schema = Schema(implementation = ProblemDetail::class))],
    )
    @ApiResponse(
        responseCode = "403",
        description = "`code`: `csrf`.",
        content = [Content(mediaType = PROBLEM, schema = Schema(implementation = ProblemDetail::class))],
    )
    @ApiResponse(
        responseCode = "404",
        description = "`code`: `recordNotFound`.",
        content = [Content(mediaType = PROBLEM, schema = Schema(implementation = ProblemDetail::class))],
    )
    fun delete(
        @PathVariable bannerId: Long,
    ) = service.delete(memberId(), bannerId)

    @PutMapping("/settings")
    @ApiResponse(
        responseCode = "200",
        description = "The 천장 calculation setting is saved and every record recalculated.",
        content = [Content(schema = Schema(implementation = RecruitmentSettings::class))],
    )
    @ApiResponse(
        responseCode = "401",
        description = "`code`: `unauthenticated`.",
        content = [Content(mediaType = PROBLEM, schema = Schema(implementation = ProblemDetail::class))],
    )
    @ApiResponse(
        responseCode = "403",
        description = "`code`: `csrf`.",
        content = [Content(mediaType = PROBLEM, schema = Schema(implementation = ProblemDetail::class))],
    )
    fun settings(
        @RequestBody body: RecruitmentSettings,
    ): RecruitmentSettings = service.settings(memberId(), body)

    private fun memberId(): Long = current.id() ?: throw AccountException(AccountError.NOT_A_MEMBER)

    private companion object {
        const val PROBLEM = MediaType.APPLICATION_PROBLEM_JSON_VALUE
    }
}
