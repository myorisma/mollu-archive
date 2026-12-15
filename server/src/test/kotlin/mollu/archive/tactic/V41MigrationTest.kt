package mollu.archive.tactic

import mollu.archive.TestDatabase
import mollu.archive.basedata.GimmickFile
import org.flywaydb.core.Flyway
import org.flywaydb.core.api.FlywayException
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import java.sql.Connection
import javax.sql.DataSource
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith

/**
 * V41 (spec 6.2 "부대 퇴각 and 퇴각", 2026-12-15) in schemas of its own, as V30MigrationTest does:
 * ID 8 is renamed 부대 퇴각, and 퇴각 comes in as ID 9 with the student target flag.
 */
@SpringBootTest
class V41MigrationTest {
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
    fun `V41 renames ID 8 부대 퇴각 and puts 퇴각 in as ID 9 with a student target`() {
        val schema = schema("fresh")
        migrate(schema, target = "41")
        sql(schema) { c ->
            val row =
                "select concat_ws(' ', id, name, player_action, arrow_before, student_target, display_order, active) " +
                    "from gimmicks where boss_key is null and category is null and id = "
            assertEquals("8 부대 퇴각 t t f 8 t", string(c, row + "8"))
            assertEquals("9 퇴각 f f t 9 t", string(c, row + "9"))
            // No other gimmick has the flag.
            assertEquals(1, count(c, "select count(*) from gimmicks where student_target"))
            assertEquals(10L, insertWithoutId(c))
        }
    }

    @Test
    fun `V41 leaves an identity the import moved past the boss gimmicks where it was`() {
        val schema = schema("imported")
        migrate(schema, target = "40")
        // As BaseDataTables.moveGimmickSequencePast(GimmickFile.MAX_ID) does.
        sql(schema) { c ->
            c.createStatement().execute(
                "select setval(pg_get_serial_sequence('gimmicks', 'id'), " +
                    "greatest((select max(id) from gimmicks), cast(${GimmickFile.MAX_ID} as bigint)))",
            )
        }
        migrate(schema, target = "41")
        sql(schema) { c -> assertEquals(GimmickFile.MAX_ID + 1, insertWithoutId(c)) }
    }

    @Test
    fun `a row that already holds ID 9 stops V41 and stays as it was`() {
        val schema = schema("clash")
        migrate(schema, target = "40")
        sql(schema) { c ->
            c.createStatement().execute(
                "insert into gimmicks (id, boss_key, name, player_action, display_order, active, created_at, " +
                    "updated_at) values (9, null, '먼저 넣은 행', false, 9, true, now(), now())",
            )
        }
        assertFailsWith<FlywayException> { migrate(schema, target = "41") }

        sql(schema) { c ->
            assertEquals("먼저 넣은 행", string(c, "select name from gimmicks where id = 9"))
            assertEquals("퇴각", string(c, "select name from gimmicks where id = 8"))
        }
    }

    // ---- helpers ----

    private fun schema(name: String): String = "${TestDatabase.schema}_v41_$name".also { made += it }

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

    private fun insertWithoutId(c: Connection): Long =
        c
            .createStatement()
            .executeQuery(
                "insert into gimmicks (name, player_action, display_order, active, created_at, updated_at) " +
                    "values ('새 행', false, 99, true, now(), now()) returning id",
            ).use { rs -> rs.next().let { rs.getLong(1) } }

    private fun count(
        c: Connection,
        query: String,
    ): Int = c.createStatement().executeQuery(query).use { rs -> rs.next().let { rs.getInt(1) } }

    private fun string(
        c: Connection,
        query: String,
    ): String = c.createStatement().executeQuery(query).use { rs -> rs.next().let { rs.getString(1) } }
}
