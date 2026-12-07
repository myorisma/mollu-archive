package mollu.archive.tactic

import mollu.archive.tactic.TacticSamples.card
import mollu.archive.tactic.TacticSamples.document
import mollu.archive.tactic.TacticSamples.emptyParty
import mollu.archive.tactic.TacticSamples.member
import mollu.archive.tactic.TacticSamples.party
import mollu.archive.tactic.TacticTestData.SPECIAL_20001
import mollu.archive.tactic.TacticTestData.STRIKER_10001
import mollu.archive.tactic.TacticTestData.STRIKER_9001
import mollu.archive.tactic.document.Block
import mollu.archive.tactic.document.Slot
import org.junit.jupiter.api.Test
import kotlin.test.assertEquals

/** Test 3 (plan step 6, section 9): the party summary, without a database. */
class PartySummariesTest {
    @Test
    fun `a party without a student has no row and the numbers keep their document positions`() {
        val summaries =
            PartySummaries.from(
                document(
                    listOf(
                        party(members = listOf(member(Slot.STRIKER1, STRIKER_10001))),
                        emptyParty(),
                        party(members = listOf(member(Slot.STRIKER1, STRIKER_9001))),
                    ),
                ),
            )
        assertEquals(listOf(1, 3), summaries.map { it.partyNo })
    }

    @Test
    fun `the composition key sorts the student IDs as numbers`() {
        val summary =
            PartySummaries
                .from(
                    document(
                        listOf(
                            party(
                                members =
                                    listOf(
                                        member(Slot.STRIKER1, STRIKER_10001),
                                        member(Slot.STRIKER2, STRIKER_9001),
                                        member(Slot.SPECIAL1, SPECIAL_20001),
                                    ),
                            ),
                        ),
                    ),
                ).single()
        // As text, "10001" would sort before "9001".
        assertEquals("9001-10001-20001", summary.compositionKey)
    }

    @Test
    fun `members keep their slot and assist mark`() {
        val summary =
            PartySummaries
                .from(
                    document(
                        listOf(
                            party(
                                members =
                                    listOf(
                                        member(Slot.STRIKER2, STRIKER_10001),
                                        member(Slot.SPECIAL1, SPECIAL_20001, assist = true),
                                    ),
                            ),
                        ),
                    ),
                ).single()
        assertEquals(
            listOf(
                PartySummaryMember(Slot.STRIKER2, STRIKER_10001, false, null),
                PartySummaryMember(Slot.SPECIAL1, SPECIAL_20001, true, null),
            ),
            summary.members,
        )
    }

    @Test
    fun `the same student in two slots of one party stays twice in the key`() {
        val summary =
            PartySummaries
                .from(
                    document(
                        listOf(
                            party(
                                members =
                                    listOf(
                                        member(Slot.STRIKER1, STRIKER_10001),
                                        member(Slot.STRIKER2, STRIKER_10001),
                                    ),
                            ),
                        ),
                    ),
                ).single()
        assertEquals("10001-10001", summary.compositionKey)
        assertEquals(2, summary.members.size)
    }

    /** Step 11, test 4: the grade of every case of [GradeCases]. */
    @Test
    fun `the grade comes from the weapon star when one is written, else from the star`() {
        for (case in GradeCases.all) {
            val spec = case.spec()
            assertEquals(case.grade, PartySummaries.gradeOf(spec), case.toString())
            val member = member(Slot.STRIKER1, STRIKER_10001, spec = spec)
            val summary = PartySummaries.from(document(listOf(party(members = listOf(member))))).single()
            assertEquals(case.grade, summary.members.single().grade, case.toString())
        }
        assertEquals(null, PartySummaries.gradeOf(null))
    }

    /** Spec 6.3 `perfect`: the mark gives the top grade, whatever the stored spec under it says. */
    @Test
    fun `a member with 퍼펙트 적용 has the top grade over its stored spec`() {
        val member = member(Slot.STRIKER1, STRIKER_10001, spec = TacticSamples.spec(star = 3), perfect = true)
        val summary = PartySummaries.from(document(listOf(party(members = listOf(member))))).single()
        assertEquals(9, summary.members.single().grade)
    }

    /** Spec 6.3 "사본 블록": a copy's student is not a member, so the summary leaves it out. */
    @Test
    fun `a copy block's student is not counted`() {
        val summaries =
            PartySummaries.from(
                document(
                    listOf(
                        party(
                            members = listOf(member(Slot.STRIKER1, STRIKER_10001)),
                            steps = listOf(card("s1", blocks = listOf(Block.Copy("b1", STRIKER_9001, null)))),
                        ),
                        party(
                            members = emptyList(),
                            startSkills = emptyList(),
                            steps = listOf(card("s2", blocks = listOf(Block.Copy("b2", SPECIAL_20001, null)))),
                        ),
                    ),
                ),
            )
        assertEquals(listOf(1), summaries.map { it.partyNo })
        assertEquals("10001", summaries.single().compositionKey)
        assertEquals(listOf(STRIKER_10001), summaries.single().members.map { it.studentId })
    }

    @Test
    fun `a document without parties has no summary`() {
        assertEquals(emptyList(), PartySummaries.from(document(emptyList())))
    }
}
