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
 * V30 (the common block '퇴각') in schemas of its own, as V6MigrationTest does: the run's schema
 * is shared, and the tactic tests empty its gimmicks before every test.
 */
@SpringBootTest
class V30MigrationTest {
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
    fun `V30 puts 퇴각 in as the eighth common block and moves the identity past it`() {
        val schema = schema("fresh")
        migrate(schema, target = "30")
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
    }

    @Test
    fun `V30 leaves an identity the import moved past the boss gimmicks where it was`() {
        val schema = schema("imported")
        migrate(schema, target = "29")
        // As BaseDataTables.moveGimmickSequencePast(GimmickFile.MAX_ID) does.
        sql(schema) { c ->
            c.createStatement().execute(
                "select setval(pg_get_serial_sequence('gimmicks', 'id'), " +
                    "greatest((select max(id) from gimmicks), cast(${GimmickFile.MAX_ID} as bigint)))",
            )
        }
        migrate(schema, target = "30")
        sql(schema) { c -> assertEquals(GimmickFile.MAX_ID + 1, insertWithoutId(c)) }
    }

    @Test
    fun `a row that already holds ID 8 stops V30 and stays as it was`() {
        val schema = schema("clash")
        migrate(schema, target = "29")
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
        }
    }

    // ---- helpers ----

    private fun schema(name: String): String = "${TestDatabase.schema}_v30_$name".also { made += it }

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
