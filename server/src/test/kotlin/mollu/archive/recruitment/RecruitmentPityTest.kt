package mollu.archive.recruitment

import mollu.archive.recruitment.RecruitmentPity.Derived
import org.junit.jupiter.api.Test
import java.time.Instant
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

/**
 * The 천장 rules (recruitment record plan 5): every case of 5.2–5.4, the official example first.
 * S start stack, N pulls, E end stack, k copies of this banner's pickup.
 */
class RecruitmentPityTest {
    private val natural = PityTag.NATURAL

    @Test
    fun `the official example - stack 58, a 10-pull with the pickup on the 3rd, leaves 7`() {
        // i = N − E = 3, c = S + i = 61: neither 100 nor 200.
        assertEquals(Derived(listOf(natural), 0), RecruitmentPity.derive(58, 10, 7, 1))
        assertEquals(emptyList(), RecruitmentPity.warnings(58, 10, 7, 1, others = 0))
    }

    @Test
    fun `k = 0 - one 반천장 실패 when the pulls cross 100`() {
        assertEquals(Derived(emptyList(), 1), RecruitmentPity.derive(90, 20, 110, 0))
        assertEquals(Derived(emptyList(), 1), RecruitmentPity.derive(99, 1, 100, 0))
        assertEquals(Derived(emptyList(), 0), RecruitmentPity.derive(10, 20, 30, 0))
        // Already past 100 at the start: the failure was the earlier banner's.
        assertEquals(Derived(emptyList(), 0), RecruitmentPity.derive(120, 10, 130, 0))
    }

    @Test
    fun `k = 1 - 반천장 at c = 100, 천장 at c = 200, else 그냥 나옴`() {
        assertEquals(Derived(listOf(PityTag.HALF), 0), RecruitmentPity.derive(37, 70, 7, 1))
        assertEquals(Derived(listOf(PityTag.CEILING), 0), RecruitmentPity.derive(150, 60, 10, 1))
        // Crossed 100 before the pickup (S < 100 < c): one 반천장 실패, then 그냥 나옴.
        assertEquals(Derived(listOf(natural), 1), RecruitmentPity.derive(45, 70, 7, 1))
    }

    @Test
    fun `E of 100 or more adds a 반천장 실패 after the last pickup`() {
        // k = 1: the pickup at pull 5 (c = 15), then 100 more pulls.
        assertEquals(Derived(listOf(natural), 1), RecruitmentPity.derive(10, 105, 100, 1))
        // Before the pickup too: S < 100 < c, and E ≥ 100.
        assertEquals(Derived(listOf(natural), 2), RecruitmentPity.derive(90, 160, 100, 1))
        // k ≥ 2 within the bound.
        assertEquals(Derived(listOf(natural, natural), 1), RecruitmentPity.derive(0, 150, 120, 2))
    }

    @Test
    fun `k of 2 or more - auto only when every pickup is provably below 100`() {
        // i = 20, bound max(S + i − k + 1, i − 1) = max(10 + 20 − 1, 19) = 29.
        assertEquals(Derived(listOf(natural, natural), 0), RecruitmentPity.derive(10, 30, 10, 2))
        // Bound 99: still auto.
        assertEquals(Derived(listOf(natural, natural), 0), RecruitmentPity.derive(80, 30, 10, 2))
        // Bound 100: manual.
        assertNull(RecruitmentPity.derive(81, 30, 10, 2))
        // i − 1 ≥ 100: manual whatever S.
        assertNull(RecruitmentPity.derive(0, 120, 10, 3))
    }

    @Test
    fun `warnings for k of 1 or more - E outside 0 to N − k, and a pickup past 200`() {
        assertEquals(
            listOf(RecruitmentWarning(WarningCode.END_STACK_RANGE, value = 8)),
            RecruitmentPity.warnings(10, 10, 9, 2, others = 1),
        )
        assertEquals(
            listOf(RecruitmentWarning(WarningCode.PAST_CEILING, value = 210)),
            RecruitmentPity.warnings(190, 30, 10, 1, others = 2),
        )
    }

    @Test
    fun `warnings for k = 0 - E must be S + N, and 200 guarantees the pickup`() {
        assertEquals(
            listOf(RecruitmentWarning(WarningCode.END_STACK_NO_PICKUP, value = 30)),
            RecruitmentPity.warnings(10, 20, 25, 0, others = 0),
        )
        // E = S + N may exceed N: no range warning.
        assertEquals(emptyList(), RecruitmentPity.warnings(50, 10, 60, 0, others = 0))
        assertEquals(
            listOf(
                RecruitmentWarning(WarningCode.END_STACK_NO_PICKUP, value = 200),
                RecruitmentWarning(WarningCode.CEILING_MISSED),
            ),
            RecruitmentPity.warnings(150, 50, 199, 0, others = 1),
        )
    }

    @Test
    fun `a derived 반천장 실패 needs a non-pickup ★3`() {
        assertEquals(
            listOf(RecruitmentWarning(WarningCode.HALF_FAILURE_WITHOUT_OTHER, value = 1)),
            RecruitmentPity.warnings(45, 70, 7, 1, others = 0),
        )
        assertEquals(emptyList(), RecruitmentPity.warnings(45, 70, 7, 1, others = 1))
        // Students not named: nothing to check.
        assertEquals(emptyList(), RecruitmentPity.warnings(45, 70, 7, 1, others = null))
    }

    @Test
    fun `mileage tickets at 70, 130, 150, 170, 270, 330, 350 and 370`() {
        assertEquals(listOf(0, 1, 1, 4, 5, 8), listOf(69, 70, 129, 170, 300, 1000).map(RecruitmentPity::mileageTickets))
    }

    // The book: records over the banner list (plan 4.1, 5.3, 5.4).

    private val pickup = 9001
    private val other = 9002

    private fun banner(
        id: Long,
        start: String,
        end: String,
        scope: StackScope = StackScope.REGULAR,
        period: Long = id,
        pickups: List<Int> = listOf(pickup),
        type: BannerType = BannerType.PICKUP,
    ) = BannerFacts(id, period, type, scope, Instant.parse(start), Instant.parse(end), pickups)

    private fun record(
        bannerId: Long,
        pulls: Int,
        end: Int?,
        vararg students: Int,
        start: Int? = null,
        typed: Boolean = false,
        unnamed: Boolean = false,
        at: String = "2026-12-01T00:00:00Z",
        ownTag: PityTag? = null,
        ownFailures: Int? = null,
    ) = RecordFacts(
        bannerId = bannerId,
        createdAt = Instant.parse(at),
        gemPulls = pulls,
        ticketPulls = 0,
        freePulls = 0,
        star3Count = students.size,
        unnamed = unnamed,
        startStack = start,
        startTyped = typed,
        endStack = end,
        entries = students.map { EntryFacts(it, ownTag.takeIf { _ -> it == pickup }) },
        ownHalfFailures = ownFailures,
    )

    private val before = banner(1, "2026-10-20T02:00:00Z", "2026-11-03T02:00:00Z", StackScope.NONE)
    private val straddling = banner(2, "2026-11-04T02:00:00Z", "2026-11-18T02:00:00Z")
    private val first = banner(3, "2026-11-18T02:00:00Z", "2026-12-02T02:00:00Z")
    private val second = banner(4, "2026-12-02T02:00:00Z", "2026-12-16T02:00:00Z")
    private val limited = banner(5, "2026-12-02T02:00:00Z", "2026-12-16T02:00:00Z", StackScope.SPECIAL, period = 4)
    private val third = banner(6, "2026-12-16T02:00:00Z", "2026-12-30T02:00:00Z")
    private val all = listOf(before, straddling, first, second, limited, third)

    @Test
    fun `a banner before 2026-11-10 follows the old rule - no stack, every pulled pickup 그냥 나옴, nothing manual`() {
        val book =
            RecruitmentBook(
                all,
                listOf(
                    record(
                        1,
                        50,
                        30,
                        pickup,
                        pickup,
                        start = 5,
                        typed = true,
                        ownTag = PityTag.CEILING,
                        ownFailures = 2,
                    ),
                    record(2, 40, 12, pickup),
                ),
                true,
            )
        val (old, straddle) = book.evaluate()
        assertEquals(PitySource.AUTO, old.mode)
        assertNull(old.manualReason)
        assertNull(old.startStack)
        assertNull(old.endStack)
        assertEquals(listOf(PityTag.NATURAL, PityTag.NATURAL), old.entries.map { it.tag })
        assertEquals(listOf(PitySource.AUTO, PitySource.AUTO), old.entries.map { it.source })
        assertEquals(0, old.halfFailures)
        assertNull(old.derivedHalfFailures)
        assertEquals(emptyList(), old.warnings)
        // A save drops the new rule's own values on an old banner.
        val saved = book.withoutEchoes(record(1, 50, null, pickup, ownTag = PityTag.HALF, ownFailures = 1))
        assertEquals(listOf(EntryFacts(pickup)), saved.entries)
        assertNull(saved.ownHalfFailures)
        assertEquals(false, book.withoutEchoes(record(1, 50, null).copy(ownChoice = true)).ownChoice)

        assertEquals(ManualReason.STRADDLES_RULE, straddle.manualReason)
        assertNull(straddle.startStack)
        // The straddling banner keeps its end stack: the next banner starts from it.
        assertEquals(12, straddle.endStack)
        assertEquals(StackPrefill(12, 2), book.prefill(3, Instant.parse("2026-12-01T00:00:00Z")))
        assertEquals(null to false, book.startStackOf(2, Instant.EPOCH, 30))
    }

    @Test
    fun `the rule starts with the 2026-11-10 maintenance - the periods ending at 10 59 that day are before it`() {
        val ending = banner(1, "2026-10-27T02:00:00Z", "2026-11-10T01:59:00Z")
        val starting = banner(2, "2026-11-10T02:00:00Z", "2026-11-17T01:59:00Z")
        val book =
            RecruitmentBook(listOf(ending, starting), listOf(record(1, 10, 0, pickup, ownTag = PityTag.HALF)), true)
        assertEquals(
            PityTag.NATURAL,
            book
                .evaluate()
                .single()
                .entries
                .single()
                .tag,
        )
        // So the banner after the maintenance is the scope's first: it starts from 0.
        assertEquals(StackPrefill(0, null), book.prefill(2, Instant.EPOCH))
    }

    @Test
    fun `the old rule holds for a period ending at 11 00 KST exactly, and not for one starting then`() {
        assertTrue(RecruitmentPity.oldRule(Instant.parse("2026-11-10T02:00:00Z")))
        assertTrue(RecruitmentPity.oldRule(Instant.parse("2026-11-10T01:59:59Z")))
        assertFalse(RecruitmentPity.oldRule(Instant.parse("2026-11-10T02:00:01Z")))
        val ending = banner(1, "2026-10-27T02:00:00Z", "2026-11-10T02:00:00Z")
        val starting = banner(2, "2026-11-10T02:00:00Z", "2026-11-24T02:00:00Z")
        val book = RecruitmentBook(listOf(ending, starting), listOf(record(1, 10, 3, pickup), record(2, 10, 3)), true)
        val (old, new) = book.evaluate()
        assertNull(old.endStack)
        assertEquals(PityTag.NATURAL, old.entries.single().tag)
        assertEquals(3, new.endStack)
        assertEquals(StackPrefill(0, null), new.prefill)
    }

    @Test
    fun `old-rule exchanges - 200 points each, at most floor(points over 200), the leftover toward the next`() {
        // (points, exchanges) to (pointsLeft, canExchange, warning value).
        val cases =
            listOf(
                Triple(0, 0, Triple(0, false, null)),
                Triple(199, 0, Triple(199, false, null)),
                Triple(200, 0, Triple(200, true, null)),
                Triple(199, 1, Triple(0, false, 0)),
                Triple(200, 1, Triple(0, false, null)),
                Triple(399, 1, Triple(199, false, null)),
                Triple(400, 1, Triple(200, true, null)),
                Triple(400, 2, Triple(0, false, null)),
                Triple(400, 3, Triple(0, false, 2)),
                Triple(1000, 2, Triple(600, true, null)),
            )
        for ((points, count, expected) in cases) {
            val exchanges = RecruitmentPity.exchanges(points, count)
            assertEquals(
                expected,
                Triple(exchanges.pointsLeft, exchanges.canExchange, exchanges.warning?.value),
                "$points points, $count exchanges",
            )
            exchanges.warning?.let { assertEquals(WarningCode.EXCHANGES_BEYOND_POINTS, it.code) }
        }
    }

    @Test
    fun `the start stack prefills from the previous record of the scope, 0 for the scope's first banner`() {
        val limitedOnly = listOf(limited.copy(id = 7, periodId = 7), third)
        assertEquals(StackPrefill(0, null), RecruitmentBook(limitedOnly, emptyList(), true).prefill(7, Instant.EPOCH))
        // No record, and an earlier banner of the scope exists: unknown.
        assertEquals(StackPrefill(null, null), RecruitmentBook(all, emptyList(), true).prefill(4, Instant.EPOCH))

        val book = RecruitmentBook(all, listOf(record(3, 70, 7, pickup, start = 37, typed = true)), true)
        assertEquals(StackPrefill(7, 3), book.prefill(4, Instant.EPOCH))
        // Sent equal to the prefill: not typed, so it follows a later change of the earlier record.
        assertEquals(7 to false, book.startStackOf(4, Instant.EPOCH, 7))
        assertEquals(9 to true, book.startStackOf(4, Instant.EPOCH, 9))
        assertEquals(7 to false, book.startStackOf(4, Instant.EPOCH, null))
        // The other scope does not prefill.
        assertEquals(StackPrefill(0, null), book.prefill(5, Instant.EPOCH))
    }

    @Test
    fun `an untyped start stack follows the previous record, a typed one stays`() {
        val records =
            listOf(
                record(3, 70, 7, pickup, start = 37, typed = true),
                record(4, 10, 17, start = 7),
                record(6, 10, 30, start = 25, typed = true),
            )
        val evaluations = RecruitmentBook(all, records, true).evaluate()
        assertEquals(listOf(37, 7, 25), evaluations.map { it.startStack })
        assertEquals(listOf(PityTag.HALF), evaluations[0].entries.map { it.tag })

        val changed = listOf(records[0].copy(endStack = 9)) + records.drop(1)
        assertEquals(listOf(37, 9, 25), RecruitmentBook(all, changed, true).evaluate().map { it.startStack })
    }

    @Test
    fun `other manual cases - no scope, two pickups, students not named, beyond the bound, setting off`() {
        val noScope = banner(10, "2026-11-18T02:00:00Z", "2026-12-02T02:00:00Z", StackScope.NONE)
        val two = banner(11, "2026-11-18T02:00:00Z", "2026-12-02T02:00:00Z", pickups = listOf(pickup, other))
        val book =
            RecruitmentBook(
                listOf(noScope, two, first, second),
                listOf(
                    record(10, 10, 5, pickup),
                    record(11, 10, 5, pickup, start = 0, typed = true),
                    record(3, 10, 5, start = 0, typed = true, unnamed = true),
                    record(4, 150, 10, pickup, pickup, start = 50, typed = true),
                ),
                true,
            )
        assertEquals(
            listOf(
                ManualReason.STUDENTS_UNNAMED,
                ManualReason.NO_SCOPE,
                ManualReason.TWO_PICKUPS,
                ManualReason.PICKUPS_BEYOND_BOUND,
            ),
            book.evaluate().map { it.manualReason },
        )

        val off = RecruitmentBook(all, listOf(record(3, 70, 7, pickup, start = 37, typed = true)), false).evaluate()[0]
        assertEquals(ManualReason.SETTING_OFF, off.manualReason)
        // The computed tag carries over, still the rule's.
        assertEquals(EvaluatedEntry(pickup, StudentKind.PICKUP, PityTag.HALF, PitySource.AUTO), off.entries[0])
    }

    @Test
    fun `a tag of the member's own makes the record manual, and without it the rule's result is back`() {
        val own = record(3, 70, 7, pickup, start = 37, typed = true, ownTag = PityTag.NATURAL, ownFailures = 1)
        val manual = RecruitmentBook(all, listOf(own), true).evaluate()[0]
        assertEquals(ManualReason.OWN_CHOICE, manual.manualReason)
        assertEquals(EvaluatedEntry(pickup, StudentKind.PICKUP, natural, PitySource.MANUAL), manual.entries[0])
        assertEquals(1, manual.halfFailures)
        assertEquals(0, manual.derivedHalfFailures)

        val back =
            RecruitmentBook(all, listOf(own.copy(entries = listOf(EntryFacts(pickup)), ownHalfFailures = null)), true)
        assertEquals(PitySource.AUTO, back.evaluate()[0].mode)
    }

    @Test
    fun `픽업 외 is another same-period banner's pickup, never counted in k`() {
        val limitedOther = limited.copy(pickupIds = listOf(other))
        val evaluation =
            RecruitmentBook(
                listOf(first, second, limitedOther),
                listOf(record(4, 10, 10, other, start = 0, typed = true)),
                true,
            ).evaluate()[0]
        assertEquals(StudentKind.OTHER_PICKUP, evaluation.entries[0].kind)
        // k = 0 and E = S + N: no warning about the stack.
        assertEquals(PitySource.AUTO, evaluation.mode)
        assertEquals(emptyList(), evaluation.warnings.filter { it.code == WarningCode.END_STACK_NO_PICKUP })
    }

    @Test
    fun `warnings across records - start differs, a missing record, the same scope in a period, the other colour`() {
        val sameScope = banner(8, "2026-12-02T02:00:00Z", "2026-12-16T02:00:00Z", period = 4)
        val book =
            RecruitmentBook(
                all + sameScope,
                listOf(
                    record(3, 70, 7, pickup, start = 37, typed = true),
                    record(5, 20, 27, start = 7, typed = true, at = "2026-12-03T00:00:00Z"),
                    record(8, 10, 17, start = 7, at = "2026-12-04T00:00:00Z"),
                    record(4, 10, 27, start = 17, typed = true, at = "2026-12-05T00:00:00Z"),
                    record(6, 10, 40, start = 30, typed = true),
                ),
                true,
            )
        val byBanner = book.evaluate().associateBy { it.facts.bannerId }
        assertEquals(
            listOf(
                RecruitmentWarning(WarningCode.SAME_SCOPE_IN_PERIOD, 4),
            ),
            byBanner.getValue(8).warnings,
        )
        assertEquals(
            listOf(
                RecruitmentWarning(WarningCode.SAME_SCOPE_IN_PERIOD, 8),
                // 27 is also the 한정 스택's latest end.
                RecruitmentWarning(WarningCode.OTHER_SCOPE_END, 5, 27),
            ),
            byBanner.getValue(4).warnings,
        )
        assertEquals(
            listOf(RecruitmentWarning(WarningCode.START_STACK_DIFFERS, 4, 27)),
            byBanner.getValue(6).warnings,
        )
        // A same-scope banner between two records with none of its own.
        val skipped =
            RecruitmentBook(
                all,
                listOf(record(3, 70, 7, pickup, start = 37, typed = true), record(6, 10, 17, start = 7)),
                true,
            )
        assertEquals(listOf(RecruitmentWarning(WarningCode.MISSING_RECORD, 4)), skipped.evaluate()[1].warnings)
    }

    @Test
    fun `a ★3 count that differs from the students named is a warning`() {
        val evaluation =
            RecruitmentBook(all, listOf(record(3, 70, 7, pickup, start = 37, typed = true).copy(star3Count = 2)), true)
        assertEquals(
            listOf(
                RecruitmentWarning(WarningCode.STAR3_COUNT_MISMATCH, value = 1),
            ),
            evaluation.evaluate()[0].warnings,
        )
    }

    @Test
    fun `records made at the same time follow each other in pull order`() {
        val sameScope = banner(8, "2026-12-02T02:00:00Z", "2026-12-16T02:00:00Z", period = 4)
        val at = "2026-12-05T00:00:00Z"
        val book =
            RecruitmentBook(
                all + sameScope,
                listOf(record(4, 10, 10, start = 0, typed = true, at = at), record(8, 10, 20, at = at)),
                true,
            )
        // Same start and same creation time: the banner ID orders them, and the later starts from the earlier.
        assertEquals(listOf(0, 10), book.evaluate().map { it.startStack })
        assertEquals(StackPrefill(10, 4), book.prefill(8, Instant.parse(at)))
    }
}
