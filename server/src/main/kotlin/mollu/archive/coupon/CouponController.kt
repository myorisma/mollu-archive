package mollu.archive.coupon

import io.swagger.v3.oas.annotations.media.ArraySchema
import io.swagger.v3.oas.annotations.media.Content
import io.swagger.v3.oas.annotations.media.Schema
import io.swagger.v3.oas.annotations.responses.ApiResponse
import mollu.archive.account.AccountError
import mollu.archive.account.AccountException
import mollu.archive.assets.AssetsProperties
import mollu.archive.security.CurrentMember
import org.jooq.DSLContext
import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication
import org.springframework.http.HttpStatus
import org.springframework.http.MediaType
import org.springframework.http.ProblemDetail
import org.springframework.transaction.annotation.Transactional
import org.springframework.web.bind.annotation.DeleteMapping
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PathVariable
import org.springframework.web.bind.annotation.PutMapping
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.ResponseStatus
import org.springframework.web.bind.annotation.RestController
import java.time.Instant
import java.time.temporal.ChronoUnit

/**
 * 쿠폰 (spec 8; design standard 89): the open coupons and 접속 선물 for everyone, and a member's own
 * "등록했어요" marks (SecurityConfig). The marks are a private note, so writing is not refused while suspended.
 * `Cache-Control: no-store` comes from Spring Security, as for every API answer.
 */
@RestController
@RequestMapping("/api/v1")
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
class CouponController(
    dsl: DSLContext,
    assets: AssetsProperties,
    private val current: CurrentMember,
) {
    private val coupons = Coupons(dsl, assets)

    @GetMapping("/coupons")
    @ApiResponse(
        responseCode = "200",
        description =
            "The coupons open now, soonest end first. `redeemed` only for a signed-in member. Never the member code.",
        content = [Content(array = ArraySchema(schema = Schema(implementation = CouponItem::class)))],
    )
    @Transactional(readOnly = true)
    fun openCoupons(): List<CouponItem> = coupons.open(Instant.now(), current.id())

    @GetMapping("/login-gifts")
    @ApiResponse(
        responseCode = "200",
        description = "The 접속 선물 open now, soonest end first. The same for everyone.",
        content = [Content(array = ArraySchema(schema = Schema(implementation = LoginGiftItem::class)))],
    )
    @Transactional(readOnly = true)
    fun openGifts(): List<LoginGiftItem> = coupons.openGifts(Instant.now())

    @PutMapping("/me/coupons/{code}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @ApiResponse(responseCode = "204", description = "Marked (also when it already was).")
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
        description = "`code`: `couponNotFound`. No stored coupon has that code (exact, case kept).",
        content = [Content(mediaType = PROBLEM, schema = Schema(implementation = ProblemDetail::class))],
    )
    @Transactional
    fun markCoupon(
        @PathVariable code: String,
    ) = coupons.mark(memberId(), code, Instant.now().truncatedTo(ChronoUnit.MICROS))

    @DeleteMapping("/me/coupons/{code}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @ApiResponse(responseCode = "204", description = "Unmarked (also when there was no mark).")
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
    @Transactional
    fun unmarkCoupon(
        @PathVariable code: String,
    ) = coupons.unmark(memberId(), code)

    private fun memberId(): Long = current.id() ?: throw AccountException(AccountError.NOT_A_MEMBER)

    private companion object {
        const val PROBLEM = MediaType.APPLICATION_PROBLEM_JSON_VALUE
    }
}
