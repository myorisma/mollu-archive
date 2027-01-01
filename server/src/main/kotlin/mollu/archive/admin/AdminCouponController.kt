package mollu.archive.admin

import io.swagger.v3.oas.annotations.media.Schema
import io.swagger.v3.oas.annotations.responses.ApiResponse
import mollu.archive.assets.AssetsProperties
import mollu.archive.coupon.CouponDraft
import mollu.archive.coupon.CouponListResponse
import mollu.archive.coupon.CouponNotice
import mollu.archive.coupon.CouponSaveResponse
import mollu.archive.coupon.Coupons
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
import org.springframework.web.bind.annotation.DeleteMapping
import org.springframework.web.bind.annotation.ExceptionHandler
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.PutMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RequestParam
import org.springframework.web.bind.annotation.ResponseStatus
import org.springframework.web.bind.annotation.RestController
import java.time.Instant
import java.time.temporal.ChronoUnit
import io.swagger.v3.oas.annotations.media.Content as MediaContent

/**
 * The coupon entry (spec 8 `/admin/coupons`), shown on `/admin/schedule` as its own 쿠폰 section:
 * check a pasted draft, save it (every coupon and the gift of the notice address replaced), list and delete by
 * notice. Admins only, with CSRF on the writes, as AdminScheduleController. The body is read by the
 * strict schedule mapper; only the checked values are stored.
 */
@RestController
@RequestMapping("/api/v1/admin/coupons")
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
@PreAuthorize("hasRole('${SecurityConfig.ADMIN}')")
class AdminCouponController(
    dsl: DSLContext,
    assets: AssetsProperties,
) {
    private val coupons = Coupons(dsl, assets)

    @PostMapping("/preview")
    @ApiResponse(
        responseCode = "200",
        description = "The draft as it would be stored, with the pictures it keeps. Nothing is stored.",
        content = [MediaContent(schema = Schema(implementation = CouponNotice::class))],
    )
    @ApiResponse(
        responseCode = "400",
        description = "`code`: `couponRejected`, with `errors` (`codeTaken` with the other notice's `sourceUrl`).",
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
    fun previewCoupons(
        @RequestBody body: CouponDraft,
    ): CouponNotice = coupons.view(coupons.check(body), null)

    @PutMapping
    @ApiResponse(
        responseCode = "200",
        description =
            "Saved: every coupon and the gift of the same `sourceUrl` were replaced (a draft without a gift " +
                "removes a stored one); the marks of the codes it dropped are deleted.",
        content = [MediaContent(schema = Schema(implementation = CouponSaveResponse::class))],
    )
    @ApiResponse(
        responseCode = "400",
        description = "`code`: `couponRejected`, with `errors`. Nothing changed.",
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
    fun saveCoupons(
        @RequestBody body: CouponDraft,
    ): CouponSaveResponse {
        coupons.lock()
        val notice = coupons.check(body)
        val now = Instant.now().truncatedTo(ChronoUnit.MICROS)
        val replaced = coupons.replace(notice, now)
        return CouponSaveResponse(coupons.view(notice, now), replaced)
    }

    @GetMapping
    @ApiResponse(
        responseCode = "200",
        description = "Every stored coupon and gift, by notice.",
        content = [MediaContent(schema = Schema(implementation = CouponListResponse::class))],
    )
    @ApiResponse(
        responseCode = "403",
        description = "`code`: `forbidden`. Not the admin.",
        content = [MediaContent(mediaType = PROBLEM_JSON, schema = Schema(implementation = ProblemDetail::class))],
    )
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    fun listCoupons(): CouponListResponse = CouponListResponse(coupons.notices())

    @DeleteMapping
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @ApiResponse(
        responseCode = "204",
        description = "The notice's coupons, its gift and the coupons' marks are deleted.",
    )
    @ApiResponse(
        responseCode = "404",
        description = "`code`: `couponNoticeNotFound`. No coupon or gift has that `sourceUrl`.",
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
    fun deleteCoupons(
        @RequestParam sourceUrl: String,
    ) {
        coupons.lock()
        if (coupons.delete(sourceUrl) == 0) throw ScheduleException(ScheduleProblemCode.COUPON_NOTICE_NOT_FOUND)
    }

    @ExceptionHandler(ScheduleException::class)
    fun couponProblem(error: ScheduleException): ResponseEntity<ScheduleAdminProblem> =
        problem(ScheduleAdminProblem.of(error.code, error.errors))

    /** The strict mapper refused the body: one error. */
    @ExceptionHandler(HttpMessageNotReadableException::class)
    fun unreadableBody(error: HttpMessageNotReadableException): ResponseEntity<ScheduleAdminProblem> =
        problem(
            ScheduleAdminProblem.of(
                ScheduleProblemCode.COUPON_REJECTED,
                listOf(ScheduleJsonErrors.errorOf(error.cause)),
            ),
        )

    private fun problem(body: ScheduleAdminProblem): ResponseEntity<ScheduleAdminProblem> =
        ResponseEntity
            .status(body.status)
            .contentType(MediaType.APPLICATION_PROBLEM_JSON)
            .body(body)

    private companion object {
        const val PROBLEM_JSON = MediaType.APPLICATION_PROBLEM_JSON_VALUE
    }
}
