package mollu.archive.ranking

import mollu.archive.TestDatabase
import org.flywaydb.core.Flyway
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import javax.sql.DataSource
import kotlin.test.assertEquals

/**
 * V96 (plan 7 "The score bars") in a schema of its own, migrated to V95, filled by hand and migrated
 * on: a raid stored before it keeps its row and curve and has no score bars.
 */
@SpringBootTest
class V96MigrationTest {
    @Autowired
    lateinit var dataSource: DataSource

    private val schema = "${TestDatabase.schema}_v96"

    @AfterEach
    fun dropSchema() {
        dataSource.connection.use { it.createStatement().execute("drop schema if exists $schema cascade") }
    }

    @Test
    fun `V96 leaves a stored raid with its curve and no score bars`() {
        migrate("95")
        dataSource.connection.use { c ->
            c.createStatement().execute(
                """
                insert into $schema.bosses (key, external_id, origin, name, supports_total_assault,
                                            supports_grand_assault, armor_type, created_at, updated_at)
                  values ('v96boss', null, 'manual', '가짜보스', true, false, 'heavy', now(), now());
                insert into $schema.seasons (region, content, external_id, season_display, boss_key, terrain,
                                             starts_at, ends_at, origin, created_at, updated_at)
                  values ('jp', 'total_assault', null, '1', 'v96boss', 'indoor', now(), now() + interval '7 days', 'manual',
                          now(), now());
                insert into $schema.ranking_raids (season_id, source, manifest_entry, db_sha256, runs_sha256, runs,
                                                   team_runs, teams_complete_to_rank, has_opening_order,
                                                   platinum_rank, cut, curve, first_imported_at, imported_at)
                  select id, 'plana', '{}', repeat('a', 64), repeat('b', 64), 2, 0, 0, false, 20000, null,
                         '[[1, 500], [2, 400]]', now(), now() from $schema.seasons;
                """.trimIndent(),
            )
        }

        migrate("96")

        val row =
            dataSource.connection.use { c ->
                c
                    .createStatement()
                    .executeQuery("select curve::text, score_bars is null from $schema.ranking_raids")
                    .use { rs -> rs.next().let { rs.getString(1) to rs.getBoolean(2) } }
            }
        assertEquals("[[1, 500], [2, 400]]" to true, row)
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
}
