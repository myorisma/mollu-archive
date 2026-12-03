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
import kotlin.test.assertFalse

/**
 * V17 (spec 6.3, 6.5) in a schema of its own, migrated to V16, filled by hand and migrated on to
 * V17, as V7MigrationTest does. V17 moves the starting HP to `{ bars, man }` in the stored
 * documents and the drafts, partial draft shapes included, sets the versions to 2, drops 원작자 and
 * turns the score and the clear time into text. Its data statements run a second time change
 * nothing, also for a document and a draft written as version 2.
 */
@SpringBootTest
class V17MigrationTest {
    @Autowired
    lateinit var dataSource: DataSource

    private val made = mutableListOf<String>()

    private val mapper = TacticJson.mapper

    @AfterEach
    fun dropSchemas() {
        dataSource.connection.use { c ->
            made.forEach { c.createStatement().execute("drop schema if exists $it cascade") }
        }
    }

    @Test
    fun `V17 moves the starting HP of documents and drafts, and a second run changes nothing`() {
        val schema = "${TestDatabase.schema}_v17_doc"
        made += schema
        migrate(schema, "16")

        // Every shape a party's startHp may take; the document column held only the first three
        // before (the strict mapper read it), but the rule is the same one for both columns.
        val parties =
            listOf(
                """{"members":[],"startSkills":[],"startHp":{"value":12.5,"unit":"bar"},"steps":[]}""" to
                    """{"members":[],"startSkills":[],"startHp":{"bars":12.5},"steps":[]}""",
                """{"name":"둘","members":[],"startSkills":[],"startHp":{"value":6000,"unit":"man"},""" +
                    """"steps":[]}""" to
                    """{"name":"둘","members":[],"startSkills":[],"startHp":{"man":6000},"steps":[]}""",
                """{"members":[],"startSkills":[],"steps":[]}""" to
                    """{"members":[],"startSkills":[],"steps":[]}""",
                // Only a unit.
                """{"members":[],"startSkills":[],"startHp":{"unit":"bar"},"steps":[]}""" to
                    """{"members":[],"startSkills":[],"steps":[]}""",
                // Only a value.
                """{"members":[],"startSkills":[],"startHp":{"value":3},"steps":[]}""" to
                    """{"members":[],"startSkills":[],"steps":[]}""",
                // An unknown unit.
                """{"members":[],"startSkills":[],"startHp":{"value":3,"unit":"hp"},"steps":[]}""" to
                    """{"members":[],"startSkills":[],"steps":[]}""",
                // A value that is no number.
                """{"members":[],"startSkills":[],"startHp":{"value":"3","unit":"man"},"steps":[]}""" to
                    """{"members":[],"startSkills":[],"steps":[]}""",
                // Empty, and null.
                """{"members":[],"startSkills":[],"startHp":{},"steps":[]}""" to
                    """{"members":[],"startSkills":[],"steps":[]}""",
                """{"members":[],"startSkills":[],"startHp":null,"steps":[]}""" to
                    """{"members":[],"startSkills":[],"steps":[]}""",
            )

        fun document(
            version: Int,
            each: List<String>,
        ) = """{"schemaVersion":$version,"parties":[${each.joinToString(",")}]}"""

        val strictParties = parties.take(3)
        val storedBefore = document(1, strictParties.map { it.first })
        val storedAfter = document(2, strictParties.map { it.second })

        fun draft(
            version: Int,
            document: String,
        ) = """{"v":$version,"tactic":{"title":"초안","score":4006,"document":$document}}"""

        val draftBefore = draft(1, document(1, parties.map { it.first }))
        val draftAfter = draft(2, document(2, parties.map { it.second }))
        // Partial envelopes: no tactic, a tactic without a document, a document without parties.
        val drafts =
            listOf(
                draftBefore to draftAfter,
                """{"v":1}""" to """{"v":2}""",
                """{"v":1,"tactic":{"title":"제목"}}""" to """{"v":2,"tactic":{"title":"제목"}}""",
                """{"v":1,"tactic":{"document":{"schemaVersion":1}}}""" to
                    """{"v":2,"tactic":{"document":{"schemaVersion":2}}}""",
                """{"v":1,"tactic":{"document":{"parties":[null,{"startHp":{"unit":"man","value":7}}]}}}""" to
                    """{"v":2,"tactic":{"document":{"parties":[null,{"startHp":{"man":7}}]}}}""",
                // Not version 1: left alone.
                """{"v":9,"tactic":{"document":{"parties":[{"startHp":{"value":1,"unit":"bar"}}]}}}""" to
                    """{"v":9,"tactic":{"document":{"parties":[{"startHp":{"value":1,"unit":"bar"}}]}}}""",
                """{"other":true}""" to """{"other":true}""",
            )

        val before =
            sql(schema) { c ->
                seed(c)
                insert(c, "v17-doc", storedBefore, draftBefore, revision = 4)
                drafts.forEachIndexed { index, (draft, _) ->
                    insert(c, "v17-draft-$index", document(1, emptyList()), draft, revision = 1)
                }
                insert(c, "v17-no-draft", document(1, emptyList()), null, revision = 0)
                rows(c)
            }

        migrate(schema, "17")

        val after = sql(schema) { c -> rows(c) }
        assertEquals(mapper.readTree(storedAfter), mapper.readTree(after.getValue("v17-doc").document))
        assertEquals(2, after.getValue("v17-doc").schemaVersion)
        assertEquals(mapper.readTree(draftAfter), mapper.readTree(after.getValue("v17-doc").draft))
        drafts.forEachIndexed { index, (_, expected) ->
            val row = after.getValue("v17-draft-$index")
            assertEquals(mapper.readTree(expected), mapper.readTree(row.draft), "draft $index")
            assertEquals(mapper.readTree(document(2, emptyList())), mapper.readTree(row.document))
        }
        // Revision and update time stay.
        before.forEach { (id, row) ->
            assertEquals(row.revision, after.getValue(id).revision)
            assertEquals(row.updatedAt, after.getValue(id).updatedAt)
        }
        // What V17 leaves reads with the strict mapper of version 2.
        after.values.forEach { mapper.readValue(it.document, TacticDocument::class.java) }

        // A row written as version 2 after the migration, with a draft of version 2.
        val v2Document =
            document(2, listOf("""{"members":[],"startSkills":[],"startHp":{"bars":111,"man":1000},"steps":[]}"""))
        val v2Draft =
            draft(2, document(2, listOf("""{"startHp":{"bars":1}}""", """{"startHp":{}}""", """{"name":"빈"}""")))
        val again =
            sql(schema) { c ->
                insert(c, "v17-written-v2", v2Document, v2Draft, revision = 3, version = 2)
                val first = rows(c)
                c.createStatement().execute(dataStatements())
                first to rows(c)
            }
        assertEquals(again.first, again.second)
    }

    @Test
    fun `V17 drops 원작자 and keeps the score and the clear time as text`() {
        val schema = "${TestDatabase.schema}_v17_info"
        made += schema
        migrate(schema, "16")
        sql(schema) { c ->
            seed(c)
            insert(c, "v17-numbers", """{"schemaVersion":1,"parties":[]}""", null, revision = 0)
            insert(c, "v17-long", """{"schemaVersion":1,"parties":[]}""", null, revision = 0)
            insert(c, "v17-empty", """{"schemaVersion":1,"parties":[]}""", null, revision = 0)
            c.createStatement().execute(
                """
                update tactics set original_author = '원작선생', score = 4006, clear_time_ms = 185250
                  where public_id = 'v17-numbers';
                update tactics set score = 9007199254740991, clear_time_ms = 6002100
                  where public_id = 'v17-long';
                """.trimIndent(),
            )
        }

        migrate(schema, "17")

        sql(schema) { c ->
            val found =
                c
                    .createStatement()
                    .executeQuery("select public_id, score, clear_time from tactics")
                    .use { rs ->
                        generateSequence {
                            if (rs.next()) rs.getString(1) to (rs.getString(2) to rs.getString(3)) else null
                        }.toMap()
                    }
            assertEquals("4006" to "03:05.250", found.getValue("v17-numbers"))
            assertEquals("9007199254740991" to "100:02.100", found.getValue("v17-long"))
            assertEquals(null to null, found.getValue("v17-empty"))
            val columns =
                c.metaData.getColumns(null, schema, "tactics", null).use { rs ->
                    generateSequence { if (rs.next()) rs.getString("COLUMN_NAME") else null }.toSet()
                }
            assertFalse("original_author" in columns, "$columns")
            assertFalse("clear_time_ms" in columns, "$columns")
            // Free text now: no number check is left.
            c.createStatement().execute(
                "update tactics set score = '4006+', clear_time = '약 3분' where public_id = 'v17-empty'",
            )
        }
    }

    // ---- helpers ----

    private data class Row(
        val document: String,
        val draft: String?,
        val revision: Long,
        val updatedAt: String,
        val schemaVersion: Int,
    )

    /** The data statements of V17: its first `jooq ignore` block, as Flyway ran it. */
    private fun dataStatements(): String {
        val text =
            checkNotNull(javaClass.getResource("/db/migration/V17__tactic_document_v2.sql")).readText()
        val start = text.indexOf(IGNORE_START)
        val stop = text.indexOf(IGNORE_STOP, start)
        check(start >= 0 && stop > start) { "No ignore block in V17" }
        return text.substring(start + IGNORE_START.length, stop)
    }

    private fun seed(c: Connection) {
        c.createStatement().execute(
            """
            insert into bosses (key, origin, name, supports_total_assault, supports_grand_assault,
                                armor_type, created_at, updated_at)
              values ('v17boss', 'manual', '보스', true, false, 'heavy', now(), now());
            insert into users (display_name, role, created_at, terms_version, terms_agreed_at)
              values ('작성자', 'member', now(), 1, now());
            """.trimIndent(),
        )
    }

    private fun insert(
        c: Connection,
        publicId: String,
        document: String,
        draft: String?,
        revision: Long,
        version: Int = 1,
    ) {
        c
            .prepareStatement(
                """
                insert into tactics (public_id, author_id, title, description, boss_key, content, terrain,
                                     armor_type, difficulty, visibility, is_fork, document,
                                     document_schema_version, draft, draft_saved_at, revision, created_at, updated_at)
                  values (?, (select max(id) from users), '', '', 'v17boss', 'total_assault', 'outdoor', 'heavy',
                          'normal', 'private', false, ?::jsonb, ?, ?::jsonb,
                          case when ? then timestamptz '2026-11-01 00:00:00+00' end, ?,
                          timestamptz '2026-11-01 00:00:00+00', timestamptz '2026-11-02 03:04:05.678+00')
                """.trimIndent(),
            ).use { s ->
                s.setString(1, publicId)
                s.setString(2, document)
                s.setInt(3, version)
                s.setString(4, draft)
                s.setBoolean(5, draft != null)
                s.setLong(6, revision)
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

    private companion object {
        const val IGNORE_START = "/* [jooq ignore start] */"
        const val IGNORE_STOP = "/* [jooq ignore stop] */"
    }
}
