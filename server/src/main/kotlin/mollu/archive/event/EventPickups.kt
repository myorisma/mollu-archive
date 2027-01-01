package mollu.archive.event

import mollu.archive.basedata.krReleaseDays
import mollu.archive.jooq.tables.records.GameEventsRecord
import mollu.archive.jooq.tables.records.ScheduleEntriesRecord
import mollu.archive.jooq.tables.references.RECRUITMENT_BANNERS
import mollu.archive.jooq.tables.references.RECRUITMENT_PERIODS
import mollu.archive.jooq.tables.references.SCHEDULE_ENTRIES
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
     * the run's earliest first banner, entry or 미래시 pickup naming the student (so a launch
     * student's first banner is not New).
     */
    val isNew: Boolean,
)

/**
 * The event's own pickups (spec 7): the `pickup`, `special_pickup` and `fes` banners linked to the
 * event (a rerun's 10000 + ID is the rerun) that start in none of its [EventOlderRuns] and on or after
 * the event's earliest Korean start day (by KST day; an event with no Korean start keeps them all),
 * and the Korean pickup entries with `eventBound: true` bound to an event entry of this event (same
 * notice, same start). A run with none of these and no Korean start takes the students of its 미래시
 * event row, as a forecast.
 */
internal class EventPickups(
    private val dsl: DSLContext,
    private val forecasts: ForecastService,
) {
    /** The runs' pickups and the [EventOlderRuns] with their own banners' students. */
    fun of(
        eventId: Int,
        runs: List<GameEventsRecord>,
        now: Instant,
    ): Pair<List<EventPickupResponse>, List<EventOlderRunResponse>> {
        val releasedOn = dsl.krReleaseDays(now)
        val olderRuns = EventOlderRuns.of(eventId)
        // A banner that starts in an older run is that run's, whatever the event's start says.
        val (older, own) = bannerStudents(eventId).partition { b -> olderRuns.any { b.startsAt in it } }
        val olderResponses =
            olderRuns.map { run ->
                // One list per run: a rerun ID's banner counts as the run's too.
                val inRun =
                    older
                        .filter { it.startsAt in run }
                        .map { Pickup(EventRunType.FIRST, it.studentIds, it.rerun, it.startsAt) }
                val picked = students(inRun, releasedOn)[EventRunType.FIRST].orEmpty()
                EventOlderRunResponse(run.startsAt, run.endsAt, picked)
            }
        // A banner whose KST start day is before the event's earliest Korean start day belongs to a
        // Korean run the base data lacks: left out. No Korean start: all stay.
        val firstDay = runs.mapNotNull { it.globalStartsAt?.toInstant() }.minOrNull()?.let(::kstDay)
        val banners = own.filter { firstDay == null || kstDay(it.startsAt) >= firstDay }
        val confirmed = students(banners + entryStudents(eventId), releasedOn)
        val forecastRuns =
            runs
                .map { EventRunType.fromCode(it.runType!!)!! to it }
                .filter { (run, row) -> run !in confirmed && row.globalStartsAt == null }
                .map { it.first }
        val predicted =
            if (forecastRuns.isEmpty()) emptyMap() else students(predicted(eventId, forecastRuns, now), releasedOn)
        val pickups =
            EventRunType.entries.mapNotNull { run ->
                confirmed[run]?.let { EventPickupResponse(run, ForecastState.CONFIRMED, it) }
                    ?: predicted[run]?.let { EventPickupResponse(run, ForecastState.FORECAST, it) }
            }
        return pickups to olderResponses
    }

    /** One banner's, entry's or 미래시 pickup's students in [run], with its own rerun flag and start. */
    private class Pickup(
        val run: EventRunType,
        val studentIds: List<Int>,
        val rerun: Boolean,
        val startsAt: Instant,
    )

    /**
     * Per run, each student once in first-seen order, first when either way gave first, and New
     * unless out in Korea before the start day of its earliest first pickup (a launch student's
     * first banner).
     */
    private fun students(
        pickups: List<Pickup>,
        releasedOn: Map<Int, LocalDate>,
    ): Map<EventRunType, List<EventPickupStudentResponse>> {
        val firstDays = mutableMapOf<EventRunType, LinkedHashMap<Int, LocalDate?>>()
        for (pickup in pickups) {
            val day = if (pickup.rerun) null else pickup.startsAt.atZone(KST).toLocalDate()
            for (id in pickup.studentIds) {
                val days = firstDays.getOrPut(pickup.run) { linkedMapOf() }
                days[id] = listOfNotNull(days[id], day).minOrNull()
            }
        }
        return firstDays.mapValues { (_, days) ->
            days.map { (id, day) ->
                EventPickupStudentResponse(
                    id,
                    if (day == null) PickupRunType.RERUN else PickupRunType.FIRST,
                    isNew = day != null && releasedOn[id]?.isBefore(day) != true,
                )
            }
        }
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

    /** The pickups of the 미래시's forecast event rows of [runs], one per student with its own run. */
    private fun predicted(
        eventId: Int,
        runs: List<EventRunType>,
        now: Instant,
    ): List<Pickup> =
        forecasts
            .forecast(now)
            .items
            .filter {
                it.kind == ScheduleKind.EVENT &&
                    it.state == ForecastState.FORECAST &&
                    it.event?.eventId == eventId &&
                    it.event.runType in runs
            }.flatMap { item ->
                item.pickups.flatMap { pickup ->
                    pickup.students.map {
                        Pickup(item.event!!.runType, listOf(it.id), it.runType == PickupRunType.RERUN, pickup.startsAt)
                    }
                }
            }

    private companion object {
        /** A 리콜렉트 or 앙코르 run is not the event's (spec 7). */
        val BANNER_TYPES = listOf("pickup", "special_pickup", "fes")

        fun kstDay(at: Instant): LocalDate = at.atZone(KST).toLocalDate()
    }
}
