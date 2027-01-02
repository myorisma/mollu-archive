package mollu.archive.ranking

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

/** The score bars (plan 7 "The score bars") and their finer steps near platinum (plan 11), made-up scores only. */
class RankingScoreBarsTest {
    /** A platinum rank past every made-up file: no cut, so no `near`. */
    private fun bars(vararg scores: Int) = RankingScoreBars.of(scores, 10_000).bars.map { it.toList() }

    private fun near(
        platinum: Int,
        vararg scores: Int,
    ) = RankingScoreBars.of(scores, platinum).near

    @Test
    fun `each clear counts once in the bar of its 10,000 points, lowest bar first`() {
        assertEquals(
            listOf(listOf(0, 1), listOf(10_000, 2), listOf(20_000, 3)),
            bars(29_999, 20_000, 20_000, 19_999, 10_000, 9_999),
        )
        assertEquals(10_000, RankingScoreBars.of(intArrayOf(1), 10_000).width)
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

    @Test
    fun `near runs to 1,2 times the platinum rank with every clear of its last score, in steps of 1, 2 or 5`() {
        // Platinum rank 5: places 1 to 6, and place 7 with the score of place 6. 14,144 points from the
        // cut to 1위 over 100 is 141.44, so steps of 200.
        val near =
            near(
                5,
                1_014_144,
                1_010_000,
                1_005_000,
                1_002_000,
                1_000_000,
                999_950,
                999_950,
                999_000,
                500,
            )!!
        assertEquals(200, near.width)
        assertEquals(
            listOf(
                listOf(999_800, 2),
                listOf(1_000_000, 1),
                listOf(1_002_000, 1),
                listOf(1_005_000, 1),
                listOf(1_010_000, 1),
                listOf(1_014_000, 1),
            ),
            near.bars.map { it.toList() },
        )
        assertNull(near.near)
    }

    @Test
    fun `near has steps of at least 100, covers a shorter file whole, and is none at 10,000 or without a cut`() {
        // 500 points over 100 is 5, below the floor. Five runs at platinum rank 5: all of them.
        val narrow = near(5, 1_000_500, 1_000_400, 1_000_300, 1_000_200, 1_000_000)!!
        assertEquals(100, narrow.width)
        assertEquals(5, narrow.bars.sumOf { it[1] })
        // 500,000 points: steps of 5,000; 500,001: 10,000, which the plain bars are already.
        assertEquals(5_000, near(2, 1_500_000, 1_000_000)!!.width)
        assertNull(near(2, 1_500_001, 1_000_000))
        assertNull(near(3, 1_000, 900))
    }
}
