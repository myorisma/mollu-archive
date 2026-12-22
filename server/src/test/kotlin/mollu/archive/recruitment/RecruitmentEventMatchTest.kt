package mollu.archive.recruitment

import org.junit.jupiter.api.Test
import java.time.OffsetDateTime
import kotlin.test.assertEquals

/**
 * The banner to event proposal (old rule and banner pictures plan 4.3): the run whose Korean period
 * holds the banner's start, by KST day; on a change day the run that starts that day. Made-up runs.
 */
class RecruitmentEventMatchTest {
    private fun at(kst: String) = OffsetDateTime.parse(kst).toInstant()

    private fun run(
        id: Int,
        start: String,
        end: String,
    ) = EventRun(id, "이벤트 $id", at(start), at(end))

    private val november = run(801, "2026-11-04T11:00+09:00", "2026-11-18T10:59+09:00")
    private val novemberRerun = run(10790, "2026-11-18T11:00+09:00", "2026-12-02T10:59+09:00")

    @Test
    fun `one run holding the start is proposed`() {
        val match = RecruitmentEventMatch.propose(at("2026-11-11T11:00+09:00"), listOf(november, novemberRerun))
        assertEquals(EventMatch(801, EventMatchRule.ONE, listOf(november)), match)
    }

    @Test
    fun `on a change day the run that starts that day wins`() {
        // The old run still holds the day until 10:59; the banner starts with the new run at 11:00.
        val match = RecruitmentEventMatch.propose(at("2026-11-18T11:00+09:00"), listOf(novemberRerun, november))
        assertEquals(EventMatch(10790, EventMatchRule.SAME_DAY_START, listOf(november, novemberRerun)), match)
    }

    @Test
    fun `two overlapping runs with no same-day start stay empty and are listed`() {
        val long = run(802, "2026-11-01T11:00+09:00", "2026-11-30T10:59+09:00")
        val match = RecruitmentEventMatch.propose(at("2026-11-11T11:00+09:00"), listOf(november, long))
        assertEquals(EventMatch(null, EventMatchRule.AMBIGUOUS, listOf(long, november)), match)
    }

    @Test
    fun `two runs starting that day stay empty`() {
        val other = run(803, "2026-11-18T11:00+09:00", "2026-11-25T10:59+09:00")
        val match = RecruitmentEventMatch.propose(at("2026-11-18T11:00+09:00"), listOf(novemberRerun, other))
        assertEquals(EventMatchRule.AMBIGUOUS, match.rule)
        assertEquals(null, match.eventId)
        assertEquals(2, match.candidates.size)
    }

    @Test
    fun `no run holding the start proposes none`() {
        val match = RecruitmentEventMatch.propose(at("2026-12-09T11:00+09:00"), listOf(november, novemberRerun))
        assertEquals(EventMatch(null, EventMatchRule.NONE, emptyList()), match)
    }

    @Test
    fun `days are Korean days, not UTC days`() {
        // 2026-11-04T01:00+09:00 is still 11-03 in UTC; by the Korean day it is the run's first day.
        val match = RecruitmentEventMatch.propose(at("2026-11-04T01:00+09:00"), listOf(november))
        assertEquals(801, match.eventId)
        // The day after the run's last day is out, even within 24 hours of its end.
        assertEquals(null, RecruitmentEventMatch.propose(at("2026-11-19T00:30+09:00"), listOf(november)).eventId)
    }
}
