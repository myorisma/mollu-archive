package mollu.archive.recruitment

import java.time.Instant

/**
 * The 천장 (pity) rules of the Korean server's recruitment stack (recruitment record plan 2, 5).
 * Every rule sits here, so a change to an assumption of plan 5.5 is one place plus a recompute of
 * the stored records ([VERSION]).
 */
object RecruitmentPity {
    /** Stored with each record's derived values (plan 4.2). Raise it when a rule below changes. */
    const val VERSION = 2

    /**
     * The stack rule starts with the maintenance of 2026-11-10 at 11:00 Korean time (plan 2;
     * https://forum.nexon.com/bluearchive/board_view?board=1076&thread=3566313). The periods before
     * end at 10:59 that day, and a period that starts "after the maintenance" is stored from 11:00.
     */
    val STACK_START: Instant = Instant.parse("2026-11-10T02:00:00Z")

    /**
     * The old rule (old-rule plan 3.1) holds for a period that ends by [STACK_START]: 1 모집 포인트 per
     * pull, one pool per period, [EXCHANGE_POINTS] per exchange of one of the period's pickups.
     */
    fun oldRule(periodEndsAt: Instant): Boolean = !periodEndsAt.isAfter(STACK_START)

    const val EXCHANGE_POINTS = 200

    /** A period's exchanges under the old rule: [pointsLeft] toward the next one, [warning] past the points. */
    data class Exchanges(
        /** points − 200 × exchanges, not below 0; unused at the period's end, they became 기동석 조각 1:1. */
        val pointsLeft: Int,
        /** Whether the points allow one more exchange. */
        val canExchange: Boolean,
        /** More exchanges than floor(points / 200), with that floor as `value`; never a refusal. */
        val warning: RecruitmentWarning?,
    )

    /** Plan 3.2: [points] the period's recorded pulls, [count] the exchanges made; no cap. */
    fun exchanges(
        points: Int,
        count: Int,
    ): Exchanges {
        val allowed = points / EXCHANGE_POINTS
        return Exchanges(
            pointsLeft = maxOf(0, points - EXCHANGE_POINTS * count),
            canExchange = count < allowed,
            warning =
                RecruitmentWarning(
                    WarningCode.EXCHANGES_BEYOND_POINTS,
                    value = allowed,
                ).takeIf { count > allowed },
        )
    }

    const val HALF = 100
    const val CEILING = 200

    /** 모집 마일리지 counts that give a 10회 모집 티켓 (plan 2). */
    private val MILEAGE_TICKETS = listOf(70, 130, 150, 170, 270, 330, 350, 370)

    fun mileageTickets(pulls: Int): Int = MILEAGE_TICKETS.count { it <= pulls }

    /** What the rule derives from one record: a tag per pickup copy, and the 반천장 실패 count. */
    data class Derived(
        val tags: List<PityTag>,
        val halfFailures: Int,
    )

    /**
     * Plan 5.2. [s] start stack, [n] all pulls on the banner, [e] end stack, [k] copies of this
     * banner's pickup student. Null when the rule cannot tell (k ≥ 2 beyond the bound): manual.
     */
    fun derive(
        s: Int,
        n: Int,
        e: Int,
        k: Int,
    ): Derived? {
        val i = n - e
        val c = s + i
        val failedAtEnd = if (e >= HALF) 1 else 0
        return when {
            k == 0 -> {
                Derived(emptyList(), if (s < HALF && HALF <= s + n) 1 else 0)
            }

            k == 1 -> {
                val tag =
                    when (c) {
                        HALF -> PityTag.HALF
                        CEILING -> PityTag.CEILING
                        else -> PityTag.NATURAL
                    }
                Derived(listOf(tag), (if (s < HALF && HALF < c) 1 else 0) + failedAtEnd)
            }

            maxOf(s + i - k + 1, i - 1) < HALF -> {
                Derived(List(k) { PityTag.NATURAL }, failedAtEnd)
            }

            else -> {
                null
            }
        }
    }

    /**
     * Plan 5.3, the warnings one record shows by itself; they never block saving. [others] is the
     * number of ★3 entries that are not this banner's pickup, null when the students are not named.
     */
    fun warnings(
        s: Int,
        n: Int,
        e: Int,
        k: Int,
        others: Int?,
    ): List<RecruitmentWarning> {
        val found = mutableListOf<RecruitmentWarning>()
        val c = s + n - e
        if (k >= 1) {
            if (e !in 0..n - k) found += RecruitmentWarning(WarningCode.END_STACK_RANGE, value = n - k)
            if (k == 1 && c > CEILING) found += RecruitmentWarning(WarningCode.PAST_CEILING, value = c)
        } else {
            if (e != s + n) found += RecruitmentWarning(WarningCode.END_STACK_NO_PICKUP, value = s + n)
            if (s + n >= CEILING) found += RecruitmentWarning(WarningCode.CEILING_MISSED)
        }
        val failures = derive(s, n, e, k)?.halfFailures ?: 0
        if (others != null && failures > others) {
            found += RecruitmentWarning(WarningCode.HALF_FAILURE_WITHOUT_OTHER, value = failures)
        }
        return found
    }
}
