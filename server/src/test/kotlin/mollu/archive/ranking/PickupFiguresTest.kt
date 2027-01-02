package mollu.archive.ranking

import mollu.archive.basedata.ArmorType
import mollu.archive.schedule.KST
import org.junit.jupiter.api.Test
import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** The rules of 모집 추천 (recruitment guide plan 4 and 5) on made-up seasons; student 1 unless said. */
class PickupFiguresTest {
    private val from = LocalDate.parse("2026-01-10")
    private val tormentUp = PickupGroup.TORMENT_UP

    @Test
    fun `half is tested on whole numbers, one season at half is enough`() {
        val exact = season(1, "2026-05-01", bases = mapOf(tormentUp to mapOf(null to 200)))
        val under = season(2, "2026-06-01", bases = mapOf(tormentUp to mapOf(null to 201)))

        assertEquals(
            PickupVerdict.RECOMMENDED,
            figures(listOf(exact), mapOf(use(1, tormentUp) to PickupUse(100, 100, 0))).verdict,
        )
        val below = figures(listOf(under), mapOf(use(2, tormentUp) to PickupUse(100, 100, 0)))
        assertEquals(PickupVerdict.FEW_SEASONS, below.verdict)
        assertEquals(0, below.halfSeasons)
        // 100 of 201 is 49.75%: the best season still names it, with counts and base.
        assertEquals(PickupBest(2, "boss2", null, 100, 201), below.best)
    }

    @Test
    fun `borrowed use never counts toward half, and three seasons or more below it are below`() {
        val seasons = (1L..3L).map { season(it, "2026-0$it-15", bases = mapOf(tormentUp to mapOf(null to 100))) }
        val usage = (1L..3L).associate { use(it, tormentUp) to PickupUse(90, 10, 80) }

        val group = figures(seasons, usage, jpStartsAt = null)
        assertEquals(PickupVerdict.BELOW, group.verdict)
        assertEquals(3, group.seasons)
        assertTrue(group.mostlyBorrowed)
        assertEquals(0.1, group.lastYear!!.ownRate, 1e-9)
        assertEquals(0.8, group.lastYear!!.assistRate, 1e-9)
    }

    @Test
    fun `mostly borrowed needs the clears with the student at half, not own plus borrowed`() {
        val seasons = listOf(season(1, "2026-05-01", bases = mapOf(tormentUp to mapOf(null to 100))))

        // 20 + 35 = 55 would pass; the 49 clears with the student do not.
        assertFalse(figures(seasons, mapOf(use(1, tormentUp) to PickupUse(49, 20, 35))).mostlyBorrowed)
        assertTrue(figures(seasons, mapOf(use(1, tormentUp) to PickupUse(50, 20, 35))).mostlyBorrowed)
        // Half, but own is not below borrowed.
        assertFalse(figures(seasons, mapOf(use(1, tormentUp) to PickupUse(60, 30, 30))).mostlyBorrowed)
    }

    @Test
    fun `a 대결전 counts each armour type as one term, and a type nobody used it in is a 0`() {
        val grand =
            season(
                1,
                "2026-05-01",
                bases =
                    mapOf(
                        tormentUp to mapOf(ArmorType.LIGHT to 100, ArmorType.HEAVY to 50, ArmorType.SPECIAL to 10),
                    ),
            )
        val usage =
            mapOf(
                use(1, tormentUp, ArmorType.LIGHT) to PickupUse(10, 10, 0),
                // Borrowed and half in this type alone: mostly borrowed.
                use(1, tormentUp, ArmorType.HEAVY) to PickupUse(25, 5, 20),
            )

        val group = figures(listOf(grand), usage)
        // (0.1 + 0.1 + 0) / 3, one season.
        assertEquals(0.2 / 3, group.lastYear!!.ownRate, 1e-9)
        assertEquals(0.4 / 3, group.lastYear!!.assistRate, 1e-9)
        assertEquals(1, group.lastYear!!.seasons)
        assertEquals(1, group.seasons)
        assertTrue(group.mostlyBorrowed)
        // The type with the highest own share; a tie goes to the later season.
        assertEquals(PickupBest(1, "boss1", ArmorType.LIGHT, 10, 100), group.best)
    }

    @Test
    fun `seasons before the student's day and before the last year are left out, the coming range starts in Japan`() {
        val seasons =
            listOf(
                season(1, "2025-12-01", bases = mapOf(tormentUp to mapOf(null to 10))),
                season(2, "2026-03-01", bases = mapOf(tormentUp to mapOf(null to 10))),
                season(3, "2026-06-01", bases = mapOf(tormentUp to mapOf(null to 10))),
                season(4, "2026-09-01", bases = mapOf(tormentUp to mapOf(null to 10))),
            )
        val usage = (1L..4L).associate { use(it, tormentUp) to PickupUse(it.toInt(), it.toInt(), 0) }

        // Out from 2026-02-20: seasons 2 to 4 in the last year; the Japanese run 05-20: 3 and 4.
        val rerun = figures(seasons, usage, released = "2026-02-20", jpStartsAt = kst("2026-05-20T11:00"))
        assertEquals(3, rerun.lastYear!!.seasons)
        assertEquals((0.2 + 0.3 + 0.4) / 3, rerun.lastYear!!.ownRate, 1e-9)
        assertEquals(2, rerun.coming!!.seasons)
        assertEquals((0.3 + 0.4) / 2, rerun.coming!!.ownRate, 1e-9)

        // A first run has the coming range alone; without a Japanese run the last year alone.
        val first =
            figures(seasons, usage, released = "2026-05-20", jpStartsAt = kst("2026-05-20T11:00"), firstRun = true)
        assertNull(first.lastYear)
        assertEquals(2, first.coming!!.seasons)
        val unpaired = figures(seasons, usage, released = "2026-05-20", jpStartsAt = null, firstRun = true)
        assertNull(unpaired.coming)
        assertEquals(2, unpaired.lastYear!!.seasons)

        // Without a day to count from nothing counts: no data, never 0%.
        val none = figures(seasons, usage, released = null)
        assertEquals(PickupVerdict.NO_DATA, none.verdict)
        assertNull(none.lastYear)
        assertNull(none.best)
    }

    @Test
    fun `a rank group is stored once every season whose teams reach its rank has rows`() {
        val top = PickupGroup.TOP1000
        val platinum = PickupGroup.PLATINUM
        val both = setOf(top, platinum)
        // Teams stop before rank 1,000: no rows ever, which holds nothing back.
        val short = season(1, "2026-05-01", bases = mapOf(tormentUp to mapOf(null to 10)), expected = emptySet())
        val read =
            season(
                2,
                "2026-06-01",
                bases = mapOf(top to mapOf(null to 5), platinum to mapOf(null to 9)),
                expected = both,
            )
        // Before the last year: not looked at.
        val old = season(3, "2025-06-01", bases = emptyMap(), expected = both)

        assertEquals(
            PickupGroup.entries,
            PickupFigures(listOf(short, read, old), emptyMap(), from).storedGroups(),
        )
        // A season that should have the rows and was not read again holds both back.
        val notYet = season(4, "2026-07-01", bases = mapOf(tormentUp to mapOf(null to 10)), expected = both)
        assertEquals(
            listOf(PickupGroup.LUNATIC, tormentUp),
            PickupFigures(listOf(short, read, notYet), emptyMap(), from).storedGroups(),
        )
        // With no rows at all (the rank tables empty) only the difficulty groups.
        assertEquals(
            listOf(PickupGroup.LUNATIC, tormentUp),
            PickupFigures(listOf(notYet), emptyMap(), from).storedGroups(),
        )
        assertEquals(
            listOf(PickupGroup.LUNATIC, tormentUp),
            PickupFigures(emptyList(), emptyMap(), from).storedGroups(),
        )
    }

    @Test
    fun `the four groups always come in order, each with no data when no season has it`() {
        val groups =
            PickupFigures(emptyList(), emptyMap(), from).of(1, LocalDate.parse("2025-01-01"), null, firstRun = false)

        assertEquals(PickupGroup.entries, groups.map { it.group })
        assertTrue(groups.all { it.verdict == PickupVerdict.NO_DATA && it.lastYear == null && it.coming == null })
    }

    private fun figures(
        seasons: List<PickupSeason>,
        usage: Map<PickupUseKey, PickupUse>,
        released: String? = "2025-01-01",
        jpStartsAt: Instant? = null,
        firstRun: Boolean = false,
    ): PickupGroupFigures =
        PickupFigures(seasons, usage, from)
            .of(1, released?.let { LocalDate.parse(it) }, jpStartsAt, firstRun)
            .single { it.group == tormentUp }

    private fun season(
        id: Long,
        day: String,
        bases: Map<PickupGroup, Map<ArmorType?, Int>>,
        expected: Set<PickupGroup> = emptySet(),
    ) = PickupSeason(id, "boss$id", kst("${day}T11:00"), 20_000, bases, expected)

    private fun use(
        season: Long,
        group: PickupGroup,
        armor: ArmorType? = null,
    ) = PickupUseKey(1, season, group, armor)

    private fun kst(local: String): Instant = LocalDateTime.parse(local).atOffset(KST).toInstant()
}
