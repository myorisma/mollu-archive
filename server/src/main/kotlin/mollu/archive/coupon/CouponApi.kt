package mollu.archive.coupon

import com.fasterxml.jackson.annotation.JsonInclude
import io.swagger.v3.oas.annotations.media.Schema
import mollu.archive.schedule.ScheduleJsonBody
import mollu.archive.tactic.document.CodeValue
import org.springframework.http.HttpStatus
import org.springframework.http.ProblemDetail
import org.springframework.web.ErrorResponseException
import java.time.Instant

// 쿠폰 (spec 6.2 `coupons`, 8; design standard 89). The draft is read by the strict schedule mapper
// (ScheduleJsonBody): unknown fields, missing non-null fields and loose coercion are refused. Times and
// dates are text, checked by Coupons, so another spelling is refused rather than taken loosely.

/** A reward kind, the closed list of design standard 89.7. */
enum class CouponRewardItem(
    override val code: String,
) : CodeValue {
    PYROXENE("pyroxene"),
    CREDIT("credit"),
    OTHER("other"),
}

/** One reward: a whole [amount] from 1; [label] (1 to 20 characters, our words) for `other` only. */
data class CouponReward(
    val item: CouponRewardItem,
    val amount: Int,
    val label: String? = null,
)

/** The body of `POST /admin/coupons/preview` and `PUT /admin/coupons`: one notice and its coupons. */
data class CouponDraft(
    /** The Korean official notice, `https://`. */
    val sourceUrl: String,
    /** The day the notice was posted, `YYYY-MM-DD`. */
    @field:Schema(format = "date", example = "2026-01-01")
    val noticeDate: String,
    val coupons: List<CouponInput>,
) : ScheduleJsonBody

data class CouponInput(
    /** As the notice writes it, case kept: 1 to 32 letters and digits. */
    val code: String,
    /** Korean time with its offset, `2026-01-01T11:00+09:00`. */
    @field:Schema(format = "date-time", example = "2026-01-01T11:00+09:00")
    val startsAt: String,
    /** As [startsAt], after it. Required. */
    @field:Schema(format = "date-time")
    val endsAt: String?,
    /** One or more. */
    val rewards: List<CouponReward>,
    /**
     * The coupon picture, a key `coupons/picture/<name>.webp` that the upload printed. Null keeps the
     * key a stored coupon of the same code and notice has.
     */
    val pictureKey: String? = null,
    /** The `https://` address the picture file was taken from; with [pictureKey] only, and required by it. */
    val pictureSourceUrl: String? = null,
)

/** One coupon as the admin screen shows it. */
data class CouponView(
    val code: String,
    val rewards: List<CouponReward>,
    @field:Schema(format = "date-time")
    val startsAt: String,
    @field:Schema(format = "date-time")
    val endsAt: String,
    val pictureKey: String?,
    val pictureSourceUrl: String?,
    /** The picture's address; null without a key or while `coupons/picture/` is taken down. */
    val pictureUrl: String?,
)

/** One notice's coupons, by start. */
data class CouponNotice(
    val sourceUrl: String,
    @field:Schema(format = "date")
    val noticeDate: String,
    /** Null in a preview. */
    val savedAt: Instant?,
    val coupons: List<CouponView>,
)

data class CouponSaveResponse(
    val notice: CouponNotice,
    /** The coupons of the same address that the save replaced; 0 for a new notice. */
    val replaced: Int,
)

data class CouponListResponse(
    /** The newest notice date first, then by address. */
    val notices: List<CouponNotice>,
)

/** One open coupon of `GET /coupons` (spec 8). Never carries the member code. */
data class CouponItem(
    val code: String,
    val rewards: List<CouponReward>,
    @field:Schema(format = "date-time")
    val startsAt: String,
    @field:Schema(format = "date-time")
    val endsAt: String,
    val sourceUrl: String,
    /** The coupon picture's address; null without a key or while `coupons/picture/` is taken down. */
    val pictureUrl: String?,
    /** A signed-in member's own mark; left out for a guest. */
    @field:JsonInclude(JsonInclude.Include.NON_NULL)
    val redeemed: Boolean?,
)

/** `couponNotFound` of the member's mark, problem+json with a `code`, as MyStudentsException. */
class CouponNotFoundException :
    ErrorResponseException(
        HttpStatus.NOT_FOUND,
        ProblemDetail.forStatusAndDetail(HttpStatus.NOT_FOUND, "No stored coupon has that code.").apply {
            setProperty("code", "couponNotFound")
        },
        null,
    )
