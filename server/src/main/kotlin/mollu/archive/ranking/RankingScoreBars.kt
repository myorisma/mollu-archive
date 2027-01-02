package mollu.archive.ranking

import com.fasterxml.jackson.annotation.JsonInclude

/**
 * The score bars of one raid or armour type (japan ranking stats plan 7 "The score bars"): how many
 * clears stand in each step of [WIDTH] points, counted over every rank. [bars] holds `[from, count]`
 * with the lowest score first, only steps with a clear. [near] is the same in finer steps near
 * platinum (plan 11 "Finer bars near platinum"); left out of the stored JSON when there is none.
 */
class RankingScoreBars(
    val width: Int,
    val bars: List<IntArray>,
    @get:JsonInclude(JsonInclude.Include.NON_NULL) val near: RankingScoreBars? = null,
) {
    companion object {
        const val WIDTH = 10_000

        /** `near` never has steps narrower than this. */
        const val NEAR_MIN_WIDTH = 100

        /**
         * [scores]: every rank's score, highest first, none below 0. [platinumRank]: the season's, a
         * place in [scores]' own order.
         */
        fun of(
            scores: IntArray,
            platinumRank: Int,
        ): RankingScoreBars = RankingScoreBars(WIDTH, steps(scores, scores.size, WIDTH), near(scores, platinumRank))

        /**
         * From 1위 down to 1.2 times the platinum rank, or the last of a shorter file, with every clear
         * of that last score. The width: the points from the cut to 1위 over 100, rounded up to 1, 2 or
         * 5 times a power of ten, at least [NEAR_MIN_WIDTH]. None without a cut or at [WIDTH] and wider.
         */
        private fun near(
            scores: IntArray,
            platinumRank: Int,
        ): RankingScoreBars? {
            val cut = scores.getOrNull(platinumRank - 1) ?: return null
            val width = roundUp((scores[0] - cut + 99L) / 100)
            if (width >= WIDTH) return null
            var end = minOf(scores.size, platinumRank * 6 / 5)
            while (end < scores.size && scores[end] == scores[end - 1]) end++
            return RankingScoreBars(width.toInt(), steps(scores, end, width.toInt()))
        }

        private fun roundUp(points: Long): Long {
            var power = 1L
            while (true) {
                for (times in longArrayOf(1, 2, 5)) {
                    if (times * power >= points) return maxOf(times * power, NEAR_MIN_WIDTH.toLong())
                }
                power *= 10
            }
        }

        /** The first [count] of [scores] in steps of [width], lowest first. */
        private fun steps(
            scores: IntArray,
            count: Int,
            width: Int,
        ): List<IntArray> {
            val bars = ArrayDeque<IntArray>()
            for (i in 0 until count) {
                val from = scores[i] / width * width
                if (bars.firstOrNull()?.get(0) == from) bars.first()[1]++ else bars.addFirst(intArrayOf(from, 1))
            }
            return bars.toList()
        }
    }
}
