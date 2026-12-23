package mollu.archive.recruitment

/**
 * The automatic 청휘석 of the periods from 2026-11-10 (old-rule banners plan 5.3 to 5.6): from one
 * member's pulls per period, which pulls the 모집 마일리지 tickets covered and which were paid.
 * The screen's port is web/src/recruitmentGems.ts; recruitment/gem-vectors.json checks both.
 */
object RecruitmentGems {
    /** Pulls one 10회 모집 티켓 covers. */
    const val TICKET_PULLS = 10

    /**
     * Whether a ticket left unused goes on to the member's next period (plan 5.4). The ticket's
     * validity is still open (plan 11 Q6); false makes every unused ticket left on its own period.
     */
    const val CARRY_TICKETS = true

    /** One banner's pulls: [pulls] in all, of them [otherTicketPulls] on other tickets and [freePulls] free. */
    data class Banner(
        val pulls: Int,
        val otherTicketPulls: Int = 0,
        val freePulls: Int = 0,
    )

    /** One period's banners with the member's records. */
    data class Period(
        val banners: List<Banner>,
    )

    data class Result(
        val carriedIn: Int,
        /** Carried-in and own mileage tickets used in this period. */
        val ticketsUsed: Int,
        val mileageEarned: Int,
        /** Unused tickets that go to the next period. */
        val carriedOut: Int,
        /** Unused tickets with no later period to go to. */
        val leftTickets: Int,
        val paidPulls: Int,
        val gems: Int,
        /** The other-ticket and free pulls were more than the pulls left to pay: paid shown as 0. */
        val paidBelowZero: Boolean,
    )

    /** [periods] in order (start, then ID); [carriedIn] tickets come into the first. */
    fun periods(
        periods: List<Period>,
        carriedIn: Int = 0,
    ): List<Result> {
        var carry = carriedIn
        return periods.mapIndexed { index, period ->
            period(period, carry, last = index == periods.lastIndex).also { carry = it.carriedOut }
        }
    }

    /** One period (plan 5.3): carried tickets on the first full blocks of 10, then the period's own. */
    private fun period(
        period: Period,
        carriedIn: Int,
        last: Boolean,
    ): Result {
        val pulls = period.banners.sumOf { it.pulls }
        val carriedUsed = minOf(carriedIn, pulls / TICKET_PULLS)
        val earned = RecruitmentPity.mileageTickets(pulls)
        val ownUsed = RecruitmentPity.MILEAGE_TICKETS.count { it + TICKET_PULLS <= pulls }
        val used = carriedUsed + ownUsed
        val unused = carriedIn - carriedUsed + earned - ownUsed
        val carriedOut = if (CARRY_TICKETS && !last) unused else 0
        val paid =
            pulls - TICKET_PULLS * used - period.banners.sumOf { it.otherTicketPulls + it.freePulls }
        val paidPulls = maxOf(paid, 0)
        return Result(
            carriedIn = carriedIn,
            ticketsUsed = used,
            mileageEarned = earned,
            carriedOut = carriedOut,
            leftTickets = unused - carriedOut,
            paidPulls = paidPulls,
            gems = paidPulls * RecruitmentService.GEMS_PER_PULL,
            paidBelowZero = paid < 0,
        )
    }
}
