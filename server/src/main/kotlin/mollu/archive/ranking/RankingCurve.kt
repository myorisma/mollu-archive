package mollu.archive.ranking

/**
 * The rank curve (japan ranking stats plan 7), thinned by a limit on the score error: the line
 * between two stored points is never further from the real score of any rank between them than
 * [NEAR_LIMIT] points down to twice the platinum rank and [FAR_LIMIT] below it. From each stored
 * point the next is the furthest rank that keeps the limit. Ranks 1 to 100, the last rank and both
 * sides of each border (the cut, each 총력전 difficulty border) are always kept.
 */
object RankingCurve {
    private const val EVERY_RANK_TO = 100
    private const val NEAR_LIMIT = 200
    private const val FAR_LIMIT = 1_000

    /** A raid whose curve needs more points is refused; the limits are never loosened instead. */
    const val MAX_POINTS = 20_000

    /**
     * The most scores the scan may look at, about a second's work. A real curve looks at each score
     * a few times; only a crafted one makes the scan run on past its points.
     */
    const val MAX_STEPS = 60_000_000L

    /**
     * [scores]: index 0 is rank 1. [borders]: ranks to keep with the rank after them. Returns
     * `[rank, score]` pairs by rank.
     */
    fun points(
        scores: IntArray,
        borders: Collection<Int>,
        platinumRank: Int,
    ): List<IntArray> {
        val n = scores.size
        if (n == 0) return emptyList()
        // Indexes from here on: index i is rank i + 1.
        val kept = (0 until minOf(EVERY_RANK_TO, n)).toMutableList()
        val stops = sortedSetOf(n - 1)
        borders.forEach { stops += listOf(it - 1, it) }
        var from = kept.last()
        val budget = longArrayOf(MAX_STEPS)
        for (stop in stops.filter { it in from + 1 until n }) {
            segment(scores, from, stop, 2 * platinumRank, kept, budget)
            from = stop
        }
        return kept.map { intArrayOf(it + 1, scores[it]) }
    }

    /** Adds the points after index [from] up to index [to], [to] last. Below [nearTo] ranks the limit is [NEAR_LIMIT]. */
    private fun segment(
        scores: IntArray,
        from: Int,
        to: Int,
        nearTo: Int,
        kept: MutableList<Int>,
        budget: LongArray,
    ) {
        var i = from
        while (i < to) {
            // The slopes from i whose line passes within the limit of every rank checked so far.
            var low = Double.NEGATIVE_INFINITY
            var high = Double.POSITIVE_INFINITY
            var best = i + 1
            for (j in i + 1..to) {
                if (--budget[0] < 0) throw RaidRefusedException("the curve needs more than $MAX_STEPS steps")
                val slope = (scores[j] - scores[i]).toDouble() / (j - i)
                if (slope in low..high) best = j
                val limit = if (j < nearTo) NEAR_LIMIT else FAR_LIMIT
                low = maxOf(low, (scores[j] - limit - scores[i]).toDouble() / (j - i))
                high = minOf(high, (scores[j] + limit - scores[i]).toDouble() / (j - i))
                if (low > high) break
            }
            kept += best
            // Checked as it grows, so a file that needs a point at every rank stops early.
            if (kept.size > MAX_POINTS) throw RaidRefusedException("the curve needs more than $MAX_POINTS points")
            i = best
        }
    }

    /** The score at the platinum rank; none when the raid has fewer runs. */
    fun cut(
        scores: IntArray,
        platinumRank: Int,
    ): Int? = scores.getOrNull(platinumRank - 1)
}
