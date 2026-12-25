package mollu.archive.tactic

import mollu.archive.MigrationSchemas
import org.flywaydb.core.Flyway
import org.flywaydb.core.api.FlywayException
import org.junit.jupiter.api.MethodOrderer
import org.junit.jupiter.api.Order
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.TestMethodOrder
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import java.sql.Connection
import java.sql.SQLException
import javax.sql.DataSource
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertTrue

/**
 * V6 (plan step 8, section 3.6) in the migration tests' schemas (MigrationSchemas), migrated by
 * Flyway here: the run's schema is shared, and the tactic tests empty its gimmicks before every
 * test, so the initial rows can only be seen in a schema no other test touches. Ordered so that
 * the two tests filling V5 share one schema, after the one that fails.
 */
@SpringBootTest
@TestMethodOrder(MethodOrderer.OrderAnnotation::class)
class V6MigrationTest {
    @Autowired
    lateinit var dataSource: DataSource

    @Test
    @Order(1)
    fun `V6 puts in the seven common blocks with their order and arrows and moves the identity past them`() {
        // Up to V6 only: later migrations add common blocks of their own (V30).
        val schema = MigrationSchemas.migrated(dataSource, "6")
        assertEquals(
            listOf(
                Row(1, "퍼즈컨", playerAction = true, arrowBefore = true, displayOrder = 1),
                Row(2, "오토", playerAction = true, arrowBefore = false, displayOrder = 2),
                Row(3, "그로기", playerAction = false, arrowBefore = true, displayOrder = 3),
                Row(4, "코감", playerAction = false, arrowBefore = true, displayOrder = 4),
                Row(5, "코감 적용 후", playerAction = false, arrowBefore = false, displayOrder = 5),
                Row(6, "코감 적용 전", playerAction = false, arrowBefore = false, displayOrder = 6),
                Row(7, "재장전 캔슬", playerAction = true, arrowBefore = true, displayOrder = 7),
            ),
            rows(schema),
        )
        sql(schema) { c ->
            // Common blocks: no boss, no category, switched on.
            assertEquals(
                7,
                count(c, "select count(*) from gimmicks where boss_key is null and category is null and active"),
            )
            assertEquals(8L, insertWithoutId(c))
        }
        giveBack(schema)
    }

    @Test
    @Order(3)
    fun `rows put in by hand before V6 stay, keep no arrow and the identity goes past them`() {
        // Step 7's development procedure (plan step 7, section 9): 31 and 32 with the identity at 32.
        val schema = MigrationSchemas.base(dataSource, "5")
        sql(schema) { c ->
            c.createStatement().execute(
                """
                insert into gimmicks (id, boss_key, name, category, player_action, display_order, active,
                                      created_at, updated_at) values
                  (31, null, '예시 공용 블록', null, false, 31, true, now(), now()),
                  (32, null, '예시 부위', null, true, 32, false, now(), now());
                select setval(pg_get_serial_sequence('gimmicks', 'id'), (select max(id) from gimmicks));
                """.trimIndent(),
            )
        }
        migrate(schema, target = "6")

        assertEquals(listOf<Long>(1, 2, 3, 4, 5, 6, 7, 31, 32), rows(schema).map { it.id })
        assertEquals(listOf(false, false), rows(schema).filter { it.id > 7 }.map { it.arrowBefore })
        sql(schema) { c -> assertEquals(33L, insertWithoutId(c)) }
        giveBack(schema)
    }

    @Test
    @Order(2)
    fun `a row that already holds one of the IDs stops V6 and nothing of it stays`() {
        val schema = MigrationSchemas.base(dataSource, "5")
        sql(schema) { c ->
            c.createStatement().execute(
                "insert into gimmicks (id, boss_key, name, player_action, display_order, active, created_at, " +
                    "updated_at) values (3, null, '먼저 넣은 행', false, 3, true, now(), now())",
            )
        }
        assertFailsWith<FlywayException> { migrate(schema, target = "6") }

        sql(schema) { c ->
            assertEquals(1, count(c, "select count(*) from gimmicks"))
            assertEquals("먼저 넣은 행", string(c, "select name from gimmicks where id = 3"))
            assertEquals(
                0,
                count(
                    c,
                    "select count(*) from information_schema.columns where table_schema = '$schema' and " +
                        "column_name in ('arrow_before', 'form_no')",
                ),
            )
            assertEquals(
                "5",
                string(c, "select max(version) from flyway_schema_history where success"),
            )
            // V5 has no gimmicks of its own.
            c.createStatement().execute("delete from gimmicks")
        }
        MigrationSchemas.giveBack(dataSource, schema)
    }

    @Test
    @Order(4)
    fun `a form number is 1, 2 or nothing`() {
        val schema = MigrationSchemas.migrated(dataSource)
        sql(schema) { c ->
            fun insert(
                id: Int,
                formNo: String,
            ) = c.createStatement().execute(
                "insert into students (id, origin, name, role, attack_type, defense_type, released_jp, " +
                    "released_global, form_no, created_at, updated_at) values ($id, 'manual', '학생', 'striker', " +
                    "'explosion', 'light', true, true, $formNo, now(), now())",
            )
            insert(1, "null")
            insert(2, "1")
            insert(3, "2")
            for ((id, bad) in listOf(4 to "0", 5 to "3")) {
                val error = assertFailsWith<SQLException> { insert(id, bad) }
                assertTrue("students_form_no_check" in error.message.orEmpty(), error.message)
            }
        }
        MigrationSchemas.giveBack(dataSource, schema)
    }

    // ---- helpers ----

    private data class Row(
        val id: Long,
        val name: String,
        val playerAction: Boolean,
        val arrowBefore: Boolean,
        val displayOrder: Int,
    )

    /** Back to V6's seven common blocks and its identity, then back to the shared schemas. */
    private fun giveBack(schema: String) {
        sql(schema) { c ->
            c.createStatement().execute(
                "delete from gimmicks where id > 7; select setval(pg_get_serial_sequence('gimmicks', 'id'), 7)",
            )
        }
        MigrationSchemas.giveBack(dataSource, schema)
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

    private fun rows(schema: String): List<Row> =
        sql(schema) { c ->
            c
                .createStatement()
                .executeQuery(
                    "select id, name, player_action, arrow_before, display_order from gimmicks order by id",
                ).use { rs ->
                    generateSequence {
                        if (rs.next()) {
                            Row(rs.getLong(1), rs.getString(2), rs.getBoolean(3), rs.getBoolean(4), rs.getInt(5))
                        } else {
                            null
                        }
                    }.toList()
                }
        }

    private fun insertWithoutId(c: Connection): Long =
        c
            .createStatement()
            .executeQuery(
                "insert into gimmicks (name, player_action, display_order, active, created_at, updated_at) " +
                    "values ('새 행', false, 99, true, now(), now()) returning id",
            ).use { rs ->
                rs.next()
                rs.getLong(1)
            }

    private fun count(
        c: Connection,
        query: String,
    ): Int = c.createStatement().executeQuery(query).use { rs -> rs.next().let { rs.getInt(1) } }

    private fun string(
        c: Connection,
        query: String,
    ): String = c.createStatement().executeQuery(query).use { rs -> rs.next().let { rs.getString(1) } }
}
