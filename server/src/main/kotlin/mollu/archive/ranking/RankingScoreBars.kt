package mollu.archive.ranking

/**
 * The score bars of one raid (japan ranking stats plan 7 "The score bars"): how many clears stand in
 * each step of [WIDTH] points, counted over every rank. [bars] holds `[from, count]` with the lowest
 * score first, only steps with a clear.
 */
class RankingScoreBars(
    val width: Int,
    val bars: List<IntArray>,
) {
    companion object {
        const val WIDTH = 10_000

        /** [scores]: every rank's score, highest first, none below 0. */
        fun of(scores: IntArray): RankingScoreBars {
            val bars = ArrayDeque<IntArray>()
            for (score in scores) {
                val from = score / WIDTH * WIDTH
                if (bars.firstOrNull()?.get(0) == from) bars.first()[1]++ else bars.addFirst(intArrayOf(from, 1))
            }
            return RankingScoreBars(WIDTH, bars.toList())
        }
    }
}
