package mollu.archive.ranking

import mollu.archive.basedata.ArmorType
import mollu.archive.basedata.Difficulty

/** One difficulty of one 대결전 armour type: its runs and their score range. */
data class Band(
    val difficulty: Difficulty,
    val runs: Int,
    val scoreFrom: Int,
    val scoreTo: Int,
)

/** The difficulties of one armour type, highest first; only those with runs. */
data class ArmorBands(
    val armor: ArmorType,
    val bands: List<Band>,
    /** Runs with score 0, which have no difficulty. */
    val zeroRuns: Int,
) {
    /** The difficulty of one clear by this armour type's own score; none for 0. */
    fun difficultyOf(score: Int): Difficulty? {
        if (score <= 0) return null
        return bands.firstOrNull { score >= it.scoreFrom }?.difficulty
    }
}

/**
 * 대결전 difficulties per armour type (japan ranking stats plan 7, docs PR 779): the `.db` has no
 * difficulty per run, only `combined_difficulty_stats`, the runs per combination of the three
 * difficulties. Their sums per armour type and difficulty cut that type's scores, sorted, into
 * bands. Used only when every check holds; otherwise that raid's rows have no difficulty.
 */
object RankingBands {
    /** The gap at a border must be this many times the largest gap inside both neighbouring difficulties. */
    const val GAP_FACTOR = 1.5

    sealed interface Result

    data class Derived(
        val bands: ArmorBands,
    ) : Result

    /** [check] is `sum`, `score 0`, `highest` or `gap`; [detail] names the border for a gap. */
    data class Failed(
        val armor: ArmorType,
        val check: String,
        val detail: String,
    ) : Result

    /**
     * [scoresDesc]: every run's score for [armor], highest first. [counts]: runs per difficulty for
     * this armour type, none (the files' `None`) as the null key. [top]: the manifest's highest
     * difficulty for this armour type.
     */
    fun derive(
        armor: ArmorType,
        scoresDesc: IntArray,
        counts: Map<Difficulty?, Int>,
        top: Difficulty?,
    ): Result {
        val total = counts.values.sum()
        if (total != scoresDesc.size) return Failed(armor, "sum", "counts $total, runs ${scoresDesc.size}")
        val zeros = scoresDesc.count { it == 0 }
        val none = counts[null] ?: 0
        if (none != zeros) return Failed(armor, "score 0", "no difficulty $none, score 0 $zeros")
        val bands = mutableListOf<Band>()
        val inner = mutableListOf<Int>()
        var at = 0
        for (difficulty in Difficulty.entries.reversed()) {
            val runs = counts[difficulty] ?: 0
            if (runs == 0) continue
            val from = at + runs - 1
            bands += Band(difficulty, runs, scoreFrom = scoresDesc[from], scoreTo = scoresDesc[at])
            inner += (at until from).maxOfOrNull { scoresDesc[it] - scoresDesc[it + 1] } ?: 0
            at += runs
        }
        if (bands.firstOrNull()?.difficulty != top) {
            return Failed(armor, "highest", "derived ${bands.firstOrNull()?.difficulty?.code}, manifest ${top?.code}")
        }
        for (i in 0 until bands.size - 1) {
            val (upper, lower) = bands[i] to bands[i + 1]
            val gap = upper.scoreFrom - lower.scoreTo
            val largestInside = maxOf(inner[i], inner[i + 1])
            if (gap <= 0 || gap < GAP_FACTOR * largestInside) {
                return Failed(
                    armor,
                    "gap",
                    "${upper.difficulty.code}|${lower.difficulty.code}: " +
                        "${upper.scoreFrom}|${lower.scoreTo}, gap $gap, " +
                        "largest inside $largestInside",
                )
            }
        }
        return Derived(ArmorBands(armor, bands, zeros))
    }
}
