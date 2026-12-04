package mollu.archive.tactic

import mollu.archive.TestDatabase
import org.flywaydb.core.Flyway
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import java.sql.Connection
import javax.sql.DataSource
import kotlin.test.assertEquals
import kotlin.test.assertFalse

/**
 * V28 (spec 14 item 74) in a schema of its own, migrated to V27, filled by hand and migrated on to
 * V28, as V17MigrationTest does. Every bookmark becomes a like with its own time, a like that was
 * there keeps its time, nothing is counted twice, and `tactic_bookmarks` is gone.
 */
@SpringBootTest
class V28MigrationTest {
    @Autowired
    lateinit var dataSource: DataSource

    private val made = mutableListOf<String>()

    @AfterEach
    fun dropSchemas() {
        dataSource.connection.use { c ->
            made.forEach { c.createStatement().execute("drop schema if exists $it cascade") }
        }
    }

    @Test
    fun `V28 copies every bookmark into the likes once and drops the bookmarks`() {
        val schema = "${TestDatabase.schema}_v28"
        made += schema
        migrate(schema, "27")

        sql(schema) { c ->
            c.createStatement().execute(
                """
                insert into bosses (key, origin, name, supports_total_assault, supports_grand_assault,
                                    armor_type, created_at, updated_at)
                  values ('v28boss', 'manual', '보스', true, false, 'heavy', now(), now());
                insert into users (display_name, role, created_at, terms_version, terms_agreed_at)
                  values ('하나', 'member', now(), 1, now()), ('둘', 'member', now(), 1, now());
                """.trimIndent(),
            )
            listOf("v28-a", "v28-b", "v28-c").forEach { insertTactic(c, it) }
            // 하나: a bookmark only (a), a like only (b), and both on c with different times.
            // 둘: a bookmark only on c, which 하나 liked: one more like on c, not a merged one.
            c.createStatement().execute(
                """
                insert into tactic_bookmarks (user_id, tactic_id, created_at) values
                  (${user("하나")}, ${tactic("v28-a")}, timestamptz '2026-11-10 01:00:00+00'),
                  (${user("하나")}, ${tactic("v28-c")}, timestamptz '2026-11-12 01:00:00+00'),
                  (${user("둘")}, ${tactic("v28-c")}, timestamptz '2026-11-13 01:00:00+00');
                insert into tactic_likes (user_id, tactic_id, created_at) values
                  (${user("하나")}, ${tactic("v28-b")}, timestamptz '2026-11-11 01:00:00+00'),
                  (${user("하나")}, ${tactic("v28-c")}, timestamptz '2026-11-09 01:00:00+00');
                """.trimIndent(),
            )
        }

        migrate(schema, "28")

        sql(schema) { c ->
            val likes =
                c
                    .createStatement()
                    .executeQuery(
                        """
                        select u.display_name, t.public_id, l.created_at at time zone 'UTC'
                          from tactic_likes l
                          join users u on u.id = l.user_id
                          join tactics t on t.id = l.tactic_id
                         order by 1, 2
                        """.trimIndent(),
                    ).use { rs ->
                        generateSequence {
                            if (rs.next()) Triple(rs.getString(1), rs.getString(2), rs.getString(3)) else null
                        }.toList()
                    }
            assertEquals(
                listOf(
                    Triple("둘", "v28-c", "2026-11-13 01:00:00"),
                    Triple("하나", "v28-a", "2026-11-10 01:00:00"),
                    Triple("하나", "v28-b", "2026-11-11 01:00:00"),
                    // Liked before: the like's own time stays.
                    Triple("하나", "v28-c", "2026-11-09 01:00:00"),
                ),
                likes,
            )
            val tables =
                c.metaData.getTables(null, schema, "tactic_bookmarks", null).use { rs ->
                    generateSequence { if (rs.next()) rs.getString("TABLE_NAME") else null }.toList()
                }
            assertFalse("tactic_bookmarks" in tables, "$tables")
        }
    }

    // ---- helpers ----

    private fun user(name: String) = "(select id from users where display_name = '$name')"

    private fun tactic(publicId: String) = "(select id from tactics where public_id = '$publicId')"

    private fun insertTactic(
        c: Connection,
        publicId: String,
    ) {
        c
            .prepareStatement(
                """
                insert into tactics (public_id, author_id, title, description, boss_key, content, terrain,
                                     armor_type, difficulty, visibility, is_fork, document,
                                     document_schema_version, revision, created_at, updated_at)
                  values (?, (select min(id) from users), '', '', 'v28boss', 'total_assault', 'outdoor', 'heavy',
                          'normal', 'private', false, '{"schemaVersion":2,"parties":[]}'::jsonb, 2, 0,
                          now(), now())
                """.trimIndent(),
            ).use { s ->
                s.setString(1, publicId)
                s.executeUpdate()
            }
    }

    private fun migrate(
        schema: String,
        target: String,
    ) {
        Flyway
            .configure()
            .dataSource(dataSource)
            .schemas(schema)
            .defaultSchema(schema)
            .target(target)
            .load()
            .migrate()
    }

    /** Runs [block] on a connection whose search path is [schema], then gives it back as it was. */
    private fun <T> sql(
        schema: String,
        block: (Connection) -> T,
    ): T =
        dataSource.connection.use { c ->
            val before = c.schema
            c.schema = schema
            try {
                block(c)
            } finally {
                c.schema = before
            }
        }
}
