package mollu.archive.recruitment

import java.time.Instant

/**
 * The 천장 (pity) rules of the Korean server's recruitment stack (recruitment record plan 2, 5).
 * Every rule sits here, so a change to an assumption of plan 5.5 is one place plus a recompute of
 * the stored records ([VERSION]).
 */
object RecruitmentPity {
    /** Stored with each record's derived values (plan 4.2). Raise it when a rule below changes. */
    const val VERSION = 1

    /**
     * The stack rule starts on 2026-11-10, Korean time (plan 2).
     *
     * TODO(recruitment part 2): use the end of that day's maintenance from the notice. A period ending
     * at that maintenance now counts as straddling, which takes the 0 prefill from the scope's first
     * banner. The time lands with the backfilled banner data.
     */
    val STACK_START: Instant = Instant.parse("2026-11-09T15:00:00Z")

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
