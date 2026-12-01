package mollu.archive.tactic

import org.jooq.DSLContext
import java.util.concurrent.FutureTask
import java.util.concurrent.TimeUnit
import javax.sql.DataSource
import kotlin.concurrent.thread
import kotlin.test.fail

/**
 * A write that runs on a thread of its own beside a transaction of the test's thread, to see
 * whether it waits for that transaction's locks (plan step 11, test 2).
 */
class Beside<T> private constructor(
    private val task: FutureTask<Result<T>>,
    /** It was waiting for a lock of the holder when [start] returned. */
    val waited: Boolean,
) {
    /** Its outcome. Call it after the holder's transaction ended, or a waiting write never ends. */
    fun result(): Result<T> = task.get(TIMEOUT_SECONDS, TimeUnit.SECONDS)

    companion object {
        private const val TIMEOUT_SECONDS = 30L

        /**
         * Starts [write] and returns once it has ended or PostgreSQL says that some session waits
         * for the backend [holder] ([backendPid] of the holding transaction).
         */
        fun <T> start(
            dataSource: DataSource,
            holder: Int,
            write: () -> T,
        ): Beside<T> {
            val task = FutureTask { runCatching(write) }
            thread(isDaemon = true) { task.run() }
            val deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(TIMEOUT_SECONDS)
            // A connection of its own: not the holder's.
            dataSource.connection.use { connection ->
                connection
                    .prepareStatement(
                        "select count(*) from pg_stat_activity where ? = any(pg_blocking_pids(pid))",
                    ).use { blocked ->
                        blocked.setInt(1, holder)
                        while (System.nanoTime() < deadline) {
                            if (task.isDone) return Beside(task, waited = false)
                            val count =
                                blocked.executeQuery().use { rs ->
                                    rs.next()
                                    rs.getInt(1)
                                }
                            if (count > 0) return Beside(task, waited = true)
                            Thread.sleep(20)
                        }
                    }
            }
            fail("The other write neither ended nor waited for a lock")
        }
    }
}

/** The PostgreSQL backend of the connection [dsl] uses now: the transaction's, inside one. */
fun backendPid(dsl: DSLContext): Int = dsl.fetchValue("select pg_backend_pid()") as Int
