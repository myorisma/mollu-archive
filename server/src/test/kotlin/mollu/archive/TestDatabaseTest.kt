package mollu.archive

import org.junit.jupiter.api.Test
import java.time.LocalDateTime
import kotlin.test.assertFalse
import kotlin.test.assertTrue

/** Which leftover schemas a starting run may drop. A young one may still be in use. */
class TestDatabaseTest {
    private val now = LocalDateTime.of(2026, 11, 25, 12, 0, 0)

    @Test
    fun `a schema of a run that may still be going is kept`() {
        assertFalse(TestDatabase.isStale("mollu_t_20261125_115900_1234", now))
        assertFalse(TestDatabase.isStale("mollu_t_20261125_113000_1234", now))
    }

    @Test
    fun `an old schema is dropped`() {
        assertTrue(TestDatabase.isStale("mollu_t_20261125_112959_1234", now))
        assertTrue(TestDatabase.isStale("mollu_t_20261124_235959_1", now))
    }

    @Test
    fun `a name without a time is dropped`() {
        assertTrue(TestDatabase.isStale("mollu_t_probe_other_run", now))
        assertTrue(TestDatabase.isStale("mollu_t_", now))
    }
}
