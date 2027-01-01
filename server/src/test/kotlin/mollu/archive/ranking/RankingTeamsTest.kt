package mollu.archive.ranking

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertSame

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
