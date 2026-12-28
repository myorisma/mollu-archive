package mollu.archive.ranking

import kotlin.math.roundToInt

/**
 * The rank curve (japan ranking stats plan 7): every rank at the top, then fewer and fewer, and
 * always both sides of a jump and of the cut. Scores sit in groups with empty gaps, so evenly
 * spread points would draw slopes that are not there.
 */
object RankingCurve {
    private const val EVERY_RANK_TO = 100

    /** Past [EVERY_RANK_TO], each point is this many times the rank of the one before (about 450 points for 280,000 runs). */
    private const val STEP = 1.025

    /** A drop of more than this share of the higher score is a jump: both sides are kept. */
    private const val JUMP = 0.05

    /**
     * [scores]: index 0 is rank 1. [borders]: ranks to keep with the rank after them (the last rank
     * of each 총력전 difficulty, the cut). Returns `[rank, score]` pairs by rank.
     */
    fun points(
        scores: IntArray,
        borders: Collection<Int>,
    ): List<IntArray> {
        val n = scores.size
        if (n == 0) return emptyList()
        val ranks = sortedSetOf<Int>()
        (1..minOf(EVERY_RANK_TO, n)).forEach { ranks += it }
        var at = EVERY_RANK_TO.toDouble()
        while (at < n) {
            at *= STEP
            ranks += minOf(at.roundToInt(), n)
        }
        ranks += n
        for (i in 0 until n - 1) {
            if (scores[i] - scores[i + 1] > JUMP * scores[i]) ranks += listOf(i + 1, i + 2)
        }
        borders.filter { it in 1..n }.forEach { ranks += listOf(it, minOf(it + 1, n)) }
        return ranks.map { intArrayOf(it, scores[it - 1]) }
    }

    /** The score at the platinum rank; none when the raid has fewer runs. */
    fun cut(
        scores: IntArray,
        platinumRank: Int,
    ): Int? = scores.getOrNull(platinumRank - 1)
}
