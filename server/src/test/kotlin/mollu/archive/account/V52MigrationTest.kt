package mollu.archive.account

import mollu.archive.TestDatabase
import mollu.archive.security.AuthProperties
import org.flywaydb.core.Flyway
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import javax.sql.DataSource
import kotlin.test.assertTrue

/**
 * V52: the terms start again at version 1, so every member agreed to before it (versions 1 and 2
 * of the earlier texts) is set to 0 and agrees once to the new texts at the next login.
 */
@SpringBootTest
class V52MigrationTest {
    @Autowired
    lateinit var dataSource: DataSource

    @Autowired
    lateinit var properties: AuthProperties

    private val schema = "${TestDatabase.schema}_v52_terms"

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
    fun `a member on an earlier text is below the published version, so is asked to agree again`() {
        migrate("48")
        dataSource.connection.use { c ->
            for (version in listOf(1, 2)) {
                c.createStatement().executeUpdate(
                    "insert into $schema.users (display_name, role, created_at, terms_version, terms_agreed_at) " +
                        "values ('m$version', 'member', now(), $version, now())",
                )
            }
        }
        migrate("52")

        val versions =
            dataSource.connection.use { c ->
                val result = c.createStatement().executeQuery("select terms_version from $schema.users")
                buildList { while (result.next()) add(result.getInt(1)) }
            }
        assertTrue(versions.size == 2 && versions.all { it < properties.termsVersion }, "$versions")
    }
}
