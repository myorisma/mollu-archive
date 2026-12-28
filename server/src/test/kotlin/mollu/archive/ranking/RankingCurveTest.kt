package mollu.archive.ranking

import mollu.archive.basedata.Content
import java.time.LocalDate
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** The curve, the cut and the platinum rank (plan 6, 7), made-up scores only. */
class RankingCurveTest {
    // 10,000 runs falling by 1 from 50,000, with a jump after rank 3,000 and the last rank at 1.
    private val scores = IntArray(10_000) { if (it < 3_000) 50_000 - it else 20_000 - it }

    // 60,000 runs in groups with gaps and a bent tail: flat steps, a cliff, then a slow curve with noise.
    private val groups =
        IntArray(60_000) { i ->
            when {
                i < 5_000 -> 9_000_000 - (i / 700) * 150_000
                i < 5_001 -> 6_000_000
                else -> (4_000_000 * Math.exp(-(i - 5_000) / 9_000.0)).toInt() + (i % 3) * 90
            }
        }

    @Test
    fun `the line between stored points stays within the limit at every rank`() {
        val platinum = 10_000
        val points = RankingCurve.points(groups, listOf(platinum, 4_200), platinum)
        val ranks = points.map { it[0] }
        assertEquals(ranks.sorted().distinct(), ranks)
        assertTrue(points.all { groups[it[0] - 1] == it[1] })
        for ((a, b) in points.zipWithNext()) {
            for (rank in a[0]..b[0]) {
                val line = a[1] + (b[1] - a[1]).toDouble() * (rank - a[0]) / (b[0] - a[0])
                val limit = if (rank <= 2 * platinum) 200 else 1_000
                val real = groups[rank - 1]
                assertTrue(Math.abs(line - real) <= limit, "rank $rank: line $line, real $real")
            }
        }
        assertTrue(points.size < 5_000, "${points.size} points")
    }

    @Test
    fun `the curve keeps ranks 1 to 100, the last rank and both sides of each border`() {
        val ranks = RankingCurve.points(scores, listOf(7_777, 2_000), 2_000).map { it[0] }
        assertTrue((1..100).all { it in ranks })
        assertTrue(listOf(2_000, 2_001, 3_000, 3_001, 7_777, 7_778, 10_000).all { it in ranks }, ranks.toString())
        // Straight runs between them need no other point; the jump keeps its two sides by the limit alone.
        assertEquals(107, ranks.size, ranks.toString())
        assertEquals(listOf(1, 2, 3), RankingCurve.points(intArrayOf(5, 4, 3), listOf(9), 1).map { it[0] })
    }

    @Test
    fun `the limit is 200 points up to twice the platinum rank and 1,000 after it`() {
        // 140 ranks falling by 1,000 a rank, with one rank 500 points below the line. Platinum rank 60.
        fun ranks(dipAt: Int) =
            RankingCurve
                .points(IntArray(140) { 1_000_000 - 1_000 * it - (if (it == dipAt - 1) 500 else 0) }, emptyList(), 60)
                .map { it[0] }
        // At rank 120 (twice 60) the line from rank 100 to 140 is 500 off, over 200: the scan stops
        // before the dip (119), keeps it (120) and goes on from it to the last rank.
        assertEquals((1..100).toList() + listOf(119, 120, 140), ranks(120))
        // At rank 121, 500 off is within 1,000: one line from rank 100 to the last.
        assertEquals((1..100).toList() + listOf(140), ranks(121))
    }

    @Test
    fun `a curve that needs more than 20,000 points refuses the raid`() {
        val zigzag = IntArray(50_000) { if (it % 2 == 0) 1_000_000 else 990_000 }
        assertEquals(
            "the curve needs more than 20000 points",
            assertFailsWith<RaidRefusedException> { RankingCurve.points(zigzag, emptyList(), 20_000) }.message,
        )
    }

    @Test
    fun `the cut is the score at the platinum rank, and none with fewer runs`() {
        assertEquals(20_000 - 9_999, RankingCurve.cut(scores, 10_000))
        assertNull(RankingCurve.cut(scores, 15_000))
    }

    @Test
    fun `the platinum rank follows the kind and the start day`() {
        fun rank(
            content: Content,
            day: String,
        ) = RankingSeasons.platinumRank(content, LocalDate.parse(day))
        assertEquals(10_000, rank(Content.TOTAL_ASSAULT, "2022-12-07"))
        assertEquals(15_000, rank(Content.TOTAL_ASSAULT, "2023-03-01"))
        assertEquals(20_000, rank(Content.TOTAL_ASSAULT, "2023-08-30"))
        assertEquals(15_000, rank(Content.GRAND_ASSAULT, "2023-06-28"))
        assertEquals(20_000, rank(Content.GRAND_ASSAULT, "2023-09-13"))
    }
}
