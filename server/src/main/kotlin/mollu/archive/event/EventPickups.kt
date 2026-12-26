package mollu.archive.event

import mollu.archive.jooq.tables.records.GameEventsRecord
import mollu.archive.jooq.tables.records.ScheduleEntriesRecord
import mollu.archive.jooq.tables.references.RECRUITMENT_BANNERS
import mollu.archive.jooq.tables.references.SCHEDULE_ENTRIES
import mollu.archive.schedule.EntryRegion
import mollu.archive.schedule.EventDetails
import mollu.archive.schedule.EventIds
import mollu.archive.schedule.EventRunType
import mollu.archive.schedule.ForecastService
import mollu.archive.schedule.ForecastState
import mollu.archive.schedule.PickupDetails
import mollu.archive.schedule.ScheduleJson
import mollu.archive.schedule.ScheduleKind
import mollu.archive.schedule.UnreadableDetailsException
import org.jooq.DSLContext
import java.time.Instant

/** One run's pickup students (spec 7 "픽업 학생"). */
data class EventPickupResponse(
    val runType: EventRunType,
    /** `confirmed` from our banners and entries; `forecast` from the 미래시 row of a run not yet in Korea. */
    val state: ForecastState,
    /** Each once, banners first, then entries, in their order. */
    val studentIds: List<Int>,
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
        val confirmed = mutableMapOf<EventRunType, LinkedHashSet<Int>>()
        bannerStudents(eventId).forEach { (run, ids) -> confirmed.getOrPut(run) { linkedSetOf() } += ids }
        entryStudents(eventId).forEach { (run, ids) -> confirmed.getOrPut(run) { linkedSetOf() } += ids }
        val forecastRuns =
            runs
                .map { EventRunType.fromCode(it.runType!!)!! to it }
                .filter { (run, row) -> run !in confirmed && row.globalStartsAt == null }
                .map { it.first }
        val predicted = if (forecastRuns.isEmpty()) emptyMap() else predicted(eventId, forecastRuns, now)
        return EventRunType.entries.mapNotNull { run ->
            confirmed[run]?.let { EventPickupResponse(run, ForecastState.CONFIRMED, it.toList()) }
                ?: predicted[run]?.let { EventPickupResponse(run, ForecastState.FORECAST, it) }
        }
    }

    private fun bannerStudents(eventId: Int): List<Pair<EventRunType, List<Int>>> {
        val b = RECRUITMENT_BANNERS
        return dsl
            .select(b.EVENT_ID, b.PICKUP_STUDENT_ID, b.SECOND_PICKUP_STUDENT_ID)
            .from(b)
            .where(
                b.EVENT_ID.`in`(eventId, eventId + EventIds.RERUN_ID_OFFSET),
                b.TYPE.`in`(BANNER_TYPES),
            ).orderBy(b.ID)
            .fetch()
            .map { (id, first, second) ->
                val run = if (id!! in EventIds.RERUN_IDS) EventRunType.RERUN else EventRunType.FIRST
                run to listOfNotNull(first, second)
            }
    }

    private fun entryStudents(eventId: Int): List<Pair<EventRunType, List<Int>>> {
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
            run to details.studentIds
        }
    }

    /** The students of the 미래시's forecast event rows of [runs], each once. */
    private fun predicted(
        eventId: Int,
        runs: List<EventRunType>,
        now: Instant,
    ): Map<EventRunType, List<Int>> =
        forecasts
            .forecast(now)
            .items
            .filter {
                it.kind == ScheduleKind.EVENT &&
                    it.state == ForecastState.FORECAST &&
                    it.event?.eventId == eventId &&
                    it.event.runType in runs
            }.groupBy({ it.event!!.runType }) { item -> item.pickups.flatMap { p -> p.students.map { it.id } } }
            .mapValues { (_, ids) -> ids.flatten().distinct() }
            .filterValues { it.isNotEmpty() }

    private companion object {
        /** A 리콜렉트 or 앙코르 run is not the event's (spec 7). */
        val BANNER_TYPES = listOf("pickup", "special_pickup", "fes")
    }
}
