package mollu.archive.event

import mollu.archive.basedata.Region
import mollu.archive.schedule.EventRunType
import mollu.archive.schedule.openEnd
import java.time.Instant
import java.time.OffsetDateTime

/** A run's end that the source leaves out, read from its official notice. */
data class EventReviewedEnd(
    val eventId: Int,
    val runType: EventRunType,
    val region: Region,
    /** The event's own end, not the rewards exchange's. */
    val endsAt: Instant,
    val noticeUrl: String,
)

/**
 * The checked list of run ends the base data lacks (spec 6.2 "Ends the source leaves out"). Applied on
 * read, and only while the stored end is empty or SchaleDB's far-off close ([openEnd]): an end the
 * source gives later wins, so no import is needed either way. A `permanent` run has no end and never
 * takes one from here.
 */
object EventReviewedEnds {
    val ENDS: List<EventReviewedEnd> =
        listOf(
            EventReviewedEnd(
                854,
                EventRunType.FIRST,
                Region.GLOBAL,
                at("2026-06-09T10:59+09:00"),
                "https://forum.nexon.com/bluearchive/board_view?board=1076&thread=3429786",
            ),
            EventReviewedEnd(
                854,
                EventRunType.FIRST,
                Region.JP,
                at("2026-01-29T10:59+09:00"),
                "https://bluearchive.jp/news/newsJump/624",
            ),
        )

    init {
        require(ENDS.none { it.runType == EventRunType.PERMANENT }) { "A permanent run takes no reviewed end" }
    }

    /** [stored] when it is a real end, else the reviewed end of the run in [region], else null. */
    fun endOf(
        eventId: Int,
        runType: String,
        region: Region,
        stored: Instant?,
    ): Instant? =
        openEnd(stored)
            ?: ENDS
                .find { it.eventId == eventId && it.runType.code == runType && it.region == region }
                ?.endsAt

    private fun at(offset: String): Instant = OffsetDateTime.parse(offset).toInstant()
}
