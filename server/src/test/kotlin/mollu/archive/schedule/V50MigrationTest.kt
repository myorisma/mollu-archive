package mollu.archive.schedule

import mollu.archive.TestDatabase
import org.flywaydb.core.Flyway
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import javax.sql.DataSource
import kotlin.test.assertEquals

/** V50 (spec 6.2 v1.219): a stored main story without a part gets part 1 and still reads. */
@SpringBootTest
class V50MigrationTest {
    @Autowired
    lateinit var dataSource: DataSource

    private val schema = "${TestDatabase.schema}_v50_part"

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
    fun `V50 gives a main story without a part part 1 and the mapped volume its picture, and leaves the rest`() {
        migrate("48")
        dataSource.connection.use { c ->
            val insert =
                c.prepareStatement(
                    "insert into $schema.schedule_entries (source_url, notice_date, region, kind, starts_at, " +
                        "after_maintenance, details, created_at) values ('https://example.com/n', current_date, " +
                        "'kr', ?, now(), false, cast(? as jsonb), now())",
                )
            for ((kind, details) in listOf(
                "main_story" to """{"volume": "Vol.9 가짜 편", "chapter": 2}""",
                "main_story" to """{"part": 2, "volume": "Ex. 가짜 편", "chapter": 1}""",
                "main_story" to """{"volume": "Vol.4 카르바노그의 토끼 편", "chapter": 3}""",
                "other" to """{"label": "가짜 일정"}""",
            )) {
                insert.setString(1, kind)
                insert.setString(2, details)
                insert.executeUpdate()
            }
        }
        migrate("50")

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
                """{"part": 1, "volume": "Vol.9 가짜 편", "chapter": 2}""",
                """{"part": 2, "volume": "Ex. 가짜 편", "chapter": 1}""",
                // The one label the removed main-story-art.json mapped keeps its picture.
                """{"part": 1, "volume": "Vol.4 카르바노그의 토끼 편", "chapter": 3, """ +
                    """"pictureKey": "stories/main-volume/vol-4"}""",
                """{"label": "가짜 일정"}""",
            ),
            rows,
        )
        // An old row reads with the new optional fields empty (the home and the 미래시 draw it).
        assertEquals(MainStoryDetails(1, "Vol.9 가짜 편", 2), ScheduleJson.read(ScheduleKind.MAIN_STORY, rows[0]))
    }
}
