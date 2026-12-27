package mollu.archive.event

import mollu.archive.jooq.tables.records.GameEventsRecord
import mollu.archive.jooq.tables.records.ScheduleEntriesRecord
import mollu.archive.jooq.tables.references.RECRUITMENT_BANNERS
import mollu.archive.jooq.tables.references.RECRUITMENT_PERIODS
import mollu.archive.jooq.tables.references.SCHEDULE_ENTRIES
import mollu.archive.jooq.tables.references.STUDENT_KR_RELEASE_DATES
import mollu.archive.schedule.EntryRegion
import mollu.archive.schedule.EventDetails
import mollu.archive.schedule.EventIds
import mollu.archive.schedule.EventRunType
import mollu.archive.schedule.ForecastService
import mollu.archive.schedule.ForecastState
import mollu.archive.schedule.KST
import mollu.archive.schedule.PickupDetails
import mollu.archive.schedule.PickupRunType
import mollu.archive.schedule.ScheduleJson
import mollu.archive.schedule.ScheduleKind
import mollu.archive.schedule.UnreadableDetailsException
import org.jooq.DSLContext
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneOffset

/** One run's pickup students (spec 7 "픽업 학생"). */
data class EventPickupResponse(
    val runType: EventRunType,
    /** `confirmed` from our banners and entries; `forecast` from the 미래시 row of a run not yet in Korea. */
    val state: ForecastState,
    /** Each once, banners first, then entries, in their order. */
    val students: List<EventPickupStudentResponse>,
)

/**
 * One pickup student with its own run (docs PR 746): a 복각 student may be in a first run, a debut in
 * a rerun. Seen both ways in one run, first.
 */
data class EventPickupStudentResponse(
    val id: Int,
    val runType: PickupRunType,
    /**
     * First, and not out in Korea before: no `releasedOn` (spec 8) on a day before the start day of
     * the run's first banner or entry that names the student (a launch student's first banner is not).
     */
    val isNew: Boolean,
)

/**
 * The event's own pickups (spec 7): the `pickup`, `special_pickup` and `fes` banners linked to the
 * event (a rerun's 10000 + ID is the rerun), and the Korean pickup entries with `eventBound: true`
 * bound to an event entry of this event (same notice, same start). A run with none of these and no
 * Korean start takes the students of its 미래시 event row, as a forecast.
 */
internal class EventPickups(
    private val dsl: DSLContext,
    private val forecasts: ForecastService,
) {
    fun of(
        eventId: Int,
        runs: List<GameEventsRecord>,
        now: Instant,
    ): List<EventPickupResponse> {
        val releasedOn = releasedOn(now)
        // Per run, each student once in first-seen order with the start day of its earliest first
        // banner or entry: first when either way gave first.
        val firstDays = mutableMapOf<EventRunType, LinkedHashMap<Int, LocalDate?>>()
        for (pickup in bannerStudents(eventId) + entryStudents(eventId)) {
            val day = if (pickup.rerun) null else pickup.startsAt.atZone(KST).toLocalDate()
            for (id in pickup.studentIds) {
                val days = firstDays.getOrPut(pickup.run) { linkedMapOf() }
                days[id] = listOfNotNull(days[id], day).minOrNull()
            }
        }
        val confirmed =
            firstDays.mapValues { (_, days) ->
                days.map { (id, day) ->
                    // Not New when out in Korea before that first banner (a launch student's first one).
                    EventPickupStudentResponse(
                        id,
                        if (day == null) PickupRunType.RERUN else PickupRunType.FIRST,
                        isNew = day != null && releasedOn[id]?.isBefore(day) != true,
                    )
                }
            }
        val forecastRuns =
            runs
                .map { EventRunType.fromCode(it.runType!!)!! to it }
                .filter { (run, row) -> run !in confirmed && row.globalStartsAt == null }
                .map { it.first }
        val predicted = if (forecastRuns.isEmpty()) emptyMap() else predicted(eventId, forecastRuns, now)
        return EventRunType.entries.mapNotNull { run ->
            confirmed[run]?.let { EventPickupResponse(run, ForecastState.CONFIRMED, it) }
                ?: predicted[run]?.let { EventPickupResponse(run, ForecastState.FORECAST, it) }
        }
    }

    /** One banner's or entry's students in [run], with its own rerun flag and start. */
    private class Pickup(
        val run: EventRunType,
        val studentIds: List<Int>,
        val rerun: Boolean,
        val startsAt: Instant,
    )

    /**
     * Each student's Korean release day as GET /students gives `releasedOn` (spec 8): the stored
     * date, else the first banner that has started.
     */
    private fun releasedOn(now: Instant): Map<Int, LocalDate> {
        val days = mutableMapOf<Int, LocalDate>()
        dsl
            .select(
                RECRUITMENT_BANNERS.PICKUP_STUDENT_ID,
                RECRUITMENT_BANNERS.SECOND_PICKUP_STUDENT_ID,
                RECRUITMENT_PERIODS.STARTS_AT,
            ).from(RECRUITMENT_BANNERS)
            .join(RECRUITMENT_PERIODS)
            .on(RECRUITMENT_PERIODS.ID.eq(RECRUITMENT_BANNERS.PERIOD_ID))
            .where(RECRUITMENT_PERIODS.STARTS_AT.le(now.atOffset(ZoneOffset.UTC)))
            .fetch()
            .forEach { (first, second, startsAt) ->
                val day = startsAt!!.atZoneSameInstant(KST).toLocalDate()
                listOfNotNull(first, second).forEach { days.merge(it, day, ::minOf) }
            }
        dsl.selectFrom(STUDENT_KR_RELEASE_DATES).fetch().forEach { days[it.studentId!!] = it.releasedOn!! }
        return days
    }

    private fun bannerStudents(eventId: Int): List<Pickup> {
        val b = RECRUITMENT_BANNERS
        val p = RECRUITMENT_PERIODS
        return dsl
            .select(b.EVENT_ID, b.PICKUP_STUDENT_ID, b.SECOND_PICKUP_STUDENT_ID, b.RERUN, p.STARTS_AT)
            .from(b)
            .join(p)
            .on(p.ID.eq(b.PERIOD_ID))
            .where(
                b.EVENT_ID.`in`(eventId, eventId + EventIds.RERUN_ID_OFFSET),
                b.TYPE.`in`(BANNER_TYPES),
            ).orderBy(b.ID)
            .fetch()
            .map { (id, first, second, rerun, startsAt) ->
                val run = if (id!! in EventIds.RERUN_IDS) EventRunType.RERUN else EventRunType.FIRST
                Pickup(run, listOfNotNull(first, second), rerun!!, startsAt!!.toInstant())
            }
    }

    private fun entryStudents(eventId: Int): List<Pickup> {
        val e = SCHEDULE_ENTRIES
        val rows =
            dsl
                .selectFrom(e)
                .where(
                    e.REGION.eq(EntryRegion.KR.code),
                    e.KIND.`in`(ScheduleKind.EVENT.code, ScheduleKind.PICKUP.code),
                ).orderBy(e.STARTS_AT, e.ID)
                .fetch()

        fun details(row: ScheduleEntriesRecord) =
            try {
                ScheduleJson.read(ScheduleKind.fromCode(row.kind!!)!!, row.details!!.data())
            } catch (_: UnreadableDetailsException) {
                null
            }
        // (notice, start) of this event's entries to the run they open.
        val events =
            rows
                .mapNotNull { row ->
                    val details = details(row) as? EventDetails ?: return@mapNotNull null
                    val id = details.eventId ?: return@mapNotNull null
                    if (EventIds.eventIdOf(id) != eventId) return@mapNotNull null
                    val run = if (id in EventIds.RERUN_IDS) EventRunType.RERUN else details.runType
                    (row.sourceUrl!! to row.startsAt!!.toInstant()) to run
                }.toMap()
        return rows.mapNotNull { row ->
            val details = details(row) as? PickupDetails ?: return@mapNotNull null
            if (details.eventBound != true) return@mapNotNull null
            val run = events[row.sourceUrl!! to row.startsAt!!.toInstant()] ?: return@mapNotNull null
            Pickup(run, details.studentIds, details.runType == PickupRunType.RERUN, row.startsAt!!.toInstant())
        }
    }

    /** The students of the 미래시's forecast event rows of [runs], each once with its row's run (first wins). */
    private fun predicted(
        eventId: Int,
        runs: List<EventRunType>,
        now: Instant,
    ): Map<EventRunType, List<EventPickupStudentResponse>> =
        forecasts
            .forecast(now)
            .items
            .filter {
                it.kind == ScheduleKind.EVENT &&
                    it.state == ForecastState.FORECAST &&
                    it.event?.eventId == eventId &&
                    it.event.runType in runs
            }.groupBy({ it.event!!.runType }) { item -> item.pickups.flatMap { it.students } }
            .mapValues { (_, students) ->
                val runs = linkedMapOf<Int, Boolean>()
                students.flatten().forEach { runs.merge(it.id, it.runType == PickupRunType.RERUN, Boolean::and) }
                runs.map { (id, rerun) ->
                    EventPickupStudentResponse(
                        id,
                        if (rerun) PickupRunType.RERUN else PickupRunType.FIRST,
                        isNew = !rerun,
                    )
                }
            }.filterValues { it.isNotEmpty() }

    private companion object {
        /** A 리콜렉트 or 앙코르 run is not the event's (spec 7). */
        val BANNER_TYPES = listOf("pickup", "special_pickup", "fes")
    }
}
