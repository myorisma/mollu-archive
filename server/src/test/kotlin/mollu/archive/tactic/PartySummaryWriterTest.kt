package mollu.archive.tactic

import mollu.archive.jooq.tables.references.TACTIC_PARTIES
import mollu.archive.jooq.tables.references.TACTIC_PARTY_MEMBERS
import mollu.archive.tactic.document.Slot
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import kotlin.test.assertEquals

/** [PartySummaryWriter] on the database: each call replaces the summary of one tactic. */
class PartySummaryWriterTest : TacticDbTest() {
    @Autowired
    lateinit var tactics: TacticRepository

    @Autowired
    lateinit var writer: PartySummaryWriter

    @Test
    fun `a second summary replaces the first and leaves other tactics alone`() {
        val author = insertMember("summary-author")
        val tactic = tactics.saveAndFlush(newTactic(author)).id!!
        val other = tactics.saveAndFlush(newTactic(author)).id!!
        val first =
            listOf(
                summary(1, Slot.STRIKER1 to TacticTestData.STRIKER_9001, Slot.STRIKER2 to TacticTestData.STRIKER_10001),
                summary(3, Slot.SPECIAL1 to TacticTestData.SPECIAL_20001),
            )
        writer.replace(tactic, first)
        writer.replace(other, first)

        writer.replace(tactic, listOf(summary(1, Slot.STRIKER1 to TacticTestData.STRIKER_10001)))

        assertEquals(
            listOf("1:10001"),
            dsl
                .select(TACTIC_PARTIES.PARTY_NO, TACTIC_PARTIES.COMPOSITION_KEY)
                .from(TACTIC_PARTIES)
                .where(TACTIC_PARTIES.TACTIC_ID.eq(tactic))
                .fetch { "${it.value1()}:${it.value2()}" },
        )
        assertEquals(
            listOf("1:striker1:10001:false"),
            dsl
                .selectFrom(TACTIC_PARTY_MEMBERS)
                .where(TACTIC_PARTY_MEMBERS.TACTIC_ID.eq(tactic))
                .fetch { "${it.partyNo}:${it.slot}:${it.studentId}:${it.assist}" },
        )
        assertEquals(2, dsl.fetchCount(TACTIC_PARTIES, TACTIC_PARTIES.TACTIC_ID.eq(other)))
        assertEquals(3, dsl.fetchCount(TACTIC_PARTY_MEMBERS, TACTIC_PARTY_MEMBERS.TACTIC_ID.eq(other)))

        writer.replace(tactic, emptyList())
        assertEquals(0, dsl.fetchCount(TACTIC_PARTIES, TACTIC_PARTIES.TACTIC_ID.eq(tactic)))
    }

    @Test
    fun `the grade is stored, and nothing where there is none`() {
        val author = insertMember("summary-grade-author")
        val tactic = tactics.saveAndFlush(newTactic(author)).id!!
        val members =
            listOf(
                PartySummaryMember(Slot.STRIKER1, TacticTestData.STRIKER_9001, assist = false, grade = 1),
                PartySummaryMember(Slot.STRIKER2, TacticTestData.STRIKER_10001, assist = false, grade = null),
                PartySummaryMember(Slot.SPECIAL1, TacticTestData.SPECIAL_20001, assist = true, grade = 9),
            )

        writer.replace(tactic, listOf(PartySummary(1, "9001-10001-20001", members)))

        assertEquals(
            listOf("special1:9", "striker1:1", "striker2:null"),
            dsl
                .selectFrom(TACTIC_PARTY_MEMBERS)
                .where(TACTIC_PARTY_MEMBERS.TACTIC_ID.eq(tactic))
                .orderBy(TACTIC_PARTY_MEMBERS.SLOT)
                .fetch { "${it.slot}:${it.grade}" },
        )
    }

    private fun summary(
        partyNo: Int,
        vararg members: Pair<Slot, Int>,
    ): PartySummary =
        PartySummary(
            partyNo,
            members.map { it.second }.sorted().joinToString("-"),
            members.map { (slot, student) -> PartySummaryMember(slot, student, assist = false, grade = null) },
        )
}
