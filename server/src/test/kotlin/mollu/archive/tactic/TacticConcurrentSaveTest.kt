package mollu.archive.tactic

import mollu.archive.jooq.tables.references.TACTICS
import mollu.archive.security.Viewer
import mollu.archive.tactic.document.Slot
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.transaction.PlatformTransactionManager
import org.springframework.transaction.support.TransactionTemplate
import tools.jackson.databind.json.JsonMapper
import javax.sql.DataSource
import kotlin.test.assertEquals
import kotlin.test.assertIs
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

/**
 * Other writes that meet a save or a draft save (plan step 6, section 9, test 10; step 11, section
 * 3.2).
 *
 * The save locks the row with its first read. A write that comes during a save waits for it
 * ([InterruptingTacticReferences]); a save that comes during a write waits for the write and reads
 * what it left. The draft save takes no lock: it can still read a row that another transaction is
 * changing, and its UPDATE then waits.
 *
 * - Another change of the revision: 409, for the save with the current revision, for the draft
 *   save at the flush without one.
 * - Hiding (step 14), the original's `on delete set null` and the visibility do not raise the
 *   revision. The write goes through and must not put those columns back.
 */
class TacticConcurrentSaveTest : TacticWrappedBeansTest() {
    @Autowired
    lateinit var tactics: TacticRepository

    @Autowired
    lateinit var service: TacticService

    @Autowired
    lateinit var dataSource: DataSource

    @Autowired
    lateinit var transactionManager: PlatformTransactionManager

    private var author = 0L

    @BeforeEach
    fun insertAuthor() {
        author = insertMember("concurrent-author")
    }

    @Test
    fun `a save waits for another change of the revision and is a 409 with the current one`() {
        val tactic = tactics.saveAndFlush(newTactic(author))
        save(tactic.publicId, 0, TacticSamples.content())
        val summaryBefore = TacticSummaryOracle.stored(dsl, tactic.id!!)

        val save =
            during("update tactics set revision = revision + 1 where id = ${tactic.id}") {
                save(tactic.publicId, 1, otherContent())
            }

        val error = assertIs<TacticException>(save.exceptionOrNull())
        assertEquals(TacticProblemCode.REVISION_CONFLICT, error.code)
        assertEquals(2L, error.currentRevision)
        assertEquals(summaryBefore, TacticSummaryOracle.stored(dsl, tactic.id!!))
        TacticSummaryOracle.assertSummaryMatchesDocument(dsl, tactic.id!!)
    }

    @Test
    fun `another revision under a draft save is a 409 at the flush`() {
        val tactic = tactics.saveAndFlush(newTactic(author))

        val draft =
            during("update tactics set revision = revision + 1 where id = ${tactic.id}") {
                saveDraft(tactic.publicId, 0)
            }

        val error = assertIs<TacticException>(draft.exceptionOrNull())
        assertEquals(TacticProblemCode.REVISION_CONFLICT, error.code)
        // Not known at the flush.
        assertNull(error.currentRevision)
        assertNull(row(tactic).draft)
    }

    @Test
    fun `hiding during a save waits for it and stays`() {
        val tactic = tactics.saveAndFlush(newTactic(author))

        references.onNextLookup(
            "update tactics set hidden_at = now(), hidden_reason = 'x' where id = ${tactic.id}",
        )
        val saved = save(tactic.publicId, 0, TacticSamples.content())

        assertOtherWaited()
        assertEquals(1L, saved.revision)
        val row = row(tactic)
        assertNotNull(row.hiddenAt)
        assertEquals("x", row.hiddenReason)
        assertEquals(1L, row.revision)
    }

    @Test
    fun `hiding committed under a draft save stays`() {
        val tactic = tactics.saveAndFlush(newTactic(author))

        val draft =
            during("update tactics set hidden_at = now(), hidden_reason = 'x' where id = ${tactic.id}") {
                saveDraft(tactic.publicId, 0)
            }

        assertEquals(1L, draft.getOrThrow().revision)
        val row = row(tactic)
        assertNotNull(row.hiddenAt)
        assertEquals("x", row.hiddenReason)
    }

    @Test
    fun `a visibility change committed under a draft save stays`() {
        val tactic = tactics.saveAndFlush(newTactic(author))

        val draft =
            during("update tactics set visibility = 'public', published_at = now() where id = ${tactic.id}") {
                saveDraft(tactic.publicId, 0)
            }

        assertEquals(1L, draft.getOrThrow().revision)
        val row = row(tactic)
        assertEquals(Visibility.PUBLIC.code, row.visibility)
        assertNotNull(row.publishedAt)
    }

    @Test
    fun `deleting the original during a save of its fork waits and leaves the fork without it`() {
        val (original, fork) = originalAndFork()

        references.onNextLookup("delete from tactics where id = ${original.id}")
        save(fork.publicId, 0, TacticSamples.content())

        assertOtherWaited()
        assertForkWithoutOriginal(original, fork)
    }

    @Test
    fun `deleting the original under a draft save of its fork leaves the fork without it`() {
        val (original, fork) = originalAndFork()

        val draft = during("delete from tactics where id = ${original.id}") { saveDraft(fork.publicId, 0) }

        assertEquals(1L, draft.getOrThrow().revision)
        assertForkWithoutOriginal(original, fork)
    }

    // ---- helpers ----

    /** The write started at the save's lookup waited for the save and then went through. */
    private fun assertOtherWaited() {
        val other = assertNotNull(references.other)
        assertTrue(other.waited, "the other write did not wait for the save's lock")
        other.result().getOrThrow()
    }

    /**
     * [statement] in a transaction left open while [write] runs on a thread of its own, until the
     * write waits for it; then the statement commits.
     */
    private fun <T> during(
        statement: String,
        write: () -> T,
    ): Result<T> {
        val other =
            TransactionTemplate(transactionManager).execute {
                dsl.execute(statement)
                Beside.start(dataSource, backendPid(dsl), write)
            }
        assertTrue(other.waited, "the write did not wait for the open transaction")
        return other.result()
    }

    private fun originalAndFork(): Pair<Tactic, Tactic> {
        val original = tactics.saveAndFlush(newTactic(author))
        val fork =
            tactics.saveAndFlush(
                newTactic(author).apply {
                    forkedFromId = original.id
                    isFork = true
                },
            )
        return original to fork
    }

    private fun assertForkWithoutOriginal(
        original: Tactic,
        fork: Tactic,
    ) {
        assertEquals(0, dsl.fetchCount(TACTICS, TACTICS.ID.eq(original.id)))
        val row = row(fork)
        assertNull(row.forkedFromId)
        assertTrue(row.isFork!!)
        assertEquals(1L, row.revision)
    }

    private fun row(tactic: Tactic) = dsl.selectFrom(TACTICS).where(TACTICS.ID.eq(tactic.id)).fetchSingle()

    private fun save(
        publicId: String,
        revision: Long,
        content: TacticContent,
    ): SaveTacticResponse = service.save(publicId, viewer(), SaveTacticRequest(revision, content))

    private fun saveDraft(
        publicId: String,
        revision: Long,
    ): SaveDraftResponse =
        service.saveDraft(
            publicId,
            viewer(),
            SaveDraftRequest(revision, JsonMapper.builder().build().readTree("""{"v":1}""")),
        )

    private fun viewer() = Viewer(author, isAdmin = false)

    private fun otherContent(): TacticContent =
        TacticSamples.content(
            document =
                TacticSamples.document(
                    listOf(
                        TacticSamples.party(
                            listOf(TacticSamples.member(Slot.STRIKER1, TacticTestData.STRIKER_9001)),
                        ),
                    ),
                ),
        )
}
