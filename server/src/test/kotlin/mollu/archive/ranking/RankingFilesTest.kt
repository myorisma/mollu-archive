package mollu.archive.ranking

import mollu.archive.basedata.ArmorType
import org.junit.jupiter.api.io.TempDir
import java.nio.file.Path
import java.sql.DriverManager
import java.sql.SQLException
import kotlin.test.Test
import kotlin.test.assertContains
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** The file reader's sandbox and checks (plan 3), on small made-up DuckDB files. */
class RankingFilesTest {
    @TempDir
    lateinit var dir: Path

    private var count = 0

    private fun sql(path: Path) = path.toAbsolutePath().toString().replace('\\', '/')

    /** A `.db` with [tables] run in it, and a parquet of [runs] (`select … as crunid, point, rank`). */
    private fun files(
        tables: String = "create table complete_runs (crunid INTEGER, point INTEGER, rank INTEGER)",
        runs: String = "select r::INTEGER crunid, (1000 - r)::INTEGER point, r::INTEGER rank from range(1, 13) t(r)",
        maxRows: Long = RankingFiles.MAX_ROWS,
    ): RankingFiles {
        count++
        val db = dir.resolve("raid$count.db")
        val parquet = dir.resolve("raid$count.parquet")
        DriverManager.getConnection("jdbc:duckdb:${sql(db)}").use { c ->
            c.createStatement().use {
                it.execute(tables)
                it.execute("copy ($runs) to '${sql(parquet)}' (format parquet)")
            }
        }
        return RankingFiles(db, parquet, maxRows)
    }

    @Test
    fun `no other file, no write, no setting change`() {
        val otherParquet = dir.resolve("other.parquet")
        val otherDb = dir.resolve("other.db")
        DriverManager.getConnection("jdbc:duckdb:${sql(otherDb)}").use { c ->
            c.createStatement().use {
                it.execute("create table x (a INTEGER)")
                it.execute("copy (select 1 x) to '${sql(otherParquet)}' (format parquet)")
            }
        }
        val out = dir.resolve("out.csv")
        files().use { files ->
            fun refused(sql: String) = assertFailsWith<SQLException>(sql) { files.execute(sql) }.message!!
            assertEquals(12, files.scores().size)
            assertContains(refused("select * from read_parquet('${sql(otherParquet)}')"), "Permission Error")
            assertContains(refused("attach '${sql(otherDb)}' as g"), "Permission Error")
            assertContains(refused("copy (select 1) to '${sql(out)}'"), "Permission Error")
            assertFalse(out.toFile().exists())
            assertContains(refused("insert into f.complete_runs values (1, 1, 1)"), "read-only")
            assertContains(refused("set enable_external_access = true"), "lock")
            assertContains(refused("set memory_limit = '8GB'"), "lock")
            assertContains(refused("set lock_configuration = false"), "lock")
        }
    }

    @Test
    fun `the reader runs with one thread, its memory limit, no extensions and no temp files`() {
        files().use { files ->
            fun setting(name: String) =
                files.query("select current_setting('$name')::varchar") { it.getString(1) }.single()
            assertEquals("1", setting("threads"))
            assertEquals("244.1 MiB", setting("memory_limit"))
            assertEquals("false", setting("autoinstall_known_extensions"))
            assertEquals("false", setting("autoload_known_extensions"))
            assertEquals("", setting("temp_directory"))
            assertEquals("false", setting("enable_external_access"))
            assertEquals("true", setting("lock_configuration"))
        }
    }

    @Test
    fun `a view is not a table`() {
        val view =
            files(
                "create table complete_runs (crunid INTEGER, point INTEGER, rank INTEGER); " +
                    "create table s (sid INTEGER); create table runs (runid INTEGER, crunid INTEGER); " +
                    "create view students as select * from s",
            )
        view.use {
            assertEquals(setOf("complete_runs", "s", "runs"), it.tables)
            assertFalse(it.hasTeams(null))
            assertEquals(
                "the .db has no table students",
                assertFailsWith<RaidRefusedException> { it.studentIds(null) }.message,
            )
        }
        val noRuns = files("create table x (a INTEGER); create view complete_runs as select 1 crunid, 1 point, 1 rank")
        noRuns.use {
            assertEquals(
                "the .db has no complete_runs table",
                assertFailsWith<RaidRefusedException> { it.tables }.message,
            )
        }
    }

    @Test
    fun `a table or parquet with more rows than the cap is refused before it is read`() {
        files(maxRows = 11).use {
            assertEquals(
                "raid1.parquet has 12 rows, more than 11",
                assertFailsWith<RaidRefusedException> { it.scores() }.message,
            )
        }
        files(maxRows = 12).use { assertEquals(12, it.scores().size) }
        files(runs = "select 1 crunid, 1 point, 1 rank where false").use {
            assertEquals("the parquet has no runs", assertFailsWith<RaidRefusedException> { it.scores() }.message)
        }
        val three =
            "create table complete_runs (crunid INTEGER, point INTEGER, rank INTEGER); " +
                "insert into complete_runs values (1, 3, 1), (2, 2, 2), (3, 1, 3)"
        files(three, maxRows = 12).use { assertEquals(3, it.teamRanks().size) }
        files(three, maxRows = 2).use {
            assertEquals(
                "raid5.db table complete_runs has 3 rows, more than 2",
                assertFailsWith<RaidRefusedException> { it.teamRanks() }.message,
            )
        }
    }

    private val teamTables =
        "create table complete_runs (crunid INTEGER, point INTEGER, rank INTEGER); " +
            "create table runs (runid INTEGER, crunid INTEGER); " +
            "create table students (sid INTEGER, build VARCHAR, level INTEGER, slot INTEGER, assist INTEGER, " +
            "runid INTEGER, mulligan UTINYINT); " +
            "insert into complete_runs values (1, 999, 1); "

    @Test
    fun `a runid or crunid twice cannot count a party in two clears`() {
        val students = "insert into students values (101, 'five', 90, 0, 0, 1, 0), (102, 'five', 90, 1, 1, 1, 0)"

        fun refused(tables: String) =
            files(tables).use { files ->
                assertFailsWith<RaidRefusedException> {
                    files.clears(null) {}
                }.message
            }
        assertEquals(
            "raid1.db table runs has a runid twice",
            refused(
                teamTables +
                    "insert into runs values (1, 1), (1, 2); insert into complete_runs values (2, 998, 2); $students",
            ),
        )
        assertEquals(
            "students joins more rows than it has",
            refused(
                teamTables +
                    "insert into runs values (1, 1); insert into complete_runs values (1, 998, 2), (1, 997, 3); $students",
            ),
        )
    }

    @Test
    fun `an empty level or opening order is allowed, and assist is read as a boolean in SQL`() {
        val tables =
            teamTables +
                "insert into runs values (1, 1); " +
                "insert into students values (101, 'five', null, 0, 0, 1, null), (102, 'UE30', 90, 1, 1, 1, 2)"
        files(tables).use { files ->
            val clears = mutableListOf<Clear>()
            files.clears(null) { clears += it }
            val members =
                clears
                    .single()
                    .parties
                    .single()
                    .members
            assertEquals(listOf(false, true), members.map { it.assist })
            assertEquals(listOf(null, 2), members.map { it.opening })
        }
    }

    @Test
    fun `an empty, too large or rising score is refused, not read as another number`() {
        fun refused(runs: String) =
            files(runs = runs).use { assertFailsWith<RaidRefusedException> { it.scores() }.message }
        assertEquals("a point is empty", refused("select 1 crunid, null::INTEGER point, 1 rank"))
        assertEquals(
            "a point is out of range: 3000000000",
            refused("select 1 crunid, 3000000000::BIGINT point, 1 rank"),
        )
        assertEquals(
            "the parquet's score rises at rank 2",
            refused("select r crunid, (100 + r)::INTEGER point, r::INTEGER rank from range(1, 4) t(r)"),
        )
        assertEquals("the parquet's score at rank 1 is below 0", refused("select 1 crunid, -1 point, 1 rank"))
    }

    @Test
    fun `difficulty counts with an unknown name or a count below 0 are none`() {
        fun counts(rows: String) =
            files(
                "create table complete_runs (crunid INTEGER, point INTEGER, rank INTEGER); " +
                    "create table combined_difficulty_stats (difficulties VARCHAR[], run_count BIGINT); " +
                    "insert into combined_difficulty_stats values $rows",
            ).use { it.combinedCounts(listOf(ArmorType.SPECIAL, ArmorType.LIGHT)) }
        assertEquals(2, counts("(['Insane', 'None'], 2)")!!.getValue(ArmorType.LIGHT)[null])
        assertNull(counts("(['Insane', 'Ultra'], 2)"))
        assertNull(counts("(['Insane', 'Hard'], -1)"))
        assertNull(counts("(['Insane'], 2)"))
        assertNull(counts("(['Insane', null], 2)"))
        assertNull(counts("(['Insane', 'Hard'], 3000000000)"))
    }

    @Test
    fun `difficulty_stats naming an unknown difficulty is none`() {
        val stats =
            "create table complete_runs (crunid INTEGER, point INTEGER, rank INTEGER); " +
                "create table difficulty_stats (difficulty_level VARCHAR, run_count INTEGER, start_rank INTEGER, " +
                "end_rank INTEGER, min_point INTEGER, max_point INTEGER); "
        files(stats + "insert into difficulty_stats values ('Insane', 12, 1, 12, 988, 999)").use {
            assertEquals(1, it.difficultyStats()!!.size)
        }
        files(stats + "insert into difficulty_stats values ('Insane', 12, 1, 12, null, 999)").use {
            assertNull(it.difficultyStats())
        }
        files(stats + "insert into difficulty_stats values ('Ultra', 12, 1, 12, 988, 999)").use {
            assertNull(it.difficultyStats())
        }
        files().use { assertNull(it.difficultyStats()) }
    }

    @Test
    fun `a run with a build we do not know is refused, its name cut for the log`() {
        val tables =
            "create table complete_runs (crunid INTEGER, point INTEGER, rank INTEGER); " +
                "create table runs (runid INTEGER, crunid INTEGER); " +
                "create table students (sid INTEGER, build VARCHAR, level INTEGER, slot INTEGER, assist BOOLEAN, " +
                "runid INTEGER, mulligan BOOLEAN); " +
                "insert into complete_runs values (1, 999, 1); insert into runs values (1, 1); " +
                "insert into students values (101, 'UE90' || chr(10) || repeat('x', 200), 90, 0, false, 1, false)"
        files(tables).use { files ->
            val message = assertFailsWith<RaidRefusedException> { files.clears(null) {} }.message!!
            assertTrue(message.startsWith("unknown build 'UE90xxx"))
            assertContains(message, "…'")
            assertFalse('\n' in message)
        }
    }
}
