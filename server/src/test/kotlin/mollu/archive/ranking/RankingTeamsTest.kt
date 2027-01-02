package mollu.archive.ranking

import mollu.archive.basedata.ArmorType
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertSame
import kotlin.test.assertTrue

/** Folding, the student-twice check and the tallies (plan 7), made-up clears only. */
class RankingTeamsTest {
    private fun m(
        id: Int,
        slot: Int,
        build: Build = Build.STAR5,
        assist: Boolean = false,
        opening: Int? = slot,
    ) = Member(id, build, slot, assist, opening)

    private fun party(vararg members: Member) = Party(members.toList())

    @Test
    fun `an exact copy of a party in the same clear counts once`() {
        val p = party(m(1, 0), m(2, 1, assist = true))
        val folded = RankingTeams.fold(Clear(22, 100, listOf(p, p.copy())))
        assertEquals(1, folded.parties.size)
        assertNull(RankingTeams.twice(folded))
        assertEquals(1, RankingTeams.assists(folded))
    }

    @Test
    fun `parties that differ in anything are not folded, and a student twice is a break`() {
        val clear = Clear(5, 100, listOf(party(m(1, 0), m(2, 1)), party(m(1, 0, build = Build.WEAPON1), m(3, 1))))
        val folded = RankingTeams.fold(clear)
        assertSame(clear, folded)
        assertEquals("student 1 own twice at rank 5", RankingTeams.twice(folded))
        val borrowed =
            Clear(6, 100, listOf(party(m(1, 0, assist = true)), party(m(1, 0, assist = true, build = Build.STAR4))))
        assertEquals("student 1 borrowed twice at rank 6", RankingTeams.twice(borrowed))
    }

    @Test
    fun `a student own and borrowed in the same party is a break`() {
        val clear = Clear(7, 100, listOf(party(m(1, 0), m(1, 1, assist = true))))
        assertEquals("student 1 own and borrowed in one party at rank 7", RankingTeams.twice(clear))
    }

    @Test
    fun `a student own in one party and borrowed in another is no break`() {
        assertNull(RankingTeams.twice(Clear(1, 100, listOf(party(m(1, 0)), party(m(1, 0, assist = true))))))
    }

    @Test
    fun `a set is the same whatever the order of parties and students, and counts its 조력자 per party`() {
        val tally = BucketTally()
        tally.add(Clear(3, 300, listOf(party(m(1, 0), m(2, 1)), party(m(3, 0), m(4, 1, assist = true)))))
        tally.add(Clear(1, 310, listOf(party(m(4, 0), m(3, 1)), party(m(2, 0, assist = true), m(1, 1)))))
        val set = tally.compositions.values.single()
        assertEquals(2, set.clears)
        assertEquals(1, set.bestRank)
        assertEquals(listOf(1, 2, 3, 4), set.students)
        assertEquals(listOf(mapOf(2 to 1), mapOf(4 to 1)), set.assists)
        assertEquals(mapOf(Build.STAR5 to 2), tally.usage.getValue(1).ownBuilds)
        assertEquals(2, tally.usage.getValue(2).clears)
        assertEquals(1, tally.usage.getValue(2).ownClears)
        assertEquals(1, tally.usage.getValue(2).assistClears)
    }

    @Test
    fun `the opening order is the most common one, a tie going to the better rank`() {
        val tally = BucketTally()
        tally.add(Clear(9, 100, listOf(party(m(1, 0, opening = 1), m(2, 1, opening = 0)))))
        tally.add(Clear(4, 100, listOf(party(m(1, 0, opening = 0), m(2, 1, opening = 1)))))
        val set = tally.compositions.values.single()
        assertEquals(listOf(0, 1) to 1, set.opening(0))
        tally.add(Clear(12, 100, listOf(party(m(2, 0, opening = 0), m(1, 1, opening = 1)))))
        assertEquals(listOf(1, 0) to 2, set.opening(0))
    }

    @Test
    fun `a file without the opening order stores none`() {
        val tally = BucketTally()
        tally.add(Clear(1, 100, listOf(party(m(1, 0, opening = null)))))
        assertNull(
            tally.compositions.values
                .single()
                .opening(0),
        )
    }

    @Test
    fun `the clear with the fewest 전용무기 counts own students only, a tie going to the best rank`() {
        val tally = BucketTally()
        tally.add(Clear(8, 100, listOf(party(m(1, 0, Build.WEAPON2), m(2, 1, Build.WEAPON4, assist = true)))))
        tally.add(Clear(5, 120, listOf(party(m(3, 0, Build.WEAPON1), m(4, 1, Build.STAR5)))))
        tally.add(Clear(2, 150, listOf(party(m(5, 0, Build.WEAPON1), m(6, 1, Build.WEAPON3)))))
        val fewest = tally.fewest!!
        assertEquals(1, fewest.weapons)
        assertEquals(5, fewest.clear.rank)
    }

    @Test
    fun `the tallies of the most sets of parties stay small on the heap`() {
        // Made-up: each set one clear of four parties of six from a pool of 200 students per party,
        // with an opening order and one 조력자, as the largest raids have.
        val sets = RankingImport.MAX_SETS
        val before = usedAfterGc()
        val tally = BucketTally()
        for (s in 0 until sets) {
            val digits = intArrayOf(s % 200, s / 200 % 200, s / 40_000, 0)
            val parties =
                (0 until 4).map { p ->
                    val ids = (0 until 6).map { k -> 10_000 + p * 1_000 + (digits[p] + 31 * k) % 200 }
                    Party(ids.mapIndexed { k, id -> m(id, k, assist = k == 5) })
                }
            tally.add(Clear(s + 1, 100, parties))
        }
        val used = usedAfterGc() - before
        assertEquals(sets, tally.compositions.size)
        assert(used < MAX_TALLY_BYTES) { "the tallies of $sets sets take ${used shr 20} MB" }
    }

    /** Rank [rank]: one party up to rank 100, two below; student 7 borrowed in the second. */
    private fun ranked(rank: Int) =
        Clear(
            rank,
            1_000_000 - rank,
            listOfNotNull(party(m(6, 0), m(5, 1)), if (rank > 100) party(m(7, 0, assist = true)) else null),
        )

    private fun all(rankTo: Int): Pair<ArmorType?, Int> = null to rankTo

    @Test
    fun `the rows by rank count each band and group only down to the last rank with teams`() {
        val tally = RankTally(platinum = 10_000, completeTo = 10_500)
        // Rank 7 is left out, as a clear left out of the sets would be.
        val sets = (1..12_000).filter { it != 7 }.sumOf { tally.add(null, ranked(it)) }
        // Two sets, of the platinum group: they count towards the limit of the raid.
        assertEquals(2, sets)
        assertEquals(listOf(100, 500, 1_000, 2_000, 5_000, 10_000), tally.partyCounts.keys.map { it.second })
        assertEquals(mapOf(1 to 99), tally.partyCounts.getValue(all(100)).toMap())
        assertEquals(mapOf(1 to 99, 2 to 400), tally.partyCounts.getValue(all(500)).toMap())
        assertEquals(mapOf(1 to 99, 2 to 9_900), tally.partyCounts.getValue(all(10_000)).toMap())
        // The usage to rank 1,000 keeps no sets; the platinum group has the two sets.
        val top = tally.groupTallies.getValue(null to 1_000)
        assertEquals(999, top.clears)
        assertEquals(0, top.compositions.size)
        assertEquals(900, top.usage.getValue(7).assistClears)
        val platinum = tally.groupTallies.getValue(null to 10_000)
        assertEquals(9_999, platinum.clears)
        assertEquals(listOf(99, 9_900), platinum.compositions.values.map { it.clears })
        assertEquals(setOf(all(1_000), all(10_000)), tally.groupTallies.keys)
    }

    @Test
    fun `the clears down to the platinum rank go into pages of 50, written as text`() {
        val tally = RankTally(platinum = 10_000, completeTo = 0)
        for (rank in 1..12_000) if (rank != 7) tally.add(ArmorType.LIGHT, ranked(rank))
        // Teams that stop at once: no band and no group, but the pages all the same.
        assertTrue(tally.partyCounts.isEmpty())
        assertTrue(tally.groupTallies.isEmpty())
        val pages = tally.pages().getValue(ArmorType.LIGHT)
        assertEquals(200, pages.size)
        assertEquals(listOf(1, 51, 50), pages.first().let { listOf(it.firstRank, it.lastRank, it.clears) })
        assertEquals(listOf(9_952, 10_000, 49), pages.last().let { listOf(it.firstRank, it.lastRank, it.clears) })
        assertTrue(pages.first().items.startsWith("""[[1,999999,[[[6,"star5",false],[5,"star5",false]]]],"""))
        assertTrue(
            pages.last().items.endsWith(
                """[10000,990000,[[[6,"star5",false],[5,"star5",false]],[[7,"star5",true]]]]]""",
            ),
        )
    }

    private fun usedAfterGc(): Long {
        repeat(3) { System.gc() }
        val runtime = Runtime.getRuntime()
        return runtime.totalMemory() - runtime.freeMemory()
    }

    private companion object {
        /**
         * What the tallies of [RankingImport.MAX_SETS] such sets may hold on the heap: less than 30,000
         * took as lists and maps (103 MB; 34 MB in arrays).
         */
        const val MAX_TALLY_BYTES = 100L shl 20
    }
}
