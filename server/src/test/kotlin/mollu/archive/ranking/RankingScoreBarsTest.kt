package mollu.archive.ranking

import kotlin.test.Test
import kotlin.test.assertEquals

/** The score bars (plan 7 "The score bars"), made-up scores only. */
class RankingScoreBarsTest {
    private fun bars(vararg scores: Int) = RankingScoreBars.of(scores).bars.map { it.toList() }

    @Test
    fun `each clear counts once in the bar of its 10,000 points, lowest bar first`() {
        assertEquals(
            listOf(listOf(0, 1), listOf(10_000, 2), listOf(20_000, 3)),
            bars(29_999, 20_000, 20_000, 19_999, 10_000, 9_999),
        )
        assertEquals(10_000, RankingScoreBars.of(intArrayOf(1)).width)
    }

    @Test
    fun `empty bars are left out`() {
        assertEquals(
            listOf(listOf(0, 1), listOf(120_000_000, 2)),
            bars(120_009_999, 120_000_000, 5),
        )
    }

    @Test
    fun `a single clear is one bar`() {
        assertEquals(listOf(listOf(90_000, 1)), bars(95_432))
    }
}
