package mollu.archive.basedata

import mollu.archive.TestDatabase
import org.flywaydb.core.Flyway
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import javax.sql.DataSource
import kotlin.test.assertEquals

/**
 * V93 (spec 6.2 "Number of targets") in a schema of its own, migrated to V92, filled by hand and
 * migrated on: the tag of the file entry `ibuki-swimsuit-aim` takes two targets, every other one.
 */
@SpringBootTest
class V93MigrationTest {
    @Autowired
    lateinit var dataSource: DataSource

    private val schema = "${TestDatabase.schema}_v93"

    @AfterEach
    fun dropSchema() {
        dataSource.connection.use { it.createStatement().execute("drop schema if exists $schema cascade") }
    }

    @Test
    fun `V93 gives the aim tag two targets and every other tag one`() {
        migrate("92")
        dataSource.connection.use { c ->
            c.createStatement().execute(
                """
                insert into $schema.students (id, origin, name, role, attack_type, defense_type, released_jp,
                                              released_global, created_at, updated_at)
                  values (93001, 'manual', '가짜학생', 'striker', 'mystic', 'light', true, true, now(), now());
                insert into $schema.student_ex_tags (student_id, name, mark, display_order, enabled, file_key,
                                                     created_at, updated_at)
                  values (93001, '지정', 'designate', 1, true, 'ibuki-swimsuit-aim', now(), now()),
                         (93001, '시동', 'start', 2, true, 'fake-start', now(), now()),
                         (93001, '추가 1', 'other', 3, true, null, now(), now());
                """.trimIndent(),
            )
        }

        migrate("93")

        val counts =
            dataSource.connection.use { c ->
                c
                    .createStatement()
                    .executeQuery("select name, target_count from $schema.student_ex_tags order by display_order")
                    .use { rs ->
                        generateSequence { if (rs.next()) rs.getString(1) to rs.getInt(2) else null }.toList()
                    }
            }
        assertEquals(listOf("지정" to 2, "시동" to 1, "추가 1" to 1), counts)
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
}
