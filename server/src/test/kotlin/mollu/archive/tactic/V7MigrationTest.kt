package mollu.archive.tactic

import mollu.archive.TestDatabase
import mollu.archive.tactic.document.TacticDocument
import mollu.archive.tactic.document.TacticJson
import org.flywaydb.core.Flyway
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import java.sql.Connection
import javax.sql.DataSource
import kotlin.test.assertEquals

/**
 * V7 (plan step 9, section 3.2, test 7) in a schema of its own, migrated to V6, filled by hand and
 * migrated on to V7, as V6MigrationTest does. V7 removes the members' old `spec.stats` from the
 * stored documents and touches nothing else: not the order of parties and members, not the other
 * spec items, not the drafts, not the revision or the update time, not the rows without `stats`.
 */
@SpringBootTest
class V7MigrationTest {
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
    fun `V7 removes the old stats from every member and keeps everything else`() {
        val schema = "${TestDatabase.schema}_v7_stats"
        made += schema
        migrate(schema, "6")

        val withStats =
            """
            {"schemaVersion":1,"parties":[
              {"members":[
                {"slot":"striker1","studentId":10001,"assist":false,
                 "spec":{"star":5,"stats":{"hp":100,"attack":20,"crit":3},"bondRank":20}},
                {"slot":"striker2","studentId":10002,"assist":false},
                {"slot":"special1","studentId":20001,"assist":true,"spec":{"stats":{}}}
              ],"startSkills":[10001],"steps":[]},
              {"members":[],"startSkills":[],"steps":[]},
              {"name":"셋째","members":[
                {"slot":"striker1","studentId":10003,"assist":false,"spec":{"skills":{"ex":5}}},
                {"slot":"striker4","studentId":10004,"assist":false,"spec":{"stats":{"hp":1},"weaponStar":2}}
              ],"startSkills":[],"steps":[{"kind":"divider","id":"s1","label":"구분"}]}
            ]}
            """.trimIndent()
        val expected =
            """
            {"schemaVersion":1,"parties":[
              {"members":[
                {"slot":"striker1","studentId":10001,"assist":false,"spec":{"star":5,"bondRank":20}},
                {"slot":"striker2","studentId":10002,"assist":false},
                {"slot":"special1","studentId":20001,"assist":true,"spec":{}}
              ],"startSkills":[10001],"steps":[]},
              {"members":[],"startSkills":[],"steps":[]},
              {"name":"셋째","members":[
                {"slot":"striker1","studentId":10003,"assist":false,"spec":{"skills":{"ex":5}}},
                {"slot":"striker4","studentId":10004,"assist":false,"spec":{"weaponStar":2}}
              ],"startSkills":[],"steps":[{"kind":"divider","id":"s1","label":"구분"}]}
            ]}
            """.trimIndent()
        val withoutStats =
            """{"schemaVersion":1,"parties":[{"members":[{"slot":"striker1","studentId":10001,"assist":false,""" +
                """"spec":{"star":3}}],"startSkills":[],"steps":[]}]}"""
        val draft = """{"v":1,"tactic":{"document":{"parties":[{"members":[{"spec":{"stats":{"hp":1}}}]}]}}}"""

        val before =
            sql(schema) { c ->
                c.createStatement().execute(
                    """
                    insert into bosses (key, origin, name, supports_total_assault, supports_grand_assault,
                                        armor_type, created_at, updated_at)
                      values ('v7boss', 'manual', '보스', true, false, 'heavy', now(), now());
                    insert into users (display_name, role, created_at, terms_version, terms_agreed_at)
                      values ('작성자', 'member', now(), 1, now());
                    """.trimIndent(),
                )
                insert(c, "v7-with-stats", withStats, draft, revision = 4)
                insert(c, "v7-without-stats", withoutStats, null, revision = 2)
                insert(c, "v7-empty", """{"schemaVersion":1,"parties":[]}""", null, revision = 0)
                rows(c)
            }

        migrate(schema, "7")

        val after = sql(schema) { c -> rows(c) }
        val mapper = TacticJson.mapper
        assertEquals(mapper.readTree(expected), mapper.readTree(after.getValue("v7-with-stats").document))
        // The rest of the changed row and the other rows stay as they were.
        assertEquals(
            before.getValue("v7-with-stats").copy(document = ""),
            after.getValue("v7-with-stats").copy(document = ""),
        )
        assertEquals(before.getValue("v7-without-stats"), after.getValue("v7-without-stats"))
        assertEquals(before.getValue("v7-empty"), after.getValue("v7-empty"))
        // The draft is the screen's: its stats stays.
        assertEquals(mapper.readTree(draft), mapper.readTree(after.getValue("v7-with-stats").draft))
        // What V7 leaves reads with the strict mapper, which refuses an unknown item.
        after.values.forEach { mapper.readValue(it.document, TacticDocument::class.java) }
    }

    // ---- helpers ----

    private data class Row(
        val document: String,
        val draft: String?,
        val revision: Long,
        val updatedAt: String,
        val schemaVersion: Int,
    )

    private fun insert(
        c: Connection,
        publicId: String,
        document: String,
        draft: String?,
        revision: Long,
    ) {
        c
            .prepareStatement(
                """
                insert into tactics (public_id, author_id, title, description, boss_key, content, terrain,
                                     armor_type, difficulty, visibility, is_fork, document,
                                     document_schema_version, draft, draft_saved_at, revision, created_at, updated_at)
                  values (?, (select max(id) from users), '', '', 'v7boss', 'total_assault', 'outdoor', 'heavy',
                          'normal', 'private', false, ?::jsonb, 1, ?::jsonb,
                          case when ? then timestamptz '2026-11-01 00:00:00+00' end, ?,
                          timestamptz '2026-11-01 00:00:00+00', timestamptz '2026-11-02 03:04:05.678+00')
                """.trimIndent(),
            ).use { s ->
                s.setString(1, publicId)
                s.setString(2, document)
                s.setString(3, draft)
                s.setBoolean(4, draft != null)
                s.setLong(5, revision)
                s.executeUpdate()
            }
    }

    private fun rows(c: Connection): Map<String, Row> =
        c
            .createStatement()
            .executeQuery(
                "select public_id, document::text, draft::text, revision, updated_at::text, " +
                    "document_schema_version from tactics",
            ).use { rs ->
                generateSequence {
                    if (rs.next()) {
                        rs.getString(1) to
                            Row(rs.getString(2), rs.getString(3), rs.getLong(4), rs.getString(5), rs.getInt(6))
                    } else {
                        null
                    }
                }.toMap()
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
