package mollu.archive

import org.junit.jupiter.api.Test
import java.sql.Connection
import java.time.LocalDateTime
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

/** Which leftover schemas a starting run may drop. One whose run is still going is kept. */
class TestDatabaseTest {
    private val now = LocalDateTime.of(2026, 11, 25, 12, 0, 0)

    @Test
    fun `a young schema is kept`() {
        assertFalse(TestDatabase.isStale("mollu_t_20261125_115900_1234", now))
        assertFalse(TestDatabase.isStale("mollu_t_20261125_060000_1234", now))
    }

    @Test
    fun `an old schema is stale`() {
        assertTrue(TestDatabase.isStale("mollu_t_20261125_055959_1234", now))
        assertTrue(TestDatabase.isStale("mollu_t_20261124_235959_1", now))
    }

    @Test
    fun `a name without a time is stale`() {
        assertTrue(TestDatabase.isStale("mollu_t_probe_other_run", now))
        assertTrue(TestDatabase.isStale("mollu_t_", now))
    }

    @Test
    fun `an old schema whose run still holds its lock is kept, and dropped once the lock is free`() {
        // Old enough by age alone; the last part keeps it apart from any real run's name.
        val name = "mollu_t_20000101_000000_${System.nanoTime()}"
        TestDatabase.connect().use { cleanup ->
            cleanup.createStatement().use { it.execute("create schema \"$name\"") }
            try {
                TestDatabase.connect().use { owner ->
                    TestDatabase.lock(owner, name)
                    assertFalse(name in TestDatabase.dropDeadSchemas(cleanup, LocalDateTime.now()))
                    assertEquals(listOf(name), schemaNamed(cleanup, name))
                }
                // The owner's connection is closed, as when its JVM is killed.
                assertTrue(name in TestDatabase.dropDeadSchemas(cleanup, LocalDateTime.now()))
                assertEquals(emptyList(), schemaNamed(cleanup, name))
            } finally {
                cleanup.createStatement().use { it.execute("drop schema if exists \"$name\" cascade") }
            }
        }
    }

    private fun schemaNamed(
        connection: Connection,
        name: String,
    ): List<String> =
        connection.prepareStatement("select nspname from pg_namespace where nspname = ?").use {
            it.setString(1, name)
            it.executeQuery().use { rs -> generateSequence { if (rs.next()) rs.getString(1) else null }.toList() }
        }
}
