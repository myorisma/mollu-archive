package mollu.archive.ranking

import mollu.archive.basedata.Content
import java.time.LocalDate
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** The curve, the cut and the platinum rank (plan 6, 7), made-up scores only. */
class RankingCurveTest {
    // 10,000 runs falling by 1 from 50,000, with a jump after rank 3,000 and the last rank at 1.
    private val scores = IntArray(10_000) { if (it < 3_000) 50_000 - it else 20_000 - it }

    @Test
    fun `the curve keeps every rank at the top, fewer further down, and both sides of a jump and a border`() {
        val ranks = RankingCurve.points(scores, listOf(7_777)).map { it[0] }
        assertTrue((1..100).all { it in ranks })
        assertTrue(listOf(3_000, 3_001, 7_777, 7_778, 10_000).all { it in ranks })
        assertTrue(ranks.size in 250..300, "${ranks.size} points")
        assertEquals(ranks.sorted(), ranks)
        assertEquals(
            listOf(3_001, 20_000 - 3_000),
            RankingCurve.points(scores, emptyList()).single { it[0] == 3_001 }.toList(),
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
