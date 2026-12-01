package mollu.archive.tactic

import mollu.archive.TestDatabase
import mollu.archive.tactic.document.Slot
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
 * V9's backfill of `tactic_party_members.grade` (plan step 11, test 4) in a schema of its own,
 * migrated to V8, filled by hand and migrated on to V9, as V7MigrationTest does. Every case of
 * [GradeCases] is a stored member; the grades V9 writes are held to the table and to what
 * PartySummaries makes of the same document.
 */
@SpringBootTest
class V9MigrationTest {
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
    fun `V9 fills the grade of the stored members as a save does`() {
        val schema = "${TestDatabase.schema}_v9_grade"
        made += schema
        migrate(schema, "8")

        // Six slots a party, an empty party between the first and the rest: party_no is the
        // party's place in the document, not the count of parties with students.
        val parties =
            GradeCases.all
                .chunked(Slot.entries.size)
                .map { cases ->
                    val members =
                        cases.mapIndexed { index, case ->
                            val spec = case.specJson?.let { ""","spec":$it""" } ?: ""
                            """{"slot":"${Slot.entries[index].code}","studentId":10001,"assist":false$spec}"""
                        }
                    """{"members":[${members.joinToString(",")}],"startSkills":[],"steps":[]}"""
                }.toMutableList()
        parties.add(1, """{"members":[],"startSkills":[],"steps":[]}""")
        val json = """{"schemaVersion":1,"parties":[${parties.joinToString(",")}]}"""

        val document = TacticJson.mapper.readValue(json, TacticDocument::class.java)
        val summaries = PartySummaries.from(document)
        val bySave =
            summaries.flatMap { party ->
                party.members.map { "${party.partyNo}:${it.slot.code}" to it.grade }
            }
        // The same places, with the table's grades.
        val expected = bySave.mapIndexed { index, (place, _) -> place to GradeCases.all[index].grade }
        assertEquals(GradeCases.all.size, expected.size)

        sql(schema) { c ->
            c.createStatement().execute(
                """
                insert into bosses (key, origin, name, supports_total_assault, supports_grand_assault,
                                    armor_type, created_at, updated_at)
                  values ('v9boss', 'manual', '보스', true, false, 'heavy', now(), now());
                insert into students (id, origin, name, role, attack_type, defense_type, released_jp,
                                      released_global, created_at, updated_at)
                  values (10001, 'manual', '학생', 'striker', 'explosion', 'light', true, true, now(), now());
                insert into users (display_name, role, created_at, terms_version, terms_agreed_at)
                  values ('작성자', 'member', now(), 1, now());
                """.trimIndent(),
            )
            c
                .prepareStatement(
                    """
                    insert into tactics (public_id, author_id, title, description, boss_key, content, terrain,
                                         armor_type, difficulty, visibility, is_fork, document,
                                         document_schema_version, revision, created_at, updated_at)
                      values ('v9-grade', (select max(id) from users), '', '', 'v9boss', 'total_assault',
                              'outdoor', 'heavy', 'normal', 'private', false, ?::jsonb, 1, 3, now(), now())
                    """.trimIndent(),
                ).use { s ->
                    s.setString(1, json)
                    s.executeUpdate()
                }
            // The summary as it was written before V9, without a grade.
            for (party in summaries) {
                c.createStatement().execute(
                    "insert into tactic_parties (tactic_id, party_no, composition_key) " +
                        "select id, ${party.partyNo}, '${party.compositionKey}' from tactics",
                )
                for (member in party.members) {
                    c.createStatement().execute(
                        "insert into tactic_party_members (tactic_id, party_no, slot, student_id, assist) " +
                            "select id, ${party.partyNo}, '${member.slot.code}', ${member.studentId}, false " +
                            "from tactics",
                    )
                }
            }
        }

        migrate(schema, "9")

        val stored =
            sql(schema) { c ->
                c
                    .createStatement()
                    .executeQuery("select party_no, slot, grade from tactic_party_members")
                    .use { rs ->
                        generateSequence {
                            if (rs.next()) {
                                val grade = rs.getInt(3).takeUnless { rs.wasNull() }
                                "${rs.getInt(1)}:${rs.getString(2)}" to grade
                            } else {
                                null
                            }
                        }.toMap()
                    }
            }
        assertEquals(expected.toMap(), stored)
        assertEquals(bySave.toMap(), stored)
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
