package mollu.archive.tactic

import mollu.archive.jooq.tables.references.TACTICS
import mollu.archive.jooq.tables.references.TACTIC_PARTIES
import mollu.archive.security.Viewer
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.transaction.PlatformTransactionManager
import org.springframework.transaction.support.TransactionTemplate
import java.sql.Connection
import java.sql.SQLException
import javax.sql.DataSource
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertIs
import kotlin.test.assertNotNull
import kotlin.test.assertTrue

/**
 * Step 11, test 2 (plan section 3.2, decision 2): a save and a visibility change of one
 * tactic are handled one after the other, so "shared and without a title or a student" never
 * happens, whichever comes first.
 */
class TacticVisibilityLockTest : TacticWrappedBeansTest() {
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
        author = insertMember("visibility-lock-author")
    }

    @Test
    fun `a visibility change during a save that clears the title waits and sees the temporary name`() {
        val publicId = savedTactic()

        references.alongsideNextLookup { change(publicId, Visibility.PUBLIC) }
        save(publicId, 1, TacticSamples.content(title = ""))

        // The save stored "{boss name} 택틱" (spec 8), so the change that waited for it may share.
        val other = assertNotNull(references.other)
        assertTrue(other.waited, "the visibility change did not wait for the save")
        other.result().getOrThrow()
        val row = row(publicId)
        assertEquals(Visibility.PUBLIC.code, row.visibility)
        assertEquals("보스 alpha 택틱", row.title)
        assertEquals(2L, row.revision)
    }

    @Test
    fun `a visibility change during a save that removes every student waits and is refused`() {
        val publicId = savedTactic()

        references.alongsideNextLookup { change(publicId, Visibility.LINK) }
        save(publicId, 1, TacticSamples.content(document = TacticSamples.document(emptyList())))

        // The change reads the party summary after its lock: the save's, not the one before.
        assertRefusedAfterWaiting("/tactic/document/parties")
        assertPrivate(publicId, title = "제목")
    }

    @Test
    fun `a save that clears the title during a visibility change waits and stores the temporary name`() {
        for (visibility in listOf(Visibility.LINK, Visibility.PUBLIC)) {
            val publicId = savedTactic()

            val save =
                TransactionTemplate(transactionManager).execute {
                    // The change joins this transaction and keeps its lock until the end of it.
                    change(publicId, visibility)
                    Beside.start(dataSource, backendPid(dsl)) {
                        save(publicId, 1, TacticSamples.content(title = ""))
                    }
                }

            assertTrue(save.waited, "the save did not wait for the visibility change")
            save.result().getOrThrow()
            // The invariant: a shared tactic is never left without a title (spec 8 fills it).
            val row = row(publicId)
            assertEquals(visibility.code, row.visibility)
            assertEquals("보스 alpha 택틱", row.title, "a $visibility tactic was left without a title")
            assertEquals(2L, row.revision)
        }
    }

    /**
     * The save's first read locks the row `for no key update`. Shown twice: by the statement
     * PostgreSQL says it received, and by what another session can and cannot do meanwhile.
     */
    @Test
    fun `the save's read locks the row for no key update and lets a like through`() {
        val publicId = savedTactic()
        val id = row(publicId).id!!

        TransactionTemplate(transactionManager).executeWithoutResult {
            val holder = backendPid(dsl)
            assertNotNull(tactics.findLockedByPublicId(publicId))
            dataSource.connection.use { other ->
                val sent = lastStatement(other, holder)
                // Printed so that the run's output shows the locking read.
                println("Locking read of the save: $sent")
                assertTrue(sent.startsWith("select"), sent)
                assertTrue(" for no key update" in sent, sent)
                assertCompatible(other, id)
            }
        }
    }

    @Test
    fun `the visibility change holds the row the same way`() {
        val publicId = savedTactic()
        val id = row(publicId).id!!

        TransactionTemplate(transactionManager).executeWithoutResult {
            change(publicId, Visibility.LINK)
            dataSource.connection.use { other -> assertCompatible(other, id) }
        }
    }

    // ---- helpers ----

    /**
     * While the row is held: a stronger lock than a foreign key check's fails at once, and the
     * foreign key check of a like's insert goes through (`for update` would make it wait).
     */
    private fun assertCompatible(
        other: Connection,
        tacticId: Long,
    ) {
        other.createStatement().use { s ->
            // A wait becomes an error instead of hanging the test.
            s.execute("set lock_timeout = '5s'")
            try {
                val refused =
                    assertFailsWith<SQLException> {
                        s.execute("select 1 from tactics where id = $tacticId for share nowait")
                    }
                assertEquals("55P03", refused.sqlState)
                s.execute(
                    "insert into tactic_likes (user_id, tactic_id, created_at) values ($author, $tacticId, now())",
                )
                s.execute("delete from tactic_likes where tactic_id = $tacticId")
            } finally {
                s.execute("reset lock_timeout")
            }
        }
    }

    /** The statement backend [pid] ran last, as the server has it. */
    private fun lastStatement(
        connection: Connection,
        pid: Int,
    ): String =
        connection.prepareStatement("select query from pg_stat_activity where pid = ?").use { s ->
            s.setInt(1, pid)
            s.executeQuery().use { rs ->
                rs.next()
                rs.getString(1)
            }
        }

    private fun assertRefusedAfterWaiting(path: String) {
        val other = assertNotNull(references.other)
        assertTrue(other.waited, "the visibility change did not wait for the save")
        val error = assertIs<TacticException>(other.result().exceptionOrNull(), "the visibility change went through")
        assertEquals(TacticProblemCode.TACTIC_REJECTED, error.code)
        assertEquals(listOf(unmet(path)), error.errors)
    }

    private fun assertPrivate(
        publicId: String,
        title: String,
    ) {
        val row = row(publicId)
        assertEquals(Visibility.PRIVATE.code, row.visibility)
        assertEquals(title, row.title)
        assertEquals(2L, row.revision)
        if (title.isNotBlank()) assertEquals(0, dsl.fetchCount(TACTIC_PARTIES, TACTIC_PARTIES.TACTIC_ID.eq(row.id)))
    }

    private fun unmet(path: String) = TacticError(TacticReason.PUBLISH_CONDITION_UNMET, path)

    /** A private tactic saved once with a title and a party, at revision 1. */
    private fun savedTactic(): String {
        val publicId = tactics.saveAndFlush(newTactic(author)).publicId
        save(publicId, 0, TacticSamples.content())
        return publicId
    }

    private fun save(
        publicId: String,
        revision: Long,
        content: TacticContent,
    ): SaveTacticResponse = service.save(publicId, viewer(), SaveTacticRequest(revision, content))

    private fun change(
        publicId: String,
        visibility: Visibility,
    ) {
        service.changeVisibility(publicId, viewer(), visibility)
    }

    private fun viewer() = Viewer(author, isAdmin = false)

    private fun row(publicId: String) = dsl.selectFrom(TACTICS).where(TACTICS.PUBLIC_ID.eq(publicId)).fetchSingle()
}
