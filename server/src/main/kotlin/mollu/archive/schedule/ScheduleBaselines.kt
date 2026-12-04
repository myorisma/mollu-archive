package mollu.archive.schedule

import mollu.archive.basedata.Region
import mollu.archive.jooq.tables.references.FORECAST_BASELINES
import mollu.archive.jooq.tables.references.SCHEDULE_ENTRIES
import mollu.archive.jooq.tables.references.SCHEDULE_OBSERVATIONS
import org.jooq.DSLContext
import org.jooq.impl.DSL
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneOffset

/** One kind's Japan base date on the admin screen (plan 5). */
data class BaselineView(
    /** `time_attack`, `multi_floor_raid` or `pickup`. */
    val kind: ScheduleKind,
    /** The backfill start, `YYYY-MM-DD`; null: the first day of the record. */
    val jpBackfillFrom: String?,
    /** The `jp` entries of this kind that start before the first day of the record. */
    val backfilledCount: Int,
    /**
     * True when [jpBackfillFrom] is set but no `jp` entry of this kind starts between it and the
     * first day of the record any more (deleted or replaced since): the forecast then uses the
     * first day of the record ("메운 항목이 없어 기록 첫날을 씁니다", plan 5).
     */
    val ignored: Boolean,
)

data class BaselinesResponse(
    /**
     * The first day of the record (plan 4.1): the Korean day of the first run that recorded what
     * Japan had open. Null before any.
     */
    val firstRecordedDay: String?,
    /** The three kinds, in the order of [ScheduleBaselines.KINDS]. */
    val kinds: List<BaselineView>,
)

/**
 * The Japan base dates (`forecast_baselines`, plan 4.1, 4.3, 5): per kind forecast from the
 * record, the day from which the Japan schedule was backfilled without a gap. Nothing is computed
 * when one changes: the forecast reads them at answer time.
 */
class ScheduleBaselines(
    private val dsl: DSLContext,
) {
    /**
     * The first day of the record, whatever the kind (plan 4.1): the first run that recorded a
     * Japan item is the earliest `observed_at` of a Japan row, since a run adds only rows not
     * there yet. In Korean time.
     */
    fun firstRecordedDay(): LocalDate? =
        dsl
            .select(DSL.min(SCHEDULE_OBSERVATIONS.OBSERVED_AT))
            .from(SCHEDULE_OBSERVATIONS)
            .where(SCHEDULE_OBSERVATIONS.REGION.eq(Region.JP.code))
            .fetchOne()
            ?.value1()
            ?.atZoneSameInstant(KST)
            ?.toLocalDate()

    /** The stored dates by kind; a kind without a row has none. */
    fun stored(): Map<ScheduleKind, LocalDate?> =
        dsl
            .selectFrom(FORECAST_BASELINES)
            .fetch()
            .mapNotNull { row -> ScheduleKind.fromCode(row.kind!!)?.let { it to row.jpBackfillFrom } }
            .toMap()

    fun view(): BaselinesResponse {
        val first = firstRecordedDay()
        val stored = stored()
        return BaselinesResponse(
            firstRecordedDay = first?.toString(),
            kinds =
                KINDS.map { kind ->
                    val from = stored[kind]
                    BaselineView(
                        kind = kind,
                        jpBackfillFrom = from?.toString(),
                        backfilledCount = jpEntries(kind, null, first),
                        ignored = from != null && (first == null || jpEntries(kind, from, first) == 0),
                    )
                },
        )
    }

    /**
     * Sets the three dates. A kind whose date does not change is not checked again, so a date
     * whose basis was deleted since (shown as ignored) does not block the others. A new date must
     * be before the first day of the record, and a `jp` entry of that kind must start between the
     * two (plan 5). Null clears it.
     */
    fun update(
        request: BaselinesRequest,
        now: Instant,
    ) {
        val wanted =
            mapOf(
                ScheduleKind.TIME_ATTACK to (request.timeAttack to "/timeAttack"),
                ScheduleKind.MULTI_FLOOR_RAID to (request.multiFloorRaid to "/multiFloorRaid"),
                ScheduleKind.PICKUP to (request.pickup to "/pickup"),
            )
        val stored = stored()
        val first = firstRecordedDay()
        val errors = mutableListOf<ScheduleError>()
        val changes = mutableMapOf<ScheduleKind, LocalDate?>()
        for ((kind, value) in wanted) {
            val (text, path) = value
            if (text == null) {
                if (stored[kind] != null) changes[kind] = null
                continue
            }
            val date = ScheduleDraftCheck.parseDate(text)
            when {
                date == null -> {
                    errors += ScheduleError(ScheduleReason.INVALID_DATE, path)
                }

                date == stored[kind] -> {
                    Unit
                }

                first == null -> {
                    errors += ScheduleError(ScheduleReason.NO_RECORDS, path)
                }

                !date.isBefore(first) -> {
                    errors += ScheduleError(ScheduleReason.NOT_BEFORE_FIRST_RECORDED_DAY, path)
                }

                jpEntries(kind, date, first) == 0 -> {
                    errors += ScheduleError(ScheduleReason.NO_BACKFILLED_ENTRIES, path)
                }

                else -> {
                    changes[kind] = date
                }
            }
        }
        if (errors.isNotEmpty()) throw ScheduleException(ScheduleProblemCode.BASELINES_REJECTED, errors)
        val at = now.atOffset(ZoneOffset.UTC)
        for ((kind, date) in changes) {
            dsl
                .insertInto(FORECAST_BASELINES)
                .set(FORECAST_BASELINES.KIND, kind.code)
                .set(FORECAST_BASELINES.JP_BACKFILL_FROM, date)
                .set(FORECAST_BASELINES.UPDATED_AT, at)
                .onConflict(FORECAST_BASELINES.KIND)
                .doUpdate()
                .set(FORECAST_BASELINES.JP_BACKFILL_FROM, date)
                .set(FORECAST_BASELINES.UPDATED_AT, at)
                .execute()
        }
    }

    /**
     * The `jp` entries of [kind] that start on or after [from] (any day when null) and before
     * [until] (any day when null), by their Korean day.
     */
    private fun jpEntries(
        kind: ScheduleKind,
        from: LocalDate?,
        until: LocalDate?,
    ): Int {
        var condition =
            SCHEDULE_ENTRIES.REGION
                .eq(ScheduleRegion.JP.code)
                .and(SCHEDULE_ENTRIES.KIND.eq(kind.code))
        if (from !=
            null
        ) {
            condition = condition.and(SCHEDULE_ENTRIES.STARTS_AT.ge(from.atStartOfDay(KST).toOffsetDateTime()))
        }
        if (until !=
            null
        ) {
            condition = condition.and(SCHEDULE_ENTRIES.STARTS_AT.lt(until.atStartOfDay(KST).toOffsetDateTime()))
        }
        return dsl.fetchCount(SCHEDULE_ENTRIES, condition)
    }

    companion object {
        /** The kinds forecast from the record (plan 4.1), in the screen's order. */
        val KINDS: List<ScheduleKind> =
            listOf(ScheduleKind.TIME_ATTACK, ScheduleKind.MULTI_FLOOR_RAID, ScheduleKind.PICKUP)
    }
}
