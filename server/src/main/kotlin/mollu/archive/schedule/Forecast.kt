package mollu.archive.schedule

import mollu.archive.basedata.BaseDataCode
import java.time.Duration
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneOffset

// The 미래시 forecast (plan docs/plans/2026-11-29-future-schedule.md, sections 4 and 5; spec 8
// `GET /forecast`): what is open in Korea now and what comes next, worked out from the stored
// schedule each time it is asked for. Nothing here is stored. The calculation is [ForecastCalculator];
// these are its inputs and its result.

/** Korean time. The groups, the 14 days and the "today" of the empty period are counted in it. */
val KST: ZoneOffset = ZoneOffset.ofHours(9)

/** A period; [end] is null for something without an end (a main story chapter). */
data class Span(
    val start: Instant,
    val end: Instant?,
) {
    fun overlaps(other: Span): Boolean = start < (other.end ?: Instant.MAX) && other.start < (end ?: Instant.MAX)

    /** Moved by [lag], with the same length. */
    fun shifted(lag: Duration): Span = Span(start + lag, end?.plus(lag))
}

/**
 * SchaleDB writes "no end" as a far-off close: 2100-01-01 00:00 KST, which is 2099-12-31 15:00 UTC
 * (4102412400; event 854, a conquest event, for one). Any close on or after 2099-01-01 00:00 UTC is
 * read as no end, so the exact value and its time zone do not matter. The import stores such a
 * close as null, and the reader ([openEnd]) treats one already stored the same way.
 */
val SCHALEDB_NO_END: Instant = Instant.parse("2099-01-01T00:00:00Z")

/** [end], or null when it is SchaleDB's "no end" ([SCHALEDB_NO_END]). */
fun openEnd(end: Instant?): Instant? = end?.takeIf { it < SCHALEDB_NO_END }

/** The period of a recorded round; a stored "no end" close reads as no end. */
val StoredObservation.span: Span get() = Span(startsAt.toInstant(), openEnd(endsAt?.toInstant()))

/** `schedule_entries.region`: a Korean confirmation, or a Japan item copied from a Japan notice. */
enum class EntryRegion(
    override val code: String,
) : BaseDataCode {
    KR("kr"),
    JP("jp"),
}

/** One readable row of `schedule_entries`. */
data class StoredEntry(
    val id: Long,
    val sourceUrl: String,
    val region: EntryRegion,
    val span: Span,
    val afterMaintenance: Boolean,
    val details: ScheduleDetails,
) {
    val kind: ScheduleKind get() = ScheduleJson.kindOf(details)
}

/** One run of one event (`game_events`); a region the run has not reached has no span. */
data class EventRun(
    val eventId: Int,
    val runType: EventRunType,
    val jp: Span?,
    val global: Span?,
) {
    val key: EventKey get() = EventKey(eventId, runType)
}

data class EventKey(
    val eventId: Int,
    val runType: EventRunType,
)

/**
 * One `seasons` row: a total assault ([TotalAssaultDetails]) or grand assault
 * ([GrandAssaultDetails]) of one region. [jpSeasonId] is the Japanese partner of a global row, as
 * the import paired them (spec 6.2 `seasons`).
 */
data class SeasonRun(
    val id: Long,
    val japanese: Boolean,
    val details: ScheduleDetails,
    val span: Span,
    val jpSeasonId: Long?,
    /** A Global season's number (`SeasonDisplay`); null when it is not a number or for Japan. */
    val display: Int? = null,
) {
    val kind: ScheduleKind get() = ScheduleJson.kindOf(details)
}

/** Everything the forecast reads, at one moment. */
data class ForecastInput(
    val now: Instant,
    val events: List<EventRun>,
    val seasons: List<SeasonRun>,
    val jpObservations: List<StoredObservation>,
    val globalObservations: List<StoredObservation>,
    val entries: List<StoredEntry>,
    /** `forecast_baselines.jp_backfill_from` of the kinds that have one. */
    val backfillFrom: Map<ScheduleKind, LocalDate>,
    /** The first day of the Japan record (KST), or null before any. */
    val firstRecordDay: LocalDate?,
    /** Students out in Japan and not on the global server, by ID. */
    val japanOnlyStudents: List<Int>,
    /** The time attacks SchaleDB has made public only in Japan (`jp_only_time_attacks`), by ID. */
    val japanOnlyTimeAttacks: List<TimeAttackDetails> = emptyList(),
    /**
     * Welfare (배포) students to the event that gives them (`students.welfare_event_id`): they are their
     * event's, never a pickup.
     */
    val welfareEvents: Map<Int, Int> = emptyMap(),
)

/** The two groups of the screen (plan section 5; no undated group from 2026-12-11, 4.3). */
enum class ForecastGroup(
    override val code: String,
) : BaseDataCode {
    /** 진행 중: opened in Korea and not ended. Always confirmed. */
    ONGOING("ongoing"),

    /** 다가오는 일정: confirmed items not started yet, and forecasts not ended. */
    UPCOMING("upcoming"),
}

/** 확정 or 예상. */
enum class ForecastState(
    override val code: String,
) : BaseDataCode {
    CONFIRMED("confirmed"),
    FORECAST("forecast"),
}

/** One student of a pickup. */
data class PickupStudent(
    val studentId: Int,
    val runType: PickupRunType,
)

/** A pickup drawn inside an event's row (plan 4.6). */
data class ForecastPickup(
    val state: ForecastState,
    val span: Span,
    val afterMaintenance: Boolean,
    val jpStart: Instant?,
    val late: Boolean,
    val students: List<PickupStudent>,
)

/** One row of the screen. */
data class ForecastItem(
    val group: ForecastGroup,
    val state: ForecastState,
    val kind: ScheduleKind,
    /** Null for a fallback line ([startsBy]). */
    val span: Span?,
    val afterMaintenance: Boolean,
    /** A forecast's Japan start. Null for a confirmed item and a fallback line. */
    val jpStart: Instant?,
    /** A forecast whose estimated start has passed. */
    val late: Boolean,
    /** The kind's fields; null for a pickup, whose students are [students]. */
    val details: ScheduleDetails?,
    /** A pickup row's students; empty otherwise. */
    val students: List<PickupStudent>,
    /** An event row's pickups (plan 4.6); empty otherwise. */
    val pickups: List<ForecastPickup>,
    /**
     * A fallback line's bound (plan 4.3 "Items with no Japan date"): the latest Korean start of its
     * items; null on any other row. A fallback line has no [span] and no [jpStart].
     */
    val startsBy: Instant? = null,
    /** A Joint Firing Drill fallback line's drills; empty otherwise. */
    val timeAttacks: List<TimeAttackDetails> = emptyList(),
    /** The Korean season number of an assault, multi floor raid or drill round (spec 8); else null. */
    val season: Int? = null,
    /**
     * An event row's welfare (배포) students, given away in the event (plan 4.3), with the run's run
     * type; empty otherwise.
     */
    val welfareStudents: List<PickupStudent> = emptyList(),
    /** A 전술 대회 season whose [span] end is the predicted next season's start, not a confirmed one. */
    val endForecast: Boolean = false,
    /** The notice address of the confirmed entry the row comes from; null for any other row. */
    val sourceUrl: String? = null,
)

data class ForecastResult(
    /** The first day of the Japan record while the empty period lasts (plan 4.3, section 5), else null. */
    val collectingSince: LocalDate?,
    /** The kinds whose forecast is hidden by the safeguard (plan 4.5), in the enum's order. */
    val hiddenKinds: List<ScheduleKind>,
    val items: List<ForecastItem>,
    /**
     * The Japan start of each Korean pickup student that the pairing paired (recruitment guide plan 5),
     * by the student and the Korean round's start.
     */
    val pickupJapanStarts: Map<Pair<PickupStudent, Instant>, Instant> = emptyMap(),
    /** The same for a 리콜렉트 or 앙코르 run, which pairs as a whole: by its mode and Korean start. */
    val runJapanStarts: Map<Pair<RecollectMode, Instant>, Instant> = emptyMap(),
)
