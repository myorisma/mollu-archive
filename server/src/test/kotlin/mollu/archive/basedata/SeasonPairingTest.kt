package mollu.archive.basedata

import mollu.archive.basedata.schaledb.SeasonKey
import org.junit.jupiter.api.Test
import tools.jackson.databind.node.JsonNodeFactory
import java.time.Instant
import kotlin.test.assertContains
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNotNull
import kotlin.test.assertNull

/** The pairing rule and its corrections (spec 5 "시즌", 6.2 `seasons`, 13 decision 56), without a database. */
class SeasonPairingTest {
    @Test
    fun `total assault pairs a global season with the Japanese one three numbers on`() {
        val jp = row(Region.JP, Content.TOTAL_ASSAULT, 1, "94", start = 100)
        val global = row(Region.GLOBAL, Content.TOTAL_ASSAULT, 1, "91", start = 200)
        assertEquals(mapOf(global.key to jp.key), SeasonPairing.automatic(listOf(jp, global)))

        val off = row(Region.GLOBAL, Content.TOTAL_ASSAULT, 2, "94", start = 200)
        assertEquals(emptyMap(), SeasonPairing.automatic(listOf(jp, off)), "the same number is not a pair")
    }

    @Test
    fun `grand assault pairs the same number`() {
        val jp = row(Region.JP, Content.GRAND_ASSAULT, 1, "39", start = 100, armor = setOf(ArmorType.HEAVY))
        val global = row(Region.GLOBAL, Content.GRAND_ASSAULT, 1, "39", start = 200, armor = setOf(ArmorType.HEAVY))
        assertEquals(mapOf(global.key to jp.key), SeasonPairing.automatic(listOf(jp, global)))
    }

    @Test
    fun `boss, terrain, armor types, content and the order of the starts must all fit`() {
        val jp = row(Region.JP, Content.GRAND_ASSAULT, 1, "39", start = 100, armor = setOf(ArmorType.HEAVY))

        fun global(
            boss: String = "binah",
            terrain: Terrain = Terrain.OUTDOOR,
            armor: Set<ArmorType> = setOf(ArmorType.HEAVY),
            start: Long = 200,
        ) = row(Region.GLOBAL, Content.GRAND_ASSAULT, 1, "39", start, boss, terrain, armor)

        assertEquals(1, SeasonPairing.automatic(listOf(jp, global())).size)
        for (other in listOf(
            global(boss = "hod"),
            global(terrain = Terrain.STREET),
            global(armor = setOf(ArmorType.HEAVY, ArmorType.LIGHT)),
            global(start = 100),
            global(start = 50),
        )) {
            assertEquals(emptyMap(), SeasonPairing.automatic(listOf(jp, other)), other.toString())
        }
        val totalAssault = row(Region.GLOBAL, Content.TOTAL_ASSAULT, 1, "36", start = 200)
        assertEquals(emptyMap(), SeasonPairing.automatic(listOf(jp, totalAssault)))
    }

    @Test
    fun `a number that is not a whole number never pairs`() {
        for (display in listOf("BETA", "", "1a", "-3", "99999999999")) {
            val jp = row(Region.JP, Content.GRAND_ASSAULT, 1, display, start = 100)
            val global = row(Region.GLOBAL, Content.GRAND_ASSAULT, 1, display, start = 200)
            assertEquals(emptyMap(), SeasonPairing.automatic(listOf(jp, global)), display)
        }
    }

    @Test
    fun `a Japanese season two global ones would take pairs with neither`() {
        val jp = row(Region.JP, Content.TOTAL_ASSAULT, 1, "94", start = 100)
        val one = row(Region.GLOBAL, Content.TOTAL_ASSAULT, 1, "91", start = 200)
        val two = row(Region.GLOBAL, Content.TOTAL_ASSAULT, 2, "91", start = 300)
        assertEquals(emptyMap(), SeasonPairing.automatic(listOf(jp, one, two)))

        val otherJp = row(Region.JP, Content.TOTAL_ASSAULT, 2, "94", start = 150)
        assertEquals(emptyMap(), SeasonPairing.automatic(listOf(jp, otherJp, one)), "two candidates")
    }

    @Test
    fun `a correction pairs against the numbers, unpairs, and takes the Japanese season from a pair of the rule`() {
        val jp94 = row(Region.JP, Content.TOTAL_ASSAULT, 98, "94", start = 100)
        val jp96 = row(Region.JP, Content.TOTAL_ASSAULT, 99, "96", start = 110)
        val g91 = row(Region.GLOBAL, Content.TOTAL_ASSAULT, 91, "91", start = 200)
        val g92 = row(Region.GLOBAL, Content.TOTAL_ASSAULT, 92, "92", start = 210)
        val rows = listOf(jp94, jp96, g91, g92)
        assertEquals(mapOf(g91.key to jp94.key), SeasonPairing.automatic(rows))

        // JSON null unpairs global 91 for good; stage 2 then pairs the free global 92 with the free 96 (gap 4).
        assertEquals(mapOf(g92.key to jp96.key), SeasonPairing.pairs(rows, mapOf(g91.key to null)), "JSON null unpairs")
        assertEquals(mapOf(g92.key to jp94.key), SeasonPairing.pairs(rows, mapOf(g92.key to jp94.key)))
        assertEquals(mapOf(g91.key to jp96.key), SeasonPairing.pairs(rows, mapOf(g91.key to jp96.key)))
    }

    @Test
    fun `stage 2 pairs what stage 1 left within the window of gaps 0 to 5`() {
        val jp10 = row(Region.JP, Content.TOTAL_ASSAULT, 10, "10", start = 100, boss = "chesed")
        val jp11 = row(Region.JP, Content.TOTAL_ASSAULT, 11, "11", start = 110, boss = "hod")
        val jp15 = row(Region.JP, Content.TOTAL_ASSAULT, 15, "15", start = 120, boss = "goz")
        val g2 = row(Region.GLOBAL, Content.TOTAL_ASSAULT, 2, "2", start = 200, boss = "chesed")
        val g6 = row(Region.GLOBAL, Content.TOTAL_ASSAULT, 6, "6", start = 210, boss = "hod")
        val g9 = row(Region.GLOBAL, Content.TOTAL_ASSAULT, 9, "9", start = 220, boss = "goz")
        val rows = listOf(jp10, jp11, jp15, g2, g6, g9)
        assertEquals(emptyMap(), SeasonPairing.automatic(rows))
        // Gap 8 (2 to 10) is out of the window, gap 5 (6 to 11) is the last one in, gap 6 (9 to 15) is out.
        assertEquals(mapOf(g6.key to jp11.key), SeasonPairing.pairs(rows, emptyMap()))

        val grand = row(Region.JP, Content.GRAND_ASSAULT, 1, "4", start = 100, armor = setOf(ArmorType.HEAVY))
        val grandGlobal = row(Region.GLOBAL, Content.GRAND_ASSAULT, 1, "4", start = 50, armor = setOf(ArmorType.HEAVY))
        assertEquals(
            emptyMap(),
            SeasonPairing.pairs(listOf(grand, grandGlobal), emptyMap()),
            "the Japanese one must start first",
        )
    }

    @Test
    fun `stage 2 leaves alone a season whose nearest Japanese one is out of the window`() {
        // Global S13 (binah, street): the free Japanese binah on the street is S2, a gap of -11.
        val jp2 = row(Region.JP, Content.TOTAL_ASSAULT, 4, "2", start = 100, terrain = Terrain.STREET)
        val g13 = row(Region.GLOBAL, Content.TOTAL_ASSAULT, 14, "13", start = 200, terrain = Terrain.STREET)
        val jp19 = row(Region.JP, Content.TOTAL_ASSAULT, 23, "19", start = 300, terrain = Terrain.STREET)
        assertEquals(emptyMap(), SeasonPairing.pairs(listOf(jp2, g13, jp19), emptyMap()))
    }

    @Test
    fun `stage 2 takes the gap closest to the usual one first and never crosses a pair`() {
        // Global 16 and 17 opened in the other order than Japanese 20 and 19.
        val jp19 =
            row(
                Region.JP,
                Content.TOTAL_ASSAULT,
                23,
                "19",
                start = 100,
                boss = "perorodzilla",
                terrain = Terrain.INDOOR,
            )
        val jp20 = row(Region.JP, Content.TOTAL_ASSAULT, 24, "20", start = 110)
        val g16 = row(Region.GLOBAL, Content.TOTAL_ASSAULT, 17, "16", start = 200)
        val g17 =
            row(
                Region.GLOBAL,
                Content.TOTAL_ASSAULT,
                18,
                "17",
                start = 210,
                boss = "perorodzilla",
                terrain = Terrain.INDOOR,
            )
        // Both gaps (4 and 2) are 1 from 3; the smaller global number goes first, and 17 to 19 would cross it.
        assertEquals(mapOf(g16.key to jp20.key), SeasonPairing.pairs(listOf(jp19, jp20, g16, g17), emptyMap()))

        // Two free Japanese candidates: gap 4 (1 from 3) wins over gap 1 (2 from 3).
        val jp8 = row(Region.JP, Content.TOTAL_ASSAULT, 30, "8", start = 100)
        val jp11 = row(Region.JP, Content.TOTAL_ASSAULT, 33, "11", start = 110)
        val g7 = row(Region.GLOBAL, Content.TOTAL_ASSAULT, 31, "7", start = 200)
        assertEquals(mapOf(g7.key to jp11.key), SeasonPairing.pairs(listOf(jp8, jp11, g7), emptyMap()))
    }

    @Test
    fun `stage 2 refuses a pair that crosses a stage 1 pair`() {
        // Stage 1: global 10 and Japanese 13. Global 12 to Japanese 12 would put a later global season
        // before an earlier Japanese one.
        val jp12 = row(Region.JP, Content.TOTAL_ASSAULT, 12, "12", start = 100, boss = "hod")
        val jp13 = row(Region.JP, Content.TOTAL_ASSAULT, 13, "13", start = 110)
        val g10 = row(Region.GLOBAL, Content.TOTAL_ASSAULT, 10, "10", start = 200)
        val g12 = row(Region.GLOBAL, Content.TOTAL_ASSAULT, 112, "12", start = 210, boss = "hod")
        val rows = listOf(jp12, jp13, g10, g12)
        assertEquals(mapOf(g10.key to jp13.key), SeasonPairing.automatic(rows))
        assertEquals(mapOf(g10.key to jp13.key), SeasonPairing.pairs(rows, emptyMap()))

        // A pair of the other content does not count.
        val grand = row(Region.JP, Content.GRAND_ASSAULT, 13, "13", start = 100, boss = "hod")
        val grandGlobal = row(Region.GLOBAL, Content.GRAND_ASSAULT, 10, "10", start = 200, boss = "hod")
        assertEquals(
            mapOf(g10.key to jp13.key, grandGlobal.key to grand.key),
            SeasonPairing.pairs(rows.filter { it != g12 && it != jp12 } + grand + grandGlobal, emptyMap()),
        )
    }

    @Test
    fun `a correction for a swapped pair stays, and stage 2 pairs the other half across it`() {
        // Global 16 and 17 opened in the other order than Japanese 20 and 19; a correction pairs 17 with 19.
        val jp19 =
            row(
                Region.JP,
                Content.TOTAL_ASSAULT,
                23,
                "19",
                start = 100,
                boss = "perorodzilla",
                terrain = Terrain.INDOOR,
            )
        val jp20 = row(Region.JP, Content.TOTAL_ASSAULT, 24, "20", start = 110)
        val g16 = row(Region.GLOBAL, Content.TOTAL_ASSAULT, 18, "16", start = 200)
        val g17 =
            row(
                Region.GLOBAL,
                Content.TOTAL_ASSAULT,
                19,
                "17",
                start = 210,
                boss = "perorodzilla",
                terrain = Terrain.INDOOR,
            )
        val rows = listOf(jp19, jp20, g16, g17)
        // A corrected pair does not count for the crossing check, so 16 still takes 20.
        assertEquals(
            mapOf(g17.key to jp19.key, g16.key to jp20.key),
            SeasonPairing.pairs(rows, mapOf(g17.key to jp19.key)),
        )

        // A stage 1 pair still does: with 13 to 16 from stage 1, 14 to 15 would cross it.
        val jp15 = row(Region.JP, Content.TOTAL_ASSAULT, 15, "15", start = 100, boss = "hod")
        val jp16 = row(Region.JP, Content.TOTAL_ASSAULT, 16, "16", start = 110)
        val g13 = row(Region.GLOBAL, Content.TOTAL_ASSAULT, 13, "13", start = 200)
        val g14 = row(Region.GLOBAL, Content.TOTAL_ASSAULT, 14, "14", start = 210, boss = "hod")
        assertEquals(mapOf(g13.key to jp16.key), SeasonPairing.pairs(listOf(jp15, jp16, g13, g14), emptyMap()))
    }

    @Test
    fun `stage 2 never touches a season stage 1 or a correction already decided`() {
        val jp94 = row(Region.JP, Content.TOTAL_ASSAULT, 98, "94", start = 100)
        val jp95 = row(Region.JP, Content.TOTAL_ASSAULT, 99, "95", start = 105)
        val g91 = row(Region.GLOBAL, Content.TOTAL_ASSAULT, 91, "91", start = 200)
        val g93 = row(Region.GLOBAL, Content.TOTAL_ASSAULT, 93, "93", start = 210)
        val rows = listOf(jp94, jp95, g91, g93)
        // Stage 1 pairs 91 with 94; stage 2 keeps that pair and gives the free 95 to 93 (gap 2).
        assertEquals(mapOf(g91.key to jp94.key, g93.key to jp95.key), SeasonPairing.pairs(rows, emptyMap()))

        // A correction to null keeps 93 alone, and nothing takes the freed 95.
        assertEquals(mapOf(g91.key to jp94.key), SeasonPairing.pairs(rows, mapOf(g93.key to null)))
        // A correction that takes 94 from 91: 91 was paired in stage 1, so stage 2 does not give it 95.
        assertEquals(
            mapOf(g93.key to jp94.key),
            SeasonPairing.pairs(rows, mapOf(g93.key to jp94.key)),
        )
    }

    @Test
    fun `a corrected pair that does not fit, or does not exist, or is named twice stops the run`() {
        val jp = row(Region.JP, Content.TOTAL_ASSAULT, 98, "94", start = 100)
        val hod = row(Region.JP, Content.TOTAL_ASSAULT, 99, "95", start = 100, boss = "hod")
        val g1 = row(Region.GLOBAL, Content.TOTAL_ASSAULT, 91, "91", start = 200)
        val g2 = row(Region.GLOBAL, Content.TOTAL_ASSAULT, 92, "92", start = 200)
        val rows = listOf(jp, hod, g1, g2)

        val boss = assertFailsWith<SeasonPairingException> { SeasonPairing.pairs(rows, mapOf(g1.key to hod.key)) }
        assertContains(boss.message!!, "the boss differs")
        val missing = SeasonKey(Region.JP, Content.TOTAL_ASSAULT, 500)
        val none = assertFailsWith<SeasonPairingException> { SeasonPairing.pairs(rows, mapOf(g1.key to missing)) }
        assertContains(none.message!!, "no season")
        val twice =
            assertFailsWith<SeasonPairingException> {
                SeasonPairing.pairs(rows, mapOf(g1.key to jp.key, g2.key to jp.key))
            }
        assertContains(twice.message!!, "two pairedJpSeason corrections")
    }

    @Test
    fun `stage 1 takes null or a Japanese key of the same content on a global row`() {
        val global = "global/total_assault/91"
        val nodes = JsonNodeFactory.instance
        assertNull(check(global, nodes.nullNode()))
        assertNull(check(global, nodes.stringNode("jp/total_assault/98")))
        assertNotNull(check("jp/total_assault/98", nodes.nullNode()), "set on the Japanese row")
        assertNotNull(check(global, nodes.stringNode("global/total_assault/92")))
        assertNotNull(check(global, nodes.stringNode("jp/grand_assault/98")))
        assertNotNull(check(global, nodes.stringNode("jp/total_assault/x")))
        assertNotNull(check(global, nodes.numberNode(98)))
        assertNotNull(check("global/total_assault/0x", nodes.nullNode()), "not a key")
    }

    private fun check(
        key: String,
        value: tools.jackson.databind.JsonNode,
    ): String? =
        BaseDataValidator.checkCorrection(
            Correction(BaseDataEntity.SEASON, key, SeasonPairing.FIELD, value, CorrectionOrigin.FILE),
        )

    private var nextId = 1L

    private fun row(
        region: Region,
        content: Content,
        externalId: Int,
        display: String,
        start: Long,
        boss: String = "binah",
        terrain: Terrain = Terrain.OUTDOOR,
        armor: Set<ArmorType> = emptySet(),
    ) = PairingRow(
        id = nextId++,
        key = SeasonKey(region, content, externalId),
        display = display,
        bossKey = boss,
        terrain = terrain,
        startsAt = Instant.ofEpochSecond(start),
        armorTypes = armor,
        manual = false,
        jpSeasonId = null,
    )
}
