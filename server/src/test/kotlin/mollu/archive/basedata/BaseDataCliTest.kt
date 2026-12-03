package mollu.archive.basedata

import com.zaxxer.hikari.HikariDataSource
import mollu.archive.TestDatabase
import mollu.archive.assets.AssetKeys
import mollu.archive.assets.AssetPrefixes
import mollu.archive.assets.LocalFolderAssetStore
import mollu.archive.assets.StudentArtKind
import mollu.archive.assets.TestWebp
import mollu.archive.jooq.tables.references.IMPORT_RUNS
import mollu.archive.jooq.tables.references.STUDENTS
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import org.springframework.boot.web.server.context.WebServerApplicationContext
import org.springframework.security.web.SecurityFilterChain
import org.springframework.session.SessionRepository
import java.net.InetAddress
import java.net.ServerSocket
import java.nio.file.Path
import javax.sql.DataSource
import kotlin.io.path.createDirectories
import kotlin.io.path.writeBytes
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull

/**
 * Test 6 of plan step 3, section 7, test 8 of step 4, section 14, and test 5 of step 4b, section 7:
 * the command path of `main`.
 * [BaseDataCli.run] starts its own context; [TestDatabase] hands the test schema to it through
 * system properties.
 */
class BaseDataCliTest : BaseDataDbTest() {
    @Test
    fun `only a command name as the first argument is a command`() {
        assertNull(BaseDataCli.parse(arrayOf()))
        assertNull(BaseDataCli.parse(arrayOf("--server.port=0")))
        assertNull(BaseDataCli.parse(arrayOf("foo")))
        assertNull(BaseDataCli.parse(arrayOf("--spring.profiles.active=prod", "import-base-data")))
        assertNull(BaseDataCli.parse(arrayOf("Import-Base-Data")))
        assertNull(BaseDataCli.parse(arrayOf("--mollu.student-icons.all=true", "copy-student-icons")))
        assertNull(BaseDataCli.parse(arrayOf("copy-images")))
        assertEquals(BaseDataCommand.IMPORT_BASE_DATA, BaseDataCli.parse(arrayOf("import-base-data")))
        assertEquals(
            BaseDataCommand.IMPORT_BASE_DATA,
            BaseDataCli.parse(arrayOf("import-base-data", "--mollu.import.source=file:C:/tmp/schaledb")),
        )
        assertEquals(BaseDataCommand.COPY_STUDENT_ICONS, BaseDataCli.parse(arrayOf("copy-student-icons")))
        assertEquals(
            BaseDataCommand.COPY_STUDENT_ICONS,
            BaseDataCli.parse(arrayOf("copy-student-icons", "--mollu.student-icons.all=true")),
        )
        assertEquals(BaseDataCommand.COPY_STUDENT_ART, BaseDataCli.parse(arrayOf("copy-student-art")))
        assertEquals(
            BaseDataCommand.COPY_STUDENT_ART,
            BaseDataCli.parse(arrayOf("copy-student-art", "--mollu.student-art.kind=portrait")),
        )
    }

    @Test
    fun `the art copy command returns 1 without a usable kind and copies the kind it is given`(
        @TempDir storeRoot: Path,
        @TempDir saved: Path,
    ) {
        runImport()
        val students =
            dsl
                .select(STUDENTS.ID)
                .from(STUDENTS)
                .fetch(STUDENTS.ID)
                .map { it!! }
        // Saved files of every kind and a base URL nothing listens on: no run here can reach the
        // internet, and an exit code 1 below is about the kind, not about a missing file.
        for (kind in StudentArtKind.entries) {
            val folder = saved.resolve(kind.prefix).createDirectories()
            for (id in students) {
                folder
                    .resolve(AssetKeys.studentArt(kind, id, TestWebp.bytes(id)).substringAfterLast('/'))
                    .writeBytes(TestWebp.bytes(id))
            }
        }
        val settings =
            arrayOf(
                "--mollu.assets.store=" + storeRoot.toUri(),
                "--mollu.import.schaledb.base-url=http://127.0.0.1:1",
                "--mollu.student-icons.source=" + saved.toUri(),
                "--mollu.student-art.source=" + saved.toUri(),
            )

        for (kind in listOf(null, "", "icon", "memorial", "Collection", "collection,portrait")) {
            val given = listOfNotNull(kind?.let { "--mollu.student-art.kind=$it" }).toTypedArray()

            val code = BaseDataCli.run(BaseDataCommand.COPY_STUDENT_ART, settings + given)

            assertEquals(ImportResult.EXIT_FAILED, code, "kind $kind")
        }
        assertEquals(emptyList(), LocalFolderAssetStore(storeRoot).list(""))

        val code =
            BaseDataCli.run(BaseDataCommand.COPY_STUDENT_ART, settings + "--mollu.student-art.kind=portrait")

        assertEquals(ImportResult.EXIT_OK, code)
        assertEquals(
            students.map { AssetKeys.studentArt(StudentArtKind.PORTRAIT, it, TestWebp.bytes(it)) }.sorted(),
            LocalFolderAssetStore(storeRoot).list(""),
        )
        assertEquals(20, dsl.fetchCount(STUDENTS, STUDENTS.PORTRAIT_KEY.isNotNull))
        assertEquals(0, dsl.fetchCount(STUDENTS, STUDENTS.IMAGE_KEY.isNotNull.or(STUDENTS.COLLECTION_KEY.isNotNull)))
    }

    @Test
    fun `the copy command fills every student's image key from a file source and returns 0`(
        @TempDir storeRoot: Path,
        @TempDir saved: Path,
    ) {
        // BaseDataDbTest empties the tables: import first, so that a 0 means students were copied.
        runImport()
        val students =
            dsl
                .select(STUDENTS.ID)
                .from(STUDENTS)
                .where(STUDENTS.IMAGE_SOURCE_URL.isNotNull)
                .fetch(STUDENTS.ID)
                .map { it!! }
        assertEquals(20, students.size)
        val icons = saved.resolve("students/icon").createDirectories()
        for (id in students) {
            icons
                .resolve(
                    AssetKeys.studentIcon(id, TestWebp.bytes(id)).substringAfterLast('/'),
                ).writeBytes(TestWebp.bytes(id))
        }

        val code =
            BaseDataCli.run(
                BaseDataCommand.COPY_STUDENT_ICONS,
                arrayOf(
                    "--mollu.assets.store=" + storeRoot.toUri(),
                    "--mollu.student-icons.source=" + saved.toUri(),
                ),
            )

        assertEquals(0, code)
        val keys: Map<Int, String?> =
            dsl
                .select(STUDENTS.ID, STUDENTS.IMAGE_KEY)
                .from(STUDENTS)
                .fetch()
                .associate { it.value1()!! to it.value2() }
        assertEquals(students.associateWith { AssetKeys.studentIcon(it, TestWebp.bytes(it)) }, keys)
        assertEquals(
            keys.values.map { it!! }.sorted(),
            LocalFolderAssetStore(storeRoot).list(AssetPrefixes.STUDENT_ICON),
        )
    }

    @Test
    fun `the command imports into the database and returns 0 for a clean run`() {
        val code = BaseDataCli.run(BaseDataCommand.IMPORT_BASE_DATA, args(NO_CORRECTIONS))

        assertEquals(ImportResult.EXIT_OK, code)
        assertEquals(20, dsl.fetchCount(STUDENTS))
        val run = dsl.selectFrom(IMPORT_RUNS).fetchSingle()
        assertEquals(ImportTrigger.COMMAND.code, run.triggeredBy)
        assertEquals(ImportStatus.SUCCEEDED.code, run.status)
    }

    @Test
    fun `the exit code of the import is the command's exit code`() {
        // The plan's arguments: the test corrections file holds a rejected and an orphan correction.
        val code = BaseDataCli.run(BaseDataCommand.IMPORT_BASE_DATA, args("classpath:basedata/corrections-test.json"))
        assertEquals(ImportResult.EXIT_ATTENTION, code)

        val failed =
            BaseDataCli.run(
                BaseDataCommand.IMPORT_BASE_DATA,
                arrayOf(
                    "--mollu.import.source=classpath:basedata/nothing-here/",
                    "--mollu.import.corrections=$NO_CORRECTIONS",
                    "--mollu.import.gimmicks=$TEST_GIMMICKS",
                    "--mollu.import.student-aliases=$NO_ALIASES",
                    "--mollu.import.ex-tags=$NO_EX_TAGS",
                    "--mollu.import.boss-art=$TEST_BOSS_ART",
                ),
            )
        assertEquals(ImportResult.EXIT_FAILED, failed)
        assertEquals(
            listOf(ImportStatus.SUCCEEDED.code, ImportStatus.FAILED.code),
            dsl
                .select(IMPORT_RUNS.STATUS)
                .from(IMPORT_RUNS)
                .orderBy(IMPORT_RUNS.ID)
                .fetch(IMPORT_RUNS.STATUS),
        )
    }

    @Test
    fun `the command context has no web server, no security filters, no sessions and a small pool`() {
        val port = ServerSocket(0).use { it.localPort }

        BaseDataCli.start(args(NO_CORRECTIONS) + "--server.port=$port").use { context ->
            assertFalse(context is WebServerApplicationContext, context.javaClass.name)
            // The security settings are for the web app only (plan step 5, section 4).
            assertEquals(emptyList(), context.getBeanNamesForType(SecurityFilterChain::class.java).toList())
            assertEquals(emptyList(), context.getBeanNamesForType(SessionRepository::class.java).toList())
            val pool = context.getBean(DataSource::class.java) as HikariDataSource
            assertEquals(BaseDataCli.POOL_SIZE, pool.maximumPoolSize)
            assertEquals(TestDatabase.schema, pool.schema)
            // Nothing listens on the port the web app would use.
            ServerSocket(port, 1, InetAddress.getLoopbackAddress()).close()
        }
    }

    private fun args(corrections: String): Array<String> =
        arrayOf(
            "--mollu.import.source=classpath:basedata/schaledb/",
            "--mollu.import.corrections=$corrections",
            "--mollu.import.gimmicks=$TEST_GIMMICKS",
            "--mollu.import.student-aliases=$NO_ALIASES",
            "--mollu.import.ex-tags=$NO_EX_TAGS",
            "--mollu.import.boss-art=$TEST_BOSS_ART",
        )
}
