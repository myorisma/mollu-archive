package mollu.archive.account

import mollu.archive.TestDatabase
import org.flywaydb.core.Flyway
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import javax.sql.DataSource
import kotlin.test.assertEquals

/**
 * V101: each member's `users.friend_code` becomes the Korean game profile, as it is (an older
 * six-letter code included), and 프로필 공개 starts off. The column itself stays one release.
 */
@SpringBootTest
class V101MigrationTest {
    @Autowired
    lateinit var dataSource: DataSource

    private val schema = "${TestDatabase.schema}_v101_profiles"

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

    private fun rows(sql: String): List<String> =
        dataSource.connection.use { c ->
            val result = c.createStatement().executeQuery(sql)
            val columns = 1..result.metaData.columnCount
            buildList { while (result.next()) add(columns.joinToString("|") { result.getString(it) ?: "null" }) }
        }

    @Test
    fun `the friend code moves to the Korean profile as it is`() {
        migrate("100")
        dataSource.connection.use { c ->
            for ((name, code) in listOf("a" to "'ABCDEFGH'", "b" to "'ABCDEF'", "c" to "null")) {
                c.createStatement().executeUpdate(
                    "insert into $schema.users (display_name, role, created_at, terms_version, terms_agreed_at, " +
                        "friend_code) values ('$name', 'member', now(), 1, now(), $code)",
                )
            }
        }
        migrate("101")

        assertEquals(
            listOf("a|kr|ABCDEFGH|null|null", "b|kr|ABCDEF|null|null"),
            rows(
                "select u.display_name, p.server, p.friend_code, p.ingame_nickname, p.auto_accept " +
                    "from $schema.member_game_profiles p join $schema.users u on u.id = p.user_id order by 1",
            ),
        )
        assertEquals(
            listOf("a|ABCDEFGH|f", "b|ABCDEF|f", "c|null|f"),
            rows("select display_name, friend_code, profile_public from $schema.users order by 1"),
        )
    }
}
