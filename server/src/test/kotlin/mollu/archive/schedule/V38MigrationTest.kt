package mollu.archive.schedule

import mollu.archive.TestDatabase
import org.flywaydb.core.Flyway
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import javax.sql.DataSource
import kotlin.test.assertEquals

/** V38 (spec 6.2 v1.187): a stored main story with a number volume keeps it as the text "Vol.{n}". */
@SpringBootTest
class V38MigrationTest {
    @Autowired
    lateinit var dataSource: DataSource

    private val schema = "${TestDatabase.schema}_v38_volume"

    @AfterEach
    fun dropSchema() {
        dataSource.connection.use { it.createStatement().execute("drop schema if exists $schema cascade") }
    }

    private fun migrate(target: String) {
        Flyway
            .configure()
            .dataSource(dataSource)
            .schemas(schema)
            .defaultSchema(schema)
            .target(target)
            .load()
            .migrate()
    }

    @Test
    fun `V38 writes a number volume as Vol and its number, and leaves the rest as it is`() {
        migrate("37")
        dataSource.connection.use { c ->
            val insert =
                c.prepareStatement(
                    "insert into $schema.schedule_entries (source_url, notice_date, region, kind, starts_at, " +
                        "after_maintenance, details, created_at) values ('https://example.com/n', current_date, " +
                        "'kr', ?, now(), false, cast(? as jsonb), now())",
                )
            for ((kind, details) in listOf(
                "main_story" to """{"volume": 9, "chapter": 2}""",
                "main_story" to """{"volume": "Ex. 로어추적 편", "chapter": 1}""",
                "other" to """{"label": "가짜 일정"}""",
            )) {
                insert.setString(1, kind)
                insert.setString(2, details)
                insert.executeUpdate()
            }
        }
        migrate("38")

        val rows =
            dataSource.connection.use { c ->
                val result =
                    c.createStatement().executeQuery(
                        "select details::text from $schema.schedule_entries order by id",
                    )
                buildList { while (result.next()) add(result.getString(1)) }
            }
        assertEquals(
            listOf(
                """{"volume": "Vol.9", "chapter": 2}""",
                """{"volume": "Ex. 로어추적 편", "chapter": 1}""",
                """{"label": "가짜 일정"}""",
            ),
            rows,
        )
    }
}
