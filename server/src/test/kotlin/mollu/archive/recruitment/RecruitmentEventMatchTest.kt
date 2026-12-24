package mollu.archive.recruitment

import org.junit.jupiter.api.Test
import java.time.OffsetDateTime
import kotlin.test.assertEquals

/**
 * The banner to event proposal (old rule and banner pictures plan 4.3): the run whose Korean period
 * holds the banner's start, by KST day (a run ending that day does not); of several, the run that
 * starts that day. Made-up runs.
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
    fun `a run ending on the banner's start day does not hold it`() {
        // The run ends 11-18 10:59 and the banner starts that day at 11:00: no other run, so none.
        val match = RecruitmentEventMatch.propose(at("2026-11-18T11:00+09:00"), listOf(november))
        assertEquals(EventMatch(null, EventMatchRule.NONE, emptyList()), match)
    }

    @Test
    fun `on a change day the run ending that day is out and the run starting that day is proposed`() {
        val match = RecruitmentEventMatch.propose(at("2026-11-18T11:00+09:00"), listOf(novemberRerun, november))
        assertEquals(EventMatch(10790, EventMatchRule.ONE, listOf(novemberRerun)), match)
    }

    @Test
    fun `a run still going after the start day and one starting that day, the one starting that day wins`() {
        val long = run(802, "2026-11-01T11:00+09:00", "2026-11-30T10:59+09:00")
        val match = RecruitmentEventMatch.propose(at("2026-11-18T11:00+09:00"), listOf(long, novemberRerun))
        assertEquals(EventMatch(10790, EventMatchRule.SAME_DAY_START, listOf(long, novemberRerun)), match)
    }

    @Test
    fun `a first run with no end holds a day within two weeks of its start, with a check`() {
        val open = EventRun(806, "끝 없음", at("2026-11-04T11:00+09:00"), null)
        val match = RecruitmentEventMatch.propose(at("2026-11-07T11:00+09:00"), listOf(open))
        assertEquals(EventMatch(806, EventMatchRule.ONE, listOf(open), listOf(EventMatchCheck.NO_END)), match)
        assertEquals("종료일 없음", EventMatchCheck.NO_END.label)
    }

    @Test
    fun `a run with no end does not hold a day past its two weeks`() {
        val open = EventRun(806, "끝 없음", at("2026-11-04T11:00+09:00"), null)
        val match = RecruitmentEventMatch.propose(at("2026-11-24T11:00+09:00"), listOf(open))
        assertEquals(EventMatch(null, EventMatchRule.NONE, emptyList()), match)
        // The last day held is the 14th from the start day; the 15th is out.
        assertEquals(806, RecruitmentEventMatch.propose(at("2026-11-17T11:00+09:00"), listOf(open)).eventId)
        assertEquals(null, RecruitmentEventMatch.propose(at("2026-11-18T11:00+09:00"), listOf(open)).eventId)
    }

    @Test
    fun `a rerun with no end behaves the same`() {
        val open = EventRun(10806, "끝 없음 복각", at("2026-11-04T11:00+09:00"), null)
        assertEquals(
            EventMatch(10806, EventMatchRule.ONE, listOf(open), listOf(EventMatchCheck.NO_END)),
            RecruitmentEventMatch.propose(at("2026-11-07T11:00+09:00"), listOf(open)),
        )
        val later = RecruitmentEventMatch.propose(at("2026-11-24T11:00+09:00"), listOf(open))
        assertEquals(EventMatchRule.NONE, later.rule)
    }

    @Test
    fun `a run with no end among the candidates gives the line a check even when another run is proposed`() {
        val open = EventRun(806, "끝 없음", at("2026-11-10T11:00+09:00"), null)
        val match = RecruitmentEventMatch.propose(at("2026-11-18T11:00+09:00"), listOf(open, novemberRerun))
        assertEquals(10790, match.eventId)
        assertEquals(EventMatchRule.SAME_DAY_START, match.rule)
        assertEquals(listOf(open, novemberRerun), match.candidates)
        assertEquals(listOf(EventMatchCheck.NO_END), match.checks)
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
