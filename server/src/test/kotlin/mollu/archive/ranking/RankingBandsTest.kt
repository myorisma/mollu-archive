package mollu.archive.ranking

import mollu.archive.basedata.ArmorType
import mollu.archive.basedata.Difficulty
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertIs
import kotlin.test.assertNull

/** 대결전 difficulties from the combined counts (plan 7, docs PR 779), made-up scores only. */
class RankingBandsTest {
    // Torment 3 runs (gaps inside 10 and 10), Insane 2 (gap 20), two runs at 0.
    private val scores = intArrayOf(1000, 990, 980, 500, 480, 0, 0)
    private val counts = mapOf(Difficulty.TORMENT to 3, Difficulty.INSANE to 2, null to 2)

    @Test
    fun `the counts cut the sorted scores into bands`() {
        val result =
            assertIs<RankingBands.Derived>(RankingBands.derive(ArmorType.LIGHT, scores, counts, Difficulty.TORMENT))
        assertEquals(
            listOf(Band(Difficulty.TORMENT, 3, 980, 1000), Band(Difficulty.INSANE, 2, 480, 500)),
            result.bands.bands,
        )
        assertEquals(2, result.bands.zeroRuns)
        assertEquals(Difficulty.TORMENT, result.bands.difficultyOf(985))
        assertEquals(Difficulty.INSANE, result.bands.difficultyOf(490))
        assertNull(result.bands.difficultyOf(0))
    }

    @Test
    fun `a difficulty with no runs is skipped and its neighbours meet at one border`() {
        val skipped = mapOf(Difficulty.TORMENT to 3, Difficulty.INSANE to 0, Difficulty.EXTREME to 2, null to 2)
        val result =
            assertIs<RankingBands.Derived>(RankingBands.derive(ArmorType.LIGHT, scores, skipped, Difficulty.TORMENT))
        assertEquals(listOf(Difficulty.TORMENT, Difficulty.EXTREME), result.bands.bands.map { it.difficulty })
    }

    @Test
    fun `counts that do not add up to every run fail the sum check`() {
        val result =
            assertIs<RankingBands.Failed>(
                RankingBands.derive(ArmorType.LIGHT, scores, counts + (null to 1), Difficulty.TORMENT),
            )
        assertEquals("sum", result.check)
    }

    @Test
    fun `no difficulty must be exactly the runs at score 0`() {
        val result =
            RankingBands.derive(
                ArmorType.LIGHT,
                intArrayOf(1000, 990, 980, 500, 480, 10, 0),
                counts,
                Difficulty.TORMENT,
            )
        assertEquals("score 0", assertIs<RankingBands.Failed>(result).check)
    }

    @Test
    fun `the highest derived difficulty must be the manifest's`() {
        val result =
            assertIs<RankingBands.Failed>(RankingBands.derive(ArmorType.SPECIAL, scores, counts, Difficulty.LUNATIC))
        assertEquals("highest", result.check)
    }

    @Test
    fun `a border gap below one and a half times the largest gap inside fails and names the border`() {
        // Torment's inside gap is 200: the border gap must be at least 300; 299 fails, 300 passes.
        val near = intArrayOf(1000, 800, 501, 490)
        val two = mapOf<Difficulty?, Int>(Difficulty.TORMENT to 3, Difficulty.INSANE to 1)
        val failed =
            assertIs<RankingBands.Failed>(
                RankingBands.derive(ArmorType.ELASTIC, intArrayOf(1000, 800, 600, 301), two, Difficulty.TORMENT),
            )
        assertEquals("gap", failed.check)
        assertEquals("torment|insane: 600|301, gap 299, largest inside 200", failed.detail)
        assertIs<RankingBands.Derived>(
            RankingBands.derive(ArmorType.ELASTIC, intArrayOf(1000, 800, 600, 300), two, Difficulty.TORMENT),
        )
        assertIs<RankingBands.Failed>(RankingBands.derive(ArmorType.ELASTIC, near, two, Difficulty.TORMENT))
    }
}
