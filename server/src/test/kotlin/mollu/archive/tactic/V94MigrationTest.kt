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
 * V94 (spec 6.3 "Clear time per party", release B) in a schema of its own, migrated to V93, filled
 * by hand and migrated on, as V17MigrationTest does. The cover's clear time goes into the last party
 * of the stored document; a tactic with no party, a blank time or a party that has one keeps its
 * document. The column, the draft, the revision and the update time stay.
 */
@SpringBootTest
class V94MigrationTest {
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
    fun `V94 moves the clear time into the last party, and a second run changes nothing`() {
        val schema = "${TestDatabase.schema}_v94".also { made += it }
        migrate(schema, "93")

        val party = """{"members":[],"startSkills":[],"steps":[]}"""
        val withNull = """{"members":[],"startSkills":[],"steps":[],"clearTime":null}"""
        val timed = """{"members":[],"startSkills":[],"steps":[],"clearTime":"0:10.000"}"""

        fun document(vararg parties: String) = """{"schemaVersion":2,"parties":[${parties.joinToString(",")}]}"""

        fun odd(parties: String) = """{"schemaVersion":2,"parties":$parties}"""

        fun withTime(time: String) = """{"members":[],"startSkills":[],"steps":[],"clearTime":"$time"}"""
        val draft = """{"v":2,"tactic":{"clearTime":"9:99.999"}}"""
        // public ID, clear_time, document before, document after.
        val cases =
            listOf(
                listOf("one", "1:39.966", document(party), document(withTime("1:39.966"))),
                listOf("two", "02:41.500", document(party, party), document(party, withTime("02:41.500"))),
                listOf("none", "0:30.000", document(), document()),
                listOf("no-time", null, document(party), document(party)),
                listOf("blank", "  ", document(party), document(party)),
                listOf("has-one", "1:00.000", document(timed), document(timed)),
                listOf("null-time", "0:20.000", document(withNull), document(withTime("0:20.000"))),
                // Shapes the app cannot write, which must not stop the start.
                listOf("parties-null", "0:30.000", odd("null"), odd("null")),
                listOf("parties-object", "0:30.000", odd("{}"), odd("{}")),
            )

        val before =
            sql(schema) { c ->
                seed(c)
                cases.forEach { (id, time, doc) -> insert(c, id!!, time, doc!!, draft) }
                rows(c)
            }

        migrate(schema, "94")

        val after = sql(schema) { c -> rows(c) }
        cases.forEach { (id, time, _, expected) ->
            val row = after.getValue(id!!)
            assertEquals(mapper.readTree(expected), mapper.readTree(row.document), id)
            // What V94 leaves reads with the strict mapper.
            if (!id.startsWith("parties-")) mapper.readValue(row.document, TacticDocument::class.java)
            assertEquals(time, row.clearTime, id)
            assertEquals(before.getValue(id).copy(document = row.document), row, id)
        }

        val again =
            sql(schema) { c ->
                c.createStatement().execute(migrationText())
                rows(c)
            }
        assertEquals(after, again)
    }

    // ---- helpers ----

    private data class Row(
        val document: String,
        val clearTime: String?,
        val draft: String?,
        val revision: Long,
        val updatedAt: String,
    )

    private fun migrationText(): String =
        checkNotNull(javaClass.getResource("/db/migration/V94__party_clear_time.sql")).readText()

    private fun seed(c: Connection) {
        c.createStatement().execute(
            """
            insert into bosses (key, origin, name, supports_total_assault, supports_grand_assault,
                                armor_type, created_at, updated_at)
              values ('v94boss', 'manual', '보스', true, false, 'heavy', now(), now());
            insert into users (display_name, role, created_at, terms_version, terms_agreed_at)
              values ('작성자', 'member', now(), 1, now());
            """.trimIndent(),
        )
    }

    private fun insert(
        c: Connection,
        publicId: String,
        clearTime: String?,
        document: String,
        draft: String,
    ) {
        c
            .prepareStatement(
                """
                insert into tactics (public_id, author_id, title, description, boss_key, content, terrain,
                                     armor_type, difficulty, visibility, is_fork, clear_time, document,
                                     document_schema_version, draft, draft_saved_at, revision, created_at, updated_at)
                  values (?, (select max(id) from users), '', '', 'v94boss', 'total_assault', 'outdoor', 'heavy',
                          'normal', 'private', false, ?, ?::jsonb, 2, ?::jsonb,
                          timestamptz '2026-12-01 00:00:00+00', 7,
                          timestamptz '2026-12-01 00:00:00+00', timestamptz '2026-12-02 03:04:05.678+00')
                """.trimIndent(),
            ).use { s ->
                s.setString(1, "v94-$publicId")
                s.setString(2, clearTime)
                s.setString(3, document)
                s.setString(4, draft)
                s.executeUpdate()
            }
    }

    private fun rows(c: Connection): Map<String, Row> =
        c
            .createStatement()
            .executeQuery(
                "select public_id, document::text, clear_time, draft::text, revision, updated_at::text from tactics",
            ).use { rs ->
                generateSequence {
                    if (rs.next()) {
                        rs.getString(1).removePrefix("v94-") to
                            Row(rs.getString(2), rs.getString(3), rs.getString(4), rs.getLong(5), rs.getString(6))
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
