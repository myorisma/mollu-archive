package mollu.archive.recruitment

import io.swagger.v3.oas.annotations.media.Schema
import mollu.archive.mystudents.MyStudent
import mollu.archive.tactic.document.CodeValue
import org.springframework.http.HttpStatus
import org.springframework.http.ProblemDetail
import org.springframework.web.ErrorResponseException
import java.time.Instant
import java.time.OffsetDateTime

/** The event a banner belongs to (plan 3.1): the run's own ID, and the name "<name> 픽업" shows. */
data class RecruitmentEvent(
    val id: Int,
    /** Null when the event has no Korean name (shown by its number, design standard 5.14). */
    val name: String?,
    /** The event band's picture (design standard 63.0); null when missing or taken down: the text line alone. */
    val keyArtUrl: String?,
    /** The event's in-game banner, next in the picture chain (old-rule plan 4.2); null when missing or taken down. */
    val bannerUrl: String?,
)

data class RecruitmentPickup(
    val id: Int,
    val name: String,
    /** The record card portrait (design standard 63.4); null until copied or when taken down. */
    val collectionUrl: String?,
)

data class RecruitmentBanner(
    val id: Long,
    val periodId: Long,
    /** The period's Korean start and end (a banner has no times of its own, plan 3.1). */
    val startsAt: Instant,
    val endsAt: Instant,
    val type: BannerType,
    val rerun: Boolean,
    val stackScope: StackScope,
    /** Null for a banner with no event (단순 복각, plan 3.1). */
    val event: RecruitmentEvent?,
    /** One pickup student; two only for a launch-era tab. */
    val pickups: List<RecruitmentPickup>,
    /**
     * The banner's official pickup picture (spec 11.1, design standard 63.4), drawn on the record card
     * when its event has no banner picture; null when missing or taken down.
     */
    val pickupPictureUrl: String?,
    /** The member has a record of it (the picker's "기록함"). */
    val recorded: Boolean,
)

data class RecruitmentBannerPeriod(
    val id: Long,
    val startsAt: Instant,
    val endsAt: Instant,
    val banners: List<RecruitmentBanner>,
)

data class RecruitmentBannersResponse(
    /** Newest period first, [RecruitmentService.PERIODS_PER_PAGE] a page; only banners that have started. */
    val periods: List<RecruitmentBannerPeriod>,
    val hasMore: Boolean,
)

data class RecruitmentRecordStudent(
    val studentId: Int,
    val kind: StudentKind,
    /** Only on `pickup` entries; null when not known (a manual record not tagged yet). */
    val pityTag: PityTag?,
    /** `manual` when the member chose [pityTag]. */
    val tagSource: PitySource,
    /**
     * NEW: by default not in 내 학생 when it first entered this record (my students plan 6), or as the
     * member set it (old-rule plan 7.3). One per student per record: only on the student's first entry.
     */
    val isNew: Boolean,
)

data class RecruitmentRecord(
    val banner: RecruitmentBanner,
    /** All pulls on the banner: [gemPulls] + [ticketPulls] + [freePulls]. */
    val pulls: Int,
    @field:Schema(description = GEM_PULLS)
    val gemPulls: Int,
    @field:Schema(description = TICKET_PULLS)
    val ticketPulls: Int,
    @field:Schema(description = FREE_PULLS)
    val freePulls: Int,
    val star3Count: Int,
    val studentsUnnamed: Boolean,
    /** In the member's order; empty when [studentsUnnamed]. */
    val students: List<RecruitmentRecordStudent>,
    /** The start stack used, typed or prefilled; null where the banner has none or nothing is known. */
    val startStack: Int?,
    /** The member typed a start stack that differs from the prefill. */
    val startStackTyped: Boolean,
    val endStack: Int?,
    val pityMode: PitySource,
    /** Saved after 직접 고르기: manual even where the rule could decide, until the setting is turned back on. */
    val ownChoice: Boolean,
    /** Why the mode is `manual`; null when `auto`. */
    val manualReason: ManualReason?,
    /**
     * The 반천장 실패 count in effect: the rule's when `auto`; when `manual`, counted from the tags and
     * stacks with the students named, else the member's or the rule's.
     */
    val halfFailures: Int,
    /** The rule's count; null when the rule cannot tell. */
    val derivedHalfFailures: Int?,
    val memo: String?,
    val warnings: List<RecruitmentWarning>,
    val createdAt: Instant,
    val updatedAt: Instant,
)

/** `GET` and `PUT /me/recruitment/records/{bannerId}`. */
data class RecruitmentRecordPage(
    val banner: RecruitmentBanner,
    /** The record's start stack prefill (plan 4.1; a new record's when there is none). */
    val prefill: StackPrefill,
    /** Null when the member has no record of the banner yet. */
    val record: RecruitmentRecord?,
    /** Only in the answer of a save: the New students offered for 내 학생 (old-rule plan 7.3); null on `GET`. */
    val newStudents: RecruitmentNewStudents? = null,
)

/**
 * After a save (old-rule plan 7.3): the record's New students not in 내 학생 and not offered before for
 * this record, now marked offered. With [AddNewStudents.ASK] the screen asks; with [AddNewStudents.AUTO]
 * they are already added ([added], as `POST /me/students/add` with ★3 and the banner's Korean start).
 */
data class RecruitmentNewStudents(
    val offered: List<Int>,
    /** The 내 학생 rows this save created; empty with [AddNewStudents.ASK]. 되돌리기 deletes the unchanged ones. */
    val added: List<MyStudent>,
)

/** The member's "New 학생을 내 학생에" setting (old-rule plan 7.3). */
enum class AddNewStudents(
    override val code: String,
) : CodeValue {
    /** 매번 묻기 */
    ASK("ask"),

    /** 바로 추가 */
    AUTO("auto"),
}

/**
 * The old rule's block of a period before 2026-11-10 11:00 KST (old-rule plan 3.2, 3.3): its 모집
 * 포인트 and the member's exchanges, each 200 points for one of the period's pickup students.
 */
data class RecruitmentPeriodExchanges(
    /** 1 per recorded pull on the period's banners (청휘석, ticket and free). */
    val points: Int,
    /**
     * The exchanged students, in the member's order (교환 (천장)). One no longer a pickup of the period
     * (a banner correction) is left out here, from the exchange count behind [pointsLeft] and
     * [canExchange], and from the stats; a save of the list drops it. [points] stays the recorded pulls.
     */
    val students: List<RecruitmentExchange>,
    /** Toward the next exchange: points − 200 × exchanges, not below 0 (at the period's end, 기동석 조각). */
    val pointsLeft: Int,
    /** The points allow one more exchange: fewer exchanges than floor(points / 200), the cap (plan 12.1). */
    val canExchange: Boolean,
    /** `exchangesBeyondPoints` when more exchanges than the cap are left, after records were deleted or corrected. */
    val warnings: List<RecruitmentWarning>,
    /** "이 기간의 교환 학생을 확인해 주세요": the rule change cleared a 천장 here; saving the exchanges clears it. */
    val checkNeeded: Boolean,
    /** The period's pickup students, as its banners name them: the students an exchange may take. */
    val pickups: List<RecruitmentExchangePickup>,
    /** Only in the answer of a save: the New students offered for 내 학생, as a record's save; null in the list. */
    val newStudents: RecruitmentNewStudents? = null,
)

/** A student an exchange may take, with the rim its exchange gets (design standard 78.1, 94.1). */
data class RecruitmentExchangePickup(
    val id: Int,
    val name: String,
    val collectionUrl: String?,
    /** The kind of the period's lowest-ID banner with this pickup, as [RecruitmentExchange.bannerType]. */
    val bannerType: BannerType,
)

/** An exchanged student (plan 12.1); 초회 is the screen's, worked out from the records. */
data class RecruitmentExchange(
    val id: Int,
    val name: String,
    val collectionUrl: String?,
    /** NEW, as on a record's student (plan 7.3): on the student's first exchange of the period only. */
    val isNew: Boolean,
    /** The kind of the period's lowest-ID banner with this pickup, for the portrait's rim (design standard 78.1). */
    val bannerType: BannerType,
    /**
     * The event of the period's lowest-ID banner with this pickup that has one, for the card under
     * that event (design standard 85.3b); null when none of them has an event.
     */
    val eventId: Int?,
)

/**
 * A period's 청휘석 from 2026-11-10 11:00 KST (old-rule plan 5.3–5.5, 5.7), computed over the member's
 * periods with a record in order; with [override] the member's split is used instead.
 */
data class RecruitmentPeriodGems(
    /** The other-ticket (다른 티켓) and free pulls the records name; [RecruitmentPeriodRecords.pulls] is the total. */
    val otherTicketPulls: Int,
    val freePulls: Int,
    /** Mileage tickets the period's pulls earn. */
    val mileageEarned: Int,
    /** Unused tickets from the member's earlier periods. */
    val carriedIn: Int,
    /** Mileage tickets used here, carried-in ones included; with [override] its ticket pulls / 10. */
    val ticketsUsed: Int,
    /** Unused tickets passed to the member's next period; 0 on an overridden period. */
    val carriedOut: Int,
    /**
     * 남은 티켓: unused tickets with no later period, only on the last period; on an overridden one,
     * wherever it sits, [carriedIn] + [mileageEarned] − its typed ticket pulls / 10, not below 0 (plan 5.7 P2).
     */
    val leftTickets: Int,
    /** 청휘석 pulls: computed, or the override's. */
    val paidPulls: Int,
    /** [paidPulls] × 120. */
    val gems: Int,
    /** The other-ticket and free pulls are more than the pulls left to pay: [paidPulls] is 0. A warning only. */
    val paidBelowZero: Boolean,
    /** 직접 입력한 값; null when automatic. */
    val override: RecruitmentPeriodSplit?,
    /** The override's three counts do not add up to the period's pulls. A warning only (plan 5.7 P1). */
    val overrideMismatch: Boolean,
)

/**
 * The member's own split of a period (`recruitment_period_splits`), each 0 to 99999; also the body of
 * `PUT /me/recruitment/periods/{periodId}/split`, which needs all three.
 */
data class RecruitmentPeriodSplit(
    val gemPulls: Int,
    val ticketPulls: Int,
    val freePulls: Int,
)

data class RecruitmentPeriodRecords(
    val id: Long,
    val startsAt: Instant,
    val endsAt: Instant,
    /** All pulls of the member's records in the period (design standard 63.3 "기록한 모집"). */
    val pulls: Int,
    /** 마일리지 티켓 from [pulls] (plan 4.3); null for a period before 2026-11-10. */
    val mileageTickets: Int?,
    /** The old rule's points and exchanges; null for a period from 2026-11-10 11:00 KST. */
    val exchanges: RecruitmentPeriodExchanges?,
    /** The computed 청휘석; null for a period that starts before 2026-11-10 11:00 KST. */
    val gems: RecruitmentPeriodGems?,
    /** Newest banner first; empty for a period with exchanges only. */
    val records: List<RecruitmentRecord>,
)

/** One row of the stats table (design standard 63.3): non-fes banners, or fes. Rates are the screen's. */
data class RecruitmentStatsRow(
    val pulls: Int,
    val star3: Int,
    /** Pulls of the records with named students, the base of the pickup figures (plan 6). */
    val namedPulls: Int,
    /** Copies of the banners' own pickup students (픽업 ★3). */
    val pickups: Int,
    /** Old-rule exchanges, by the type of the banner whose pickup was taken; not in [star3] or [pickups]. */
    val exchanges: Int,
)

data class RecruitmentStats(
    val records: Int,
    val general: RecruitmentStatsRow,
    val fes: RecruitmentStatsRow,
    /** 청휘석 pulls × 120: the typed ones before 2026-11-10, then the sum of the period results. */
    val gemsSpent: Int,
    val gemPulls: Int,
    val ticketPulls: Int,
    val freePulls: Int,
    val mileageTickets: Int,
    /** 천장 tags plus old-rule exchanges (old-rule plan 3.6). */
    val ceilings: Int,
    val halfSuccesses: Int,
    val halfFailures: Int,
)

/** The 모집 스택 panel (design standard 63.2): the latest record of the scope by pull order. */
data class RecruitmentStackNow(
    val bannerId: Long,
    val endStack: Int?,
)

data class RecruitmentStacks(
    /** Null when the member has no record of the scope since 2026-11-10. */
    val regular: RecruitmentStackNow?,
    val special: RecruitmentStackNow?,
)

/** `GET /me/recruitment`. */
data class RecruitmentResponse(
    val pityAuto: Boolean,
    val addNewStudents: AddNewStudents,
    val stacks: RecruitmentStacks,
    val stats: RecruitmentStats,
    /** Newest first; only periods with a record. */
    val periods: List<RecruitmentPeriodRecords>,
)

data class RecruitmentStudentRequest(
    val studentId: Int,
    /** The member's own tag, only on this banner's pickup student; null, or the rule's tag, takes the rule's. */
    val pityTag: PityTag? = null,
    /**
     * The member's New mark (old-rule plan 7.3); the student's first entry that has one counts. Null on every
     * entry of a student: kept as stored, or for a student new to the record, New when not in 내 학생.
     */
    val isNew: Boolean? = null,
)

/** `PUT /me/recruitment/records/{bannerId}`. Limits: spec 6.5. */
data class RecruitmentRecordRequest(
    @field:Schema(description = GEM_PULLS + " Ignored when pulls is sent for a banner from 2026-11-10.")
    val gemPulls: Int = 0,
    @field:Schema(description = TICKET_PULLS)
    val ticketPulls: Int = 0,
    @field:Schema(description = FREE_PULLS)
    val freePulls: Int = 0,
    /**
     * All pulls on the banner. From 2026-11-10 the rest is pulls − ticketPulls − freePulls, refused
     * below 0 (`invalidPulls`); before, it must equal the three's sum. Null: the three are sent as stored.
     */
    @field:Schema(types = ["integer", "null"], format = "int32", requiredMode = Schema.RequiredMode.NOT_REQUIRED)
    val pulls: Int? = null,
    /** Only with [studentsUnnamed], then required (0 to the pulls); otherwise the count is the students named. */
    val star3Count: Int? = null,
    val studentsUnnamed: Boolean = false,
    /** Ignored when [studentsUnnamed]. */
    val students: List<RecruitmentStudentRequest> = emptyList(),
    /** Null or the prefill follows the prefill; another value counts as typed. Ignored where the banner has no start stack. */
    val startStack: Int? = null,
    /** Ignored where the banner has no stack. */
    val endStack: Int? = null,
    /**
     * Only with [studentsUnnamed], else `invalidHalfFailures` (a named record counts its own): the member's
     * own 반천장 실패 count; null, or the rule's count, takes the rule's.
     */
    val manualHalfFailures: Int? = null,
    /** 직접 고르기 (plan 4.2): keeps the record manual. False leaves a set flag as it is; turning the setting back on clears it. */
    val ownChoice: Boolean = false,
    /** At most 500 characters; blank is none. */
    val memo: String? = null,
    /**
     * The whole exchange list of the banner's period, as [RecruitmentExchangesRequest.students], saved with
     * the record in one transaction (all or nothing). Null leaves the exchanges as they are. `noExchange`
     * for a period from 2026-11-10, `invalidExchange` and `tooManyExchanges` as on the exchanges PUT.
     */
    @field:Schema(requiredMode = Schema.RequiredMode.NOT_REQUIRED)
    val exchanges: List<RecruitmentExchangeRequest>? = null,
)

/**
 * `PUT /me/recruitment/periods/{periodId}/exchanges`: the whole list; empty clears it. Required, so a
 * tab from before 2026-12-26 that sends `studentIds` gets a 400 and deletes nothing (plan 12.2).
 */
data class RecruitmentExchangesRequest(
    /**
     * One per exchange, in order; each a pickup student of the period's banners (either 폼). At most
     * floor(points / 200), or as many as are stored and shown (`tooManyExchanges`).
     */
    val students: List<RecruitmentExchangeRequest>,
)

/** One exchange of [RecruitmentExchangesRequest]. */
data class RecruitmentExchangeRequest(
    val studentId: Int,
    /** As [RecruitmentStudentRequest.isNew], per period: null keeps it as stored, or takes the automatic rule. */
    val isNew: Boolean? = null,
)

/** `POST /admin/recruitment/banners` and `PUT /admin/recruitment/banners/{id}` (plan 3.1, 7). */
data class RecruitmentBannerInput(
    /** The period's Korean start and end; banners with the same two share a period (plan 3.1). */
    val startsAt: OffsetDateTime,
    val endsAt: OffsetDateTime,
    val type: BannerType,
    val rerun: Boolean = false,
    /** The run's own `game_events` ID (a rerun run 10000 and up); null for a rerun with no event. */
    val eventId: Int? = null,
    /** The ★3 pickup student first; a second only for a launch-era tab. */
    val pickupStudentIds: List<Int>,
    /** Null: the type's default (plan 3.1), or on a correction the banner's own. */
    val stackScope: StackScope? = null,
    val sourceUrl: String,
)

/** One banner on the admin list. */
data class AdminRecruitmentBanner(
    val id: Long,
    val periodId: Long,
    val startsAt: Instant,
    val endsAt: Instant,
    val type: BannerType,
    val rerun: Boolean,
    val eventId: Int?,
    val pickupStudentIds: List<Int>,
    val stackScope: StackScope,
    val sourceUrl: String,
)

/** `GET /admin/recruitment/banners`: every banner, newest period first, future ones included. */
data class AdminRecruitmentBannersResponse(
    val banners: List<AdminRecruitmentBanner>,
)

/** `PUT /me/recruitment/settings`. */
data class RecruitmentSettings(
    /** Left out: unchanged. */
    val pityAuto: Boolean? = null,
    /** Left out: unchanged. */
    val addNewStudents: AddNewStudents? = null,
)

enum class RecruitmentError(
    val status: HttpStatus,
    val code: String,
    val detail: String,
) {
    BANNER_NOT_FOUND(HttpStatus.NOT_FOUND, "bannerNotFound", "No such banner, or it has not started."),
    RECORD_NOT_FOUND(HttpStatus.NOT_FOUND, "recordNotFound", "The member has no record of this banner."),
    BANNER_RECORDED(
        HttpStatus.CONFLICT,
        "bannerRecorded",
        "The member already has a record of the banner the record would move to.",
    ),
    PERIOD_NOT_FOUND(HttpStatus.NOT_FOUND, "periodNotFound", "No such period, or it has not started."),
    NO_EXCHANGE(HttpStatus.BAD_REQUEST, "noExchange", "Only a period before 2026-11-10 11:00 KST has exchanges."),
    INVALID_EXCHANGE(
        HttpStatus.BAD_REQUEST,
        "invalidExchange",
        "Each exchange is a pickup student of the period's banners, at most 100.",
    ),
    NO_SPLIT(
        HttpStatus.BAD_REQUEST,
        "noSplit",
        "Only a period from 2026-11-10 11:00 KST with a record of the member has a split.",
    ),
    TOO_MANY_EXCHANGES(
        HttpStatus.BAD_REQUEST,
        "tooManyExchanges",
        "At most one exchange per 200 recorded pulls of the period, or as many as are stored and shown.",
    ),
    INVALID_SPLIT(HttpStatus.BAD_REQUEST, "invalidSplit", "Each count of a split is 0 to 99999."),
    INVALID_FILTER(HttpStatus.BAD_REQUEST, "invalidFilter", "Unknown banner type."),
    INVALID_PULLS(
        HttpStatus.BAD_REQUEST,
        "invalidPulls",
        "Each pull count is 0 to 9999; from 2026-11-10 the other-ticket and free pulls are not above the total.",
    ),
    INVALID_STAR3_COUNT(
        HttpStatus.BAD_REQUEST,
        "invalidStar3Count",
        "The ★3 count is sent only with studentsUnnamed, then 0 to the total pulls.",
    ),
    INVALID_STACK(HttpStatus.BAD_REQUEST, "invalidStack", "A stack is 0 to 199."),
    INVALID_STUDENTS(
        HttpStatus.BAD_REQUEST,
        "invalidStudents",
        "At most one student per pull and 100 a record, and a tag only on this banner's pickup student.",
    ),
    STUDENT_NOT_FOUND(HttpStatus.BAD_REQUEST, "studentNotFound", "There is no such student."),
    INVALID_HALF_FAILURES(
        HttpStatus.BAD_REQUEST,
        "invalidHalfFailures",
        "The 반천장 실패 count is sent only with studentsUnnamed, then 0 to 99.",
    ),
    INVALID_MEMO(HttpStatus.BAD_REQUEST, "invalidMemo", "The memo is at most 500 characters."),
    NOT_STAR3(
        HttpStatus.BAD_REQUEST,
        "notStar3",
        "A record names only ★3 students, and a banner's first pickup student is a ★3 student.",
    ),
    INVALID_BANNER(
        HttpStatus.BAD_REQUEST,
        "invalidBanner",
        "The period ends after it starts and within 60 days; one or two different pickup students; an event ID " +
            "above 0; " +
            "an https source address of at most 500 characters.",
    ),
    RECORDS_ACROSS_RULE_CHANGE(
        HttpStatus.BAD_REQUEST,
        "recordsAcrossRuleChange",
        "Members recorded the banner: its start stays on the same side of 2026-11-10 11:00 KST, where the " +
            "records' pull counts change meaning.",
    ),
    BANNER_EXISTS(
        HttpStatus.CONFLICT,
        "bannerExists",
        "The source notice already has a banner for this pickup student.",
    ),
    PERIOD_HAS_EXCHANGES(
        HttpStatus.CONFLICT,
        "periodHasExchanges",
        "The banner is its period's last, and members' exchanges there have no place after 2026-11-10 11:00 KST.",
    ),
}

/** Written by Spring MVC's problem+json handling, as [mollu.archive.account.AccountException]. */
class RecruitmentException(
    val error: RecruitmentError,
) : ErrorResponseException(
        error.status,
        ProblemDetail.forStatusAndDetail(error.status, error.detail).apply { setProperty("code", error.code) },
        null,
    )

/** The per-era meaning of the three pull counts (old-rule plan 5.7). */
private const val GEM_PULLS =
    "Before 2026-11-10 11:00 KST the typed 청휘석 pulls; from then on the rest (total − ticketPulls − freePulls), " +
        "not 청휘석: the period's gems block has the 청휘석."
private const val TICKET_PULLS =
    "Before 2026-11-10 11:00 KST the typed ticket pulls; from then on the other-ticket (다른 티켓) pulls, no " +
        "mileage ticket."
private const val FREE_PULLS = "Free pulls."
