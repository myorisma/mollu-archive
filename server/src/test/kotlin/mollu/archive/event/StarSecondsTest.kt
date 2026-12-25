package mollu.archive.event

import mollu.archive.basedata.schaledb.EventStageKind
import org.junit.jupiter.api.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

/** The 챌린지 ★ time from the stored `star_condition` (spec 7, direction.md 90.8). */
class StarSecondsTest {
    @Test
    fun `a 챌린지 with the pair seconds and 1 shows those seconds`() {
        assertEquals(180, starSecondsOf(EventStageKind.CHALLENGE, listOf(180, 1)))
    }

    @Test
    fun `a 퀘스트 never shows a star time`() {
        assertNull(starSecondsOf(EventStageKind.QUEST, listOf(120, 1)))
    }

    @Test
    fun `a 챌린지 with another pair or no value shows none`() {
        assertNull(starSecondsOf(EventStageKind.CHALLENGE, listOf(8, 5)))
        assertNull(starSecondsOf(EventStageKind.CHALLENGE, listOf(120)))
        assertNull(starSecondsOf(EventStageKind.CHALLENGE, null))
    }
}
