package mollu.archive.event

import mollu.archive.basedata.Region
import mollu.archive.schedule.EventRunType
import org.junit.jupiter.api.Test
import java.time.Instant
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** The reviewed list of run ends (spec 6.2 "Ends the source leaves out"). */
class EventReviewedEndsTest {
    @Test
    fun `a permanent run never takes a reviewed end`() {
        assertTrue(EventReviewedEnds.ENDS.none { it.runType == EventRunType.PERMANENT })
        assertNull(EventReviewedEnds.endOf(854, EventRunType.PERMANENT.code, Region.GLOBAL, null))
    }

    @Test
    fun `a source end wins, and a far-off close counts as empty`() {
        val source = Instant.parse("2026-06-30T02:00:00Z")
        assertEquals(source, EventReviewedEnds.endOf(854, "first", Region.GLOBAL, source))
        assertEquals(
            Instant.parse("2026-06-09T01:59:00Z"),
            EventReviewedEnds.endOf(854, "first", Region.GLOBAL, Instant.parse("2099-12-31T15:00:00Z")),
        )
        assertNull(EventReviewedEnds.endOf(854, "rerun", Region.GLOBAL, null))
    }
}
