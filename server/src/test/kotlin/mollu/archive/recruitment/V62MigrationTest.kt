package mollu.archive.recruitment

import mollu.archive.TestDatabase
import org.flywaydb.core.Flyway
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import javax.sql.DataSource
import kotlin.test.assertEquals

/**
 * V62 (old-rule plan 3.4): the records of the periods before 2026-11-10 11:00 KST lose the new
 * rule's tags. A member's period with exactly one copy tagged 천장 turns that copy into the
 * period's exchange; any other 천장 is cleared and the period is marked for the member to check.
 * Records from the change on are left alone. Made-up students and banners only.
 */
@SpringBootTest
class V62MigrationTest {
    @Autowired
    lateinit var dataSource: DataSource

    private val schema = "${TestDatabase.schema}_v62_exchanges"

    @AfterEach
    fun dropSchema() {
        dataSource.connection.use { it.createStatement().execute("drop schema if exists $schema cascade") }
    }

    private fun migrate(target: String) {
        Flyway
            .configure()
            .dataSource(dataSource)
            .schemas(schema)
            .defaultSchema(schema)
            .target(target)
            .load()
            .migrate()
    }

    private fun run(vararg sql: String) {
        dataSource.connection.use { c -> c.createStatement().use { s -> sql.forEach { s.executeUpdate(it) } } }
    }

    private fun rows(sql: String): List<String> =
        dataSource.connection.use { c ->
            val result = c.createStatement().executeQuery(sql)
            buildList {
                while (result.next()) {
                    add((1..result.metaData.columnCount).joinToString(" ") { result.getString(it) ?: "-" })
                }
            }
        }

    private fun record(
        id: Int,
        user: Int,
        banner: Int,
        star3: Int,
        mode: String = "manual",
        ownChoice: Boolean = false,
        failures: Int? = null,
    ) = "insert into $schema.recruitment_records (id, user_id, banner_id, gem_pulls, ticket_pulls, free_pulls, " +
        "star3_count, students_unnamed, start_stack, start_stack_typed, end_stack, pity_mode, manual_half_failures, " +
        "own_choice, rule_version, created_at, updated_at) overriding system value values ($id, $user, $banner, 200, " +
        "0, 0, $star3, false, null, false, null, '$mode', ${failures ?: "null"}, $ownChoice, 1, now(), now())"

    private fun row(
        record: Int,
        position: Int,
        student: Int,
        pickup: Boolean,
        tag: String?,
        source: String = "manual",
    ) = "insert into $schema.recruitment_record_students values ($record, $position, $student, $pickup, " +
        "${tag?.let { "'$it'" } ?: "null"}, '$source')"

    @Test
    fun `a lone 천장 becomes the exchange, any other is cleared and marked, and new-rule records stay`() {
        migrate("58")
        val students =
            listOf(101, 102, 103, 104).joinToString { id ->
                "($id, 'schaledb', '학생$id', 'striker', 'explosion', 'light', true, true, now(), now())"
            }
        run(
            "insert into $schema.students (id, origin, name, role, attack_type, defense_type, released_jp, " +
                "released_global, created_at, updated_at) values $students",
            // 104 is the other 폼 of 102.
            "update $schema.students set linked_student_id = 102 where id = 104",
            "update $schema.students set linked_student_id = 104 where id = 102",
            *(1..4)
                .map {
                    "insert into $schema.users (id, display_name, role, created_at, terms_version, terms_agreed_at) " +
                        "overriding system value values ($it, 'm$it', 'member', now(), 1, now())"
                }.toTypedArray(),
            "insert into $schema.recruitment_periods (id, starts_at, ends_at) overriding system value values " +
                "(1, '2026-10-27 02:00+00', '2026-11-10 02:00+00'), (2, '2026-11-10 02:00+00', '2026-11-24 02:00+00')",
            "insert into $schema.recruitment_banners (id, period_id, type, rerun, pickup_student_id, stack_scope, " +
                "source_url, created_at, updated_at) overriding system value values " +
                "(1, 1, 'pickup', false, 101, 'regular', 'https://example.com/1', now(), now()), " +
                "(2, 1, 'fes', false, 102, 'special', 'https://example.com/2', now(), now()), " +
                "(3, 2, 'pickup', false, 103, 'regular', 'https://example.com/3', now(), now())",
            // Member 1: one 천장 in the period (on banner 1), a 반천장 on banner 2, an own count and a pin.
            record(1, 1, 1, 2, failures = 1, ownChoice = true),
            row(1, 0, 103, false, null, "auto"),
            row(1, 1, 101, true, "ceiling"),
            record(2, 1, 2, 1),
            row(2, 0, 102, true, "half"),
            // Member 2: two 천장 in one period: cleared, and the period is marked.
            record(3, 2, 1, 1),
            row(3, 0, 101, true, "ceiling"),
            record(4, 2, 2, 1),
            row(4, 0, 102, true, "ceiling"),
            // Member 3: a lone 천장 stored as the other 폼 of banner 2's pickup.
            record(5, 3, 2, 1),
            row(5, 0, 104, true, "ceiling"),
            // Member 4: a new-rule record keeps its 천장 and its mode.
            record(6, 4, 3, 1),
            row(6, 0, 103, true, "ceiling"),
        )
        migrate("62")

        assertEquals(
            listOf("1 1 0 101", "3 1 0 104"),
            rows("select user_id, period_id, position, student_id from $schema.recruitment_exchanges order by user_id"),
        )
        assertEquals(listOf("2 1"), rows("select user_id, period_id from $schema.recruitment_exchange_checks"))
        assertEquals(
            listOf(
                "1 0 103 f - auto",
                "2 0 102 t natural auto",
                "3 0 101 t natural auto",
                "4 0 102 t natural auto",
                "6 0 103 t ceiling manual",
            ),
            rows(
                "select record_id, position, student_id, pickup, pity_tag, tag_source " +
                    "from $schema.recruitment_record_students order by record_id, position",
            ),
        )
        assertEquals(
            listOf(
                "1 1 auto - f 2",
                "2 1 auto - f 2",
                "3 1 auto - f 2",
                "4 1 auto - f 2",
                "5 0 auto - f 2",
                "6 1 manual - f 1",
            ),
            rows(
                "select id, star3_count, pity_mode, manual_half_failures, own_choice, rule_version " +
                    "from $schema.recruitment_records order by id",
            ),
        )
    }

    @Test
    fun `a one-sided link, a lone 천장 no pickup, stacks, unnamed and straddling records`() {
        migrate("58")
        val students =
            listOf(101, 102, 103, 105).joinToString { id ->
                "($id, 'schaledb', '학생$id', 'striker', 'explosion', 'light', true, true, now(), now())"
            }
        run(
            "insert into $schema.students (id, origin, name, role, attack_type, defense_type, released_jp, " +
                "released_global, created_at, updated_at) values $students",
            // Only the pickup's side names the link: 102 → 105.
            "update $schema.students set linked_student_id = 105 where id = 102",
            *(1..5)
                .map {
                    "insert into $schema.users (id, display_name, role, created_at, terms_version, terms_agreed_at) " +
                        "overriding system value values ($it, 'm$it', 'member', now(), 1, now())"
                }.toTypedArray(),
            "insert into $schema.recruitment_periods (id, starts_at, ends_at) overriding system value values " +
                "(1, '2026-10-27 02:00+00', '2026-11-10 02:00+00'), (3, '2026-11-03 02:00+00', '2026-11-17 02:00+00')",
            "insert into $schema.recruitment_banners (id, period_id, type, rerun, pickup_student_id, stack_scope, " +
                "source_url, created_at, updated_at) overriding system value values " +
                "(1, 1, 'pickup', false, 101, 'regular', 'https://example.com/1', now(), now()), " +
                "(2, 1, 'fes', false, 102, 'special', 'https://example.com/2', now(), now()), " +
                "(4, 3, 'pickup', false, 103, 'regular', 'https://example.com/4', now(), now())",
            // Member 1: a lone 천장 on a row flagged pickup whose student is no pickup of the period now.
            record(1, 1, 1, 1),
            row(1, 0, 103, true, "ceiling"),
            // Member 2: stacks, a typed start, the rule's and an own 반천장 실패 count, a pin.
            record(2, 2, 1, 1, failures = 2, ownChoice = true),
            "update $schema.recruitment_records set start_stack = 40, start_stack_typed = true, end_stack = 7, " +
                "derived_half_failures = 1 where id = 2",
            row(2, 0, 101, true, "half"),
            // Member 3: students not named, no rows.
            record(3, 3, 1, 5),
            "update $schema.recruitment_records set students_unnamed = true, manual_half_failures = 1 where id = 3",
            // Member 4: a lone 천장 stored as 105, whose link only 102 names.
            record(4, 4, 2, 1),
            row(4, 0, 105, true, "ceiling"),
            // Member 5: a straddling period is not before the change.
            record(5, 5, 4, 1),
            row(5, 0, 103, true, "ceiling"),
        )
        migrate("62")

        assertEquals(
            listOf("4 1 0 105"),
            rows("select user_id, period_id, position, student_id from $schema.recruitment_exchanges order by user_id"),
        )
        assertEquals(listOf("1 1"), rows("select user_id, period_id from $schema.recruitment_exchange_checks"))
        assertEquals(
            listOf("1 0 103 natural auto", "2 0 101 natural auto", "5 0 103 ceiling manual"),
            rows(
                "select record_id, position, student_id, pity_tag, tag_source " +
                    "from $schema.recruitment_record_students order by record_id, position",
            ),
        )
        assertEquals(
            listOf(
                "1 1 auto - - - f - f 2",
                "2 1 auto - - - f - f 2",
                "3 5 auto - - - f - f 2",
                "4 0 auto - - - f - f 2",
                "5 1 manual - - - f - f 1",
            ),
            rows(
                "select id, star3_count, pity_mode, manual_half_failures, derived_half_failures, start_stack, " +
                    "start_stack_typed, end_stack, own_choice, rule_version " +
                    "from $schema.recruitment_records order by id",
            ),
        )
    }
}
