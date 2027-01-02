package mollu.archive.ranking

import mollu.archive.TestDatabase
import org.flywaydb.core.Flyway
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import java.sql.SQLException
import javax.sql.DataSource
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith

/**
 * V99 (plan 11) in a schema of its own, migrated to V98, filled by hand and migrated on: a stored
 * usage row keeps its values with no rank group, and the key takes the rank group in.
 */
@SpringBootTest
class V99MigrationTest {
    @Autowired
    lateinit var dataSource: DataSource

    private val schema = "${TestDatabase.schema}_v99"

    @AfterEach
    fun dropSchema() {
        dataSource.connection.use { it.createStatement().execute("drop schema if exists $schema cascade") }
    }

    @Test
    fun `V99 keeps the stored usage as the rows by difficulty, and a rank group is a row of its own`() {
        migrate("98")
        execute(
            """
            insert into $schema.bosses (key, external_id, origin, name, supports_total_assault,
                                        supports_grand_assault, armor_type, created_at, updated_at)
              values ('v99boss', null, 'manual', '가짜보스', true, false, 'heavy', now(), now());
            insert into $schema.seasons (region, content, external_id, season_display, boss_key, terrain,
                                         starts_at, ends_at, origin, created_at, updated_at)
              values ('jp', 'total_assault', null, '1', 'v99boss', 'indoor', now(), now() + interval '7 days', 'manual',
                      now(), now());
            insert into $schema.ranking_raids (season_id, source, manifest_entry, db_sha256, runs_sha256, runs,
                                               team_runs, teams_complete_to_rank, has_opening_order,
                                               platinum_rank, cut, curve, first_imported_at, imported_at)
              select id, 'plana', '{}', repeat('a', 64), repeat('b', 64), 2, 2, 2, false, 20000, null,
                     '[[1, 500], [2, 400]]', now(), now() from $schema.seasons;
            insert into $schema.ranking_student_usage (season_id, armor_type, difficulty, student_id, clears,
                                                       own_clears, assist_clears, own_builds, assist_builds)
              select id, null, null, 7, 2, 2, 0, '{}', '{}' from $schema.seasons;
            """.trimIndent(),
        )

        migrate("99")

        val usage =
            "$schema.ranking_student_usage (season_id, armor_type, difficulty, student_id, clears, " +
                "own_clears, assist_clears, own_builds, assist_builds, rank_to)"
        // The same student in a rank group is another row; twice in one group is not.
        execute("insert into $usage select id, null, null, 7, 1, 1, 0, '{}', '{}', 1000 from $schema.seasons")
        assertFailsWith<SQLException> {
            execute("insert into $usage select id, null, null, 7, 1, 1, 0, '{}', '{}', 1000 from $schema.seasons")
        }
        val rows =
            dataSource.connection.use { c ->
                c
                    .createStatement()
                    .executeQuery(
                        "select clears, rank_to from $schema.ranking_student_usage order by rank_to nulls first",
                    ).use { rs -> buildList { while (rs.next()) add(rs.getInt(1) to rs.getObject(2)) } }
            }
        assertEquals(listOf(2 to null, 1 to 1000), rows)
    }

    private fun execute(sql: String) = dataSource.connection.use { it.createStatement().execute(sql) }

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
}
