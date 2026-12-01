package mollu.archive.schedule

import mollu.archive.jooq.tables.references.FORECAST_BASELINES
import mollu.archive.jooq.tables.references.SCHEDULE_ENTRIES
import org.jooq.DSLContext
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/**
 * The two future schedule tables that are only made so far (plan 3.3): the confirmed schedule and
 * the Japan base dates. Their input check and admin API come later; this checks the constraints
 * only.
 */
@SpringBootTest
class ScheduleTablesTest {
    @Autowired
    lateinit var dsl: DSLContext

    @BeforeEach
    fun clean() {
        dsl.execute("truncate table schedule_entries, forecast_baselines")
    }

    @Test
    fun `the confirmed schedule takes good rows and rejects broken ones`() {
        insertEntry()
        insertEntry(region = "jp", ends = null) // a main story chapter has no end
        assertEquals(2, dsl.fetchCount(SCHEDULE_ENTRIES))

        val broken =
            mapOf(
                "schedule_entries_region_check" to { insertEntry(region = "global") },
                "schedule_entries_source_url_check" to { insertEntry(url = "http://example.invalid/notice/1") },
                "schedule_entries_period_check" to { insertEntry(ends = "2027-01-01T00:00:00Z") },
                "character varying(500)" to { insertEntry(url = "https://example.invalid/" + "a".repeat(500)) },
            )
        for ((expected, insert) in broken) {
            assertRejected(expected, insert)
        }
        // kind has no check constraint (plan 3.2): a kind the app does not know yet is stored.
        insertEntry(kind = "future_kind")
        assertEquals(3, dsl.fetchCount(SCHEDULE_ENTRIES))
    }

    @Test
    fun `the Japan base dates hold one row per kind`() {
        insertBaseline("time_attack", "2026-12-01")
        insertBaseline("pickup", null)

        assertRejected("forecast_baselines_pkey") { insertBaseline("time_attack", "2026-12-02") }
        assertEquals(2, dsl.fetchCount(FORECAST_BASELINES))
    }

    /** The database refuses [insert], naming [expected] (a constraint or the column type). */
    private fun assertRejected(
        expected: String,
        insert: () -> Unit,
    ) {
        val error = assertThrows<RuntimeException>(expected) { insert() }
        val messages = generateSequence<Throwable>(error) { it.cause }.joinToString(" | ") { it.message.orEmpty() }
        assertTrue(expected in messages, messages)
    }

    private fun insertEntry(
        region: String = "kr",
        url: String = "https://example.invalid/notice/1",
        kind: String = "time_attack",
        ends: String? = "2027-01-15T02:00:00Z",
    ) {
        dsl.execute(
            "insert into schedule_entries (source_url, notice_date, region, kind, starts_at, ends_at, " +
                "after_maintenance, details, created_at) " +
                "values (?, date '2027-01-01', ?, ?, timestamptz '2027-01-08T02:00:00Z', " +
                "cast(? as timestamptz), true, cast('{}' as jsonb), now())",
            url,
            region,
            kind,
            ends,
        )
    }

    private fun insertBaseline(
        kind: String,
        from: String?,
    ) {
        dsl.execute(
            "insert into forecast_baselines (kind, jp_backfill_from, updated_at) values (?, cast(? as date), now())",
            kind,
            from,
        )
    }
}
