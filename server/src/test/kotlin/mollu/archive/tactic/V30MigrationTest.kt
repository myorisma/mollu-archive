package mollu.archive.tactic

import mollu.archive.MigrationSchemas
import mollu.archive.basedata.GimmickFile
import org.flywaydb.core.Flyway
import org.flywaydb.core.api.FlywayException
import org.junit.jupiter.api.MethodOrderer
import org.junit.jupiter.api.Order
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.TestMethodOrder
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import java.sql.Connection
import javax.sql.DataSource
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith

/**
 * V30 (the common block '퇴각') in the migration tests' schemas, as V6MigrationTest does: the run's
 * schema is shared, and the tactic tests empty its gimmicks before every test. Ordered so that the
 * failing test leaves V29 to the one that checks what V30 makes.
 */
@SpringBootTest
@TestMethodOrder(MethodOrderer.OrderAnnotation::class)
class V30MigrationTest {
    @Autowired
    lateinit var dataSource: DataSource

    @Test
    @Order(2)
    fun `V30 puts 퇴각 in as the eighth common block and moves the identity past it`() {
        val schema = MigrationSchemas.migrated(dataSource, "30")
        sql(schema) { c ->
            assertEquals(
                "8 퇴각 t t 8 t",
                string(
                    c,
                    "select concat_ws(' ', id, name, player_action, arrow_before, display_order, active) " +
                        "from gimmicks where id = 8 and boss_key is null and category is null",
                ),
            )
            assertEquals(8, count(c, "select count(*) from gimmicks where boss_key is null and active"))
            assertEquals(9L, insertWithoutId(c))
        }
        giveBack(schema)
    }

    @Test
    @Order(3)
    fun `V30 leaves an identity the import moved past the boss gimmicks where it was`() {
        val schema = MigrationSchemas.base(dataSource, "29")
        // As BaseDataTables.moveGimmickSequencePast(GimmickFile.MAX_ID) does.
        sql(schema) { c ->
            c.createStatement().execute(
                "select setval(pg_get_serial_sequence('gimmicks', 'id'), " +
                    "greatest((select max(id) from gimmicks), cast(${GimmickFile.MAX_ID} as bigint)))",
            )
        }
        migrate(schema, target = "30")
        sql(schema) { c -> assertEquals(GimmickFile.MAX_ID + 1, insertWithoutId(c)) }
        giveBack(schema)
    }

    @Test
    @Order(1)
    fun `a row that already holds ID 8 stops V30 and stays as it was`() {
        val schema = MigrationSchemas.base(dataSource, "29")
        sql(schema) { c ->
            c.createStatement().execute(
                "insert into gimmicks (id, boss_key, name, player_action, display_order, active, created_at, " +
                    "updated_at) values (8, null, '먼저 넣은 행', false, 8, true, now(), now())",
            )
        }
        assertFailsWith<FlywayException> { migrate(schema, target = "30") }

        sql(schema) { c ->
            assertEquals("먼저 넣은 행", string(c, "select name from gimmicks where id = 8"))
            assertEquals("29", string(c, "select max(version::int)::text from flyway_schema_history where success"))
            c.createStatement().execute("delete from gimmicks where id = 8")
        }
        MigrationSchemas.giveBack(dataSource, schema)
    }

    // ---- helpers ----

    /** Back to the common blocks up to V30 and their identity, then back to the shared schemas. */
    private fun giveBack(schema: String) {
        sql(schema) { c ->
            c.createStatement().execute(
                "delete from gimmicks where id > 8; select setval(pg_get_serial_sequence('gimmicks', 'id'), 8)",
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
