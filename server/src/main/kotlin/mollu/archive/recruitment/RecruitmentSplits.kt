package mollu.archive.recruitment

import java.time.Instant

/**
 * The period results of [RecruitmentGems] with the member's own splits (old-rule plan 5.5, 5.7): an
 * overridden period takes the tickets carried into it and passes none on, and its split replaces the
 * computed one. The next period starts with no carried ticket.
 */
object RecruitmentSplits {
    /** A period's 청휘석, ticket and free pulls as the member typed them; need not add up to the pulls. */
    data class Split(
        val gemPulls: Int,
        val ticketPulls: Int,
        val freePulls: Int,
    )

    data class Period(
        val gems: RecruitmentGems.Period,
        val split: Split?,
    )

    /** [computed] is the rule's result, its [RecruitmentGems.Result.carriedIn] what came in either way. */
    data class Result(
        val computed: RecruitmentGems.Result,
        val split: Split?,
    )

    /** A period that starts from 2026-11-10 11:00 KST has the computed 청휘석; earlier ones keep the typed split. */
    fun computed(periodStartsAt: Instant): Boolean = !periodStartsAt.isBefore(RecruitmentPity.STACK_START)

    /** [periods] in order (start, then ID). */
    fun periods(periods: List<Period>): List<Result> {
        val results = mutableListOf<Result>()
        var start = 0
        periods.forEachIndexed { i, period ->
            // A run of periods ends at an overridden one, which takes the carry and passes none on.
            if (period.split != null || i == periods.lastIndex) {
                val run = periods.subList(start, i + 1)
                RecruitmentGems.periods(run.map { it.gems }).zip(run) { computed, p ->
                    results +=
                        Result(computed, p.split)
                }
                start = i + 1
            }
        }
        return results
    }
}
