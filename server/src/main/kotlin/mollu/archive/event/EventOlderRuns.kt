package mollu.archive.event

import java.time.Instant
import java.time.OffsetDateTime

/** One Korean run of an event that the base data lacks (spec 7; the sources are in the docs). */
data class EventOlderRun(
    val eventId: Int,
    val startsAt: Instant,
    val endsAt: Instant,
) {
    /** A banner is the run's when it starts while the run is open. */
    operator fun contains(at: Instant): Boolean = at >= startsAt && at < endsAt
}

/** An older run with the students of its own banners, as in [EventPickupResponse]. */
data class EventOlderRunResponse(
    val startsAt: Instant,
    val endsAt: Instant,
    /** Each once, in banner order; empty when no banner of the event starts in the run. */
    val students: List<EventPickupStudentResponse>,
)

/** The checked list of event story rework plan 9, oldest first; the official notices are in the docs. */
object EventOlderRuns {
    val RUNS: List<EventOlderRun> =
        listOf(
            "2022-06-21T04:00" to "2022-07-05T12:00",
            "2022-12-27T11:00" to "2023-01-10T10:59",
            // The notice says only "after maintenance": 11:00, as its banners.
            "2023-02-14T11:00" to "2023-02-28T10:59",
            "2023-05-16T11:00" to "2023-05-30T10:59",
        ).map { (start, end) -> EventOlderRun(701, kst(start), kst(end)) }

    fun of(eventId: Int): List<EventOlderRun> = RUNS.filter { it.eventId == eventId }

    private fun kst(local: String): Instant = OffsetDateTime.parse("$local+09:00").toInstant()
}
