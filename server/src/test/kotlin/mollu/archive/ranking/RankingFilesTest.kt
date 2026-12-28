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

    private fun other(): String {
        val other = dir.resolve("other.parquet")
        DriverManager.getConnection("jdbc:duckdb:").use { c ->
            c.createStatement().use { it.execute("copy (select 1 x) to '${sql(other)}' (format parquet)") }
        }
        return sql(other)
    }

    @Test
    fun `no other file, no write, no setting change`() {
        val other = other()
        files().use { files ->
            assertEquals(12, files.scores().size)
            assertFailsWith<SQLException> { files.query("select * from read_parquet('$other')") { it.getInt(1) } }
            assertFailsWith<SQLException> { files.query("attach '$other' as g") { 0 } }
            assertFailsWith<SQLException> {
                files.query("copy (select 1) to '${sql(dir.resolve("out.csv"))}'") { 0 }
            }
            assertFailsWith<SQLException> {
                files.query(
                    "insert into f.complete_runs values (1, 1, 1) returning 1",
                ) { 0 }
            }
            assertFailsWith<SQLException> { files.query("set enable_external_access = true") { 0 } }
            assertFailsWith<SQLException> { files.query("set memory_limit = '8GB'") { 0 } }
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
                "read_parquet('${sql(dir.resolve("raid1.parquet"))}') has 12 rows, more than 11",
                assertFailsWith<RaidRefusedException> { it.scores() }.message,
            )
        }
        files(maxRows = 12).use { assertEquals(12, it.scores().size) }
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
