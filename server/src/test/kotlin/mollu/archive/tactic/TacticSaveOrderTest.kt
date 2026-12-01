package mollu.archive.tactic

import mollu.archive.jooq.tables.references.TACTICS
import mollu.archive.security.Viewer
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import kotlin.test.assertEquals

/**
 * The save flushes the tactic row before it writes the party summary (plan step 6, section 9,
 * test 9; spec 10, step 6, note 5). The flush checks the revision before the summary is touched.
 * Since step 11 the save holds the row locked from its read on, so a second save of the same tactic
 * waits there and ends in 409.
 *
 * The recorded revision is compared with the constant 1, not with the answer: Hibernate writes
 * the new version into the entity only after the UPDATE ran, so without the flush the answer
 * would be the old number as well.
 */
class TacticSaveOrderTest : TacticWrappedBeansTest() {
    @Autowired
    lateinit var service: TacticService

    @Autowired
    lateinit var tactics: TacticRepository

    @Test
    fun `the tactic row is updated before the summary is written`() {
        val author = insertMember("save-order-author")
        val tactic = tactics.saveAndFlush(newTactic(author))
        assertEquals(0L, tactic.revision)

        val saved =
            service.save(
                tactic.publicId,
                Viewer(author, isAdmin = false),
                SaveTacticRequest(0, TacticSamples.content()),
            )

        assertEquals(listOf<Long?>(1L), summaryWriter.revisionsSeen)
        assertEquals(1L, saved.revision)
        assertEquals(1L, dsl.fetchValue(TACTICS.REVISION, TACTICS.ID.eq(tactic.id)))
        TacticSummaryOracle.assertSummaryMatchesDocument(dsl, tactic.id!!)
    }
}
