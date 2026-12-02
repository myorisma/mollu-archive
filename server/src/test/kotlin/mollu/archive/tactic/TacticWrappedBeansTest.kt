package mollu.archive.tactic

import mollu.archive.jooq.tables.references.TACTICS
import org.jooq.DSLContext
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.BeforeEach
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.TestConfiguration
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Import
import org.springframework.context.annotation.Primary
import java.util.Collections
import javax.sql.DataSource

/**
 * Base of tests 9 and 10 (plan step 6, section 9) and of step 11's test 2, which watch the save
 * from inside: one context of their own for them, with the summary writer and the references
 * wrapped.
 */
@Import(TacticWrappedBeansConfiguration::class)
abstract class TacticWrappedBeansTest : TacticDbTest() {
    @Autowired
    lateinit var summaryWriter: RecordingPartySummaryWriter

    @Autowired
    lateinit var references: InterruptingTacticReferences

    @BeforeEach
    @AfterEach
    fun resetWrappers() {
        summaryWriter.revisionsSeen.clear()
        references.reset()
    }
}

@TestConfiguration(proxyBeanMethods = false)
class TacticWrappedBeansConfiguration {
    @Bean
    @Primary
    fun recordingPartySummaryWriter(dsl: DSLContext): RecordingPartySummaryWriter = RecordingPartySummaryWriter(dsl)

    @Bean
    @Primary
    fun interruptingTacticReferences(
        references: JooqTacticReferences,
        dataSource: DataSource,
        dsl: DSLContext,
    ): InterruptingTacticReferences = InterruptingTacticReferences(references, dataSource, dsl)
}

/**
 * The summary writer, which first notes the tactic's revision as the save's own transaction sees
 * it in SQL (test 9). jOOQ does not go through Hibernate, so nothing is flushed by this query: the
 * revision is already raised only when the service flushed before.
 */
class RecordingPartySummaryWriter(
    private val sql: DSLContext,
) : PartySummaryWriter(sql) {
    val revisionsSeen: MutableList<Long?> = Collections.synchronizedList(mutableListOf())

    override fun replace(
        tacticId: Long,
        summaries: List<PartySummary>,
    ) {
        revisionsSeen +=
            sql
                .select(TACTICS.REVISION)
                .from(TACTICS)
                .where(TACTICS.ID.eq(tacticId))
                .fetchOne(TACTICS.REVISION)
        super.replace(tacticId, summaries)
    }
}

/**
 * The validator's references, which can start another write at the first lookup after
 * [alongsideNextLookup] or [onNextLookup] (step 6's test 10, step 11's test 2). The save looks
 * them up after it read the tactic and compared the revision, and before it flushes. Since step 11
 * that read holds the row locked, so a write of the same row waits until the save commits
 * ([Beside.waited]); the save never waits for it, as it runs on a thread of its own.
 */
class InterruptingTacticReferences(
    private val delegate: TacticReferences,
    private val dataSource: DataSource,
    private val dsl: DSLContext,
) : TacticReferences {
    @Volatile
    private var pending: (() -> Unit)? = null

    /** The write that was started, or null before. */
    @Volatile
    var other: Beside<Unit>? = null
        private set

    /** Starts [write] beside the save at its next lookup. */
    fun alongsideNextLookup(write: () -> Unit) {
        pending = write
    }

    /** One SQL statement on a connection of its own (autocommit). */
    fun onNextLookup(sql: String) =
        alongsideNextLookup {
            dataSource.connection.use { connection ->
                connection.autoCommit = true
                connection.createStatement().use { it.execute(sql) }
                Unit
            }
        }

    fun reset() {
        pending = null
        other = null
    }

    private fun interrupt() {
        // Cleared first: the write may look the references up itself.
        val write = pending ?: return
        pending = null
        other = Beside.start(dataSource, backendPid(dsl), write)
    }

    override fun students(ids: Set<Int>): Map<Int, StudentReference> {
        interrupt()
        return delegate.students(ids)
    }

    override fun gimmicks(ids: Set<Long>): Map<Long, GimmickReference> {
        interrupt()
        return delegate.gimmicks(ids)
    }

    override fun exTags(ids: Set<Long>): Map<Long, ExTagReference> {
        interrupt()
        return delegate.exTags(ids)
    }

    override fun boss(key: String): BossReference? {
        interrupt()
        return delegate.boss(key)
    }

    override fun season(id: Long): SeasonReference? {
        interrupt()
        return delegate.season(id)
    }
}
