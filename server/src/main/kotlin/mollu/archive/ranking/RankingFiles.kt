package mollu.archive.ranking

import mollu.archive.basedata.ArmorType
import mollu.archive.basedata.Difficulty
import java.nio.file.Path
import java.sql.Connection
import java.sql.DriverManager
import java.sql.ResultSet
import java.util.Properties

/** One row of a 총력전 file's `difficulty_stats`. */
data class DifficultyStat(
    val difficulty: Difficulty,
    val runs: Int,
    val rankFrom: Int,
    val rankTo: Int,
    val scoreFrom: Int,
    val scoreTo: Int,
)

/**
 * One raid's two files, read with DuckDB (japan ranking stats plan 3): the `.db` (teams) and the
 * parquet (every run). Opened in memory, with one thread, a memory limit, no extensions and no
 * access to any file but these two (and the `.db`'s write-ahead log name, which DuckDB looks for),
 * nor to the network; the `.db` is attached read-only and the settings are locked. Only base tables
 * are read, never views; every table is counted before it is read, every statement has a time
 * limit, and every value is checked as it is read. The files are not all alike (research 7), so the
 * reader looks at each file's tables and columns. A file that breaks any of this is refused.
 */
class RankingFiles(
    db: Path,
    runs: Path,
    /** The most rows of any one table or of the parquet. */
    private val maxRows: Long = MAX_ROWS,
) : AutoCloseable {
    private val dbPath = sqlPath(db)
    private val runsPath = sqlPath(runs)

    /** The file names for a reason, never their folder. */
    private val dbName = db.fileName.toString()
    private val runsName = runs.fileName.toString()
    private val connection: Connection =
        DriverManager.getConnection("jdbc:duckdb:", Properties().apply { setProperty("jdbc_stream_results", "true") })

    init {
        try {
            // In this order: allowed_paths cannot be set once external access is off, and the lock comes last.
            listOf(
                "set threads = 1",
                "set memory_limit = '$MEMORY_LIMIT'",
                "set autoinstall_known_extensions = false",
                "set autoload_known_extensions = false",
                "set temp_directory = ''",
                "set allowed_paths = ['$dbPath', '$dbPath.wal', '$runsPath']",
                "set enable_external_access = false",
                "attach '$dbPath' as f (read_only)",
                "set lock_configuration = true",
            ).forEach { sql -> statement().use { it.execute(sql) } }
        } catch (e: Exception) {
            connection.close()
            throw e
        }
    }

    /** The `.db`'s base tables. A view is not a table here: it would run a query of the file's own. */
    val tables: Set<String> by lazy {
        query(
            "select table_name from information_schema.tables where table_catalog = 'f' and table_schema = 'main' " +
                "and table_type = 'BASE TABLE'",
        ) { it.text(1, "table name") }
            .toSet()
            .also { if ("complete_runs" !in it) throw RaidRefusedException("the .db has no complete_runs table") }
    }

    /** Every run's score, index 0 at rank 1. The ranks run from 1 with no gap, and no score is above the one before. */
    fun scores(): IntArray {
        val scores = IntArray(cappedParquet().toInt())
        if (scores.isEmpty()) throw RaidRefusedException("the parquet has no runs")
        var index = 0
        each("select rank, point from read_parquet('$runsPath') order by rank") { rows ->
            val rank = rows.int(1, "rank")
            val point = rows.int(2, "point")
            if (index == scores.size || rank != index + 1) {
                throw RaidRefusedException("the parquet's ranks have a gap or a repeat at ${index + 1}")
            }
            if (point < 0) throw RaidRefusedException("the parquet's score at rank $rank is below 0")
            if (index > 0 &&
                point > scores[index - 1]
            ) {
                throw RaidRefusedException("the parquet's score rises at rank $rank")
            }
            scores[index++] = point
        }
        if (index !=
            scores.size
        ) {
            throw RaidRefusedException("the parquet's ranks have a gap or a repeat at ${index + 1}")
        }
        return scores
    }

    /** 대결전: the armour types of the parquet's score columns, in column order. Empty for 총력전. */
    fun armors(): List<ArmorType> =
        query(
            "select name from parquet_schema('$runsPath') where name like '%\\_point' escape '\\'",
        ) { it.text(1, "column") }
            .map { RankingManifest.armorType(it.removeSuffix("_point")) }

    /** One armour type's scores, highest first. */
    fun armorScores(armor: ArmorType): IntArray {
        cappedParquet()
        val column = "${fileName(armor)}_point"
        return query("select \"$column\" from read_parquet('$runsPath') order by 1 desc") { rows ->
            rows.int(1, column).also { if (it < 0) throw RaidRefusedException("a $column is below 0") }
        }.toIntArray()
    }

    /** 총력전: `difficulty_stats`, or null when the file has none, names a difficulty we do not know or has a bad value. */
    fun difficultyStats(): List<DifficultyStat>? {
        if ("difficulty_stats" !in tables) return null
        cappedTable("difficulty_stats", MAX_STAT_ROWS)
        val rows =
            orNone {
                query(
                    "select difficulty_level, run_count, start_rank, end_rank, min_point, max_point " +
                        "from ${table("difficulty_stats")} " +
                        "order by start_rank",
                ) { rows ->
                    RankingManifest.difficultyOrNull(rows.text(1, "difficulty_level"))?.let {
                        DifficultyStat(
                            it,
                            rows.int(2, "run_count"),
                            rows.int(3, "start_rank"),
                            rows.int(4, "end_rank"),
                            rows.int(5, "min_point"),
                            rows.int(6, "max_point"),
                        )
                    }
                }
            } ?: return null
        return if (rows.any { it == null }) null else rows.filterNotNull()
    }

    /**
     * 대결전: `combined_difficulty_stats` summed per armour type and difficulty, the positions of its
     * lists taken in [order]; `None` is the null key. Null when the file has none, a list's length
     * is not the number of armour types, a name is empty or not a difficulty we know, or a count is
     * empty, below 0 or too large.
     */
    fun combinedCounts(order: List<ArmorType>): Map<ArmorType, Map<Difficulty?, Int>>? {
        if ("combined_difficulty_stats" !in tables) return null
        cappedTable("combined_difficulty_stats", MAX_STAT_ROWS)
        val wrong =
            query(
                "select count(*) from f.combined_difficulty_stats " +
                    "where len(difficulties) is distinct from ${order.size} or run_count is null or run_count < 0",
            ) { it.long(1, "count") }
        if (wrong.single() > 0) return null
        val counts = order.associateWith { mutableMapOf<Difficulty?, Long>() }
        val rows =
            orNone {
                query(
                    "select i, d, sum(run_count) from (" +
                        "select unnest(difficulties) d, generate_subscripts(difficulties, 1) i, run_count " +
                        "from f.combined_difficulty_stats) group by all",
                ) { Triple(it.int(1, "position"), it.text(2, "difficulty"), it.long(3, "run_count")) }
            } ?: return null
        for ((position, name, runs) in rows) {
            val difficulty = if (name == NONE) null else RankingManifest.difficultyOrNull(name) ?: return null
            counts.getValue(order[position - 1]).merge(difficulty, runs, Long::plus)
        }
        // More runs than any parquet may hold is no count we can use; below it no sum wraps an Int.
        if (counts.values.any { it.values.sum() > maxRows }) return null
        return counts.mapValues { (_, byDifficulty) -> byDifficulty.mapValues { it.value.toInt() } }
    }

    /** The ranks of the runs with teams (`complete_runs`), smallest first. */
    fun teamRanks(): IntArray {
        cappedTable("complete_runs")
        return query("select rank from f.complete_runs order by rank") { it.int(1, "rank") }.toIntArray()
    }

    /** The file has the opening skill order: `mulligan` as numbers (old files have a BOOLEAN that is always false). */
    fun hasOpening(armor: ArmorType?): Boolean =
        query(
            "select data_type from information_schema.columns where table_catalog = 'f' and table_schema = 'main' " +
                "and table_name = '${studentsTable(armor)}' and column_name = 'mulligan'",
        ) { it.text(1, "data type") }.singleOrNull().let { it != null && it != "BOOLEAN" }

    /** The rows of the runs table for [armor] (null: 총력전). */
    fun runCount(armor: ArmorType?): Long = cappedTable(runsTable(armor))

    /** Whether the file has teams for [armor] (null: the 총력전 tables). */
    fun hasTeams(armor: ArmorType?): Boolean = runsTable(armor) in tables && studentsTable(armor) in tables

    /** Every clear with teams for [armor], best rank first, one at a time. */
    fun clears(
        armor: ArmorType?,
        consume: (Clear) -> Unit,
    ) {
        cappedTable("complete_runs")
        val students = cappedTable(studentsTable(armor), MAX_STUDENT_ROWS)
        // A runid on two crunids would count its party in two clears.
        val (runs, distinct) =
            query("select count(*), count(distinct runid) from ${table(runsTable(armor))}") {
                it.long(1, "count") to it.long(2, "count")
            }.single()
        if (runs >
            maxRows
        ) {
            throw RaidRefusedException("$dbName table ${runsTable(armor)} has $runs rows, more than $maxRows")
        }
        if (runs != distinct) throw RaidRefusedException("$dbName table ${runsTable(armor)} has a runid twice")
        val opening = hasOpening(armor)
        val score = if (armor == null) "c.point" else "c.\"${fileName(armor)}_point\""
        val sql =
            "select c.rank, $score, cast(c.crunid as bigint), r.runid, " +
                "s.sid, cast(s.build as varchar), s.slot, cast(s.assist as boolean), " +
                (if (opening) "s.mulligan" else "null") +
                " from f.${runsTable(armor)} r join f.${studentsTable(armor)} s on s.runid = r.runid " +
                "join f.complete_runs c on cast(c.crunid as bigint) = cast(r.crunid as bigint) " +
                "order by c.rank, c.crunid, r.runid, s.slot"
        statement().use { statement ->
            statement.executeQuery(sql).use { rows ->
                var current: Long? = null
                var rank = 0
                var points = 0
                val parties = mutableListOf<Party>()
                var members = mutableListOf<Member>()
                var run: Long? = null
                var read = 0L
                var inClear = 0

                fun endParty() {
                    if (members.isNotEmpty()) parties += Party(members)
                    members = mutableListOf()
                }

                fun endClear() {
                    endParty()
                    if (parties.isNotEmpty()) consume(Clear(rank, points, parties.toList()))
                    parties.clear()
                }
                while (rows.next()) {
                    // A runid or crunid twice multiplies the joined rows past the cap of the tables.
                    if (++read >
                        students
                    ) {
                        throw RaidRefusedException("${studentsTable(armor)} joins more rows than it has")
                    }
                    val clearId = rows.long(3, "crunid")
                    if (clearId != current) {
                        endClear()
                        current = clearId
                        inClear = 0
                        rank = rows.int(1, "rank")
                        points = rows.int(2, "point")
                        run = null
                    }
                    // One crafted clear could hold the whole table before the cap on sets is reached.
                    if (++inClear > MAX_CLEAR_MEMBERS) {
                        throw RaidRefusedException(
                            "a clear in ${runsTable(armor)} has more than $MAX_CLEAR_MEMBERS students",
                        )
                    }
                    val runId = rows.long(4, "runid")
                    if (runId != run) {
                        endParty()
                        run = runId
                    }
                    members +=
                        Member(
                            studentId = rows.int(5, "sid"),
                            build = Build.fromFile(rows.text(6, "build")),
                            slot = rows.int(7, "slot"),
                            assist = rows.bool(8, "assist"),
                            opening = if (opening) rows.intOrNull(9, "mulligan") else null,
                        )
                }
                endClear()
            }
        }
    }

    /** Every student id with teams for [armor]. */
    fun studentIds(armor: ArmorType?): Set<Int> {
        cappedTable(studentsTable(armor), MAX_STUDENT_ROWS)
        return query("select distinct sid from f.${studentsTable(armor)}") { it.int(1, "sid") }.toSet()
    }

    override fun close() = connection.close()

    /** Runs one query through the reader's own locked connection. */
    internal fun <T> query(
        sql: String,
        row: (ResultSet) -> T,
    ): List<T> =
        statement().use { statement ->
            statement.executeQuery(sql).use { rows ->
                buildList { while (rows.next()) add(row(rows)) }
            }
        }

    /** Runs one statement through the reader's own locked connection (the sandbox tests). */
    internal fun execute(sql: String) {
        statement().use { it.execute(sql) }
    }

    private fun statement() = connection.createStatement().apply { queryTimeout = QUERY_SECONDS }

    /** `f.<name>`, refused unless it is one of the `.db`'s base tables. */
    private fun table(name: String): String {
        if (name !in tables) throw RaidRefusedException("the .db has no table $name")
        return "f.$name"
    }

    private fun cappedParquet() = capped("read_parquet('$runsPath')", runsName)

    private fun cappedTable(
        name: String,
        cap: Long = maxRows,
    ) = capped(table(name), "$dbName table $name", cap)

    /** The rows of [from], refused above the cap. [label] names it in the reason, never with its path. */
    private fun capped(
        from: String,
        label: String,
        cap: Long = maxRows,
    ): Long {
        val rows = query("select count(*) from $from") { it.long(1, "count") }.single()
        if (rows > cap) throw RaidRefusedException("$label has $rows rows, more than $cap")
        return rows
    }

    /** Runs [sql] and hands each row to [row], keeping nothing. */
    private fun each(
        sql: String,
        row: (ResultSet) -> Unit,
    ) = statement().use { statement -> statement.executeQuery(sql).use { rows -> while (rows.next()) row(rows) } }

    /** A difficulty table with an empty or too large value is no difficulty, not a refused raid (plan 7). */
    private fun <T> orNone(read: () -> T): T? =
        try {
            read()
        } catch (_: RaidRefusedException) {
            null
        }

    private fun runsTable(armor: ArmorType?) = if (armor == null) "runs" else "runs_${fileName(armor)}"

    private fun studentsTable(armor: ArmorType?) = if (armor == null) "students" else "students_${fileName(armor)}"

    companion object {
        /** DuckDB's own memory, outside the Java heap (plan 4: the server has 2 GB). */
        const val MEMORY_LIMIT = "256MB"

        /**
         * The most rows one table or the parquet may have. The largest sample has 284,374 runs and
         * about 350,000 students rows; what is read sits on the Java heap, outside DuckDB's limit,
         * and must fit a 256 MB heap.
         */
        const val MAX_ROWS = 600_000L

        /** The most rows of a students table: read as a stream, never held whole (the largest sample has about 350,000). */
        const val MAX_STUDENT_ROWS = 3_000_000L

        /** Students in one clear: at most 120 in the sample files (20 parties), five times that here. */
        const val MAX_CLEAR_MEMBERS = 600

        /** The most rows of a difficulty table: one per difficulty, or per combination of three (8^3). */
        const val MAX_STAT_ROWS = 5_000L

        /** The time limit of one statement. It does not cover fetching a streamed result. */
        const val QUERY_SECONDS = 60
        private const val NONE = "None"

        /** `Light`, `Elastic`: the armour type as the files write it in table and column names. */
        fun fileName(armor: ArmorType): String = armor.name.lowercase().replaceFirstChar { it.uppercase() }

        private fun sqlPath(path: Path): String {
            val text =
                path
                    .toAbsolutePath()
                    .normalize()
                    .toString()
                    .replace('\\', '/')
            require('\'' !in text && '"' !in text) { "A ranking file path must not hold quotes" }
            return text
        }

        private fun ResultSet.long(
            index: Int,
            what: String,
        ): Long {
            val value = getLong(index)
            if (wasNull()) throw RaidRefusedException("a $what is empty")
            return value
        }

        private fun ResultSet.int(
            index: Int,
            what: String,
        ): Int {
            val value = long(index, what)
            if (value !in Int.MIN_VALUE..Int.MAX_VALUE) throw RaidRefusedException("a $what is out of range: $value")
            return value.toInt()
        }

        private fun ResultSet.intOrNull(
            index: Int,
            what: String,
        ): Int? = if (getObject(index) == null) null else int(index, what)

        private fun ResultSet.bool(
            index: Int,
            what: String,
        ): Boolean {
            val value = getBoolean(index)
            if (wasNull()) throw RaidRefusedException("a $what is empty")
            return value
        }

        private fun ResultSet.text(
            index: Int,
            what: String,
        ): String = getString(index) ?: throw RaidRefusedException("a $what is empty")
    }
}
