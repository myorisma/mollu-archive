package mollu.archive.recruitment

import io.swagger.v3.oas.annotations.media.Content
import io.swagger.v3.oas.annotations.media.Schema
import io.swagger.v3.oas.annotations.responses.ApiResponse
import mollu.archive.security.SecurityConfig
import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication
import org.springframework.format.annotation.DateTimeFormat
import org.springframework.http.HttpStatus
import org.springframework.http.MediaType
import org.springframework.http.ProblemDetail
import org.springframework.security.access.prepost.PreAuthorize
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PathVariable
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.PutMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RequestParam
import org.springframework.web.bind.annotation.ResponseStatus
import org.springframework.web.bind.annotation.RestController
import java.time.OffsetDateTime

/**
 * The recruitment banner admin API (recruitment record plan 7; spec 7 `/admin/recruitment/banners`):
 * list, add and correct banners, stack scope included. Admins only (the request rules and method
 * security), CSRF on the writes. A change recalculates the members' records it can move (plan 4.2).
 */
@RestController
@RequestMapping("/api/v1/admin/recruitment/banners")
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
@PreAuthorize("hasRole('${SecurityConfig.ADMIN}')")
class AdminRecruitmentController(
    private val banners: RecruitmentBanners,
    private val proposal: RecruitmentEventProposal,
) {
    @GetMapping
    @ApiResponse(
        responseCode = "200",
        description = "Every banner, newest period first, banners not started yet included.",
        content = [Content(schema = Schema(implementation = AdminRecruitmentBannersResponse::class))],
    )
    @ApiResponse(
        responseCode = "403",
        description = "`code`: `forbidden`, not the admin.",
        content = [Content(mediaType = PROBLEM, schema = Schema(implementation = ProblemDetail::class))],
    )
    fun list(): AdminRecruitmentBannersResponse = banners.list()

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    @ApiResponse(
        responseCode = "201",
        description = "Added; a period with the same start and end is shared. No `stackScope`: the type's default.",
        content = [Content(schema = Schema(implementation = AdminRecruitmentBanner::class))],
    )
    @ApiResponse(
        responseCode = "400",
        description =
            "`code`: `invalidBanner`, `studentNotFound` or `notStar3`. Without a `code`: the body is not " +
                "readable.",
        content = [Content(mediaType = PROBLEM, schema = Schema(implementation = ProblemDetail::class))],
    )
    @ApiResponse(
        responseCode = "403",
        description = "`code`: `forbidden` (not the admin) or `csrf`.",
        content = [Content(mediaType = PROBLEM, schema = Schema(implementation = ProblemDetail::class))],
    )
    @ApiResponse(
        responseCode = "409",
        description = "`code`: `bannerExists`, the notice has a banner for this pickup student.",
        content = [Content(mediaType = PROBLEM, schema = Schema(implementation = ProblemDetail::class))],
    )
    fun add(
        @RequestBody body: RecruitmentBannerInput,
    ): AdminRecruitmentBanner = banners.add(body)

    @PutMapping("/{id}")
    @ApiResponse(
        responseCode = "200",
        description =
            "Corrected; the records of the members who recorded it or a banner of its old or new scope are " +
                "recalculated. No `stackScope`: the banner's own.",
        content = [Content(schema = Schema(implementation = AdminRecruitmentBanner::class))],
    )
    @ApiResponse(
        responseCode = "400",
        description =
            "`code`: `invalidBanner`, `studentNotFound` or `notStar3`; `recordsAcrossRuleChange`, a recorded " +
                "banner's start moved across 2026-11-10 11:00 KST. Without a `code`: the body is not readable.",
        content = [Content(mediaType = PROBLEM, schema = Schema(implementation = ProblemDetail::class))],
    )
    @ApiResponse(
        responseCode = "403",
        description = "`code`: `forbidden` (not the admin) or `csrf`.",
        content = [Content(mediaType = PROBLEM, schema = Schema(implementation = ProblemDetail::class))],
    )
    @ApiResponse(
        responseCode = "404",
        description = "`code`: `bannerNotFound`.",
        content = [Content(mediaType = PROBLEM, schema = Schema(implementation = ProblemDetail::class))],
    )
    @ApiResponse(
        responseCode = "409",
        description =
            "`code`: `bannerExists`, another banner of the notice has this pickup student; " +
                "`periodHasExchanges`, the banner leaves a period with members' exchanges for dates with none.",
        content = [Content(mediaType = PROBLEM, schema = Schema(implementation = ProblemDetail::class))],
    )
    fun correct(
        @PathVariable id: Long,
        @RequestBody body: RecruitmentBannerInput,
    ): AdminRecruitmentBanner = banners.correct(id, body)

    @GetMapping("/event-proposal")
    @ApiResponse(
        responseCode = "200",
        description =
            "The event run proposed for a new banner that starts at `startsAt` (old rule and banner pictures " +
                "plan 4.3): the Korean run whose period holds that KST day (a run ending that day does not), of " +
                "several the one that starts that day. A proposal only: the person checks it against the notice.",
        content = [Content(schema = Schema(implementation = AdminRecruitmentEventProposal::class))],
    )
    @ApiResponse(
        responseCode = "403",
        description = "`code`: `forbidden`, not the admin.",
        content = [Content(mediaType = PROBLEM, schema = Schema(implementation = ProblemDetail::class))],
    )
    fun eventProposal(
        @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE_TIME) startsAt: OffsetDateTime,
    ): AdminRecruitmentEventProposal = proposal.propose(startsAt)

    private companion object {
        const val PROBLEM = MediaType.APPLICATION_PROBLEM_JSON_VALUE
    }
}
