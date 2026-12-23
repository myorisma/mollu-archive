package mollu.archive.event

import mollu.archive.TestDatabase
import org.flywaydb.core.Flyway
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import javax.sql.DataSource
import kotlin.test.assertEquals

/** V70 (spec 11.1 "Exception: event currency names"): the currency names ship taken down. */
@SpringBootTest
class V70MigrationTest {
    @Autowired
    lateinit var dataSource: DataSource

    private val schema = "${TestDatabase.schema}_v70_currencies"

    @AfterEach
    fun dropSchema() {
        dataSource.connection.use { it.createStatement().execute("drop schema if exists $schema cascade") }
    }

    @Test
    fun `V70 inserts the game_text_hidden currencies flag`() {
        Flyway
            .configure()
            .dataSource(dataSource)
            .schemas(schema)
            .defaultSchema(schema)
            .target("70")
            .load()
            .migrate()

        val scopes =
            dataSource.connection.use { c ->
                val result =
                    c.createStatement().executeQuery(
                        "select scope from $schema.operation_flags where flag = 'game_text_hidden'",
                    )
                buildList { while (result.next()) add(result.getString(1)) }
            }
        assertEquals(listOf("currencies"), scopes)
    }
}
