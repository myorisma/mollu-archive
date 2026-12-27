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
 * V87: the eleven 2022-06 to 2023-05 banners lose event 701; its 2024-06 banners keep it, and a row
 * an admin set to another event is left alone. Made-up student names.
 */
@SpringBootTest
class V87MigrationTest {
    @Autowired
    lateinit var dataSource: DataSource

    private val schema = "${TestDatabase.schema}_v87_event_701"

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

    private fun events(): List<String> =
        dataSource.connection.use { c ->
            val result =
                c.createStatement().executeQuery(
                    "select id, coalesce(event_id::text, '-') from $schema.recruitment_banners order by id",
                )
            buildList { while (result.next()) add("${result.getLong(1)} ${result.getString(2)}") }
        }

    @Test
    fun `the eleven old banners lose event 701 and the rest keep their event`() {
        migrate("86")
        val notice = "https://forum.nexon.com/bluearchive/board_view?board=1018&thread="
        // (thread, pickup student, event) by banner ID.
        val banners =
            listOf(
                Triple("1784785", 20008, 701),
                Triple("1969154", 10042, 701),
                Triple("1969154", 10019, 701),
                Triple("1969154", 10005, 701),
                Triple("1969154", 10004, 701),
                Triple("2022675", 10048, 701),
                Triple("2022675", 10000, 701),
                Triple("2022675", 10024, 701),
                Triple("2022675", 10015, 701),
                Triple("2124763", 20020, 701),
                // An admin set this one to another event: left alone.
                Triple("2124763", 10001, 999),
                // 701's own banners.
                Triple("2580562", 20032, 701),
                Triple("2580562", 20020, 701),
            )
        val students =
            banners.map { it.second }.distinct().joinToString { id ->
                "($id, 'schaledb', '학생$id', 'striker', 'explosion', 'light', true, true, now(), now())"
            }
        val rows =
            banners.withIndex().joinToString { (i, b) ->
                "(${i + 1}, 1, 'pickup', false, ${b.third}, ${b.second}, 'regular', '$notice${b.first}', now(), now())"
            }
        run(
            "insert into $schema.students (id, origin, name, role, attack_type, defense_type, released_jp, " +
                "released_global, created_at, updated_at) values $students",
            "insert into $schema.recruitment_periods (id, starts_at, ends_at) overriding system value values " +
                "(1, '2024-06-11 02:00+00', '2024-06-18 02:00+00')",
            "insert into $schema.recruitment_banners (id, period_id, type, rerun, event_id, pickup_student_id, " +
                "stack_scope, source_url, created_at, updated_at) overriding system value values $rows",
        )
        migrate("87")

        assertEquals((1..10).map { "$it -" } + listOf("11 999", "12 701", "13 701"), events())
    }
}
