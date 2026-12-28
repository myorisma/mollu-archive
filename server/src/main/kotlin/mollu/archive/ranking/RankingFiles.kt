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
 * nor to the network; the `.db` is attached read-only. The files are not all alike (research 7), so
 * the reader looks at each file's tables and columns.
 */
class RankingFiles(
    db: Path,
    runs: Path,
) : AutoCloseable {
    private val dbPath = sqlPath(db)
    private val runsPath = sqlPath(runs)
    private val connection: Connection =
        DriverManager.getConnection(
            "jdbc:duckdb:",
            Properties().apply {
                setProperty("threads", "1")
                setProperty("memory_limit", MEMORY_LIMIT)
                setProperty("autoinstall_known_extensions", "false")
                setProperty("autoload_known_extensions", "false")
                setProperty("allowed_paths", "['$dbPath', '$dbPath.wal', '$runsPath']")
                setProperty("enable_external_access", "false")
                setProperty("temp_directory", "")
                setProperty("lock_configuration", "true")
                setProperty("jdbc_stream_results", "true")
            },
        )

    init {
        try {
            connection.createStatement().use { it.execute("attach '$dbPath' as f (read_only)") }
        } catch (e: Exception) {
            connection.close()
            throw e
        }
    }

    /** The `.db`'s tables. */
    val tables: Set<String> by lazy {
        query("select table_name from information_schema.tables where table_catalog = 'f'") { it.getString(1) }.toSet()
    }

    /** Every run's score, index 0 at rank 1. The ranks must run from 1 with no gap. */
    fun scores(): IntArray {
        val rows =
            query("select rank, point from read_parquet('$runsPath') order by rank") {
                it.getLong(1) to
                    it.getLong(2)
            }
        rows.forEachIndexed { index, (rank, _) ->
            if (rank !=
                index + 1L
            ) {
                throw RaidRefusedException("the parquet's ranks have a gap or a repeat at ${index + 1}")
            }
        }
        return IntArray(rows.size) { rows[it].second.toInt() }
    }

    /** 대결전: the armour types of the parquet's score columns, in column order. Empty for 총력전. */
    fun armors(): List<ArmorType> =
        query(
            "select name from parquet_schema('$runsPath') where name like '%\\_point' escape '\\'",
        ) { it.getString(1) }
            .map { RankingManifest.armorType(it.removeSuffix("_point")) }

    /** One armour type's scores, highest first. */
    fun armorScores(armor: ArmorType): IntArray {
        val rows =
            query("select \"${fileName(armor)}_point\" from read_parquet('$runsPath') order by 1 desc") { it.getInt(1) }
        return rows.toIntArray()
    }

    /** 총력전: `difficulty_stats`, or null when the file has none. */
    fun difficultyStats(): List<DifficultyStat>? {
        if ("difficulty_stats" !in tables) return null
        return query(
            "select difficulty_level, run_count, start_rank, end_rank, min_point, max_point from f.difficulty_stats order by start_rank",
        ) {
            DifficultyStat(
                RankingManifest.difficulty(it.getString(1)),
                it.getInt(2),
                it.getInt(3),
                it.getInt(4),
                it.getInt(5),
                it.getInt(6),
            )
        }
    }

    /**
     * 대결전: `combined_difficulty_stats` summed per armour type and difficulty, the positions of its
     * lists taken in [order]; `None` is the null key. Null when the file has none, or when a list's
     * length is not the number of armour types.
     */
    fun combinedCounts(order: List<ArmorType>): Map<ArmorType, Map<Difficulty?, Int>>? {
        if ("combined_difficulty_stats" !in tables) return null
        val wrong =
            query(
                "select count(*) from f.combined_difficulty_stats where len(difficulties) <> ${order.size}",
            ) { it.getLong(1) }
        if (wrong.single() > 0) return null
        val counts = order.associateWith { mutableMapOf<Difficulty?, Int>() }
        query(
            "select i, d, sum(run_count) from (" +
                "select unnest(difficulties) d, generate_subscripts(difficulties, 1) i, run_count " +
                "from f.combined_difficulty_stats) group by all",
        ) { Triple(it.getInt(1), it.getString(2), it.getLong(3).toInt()) }
            .forEach { (position, name, runs) ->
                val difficulty = if (name == NONE) null else RankingManifest.difficulty(name)
                counts.getValue(order[position - 1]).merge(difficulty, runs, Int::plus)
            }
        return counts
    }

    /** The ranks of the runs with teams (`complete_runs`), smallest first. */
    fun teamRanks(): IntArray = query("select rank from f.complete_runs order by rank") { it.getInt(1) }.toIntArray()

    /** The file has the opening skill order: `mulligan` as numbers (old files have a BOOLEAN that is always false). */
    fun hasOpening(armor: ArmorType?): Boolean =
        query(
            "select data_type from information_schema.columns where table_catalog = 'f' " +
                "and table_name = '${studentsTable(armor)}' and column_name = 'mulligan'",
        ) { it.getString(1) }.singleOrNull().let { it != null && it != "BOOLEAN" }

    /** Whether the file has teams for [armor] (null: the 총력전 tables). */
    fun hasTeams(armor: ArmorType?): Boolean = runsTable(armor) in tables && studentsTable(armor) in tables

    /** Every clear with teams for [armor], best rank first, one at a time. */
    fun clears(
        armor: ArmorType?,
        consume: (Clear) -> Unit,
    ) {
        val opening = hasOpening(armor)
        val score = if (armor == null) "c.point" else "c.\"${fileName(armor)}_point\""
        val sql =
            "select c.rank, $score, cast(c.crunid as bigint), r.runid, " +
                "s.sid, cast(s.build as varchar), s.level, s.slot, s.assist, " +
                (if (opening) "s.mulligan" else "null") +
                " from f.${runsTable(armor)} r join f.${studentsTable(armor)} s on s.runid = r.runid " +
                "join f.complete_runs c on cast(c.crunid as bigint) = cast(r.crunid as bigint) " +
                "order by c.rank, c.crunid, r.runid, s.slot"
        connection.createStatement().use { statement ->
            statement.executeQuery(sql).use { rows ->
                var current: Long? = null
                var rank = 0
                var points = 0
                val parties = mutableListOf<Party>()
                var members = mutableListOf<Member>()
                var run: Long? = null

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
                    val clearId = rows.getLong(3)
                    if (clearId != current) {
                        endClear()
                        current = clearId
                        rank = rows.getInt(1)
                        points = rows.getInt(2)
                        run = null
                    }
                    val runId = rows.getLong(4)
                    if (runId != run) {
                        endParty()
                        run = runId
                    }
                    members +=
                        Member(
                            studentId = rows.getInt(5),
                            build = Build.fromFile(rows.getString(6)),
                            level = rows.getInt(7),
                            slot = rows.getInt(8),
                            assist = rows.getBoolean(9),
                            opening = rows.getObject(10)?.let { rows.getInt(10) },
                        )
                }
                endClear()
            }
        }
    }

    /** Every student id with teams for [armor]. */
    fun studentIds(armor: ArmorType?): Set<Int> =
        query("select distinct sid from f.${studentsTable(armor)}") { it.getInt(1) }.toSet()

    override fun close() = connection.close()

    private fun <T> query(
        sql: String,
        row: (ResultSet) -> T,
    ): List<T> =
        connection.createStatement().use { statement ->
            statement.executeQuery(sql).use { rows ->
                buildList { while (rows.next()) add(row(rows)) }
            }
        }

    private fun runsTable(armor: ArmorType?) = if (armor == null) "runs" else "runs_${fileName(armor)}"

    private fun studentsTable(armor: ArmorType?) = if (armor == null) "students" else "students_${fileName(armor)}"

    companion object {
        /** DuckDB's own memory, outside the Java heap (plan 4: the server has 2 GB). */
        const val MEMORY_LIMIT = "256MB"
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
            require('\'' !in text && '"' !in text) { "A ranking file path must not hold quotes: $text" }
            return text
        }
    }
}
