package mollu.archive

import org.junit.platform.launcher.LauncherSession
import org.junit.platform.launcher.LauncherSessionListener
import java.io.File
import java.sql.Connection
import java.sql.DriverManager
import java.time.Duration
import java.time.LocalDateTime
import java.time.format.DateTimeFormatter
import java.time.format.DateTimeParseException
import java.util.Properties

/**
 * Registered through META-INF/services. JUnit calls it once per test JVM: before the first test
 * class and after the last one. That is where the throwaway schema is named and dropped.
 */
class TestDatabaseSession : LauncherSessionListener {
    override fun launcherSessionOpened(session: LauncherSession) = TestDatabase.start()

    override fun launcherSessionClosed(session: LauncherSession) = TestDatabase.stop()
}

/**
 * Tests use the PostgreSQL installed on this PC and only the TEST_DB_* settings (the test
 * database and the test role). Each run works in one new schema and drops it at the end.
 *
 * A killed run cannot clean up, so the next run removes what it left. Only schemas older than
 * [STALE_AFTER] are removed: a younger one may belong to a run that is still going (the IDE and a
 * terminal at the same time, or two terminals).
 *
 * The connection settings are handed to Spring as system properties. Those win over
 * application.yml, `.env` and environment variables, so a test cannot reach the development
 * database by accident.
 */
object TestDatabase {
    const val SCHEMA_PREFIX = "mollu_t_"

    /** Longer than any test run is expected to take. */
    val STALE_AFTER: Duration = Duration.ofMinutes(30)

    private val stampFormat = DateTimeFormatter.ofPattern("yyyyMMdd_HHmmss")

    lateinit var schema: String
        private set
    lateinit var url: String
        private set
    lateinit var user: String
        private set

    /** The database name at the end of the JDBC URL. */
    val databaseName: String
        get() = url.substringAfterLast('/').substringBefore('?')

    private var password = ""
    private var leftoverAtStart: List<String> = emptyList()
    private var startedAt = 0L

    fun start() {
        startedAt = System.nanoTime()
        val env = readDotEnv()
        url = setting(env, "TEST_DB_URL")
        user = setting(env, "TEST_DB_USER")
        password = setting(env, "TEST_DB_PASSWORD")
        val devUrl = System.getenv("DB_URL") ?: env.getProperty("DB_URL")
        check(url != devUrl) { "TEST_DB_URL is the same as DB_URL. Tests need their own database." }

        val now = LocalDateTime.now()
        schema = "$SCHEMA_PREFIX${now.format(stampFormat)}_${ProcessHandle.current().pid()}"

        connect().use { connection ->
            leftoverAtStart = testSchemas(connection).filter { isStale(it, now) }
            leftoverAtStart.forEach { dropSchema(connection, it) }
        }

        System.setProperty("spring.datasource.url", url)
        System.setProperty("spring.datasource.username", user)
        System.setProperty("spring.datasource.password", password)
        // Every pooled connection gets this schema as its search path.
        System.setProperty("spring.datasource.hikari.schema", schema)
        // Spring keeps every test context it made (and its pool) open until the JVM ends. By
        // default a pool fills itself up to its maximum (10), so ten contexts take the 100
        // connections of a default PostgreSQL, and the schema drop at the end could not connect.
        // Opening connections only on demand keeps each test pool at the one or two its tests use,
        // and with no idle floor a context that is no longer in use gives them back: Hikari's
        // housekeeper (every 30 s) closes connections idle longer than the idle timeout (10 s is
        // the lowest Hikari takes). Only the idle side: no maximum-pool-size here, because a system
        // property would beat the commands' own pool size (BaseDataCli.POOL_SIZE).
        System.setProperty("spring.datasource.hikari.minimum-idle", "0")
        System.setProperty("spring.datasource.hikari.idle-timeout", "10000")
        // Flyway creates the schema and keeps its history table in it.
        System.setProperty("spring.flyway.default-schema", schema)
        System.setProperty("spring.flyway.schemas", schema)
    }

    fun stop() {
        val remaining =
            connect().use { connection ->
                dropSchema(connection, schema)
                testSchemas(connection)
            }
        val totalMillis = (System.nanoTime() - startedAt) / 1_000_000
        // No password and no URL: only what a later check needs.
        File("build/test-db").apply { mkdirs() }.resolve("last-run.txt").writeText(
            """
            database=$databaseName
            role=$user
            schema=$schema
            staleSchemasDroppedAtStart=${leftoverAtStart.size}
            otherTestSchemasAtEnd=${remaining.size}
            sessionMillis=$totalMillis
            """.trimIndent() + "\n",
        )
    }

    /**
     * True when [name] was made longer than [STALE_AFTER] before [now]. A name without a readable
     * time was not made by a test run and counts as stale.
     */
    fun isStale(
        name: String,
        now: LocalDateTime,
    ): Boolean {
        // mollu_t_yyyyMMdd_HHmmss_<pid>
        val stamp = name.removePrefix(SCHEMA_PREFIX).take(15)
        val created =
            try {
                LocalDateTime.parse(stamp, stampFormat)
            } catch (_: DateTimeParseException) {
                return true
            }
        return Duration.between(created, now) > STALE_AFTER
    }

    private fun connect(): Connection = DriverManager.getConnection(url, user, password)

    private fun testSchemas(connection: Connection): List<String> =
        connection
            .prepareStatement("select nspname from pg_namespace where starts_with(nspname, ?) order by 1")
            .use {
                it.setString(1, SCHEMA_PREFIX)
                it.executeQuery().use { rs -> generateSequence { if (rs.next()) rs.getString(1) else null }.toList() }
            }

    private fun dropSchema(
        connection: Connection,
        name: String,
    ) {
        require(name.startsWith(SCHEMA_PREFIX) && name.all { it.isLetterOrDigit() || it == '_' }) { name }
        connection.createStatement().use { it.execute("drop schema if exists \"$name\" cascade") }
    }

    private fun readDotEnv(): Properties =
        Properties().apply {
            val file = File(System.getProperty("mollu.envFile", "../.env"))
            if (file.isFile) file.inputStream().use { load(it) }
        }

    /** An environment variable wins over `.env`. */
    private fun setting(
        env: Properties,
        key: String,
    ): String =
        System.getenv(key) ?: env.getProperty(key)
            ?: error("$key is not set. Put it in .env in the repository root (see .env.example).")
}
