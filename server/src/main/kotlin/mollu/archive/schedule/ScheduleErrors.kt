package mollu.archive.schedule

import com.fasterxml.jackson.annotation.JsonInclude
import mollu.archive.tactic.TacticJsonErrors
import mollu.archive.tactic.document.CodeValue
import org.springframework.http.HttpStatus
import tools.jackson.core.exc.InputCoercionException
import tools.jackson.core.exc.StreamConstraintsException
import tools.jackson.core.exc.StreamReadException
import tools.jackson.databind.DatabindException
import tools.jackson.databind.exc.InvalidTypeIdException
import tools.jackson.databind.exc.UnrecognizedPropertyException

/** Why a draft or a Japan base date was refused (plan 5, docs/operations/schedule-entry.md). */
enum class ScheduleReason(
    override val code: String,
) : CodeValue {
    // The strict mapper (as the tactic API's, spec 6.5-10 and 11).
    MALFORMED_JSON("malformedJson"),
    TOO_LARGE("tooLarge"),
    UNKNOWN_PROPERTY("unknownProperty"),
    DUPLICATE_PROPERTY("duplicateProperty"),
    INVALID_VALUE("invalidValue"),
    UNKNOWN_KIND("unknownKind"),

    // The notice.
    INVALID_SOURCE_URL("invalidSourceUrl"),
    INVALID_DATE("invalidDate"),

    /** An update notice dated after today in Korea (plan 2026-12-22-home-update-news, 3.2). */
    FUTURE_DATE("futureDate"),
    NO_ENTRIES("noEntries"),
    TOO_MANY("tooMany"),

    /** A `jp` entry of a kind SchaleDB has Japan dates for, or of `other` (plan 5). */
    KIND_NOT_FOR_REGION("kindNotForRegion"),

    // An entry's period.
    INVALID_TIME("invalidTime"),
    END_NOT_AFTER_START("endNotAfterStart"),
    END_REQUIRED("endRequired"),

    // An entry's fields.
    NUMBER_OUT_OF_RANGE("numberOutOfRange"),
    DUPLICATE_ID("duplicateId"),
    INVALID_TEXT("invalidText"),
    UNKNOWN_STUDENT("unknownStudent"),
    UNKNOWN_BOSS("unknownBoss"),
    CONTENT_NOT_FOR_BOSS("contentNotForBoss"),
    UNKNOWN_EVENT("unknownEvent"),

    /** A pictureKey that is not an uploaded chapter key art, such as an older volume picture (spec 11.1). */
    UNKNOWN_PICTURE("unknownPicture"),

    /** An event ID of 10001 to 19999 (a rerun's own ID) with a run type other than rerun. */
    RERUN_ID_NOT_RERUN("rerunIdNotRerun"),

    /** A time attack or multi floor raid ID whose record has another kind, terrain or armor type. */
    DETAILS_MISMATCH("detailsMismatch"),

    /** `eventBound: true` without exactly one event entry of the same start (plan 4.6). */
    NO_EVENT_TO_BIND("noEventToBind"),

    /** A 전술 대회 `anchor` on a `kr` entry (plan 2026-12-22 3.1). */
    ANCHOR_NOT_FOR_REGION("anchorNotForRegion"),

    // The Japan base dates.
    NO_RECORDS("noRecords"),
    NOT_BEFORE_FIRST_RECORDED_DAY("notBeforeFirstRecordedDay"),
    NO_BACKFILLED_ENTRIES("noBackfilledEntries"),

    // A coupon draft (spec 8 `/admin/coupons`).
    INVALID_CODE("invalidCode"),

    /** The same code twice in the draft. */
    DUPLICATE_CODE("duplicateCode"),

    /** The code is stored under another notice; the error names that notice's address. */
    CODE_TAKEN("codeTaken"),

    /** A `pictureKey` that is not a WebP key under `coupons/picture/` (spec 11.1 "쿠폰 pictures"). */
    INVALID_PICTURE_KEY("invalidPictureKey"),

    // An OST draft (plan 2026-12-26-ost-menu 8).

    /** A lobby BGM video of that hour is stored under another draft, or twice in this one. */
    BGM_TAKEN("bgmTaken"),
}

/** One refusal: [path] is a JSON Pointer from the root of the request body, "" for the body. */
data class ScheduleError(
    val reason: ScheduleReason,
    val path: String,
    /** `codeTaken` only: the address of the notice the code is stored under. */
    @field:JsonInclude(JsonInclude.Include.NON_NULL)
    val sourceUrl: String? = null,
)

/** The `code` of a schedule admin API error, with its status and its fixed detail. */
enum class ScheduleProblemCode(
    val status: HttpStatus,
    val code: String,
    val detail: String,
) {
    SCHEDULE_REJECTED(HttpStatus.BAD_REQUEST, "scheduleRejected", "The draft breaks the rules."),
    BASELINES_REJECTED(HttpStatus.BAD_REQUEST, "baselinesRejected", "A Japan base date breaks the rules."),
    NOTICE_NOT_FOUND(HttpStatus.NOT_FOUND, "scheduleNoticeNotFound", "No entries of that notice."),
    UPDATE_NOTICE_REJECTED(HttpStatus.BAD_REQUEST, "updateNoticeRejected", "The update notice breaks the rules."),
    UPDATE_NOTICE_DUPLICATE(
        HttpStatus.CONFLICT,
        "updateNoticeDuplicate",
        "An update notice of that address is stored.",
    ),
    UPDATE_NOTICE_NOT_FOUND(HttpStatus.NOT_FOUND, "updateNoticeNotFound", "No update notice of that ID."),
    COUPON_REJECTED(HttpStatus.BAD_REQUEST, "couponRejected", "The coupon draft breaks the rules."),
    COUPON_NOTICE_NOT_FOUND(HttpStatus.NOT_FOUND, "couponNoticeNotFound", "No coupons of that notice."),
    OST_REJECTED(HttpStatus.BAD_REQUEST, "ostRejected", "The OST draft breaks the rules."),
    OST_NOT_FOUND(HttpStatus.NOT_FOUND, "ostNotFound", "No OST draft, track or video of that name or ID."),
}

/**
 * The error body, application/problem+json written by Boot's mapper: the members of the other
 * errors (`title`, `status`, `detail`, `code`) and the refused fields, as TacticProblem has them.
 * The detail is fixed per code; nothing of the request goes into it.
 */
@JsonInclude(JsonInclude.Include.NON_NULL)
data class ScheduleAdminProblem(
    val title: String,
    val status: Int,
    val detail: String,
    val code: String,
    /** 400 only. */
    val errors: List<ScheduleError>?,
    /** `updateNoticeDuplicate` only: the stored notice of that address. */
    val existing: UpdateNoticeView? = null,
) {
    companion object {
        fun of(
            code: ScheduleProblemCode,
            errors: List<ScheduleError>? = null,
            existing: UpdateNoticeView? = null,
        ): ScheduleAdminProblem =
            ScheduleAdminProblem(
                code.status.reasonPhrase,
                code.status.value(),
                code.detail,
                code.code,
                errors,
                existing,
            )
    }
}

class ScheduleException(
    val code: ScheduleProblemCode,
    val errors: List<ScheduleError>? = null,
    val existing: UpdateNoticeView? = null,
) : RuntimeException(code.code)

/**
 * A failure of the strict mapper as the one [ScheduleError] of that stage, as TacticJsonErrors
 * does for the tactic API. Jackson's message is never passed on: it quotes the input.
 */
object ScheduleJsonErrors {
    fun errorOf(cause: Throwable?): ScheduleError = ScheduleError(reasonOf(cause), TacticJsonErrors.pathOf(cause))

    private fun reasonOf(cause: Throwable?): ScheduleReason =
        when (cause) {
            null -> {
                ScheduleReason.MALFORMED_JSON
            }

            is StreamConstraintsException -> {
                ScheduleReason.TOO_LARGE
            }

            is InputCoercionException -> {
                ScheduleReason.INVALID_VALUE
            }

            is InvalidTypeIdException -> {
                ScheduleReason.UNKNOWN_KIND
            }

            is UnrecognizedPropertyException -> {
                ScheduleReason.UNKNOWN_PROPERTY
            }

            is DatabindException -> {
                ScheduleReason.INVALID_VALUE
            }

            is StreamReadException -> {
                if (cause.originalMessage.orEmpty().startsWith(TacticJsonErrors.DUPLICATE_PROPERTY_MESSAGE)) {
                    ScheduleReason.DUPLICATE_PROPERTY
                } else {
                    ScheduleReason.MALFORMED_JSON
                }
            }

            else -> {
                ScheduleReason.MALFORMED_JSON
            }
        }
}
