package mollu.archive.ranking

import com.sun.net.httpserver.HttpServer
import org.jooq.DSLContext
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.extension.ExtendWith
import org.junit.jupiter.api.io.TempDir
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.DefaultApplicationArguments
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.boot.test.system.CapturedOutput
import org.springframework.boot.test.system.OutputCaptureExtension
import java.net.InetSocketAddress
import java.nio.file.Files
import java.nio.file.Path
import java.sql.DriverManager
import java.time.Clock
import java.time.Duration
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneOffset
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNotNull
import kotlin.test.assertNull

/**
 * The `import-ranking-stats` run over a folder of small made-up files (plan 4): what is fetched, what
 * is tried again and what is kept of each try. A raid that would be fetched when it must not be fails
 * the run, because its files are taken out of the folder first.
 */
@SpringBootTest
@ExtendWith(OutputCaptureExtension::class)
class RankingImportRunTest {
    @Autowired
    lateinit var dsl: DSLContext

    @Autowired
    lateinit var run: RankingImportRun

    @TempDir
    lateinit var dir: Path

    private val pauses = mutableListOf<Duration>()
    private val asked = mutableListOf<Pair<String, RankingDownload?>>()

    @BeforeEach
    fun rows() {
        cleanUp()
        dsl.execute(
            "insert into bosses (key, external_id, origin, name, supports_total_assault, supports_grand_assault, " +
                "armor_type, created_at, updated_at) values ('chesed', null, 'manual', '랭킹런보스', true, true, 'heavy', " +
                "now(), now()) on conflict do nothing",
        )
        for ((display, day) in listOf("43" to "2022-12-07", "44" to "2022-12-21", "90" to "2026-12-16")) {
            dsl.execute(
                "insert into seasons (region, content, external_id, season_display, boss_key, terrain, starts_at, " +
                    "ends_at, origin, source, created_at, updated_at) values ('jp', 'total_assault', null, ?, " +
                    "'chesed', " +
                    "'indoor', cast(? as timestamptz), cast(? as timestamptz) + interval '7 days', 'manual', $OURS, " +
                    "now(), now())",
                display,
                "${day}T04:00:00Z",
                "${day}T04:00:00Z",
            )
        }
        for (id in listOf(201, 202)) student(id)
    }

    @AfterEach
    fun cleanUp() {
        dsl.execute("delete from ranking_raid_attempts")
        dsl.execute("delete from ranking_raids where season_id in (select id from seasons where source = $OURS)")
        dsl.execute("delete from seasons where source = $OURS")
        dsl.execute("delete from bosses where key = 'chesed' and name = '랭킹런보스'")
        dsl.execute("delete from students where name like '랭킹런%'")
    }

    private fun student(id: Int) =
        dsl.execute(
            "insert into students (id, origin, name, role, attack_type, defense_type, released_jp, released_global, " +
                "created_at, updated_at) values (?, 'manual', ?, 'striker', 'mystic', 'light', true, true, " +
                "now(), now()) on conflict do nothing",
            id,
            "랭킹런$id",
        )

    private val source get() = dir.resolve("source")

    /** The manifest lists these raids (season number to date); [files] of them get their two files. */
    private fun manifest(
        raids: Map<String, String>,
        files: Set<String> = raids.keys,
        teamStudent: Int = 202,
        clears: Int = 1,
    ) {
        Files.createDirectories(source.resolve("JP"))
        val entries =
            raids.entries.joinToString(",") { (season, date) ->
                """{"internal": "Chesed_Indoor", "season": "$season", "date": "$date", "terrain": "Indoor",
                 "type": "Total Assault", "source": "herdatasam", "db": "JP/$date.db",
                 "unfiltered_runs": "JP/${date}_unfiltered_runs.parquet"}"""
            }
        Files.writeString(source.resolve("manifest.json"), """{"databases": {"JP": [$entries]}}""")
        for ((season, date) in raids) {
            val db = source.resolve("JP/$date.db")
            val parquet = source.resolve("JP/${date}_unfiltered_runs.parquet")
            Files.deleteIfExists(db)
            Files.deleteIfExists(parquet)
            if (season in files) write(db, parquet, teamStudent, clears)
        }
    }

    private fun write(
        db: Path,
        parquet: Path,
        teamStudent: Int,
        clears: Int,
    ) = DriverManager.getConnection("jdbc:duckdb:${sql(db)}").use { c ->
        c.createStatement().use {
            it.execute("create table complete_runs (crunid INTEGER, point INTEGER, rank INTEGER)")
            it.execute("create table runs (runid UINTEGER, crunid UINTEGER)")
            it.execute(
                "create table students (sid INTEGER, build ENUM('one', 'two', 'three', 'four', 'five', 'UE30', " +
                    "'UE40', 'UE50', 'UE60'), level UTINYINT, slot UTINYINT, assist BOOLEAN, runid UINTEGER, mulligan BOOLEAN)",
            )
            // Ranks 1 to [clears] with teams: run r of clear r, students 201 and [teamStudent].
            it.execute("insert into complete_runs select r * 7, 100000 - r, r from range(1, ${clears + 1}) t(r)")
            it.execute("insert into runs select r, r * 7 from range(1, ${clears + 1}) t(r)")
            it.execute(
                "insert into students select 201, 'five', 90, 0, false, r, false from range(1, ${clears + 1}) t(r) " +
                    "union all select $teamStudent, 'four', 90, 1, false, r, false from range(1, ${clears + 1}) t(r)",
            )
            it.execute(
                "copy (select (r * 7)::INTEGER crunid, (100000 - r)::INTEGER point, r::INTEGER rank " +
                    "from range(1, ${maxOf(clears, 12) + 1}) t(r)) " +
                    "to '${sql(parquet)}' (format parquet)",
            )
        }
    }

    private fun sql(path: Path) = path.toAbsolutePath().toString().replace('\\', '/')

    /**
     * The folder, with the conditional requests of a re-ask answered as [notModified] says; [answer]
     * answers (or throws) for a path in place of the folder when it gives a result.
     */
    private fun folder(
        notModified: Boolean = false,
        answer: (String, RankingDownload?) -> Fetched? = { _, _ -> null },
    ) = object : RankingSource {
        val folder = FolderRankingSource(source)

        override fun manifest() = folder.manifest()

        override fun file(
            path: String,
            into: Path,
            since: RankingDownload?,
        ): Fetched {
            asked += path to since
            answer(path, since)?.let { return it }
            return if (since != null && notModified) Fetched.NotModified else folder.file(path, into, since)
        }
    }

    private fun go(
        options: RankingRunOptions = RankingRunOptions(),
        at: String = "2026-12-28T00:00:00Z",
        source: RankingSource = folder(),
        available: () -> Long? = { null },
    ) = run.run(options, source, Clock.fixed(Instant.parse(at), ZoneOffset.UTC), { pauses += it }, temp, available)

    private val temp get() = Files.createDirectories(dir.resolve("temp"))

    private fun attempt(date: String) =
        dsl.fetchOne("select * from ranking_raid_attempts where start_date = cast(? as date)", date)

    private fun stored(display: String) =
        dsl.fetchValue(
            "select count(*) from ranking_raids r join seasons s on s.id = r.season_id where s.source = $OURS " +
                "and s.season_display = ?",
            display,
        ) == 1L

    @Test
    fun `a first run stores what matches, keeps the rest with a reason and pauses between files`() {
        manifest(mapOf("S43" to "20221207", "S77" to "20230101"), files = setOf("S43"))
        assertEquals(RankingImportRun.EXIT_ATTENTION, go())
        assert(stored("43"))
        assertEquals("stored", attempt("2022-12-07")!!.get("outcome"))
        assertEquals(false, attempt("2022-12-07")!!.get("new_to_manifest"))
        val noMatch = attempt("2023-01-01")!!
        assertEquals("no_match", noMatch.get("outcome"))
        assertEquals("0 seasons start on 2023-01-01", noMatch.get("reason"))
        // No match is not fetched: only the two files of S43, five seconds apart.
        assertEquals(listOf("JP/20221207.db", "JP/20221207_unfiltered_runs.parquet"), asked.map { it.first })
        assertEquals(listOf(Duration.ofSeconds(5)), pauses)
        assertEquals(emptyList(), Files.list(temp).use { it.toList() })
    }

    @Test
    fun `a run removes what a killed run left in the temp folder`() {
        val old = Files.createDirectories(temp.resolve("mollu-ranking-123"))
        Files.writeString(old.resolve("20221207.db"), "half")
        Files.writeString(temp.resolve("other.txt"), "kept")
        manifest(mapOf("S43" to "20221207"))
        assertEquals(RankingImportRun.EXIT_OK, go())
        assertEquals(listOf("other.txt"), Files.list(temp).use { it.map { p -> p.fileName.toString() }.toList() })
    }

    @Test
    fun `the next run fetches nothing unchanged and tries a raid with no match from the manifest only`() {
        manifest(mapOf("S43" to "20221207", "S77" to "20230101"), files = setOf("S43"))
        go()
        manifest(mapOf("S43" to "20221207", "S77" to "20230101"), files = emptySet())
        asked.clear()
        assertEquals(RankingImportRun.EXIT_OK, go())
        assertEquals(emptyList(), asked)
        assertEquals("no_match", attempt("2023-01-01")!!.get("outcome"))
    }

    @Test
    fun `a changed entry is fetched again, and --season takes one raid whatever its last outcome`() {
        manifest(mapOf("S43" to "20221207"))
        go()
        asked.clear()
        assertEquals(RankingImportRun.EXIT_OK, go(RankingRunOptions(season = LocalDate.of(2022, 12, 7))))
        assertEquals(2, asked.size)
        Files.writeString(
            source.resolve("manifest.json"),
            Files.readString(source.resolve("manifest.json")).replace("\"Indoor\",", "\"Indoor\", \"label\": \"new\","),
        )
        asked.clear()
        go()
        assertEquals(2, asked.size)
        assertEquals(RankingImportRun.EXIT_FAILED, go(RankingRunOptions(season = LocalDate.of(2022, 1, 1))))
    }

    @Test
    fun `--limit fetches at most that many raids, newest first`() {
        manifest(mapOf("S43" to "20221207", "S44" to "20221221"))
        assertEquals(RankingImportRun.EXIT_OK, go(RankingRunOptions(limit = 1)))
        assert(stored("44"))
        assert(!stored("43"))
        go(RankingRunOptions(limit = 1))
        assert(stored("43"))
    }

    @Test
    fun `unknown students are fetched again only once our student table has them`() {
        manifest(mapOf("S43" to "20221207"), teamStudent = 203)
        assertEquals(RankingImportRun.EXIT_ATTENTION, go())
        val first = attempt("2022-12-07")!!
        assertEquals("unknown_students", first.get("outcome"))
        assertEquals(listOf(203), (first.get("unknown_students") as Array<*>).toList())
        asked.clear()
        go()
        assertEquals(emptyList(), asked)
        student(203)
        assertEquals(RankingImportRun.EXIT_OK, go())
        assert(stored("43"))
    }

    @Test
    fun `a refused raid stays refused until its entry changes or it is asked for by hand`() {
        manifest(mapOf("S43" to "20221207"))
        Files.writeString(source.resolve("JP/20221207.db"), "not a database")
        assertEquals(RankingImportRun.EXIT_ATTENTION, go())
        assertEquals("refused", attempt("2022-12-07")!!.get("outcome"))
        asked.clear()
        go()
        assertEquals(emptyList(), asked)
        // By hand: fetched again whatever its last outcome.
        go(RankingRunOptions(season = LocalDate.of(2022, 12, 7)))
        assertEquals(2, asked.size)
        // A changed entry: fetched again too.
        changeEntry()
        asked.clear()
        go()
        assertEquals(2, asked.size)
    }

    private fun changeEntry() =
        Files.writeString(
            source.resolve("manifest.json"),
            Files.readString(source.resolve("manifest.json")).replace("\"Indoor\",", "\"Indoor\", \"label\": \"new\","),
        )

    @Test
    fun `a failed import again keeps what was stored for the raid`() {
        manifest(mapOf("S43" to "20221207"))
        go()
        Files.writeString(source.resolve("JP/20221207.db"), "not a database")
        changeEntry()
        assertEquals(RankingImportRun.EXIT_ATTENTION, go())
        assertEquals("refused", attempt("2022-12-07")!!.get("outcome"))
        assert(stored("43"))
    }

    @Test
    fun `one raid's unexpected failure does not stop the others`() {
        manifest(mapOf("S43" to "20221207", "S44" to "20221221"))
        val source =
            folder { path, _ ->
                if (path == "JP/20221221.db") throw IllegalStateException("lost the connection") else null
            }
        assertEquals(RankingImportRun.EXIT_FAILED, go(source = source))
        assertNull(attempt("2022-12-21"))
        assert(stored("43"))
    }

    @Test
    fun `a 304 to a request with no condition fails that raid only`() {
        manifest(mapOf("S43" to "20221207", "S44" to "20221221"))
        val source = folder { path, _ -> if (path == "JP/20221221.db") Fetched.NotModified else null }
        assertEquals(RankingImportRun.EXIT_FAILED, go(source = source))
        assertNull(attempt("2022-12-21"))
        assert(stored("43"))
    }

    @Test
    fun `another run holding the lock ends this one with failure`() {
        manifest(mapOf("S43" to "20221207"))
        dsl.connection { connection ->
            val other =
                org.jooq.impl.DSL
                    .using(connection)
            other.fetchValue("select pg_advisory_lock(hashtext('mollu.ranking:' || current_schema()))")
            try {
                assertEquals(RankingImportRun.EXIT_FAILED, go())
                assertEquals(emptyList(), asked)
            } finally {
                other.fetchValue("select pg_advisory_unlock(hashtext('mollu.ranking:' || current_schema()))")
            }
        }
    }

    @Test
    fun `--season on a raid with no match names the reason`() {
        manifest(mapOf("S77" to "20230101"), files = emptySet())
        go()
        assertEquals(RankingImportRun.EXIT_ATTENTION, go(RankingRunOptions(season = LocalDate.of(2023, 1, 1))))
    }

    @Test
    fun `an escaped backslash before u0000 is not a NUL`() {
        manifest(mapOf("S43" to "20221207"))
        Files.writeString(
            source.resolve("manifest.json"),
            Files
                .readString(
                    source.resolve("manifest.json"),
                ).replace("\"Indoor\",", "\"Indoor\", \"label\": \"a\\\\u0000b\","),
        )
        assertEquals(RankingImportRun.EXIT_OK, go())
        assert(stored("43"))
        asked.clear()
        assertEquals(RankingImportRun.EXIT_OK, go())
        assertEquals(emptyList(), asked)
    }

    @Test
    fun `a NUL in an entry refuses that raid and the run goes on`() {
        manifest(mapOf("S43" to "20221207", "S77" to "20230101"))
        Files.writeString(
            source.resolve("manifest.json"),
            Files
                .readString(
                    source.resolve("manifest.json"),
                ).replace("\"Indoor\",", "\"Indoor\", \"label\": \"a\\u0000b\","),
        )
        assertEquals(RankingImportRun.EXIT_ATTENTION, go())
        assertEquals("refused", attempt("2022-12-07")!!.get("outcome"))
        assertEquals("no_match", attempt("2023-01-01")!!.get("outcome"))
        asked.clear()
        go()
        assertEquals(emptyList(), asked)
    }

    @Test
    fun `a manifest entry left out is logged and does not change the exit code`() {
        manifest(mapOf("S43" to "20221207"))
        Files.writeString(
            source.resolve("manifest.json"),
            Files
                .readString(
                    source.resolve("manifest.json"),
                ).replace("[{", "[{\"type\": \"Joint Firing Drill\", \"season\": \"S1\"}, {"),
        )
        assertEquals(RankingImportRun.EXIT_OK, go())
    }

    /**
     * The folder served by a fake server on this machine; a path in [statuses] gets that status
     * instead. Returns the source to pass to the run.
     */
    private fun served(statuses: Map<String, Int>): RankingSource {
        val server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0)
        server.createContext("/v2/") { exchange ->
            exchange.use {
                val path = it.requestURI.path.removePrefix("/v2/")
                asked += path to null
                val status = statuses[path]
                if (status != null) {
                    it.sendResponseHeaders(status, -1)
                } else {
                    val body = Files.readAllBytes(source.resolve(path))
                    it.sendResponseHeaders(200, body.size.toLong())
                    it.responseBody.write(body)
                }
            }
        }
        server.start()
        servers += server
        return HttpRankingSource("http://127.0.0.1:${server.address.port}/v2/")
    }

    private val servers = mutableListOf<HttpServer>()

    @AfterEach
    fun stopServers() = servers.forEach { it.stop(0) }

    private val three = mapOf("S43" to "20221207", "S44" to "20221221", "S90" to "20261216")

    @Test
    fun `a 404 or 410 keeps the raid as refused and the run goes on`() {
        manifest(three)
        val code = go(source = served(mapOf("JP/20261216.db" to 404, "JP/20221221_unfiltered_runs.parquet" to 410)))
        assertEquals(RankingImportRun.EXIT_ATTENTION, code)
        assertEquals("HTTP 404", attempt("2026-12-16")!!.get("reason"))
        assertEquals("HTTP 410", attempt("2022-12-21")!!.get("reason"))
        assert(stored("43"))
        asked.clear()
        go(source = served(emptyMap()))
        assertEquals(listOf("manifest.json"), asked.map { it.first })
    }

    @Test
    fun `a 403 keeps the raid as refused and ends the run at once`() {
        manifest(three)
        assertEquals(RankingImportRun.EXIT_FAILED, go(source = served(mapOf("JP/20261216.db" to 403))))
        assertEquals("HTTP 403", attempt("2026-12-16")!!.get("reason"))
        assertNull(attempt("2022-12-21"))
        go(source = served(emptyMap()))
        assert(stored("44"))
        assert(!stored("90"))
    }

    @Test
    fun `a 429 ends the run at once and keeps nothing`() {
        manifest(three)
        assertEquals(
            RankingImportRun.EXIT_FAILED,
            go(source = served(mapOf("JP/20261216_unfiltered_runs.parquet" to 429))),
        )
        assertNull(attempt("2026-12-16"))
        assertNull(attempt("2022-12-21"))
    }

    @Test
    fun `a 5xx keeps nothing of that raid and the run goes on`() {
        manifest(three)
        assertEquals(RankingImportRun.EXIT_FAILED, go(source = served(mapOf("JP/20261216.db" to 503))))
        assertNull(attempt("2026-12-16"))
        assert(stored("44"))
        go(source = served(emptyMap()))
        assert(stored("90"))
    }

    @Test
    fun `a manifest that cannot be fetched ends the run with failure`(output: CapturedOutput) {
        manifest(three)
        for (status in listOf(403, 404)) {
            assertEquals(RankingImportRun.EXIT_FAILED, go(source = served(mapOf("manifest.json" to status))))
        }
        assertEquals(0, dsl.fetchCount(dsl.selectFrom("ranking_raid_attempts")))
        // The app writes one ERROR line per run, the last of it: the reason is a WARN line above it.
        val errors = output.out.lines().filter { " ERROR " in it }
        assertEquals(2, errors.size)
        assert(errors.all { it.endsWith("import-ranking-stats: ended with exit 1") })
        assert(output.out.contains("the manifest could not be fetched: manifest.json: HTTP 403"))
    }

    @Test
    fun `a file missing at the source fails the run and stores no attempt`() {
        manifest(mapOf("S43" to "20221207"), files = emptySet())
        assertEquals(RankingImportRun.EXIT_FAILED, go())
        assertNull(attempt("2022-12-07"))
    }

    @Test
    fun `a recent raid is asked for once more 7 days after it was first stored`() {
        manifest(mapOf("S90" to "20261216"))
        go(at = "2026-12-20T00:00:00Z")
        assertEquals(true, attempt("2026-12-16")!!.get("new_to_manifest"))
        asked.clear()
        go(at = "2026-12-26T23:00:00Z")
        assertEquals(emptyList(), asked)
        assertEquals(RankingImportRun.EXIT_OK, go(at = "2026-12-27T00:00:00Z", source = folder(notModified = true)))
        assertEquals(2, asked.size)
        assert(asked.all { it.second != null })
        assertNotNull(attempt("2026-12-16")!!.get("reasked_at"))
        asked.clear()
        go(at = "2027-01-10T00:00:00Z")
        assertEquals(emptyList(), asked)
    }

    @Test
    fun `a re-ask with one file changed fetches the other whole and stores the raid again`() {
        manifest(mapOf("S90" to "20261216"))
        go(at = "2026-12-20T00:00:00Z")
        asked.clear()
        val source = folder { path, since -> if (since != null && path.endsWith(".db")) Fetched.NotModified else null }
        assertEquals(RankingImportRun.EXIT_OK, go(at = "2026-12-27T00:00:00Z", source = source))
        assertEquals(
            listOf("JP/20261216.db" to true, "JP/20261216_unfiltered_runs.parquet" to true, "JP/20261216.db" to false),
            asked.map { it.first to (it.second != null) },
        )
        assertNotNull(attempt("2026-12-16")!!.get("reasked_at"))
        assert(stored("90"))
    }

    @Test
    fun `a re-ask that is refused is not asked again`() {
        manifest(mapOf("S90" to "20261216"))
        go(at = "2026-12-20T00:00:00Z")
        Files.writeString(source.resolve("JP/20261216.db"), "not a database")
        assertEquals(RankingImportRun.EXIT_ATTENTION, go(at = "2026-12-27T00:00:00Z"))
        assertNotNull(attempt("2026-12-16")!!.get("reasked_at"))
        assert(stored("90"))
    }

    @Test
    fun `--clear deletes every ranking row and every attempt`() {
        manifest(mapOf("S43" to "20221207"))
        go()
        assertEquals(RankingImportRun.EXIT_OK, go(RankingRunOptions(clear = true)))
        assert(!stored("43"))
        assertNull(attempt("2022-12-07"))
    }

    @Test
    fun `the options are read from the command line and wrong ones are refused`() {
        fun of(vararg args: String) = RankingRunOptions.of(DefaultApplicationArguments(*args))
        assertEquals(
            RankingRunOptions(season = LocalDate.of(2026, 12, 16), limit = 10, folder = Path.of("copies")),
            of("--season=20261216", "--limit=10", "--source=copies", "--spring.main.banner-mode=off"),
        )
        assertEquals(RankingRunOptions(clear = true), of("--clear"))
        for (wrong in listOf(
            arrayOf("--season=2026-12-16"),
            arrayOf("--limit=0"),
            arrayOf("--clear", "--limit=1"),
            arrayOf("--seasons=1"),
        )) {
            assertFailsWith<IllegalArgumentException> { of(*wrong) }
        }
    }

    /** What ends the process (an exit on OutOfMemoryError, the unit's time limit): no catch of the raid runs. */
    private class Killed : Error("the process ended")

    /** The folder, with every fetch of the raid starting [date] answered by [fail]. */
    private fun failing(
        date: String,
        fail: () -> Nothing,
    ) = folder { path, _ -> if (path.startsWith("JP/$date")) fail() else null }

    private fun failures(date: String) = attempt(date)!!.get("failures") as Int

    private fun errors(output: CapturedOutput) = output.out.lines().filter { " ERROR " in it }

    @Test
    fun `the count is written before the work, so a run that ends the process keeps it`() {
        manifest(mapOf("S90" to "20261216"))
        assertEquals(RankingImportRun.EXIT_FAILED, go(source = failing("20261216") { throw Killed() }))
        val row = attempt("2026-12-16")!!
        assertNull(row.get("outcome"))
        assertEquals(1, row.get("failures"))
        assertEquals(RankingImportRun.ENDED, row.get("failure_reason"))
        assertNotNull(row.get("failing_entry"))
    }

    @Test
    fun `a raid that failed on our side goes last in the run`() {
        manifest(mapOf("S43" to "20221207", "S90" to "20261216"))
        go(source = failing("20261216") { throw Killed() })
        assertNull(attempt("2022-12-07"))
        asked.clear()
        assertEquals(RankingImportRun.EXIT_OK, go())
        assertEquals(
            listOf(
                "JP/20221207.db",
                "JP/20221207_unfiltered_runs.parquet",
                "JP/20261216.db",
                "JP/20261216_unfiltered_runs.parquet",
            ),
            asked.map { it.first },
        )
        assertEquals(0, failures("2026-12-16"))
    }

    @Test
    fun `a changed raid that fails on our side three nights is refused, and what was stored stays`(
        output: CapturedOutput,
    ) {
        manifest(mapOf("S43" to "20221207"))
        go()
        changeEntry()
        val boom = failing("20221207") { throw RankingRunException("took too long", counts = true) }
        for (night in 1..2) {
            assertEquals(RankingImportRun.EXIT_FAILED, go(source = boom))
            assertEquals(night, failures("2022-12-07"))
            assertEquals("stored", attempt("2022-12-07")!!.get("outcome"))
        }
        assertEquals(RankingImportRun.EXIT_FAILED, go(source = boom))
        val row = attempt("2022-12-07")!!
        assertEquals("refused", row.get("outcome"))
        assertEquals("failed 3 times: took too long", row.get("reason"))
        assert(stored("43"))
        val last = errors(output).last()
        assert(last.endsWith("ended with exit 1; failed 3 times, now refused: total_assault S43 2022-12-07")) { last }
        // Named at once too, in case a later raid ends the process before the summary.
        assert(
            output.out.contains("Ranking raid total_assault S43 2022-12-07 failed 3 times: took too long, now refused"),
        )
        // Not fetched again until its entry changes.
        asked.clear()
        assertEquals(RankingImportRun.EXIT_OK, go())
        assertEquals(emptyList(), asked)
    }

    @Test
    fun `the same entry failing twice and then stored starts the count again`() {
        manifest(mapOf("S43" to "20221207"))
        val boom = failing("20221207") { throw OutOfMemoryError("Java heap space") }
        repeat(2) { go(source = boom) }
        assertEquals(2, failures("2022-12-07"))
        assertEquals("out of memory", attempt("2022-12-07")!!.get("failure_reason"))
        assertEquals(RankingImportRun.EXIT_OK, go())
        assertEquals(0, failures("2022-12-07"))
        assertNull(attempt("2022-12-07")!!.get("failing_entry"))
    }

    @Test
    fun `any other outcome sets the count to 0, and another entry starts it again`() {
        manifest(mapOf("S43" to "20221207"))
        val boom = failing("20221207") { throw RankingRunException("took too long", counts = true) }
        repeat(2) { go(source = boom) }
        changeEntry()
        go(source = boom)
        assertEquals(1, failures("2022-12-07"))
        Files.writeString(source.resolve("JP/20221207.db"), "not a database")
        assertEquals(RankingImportRun.EXIT_ATTENTION, go())
        assertEquals("refused", attempt("2022-12-07")!!.get("outcome"))
        assertEquals(0, failures("2022-12-07"))
    }

    @Test
    fun `no answer or a 5xx neither counts nor clears, and the changed entry stays due`() {
        manifest(mapOf("S43" to "20221207"))
        go()
        changeEntry()
        go(source = failing("20221207") { throw RankingRunException("took too long", counts = true) })
        for (fail in listOf("no answer within 300 seconds", "HTTP 503")) {
            assertEquals(
                RankingImportRun.EXIT_FAILED,
                go(source = failing("20221207") { throw RankingRunException(fail) }),
            )
            assertEquals(1, failures("2022-12-07"))
        }
        asked.clear()
        assertEquals(RankingImportRun.EXIT_OK, go())
        assertEquals(2, asked.size)
        assertEquals(0, failures("2022-12-07"))
    }

    @Test
    fun `a row made only for a try that does not count goes again`() {
        manifest(mapOf("S43" to "20221207"))
        go(source = failing("20221207") { throw RankingRunException("HTTP 503") })
        assertNull(attempt("2022-12-07"))
    }

    @Test
    fun `a third failure that ended the process is refused by the next run with no fetch`(output: CapturedOutput) {
        manifest(mapOf("S43" to "20221207"))
        repeat(3) { go(source = failing("20221207") { throw Killed() }) }
        assertEquals(3, failures("2022-12-07"))
        assertNull(attempt("2022-12-07")!!.get("outcome"))
        asked.clear()
        assertEquals(RankingImportRun.EXIT_ATTENTION, go())
        assertEquals(emptyList(), asked)
        val row = attempt("2022-12-07")!!
        assertEquals("refused", row.get("outcome"))
        assertEquals("failed 3 times: ${RankingImportRun.ENDED}", row.get("reason"))
        assert(errors(output).last().endsWith("failed 3 times, now refused: total_assault S43 2022-12-07"))
    }

    @Test
    fun `a re-ask that fails on our side is tried every night, and the third failure ends it`() {
        manifest(mapOf("S90" to "20261216"))
        go(at = "2026-12-20T00:00:00Z")
        val boom = failing("20261216") { throw RankingRunException("took too long", counts = true) }
        for (day in listOf("27", "28")) go(at = "2026-12-${day}T00:00:00Z", source = boom)
        assertEquals(2, failures("2026-12-16"))
        assertNull(attempt("2026-12-16")!!.get("reasked_at"))
        go(at = "2026-12-29T00:00:00Z", source = boom)
        assertEquals("refused", attempt("2026-12-16")!!.get("outcome"))
        assertNotNull(attempt("2026-12-16")!!.get("reasked_at"))
        assert(stored("90"))
    }

    @Test
    fun `a new entry that ends the process three nights is refused, though an older entry was refused`() {
        manifest(mapOf("S43" to "20221207"))
        assertEquals(
            RankingImportRun.EXIT_ATTENTION,
            go(
                source =
                    failing("20221207") {
                        throw RaidRefusedException("HTTP 404")
                    },
            ),
        )
        changeEntry()
        repeat(3) { go(source = failing("20221207") { throw RankingRunException("took too long", counts = true) }) }
        assertEquals("failed 3 times: took too long", attempt("2022-12-07")!!.get("reason"))
        assertEquals(0, failures("2022-12-07"))
        // Another entry again (changeEntry() twice would give the same one).
        Files.writeString(
            source.resolve("manifest.json"),
            Files.readString(source.resolve("manifest.json")).replace("\"label\": \"new\"", "\"label\": \"newer\""),
        )
        repeat(3) { go(source = failing("20221207") { throw Killed() }) }
        asked.clear()
        assertEquals(RankingImportRun.EXIT_ATTENTION, go())
        assertEquals(emptyList(), asked)
        assertEquals("failed 3 times: ${RankingImportRun.ENDED}", attempt("2022-12-07")!!.get("reason"))
        // Given up for this entry: the next night passes it.
        assertEquals(RankingImportRun.EXIT_OK, go())
        assertEquals(emptyList(), asked)
    }

    @Test
    fun `a raid refused for another reason that ends the process three times is refused for that`(
        output: CapturedOutput,
    ) {
        manifest(mapOf("S43" to "20221207"))
        go(source = failing("20221207") { throw SourceStopException("HTTP 403", 403) })
        assertEquals("HTTP 403", attempt("2022-12-07")!!.get("reason"))
        go(RankingRunOptions(season = LocalDate.of(2022, 12, 7)), source = failing("20221207") { throw Killed() })
        repeat(2) { go(source = failing("20221207") { throw Killed() }) }
        assertEquals(3, failures("2022-12-07"))
        asked.clear()
        assertEquals(RankingImportRun.EXIT_ATTENTION, go())
        assertEquals(emptyList(), asked)
        assertEquals("failed 3 times: ${RankingImportRun.ENDED}", attempt("2022-12-07")!!.get("reason"))
        assert(errors(output).last().endsWith("failed 3 times, now refused: total_assault S43 2022-12-07"))
    }

    @Test
    fun `a raid refused for its failures before it was ever stored still gets its re-ask once stored`() {
        manifest(mapOf("S90" to "20261216"))
        val boom = failing("20261216") { throw RankingRunException("took too long", counts = true) }
        for (day in listOf("17", "18", "19")) go(at = "2026-12-${day}T00:00:00Z", source = boom)
        assertEquals("refused", attempt("2026-12-16")!!.get("outcome"))
        assertNull(attempt("2026-12-16")!!.get("reasked_at"))
        changeEntry()
        assertEquals(RankingImportRun.EXIT_OK, go(at = "2026-12-20T00:00:00Z"))
        assert(stored("90"))
        asked.clear()
        assertEquals(RankingImportRun.EXIT_OK, go(at = "2026-12-27T00:00:00Z", source = folder(notModified = true)))
        assertEquals(2, asked.size)
        assert(asked.all { it.second != null })
    }

    @Test
    fun `a raid given up and asked for by hand starts its count again`() {
        manifest(mapOf("S43" to "20221207"))
        val boom = failing("20221207") { throw RankingRunException("took too long", counts = true) }
        repeat(3) { go(source = boom) }
        assertEquals("refused", attempt("2022-12-07")!!.get("outcome"))
        go(RankingRunOptions(season = LocalDate.of(2022, 12, 7)), source = boom)
        assertEquals(1, failures("2022-12-07"))
        assertEquals("failed 3 times: took too long", attempt("2022-12-07")!!.get("reason"))
    }

    @Test
    fun `a third failure that ended the process ends a re-ask that was due, and only then`() {
        manifest(mapOf("S90" to "20261216"))
        go(at = "2026-12-20T00:00:00Z")
        val killed = failing("20261216") { throw Killed() }
        for (day in listOf("27", "28", "29")) go(at = "2026-12-${day}T00:00:00Z", source = killed)
        assertNull(attempt("2026-12-16")!!.get("reasked_at"))
        go(at = "2026-12-30T00:00:00Z")
        assertEquals("refused", attempt("2026-12-16")!!.get("outcome"))
        assertNotNull(attempt("2026-12-16")!!.get("reasked_at"))
        // A raid that was never stored has no re-ask to end.
        manifest(mapOf("S44" to "20221221"))
        repeat(3) { go(source = failing("20221221") { throw Killed() }) }
        go()
        assertEquals("refused", attempt("2022-12-21")!!.get("outcome"))
        assertNull(attempt("2022-12-21")!!.get("reasked_at"))
    }

    @Test
    fun `a database error while a raid is recorded keeps the other raids and the summary`(output: CapturedOutput) {
        manifest(mapOf("S43" to "20221207", "S44" to "20221221"))
        val source =
            folder { path, _ ->
                if (path ==
                    "JP/20221207.db"
                ) {
                    dsl.execute("alter table ranking_raid_attempts rename to ranking_raid_attempts_away")
                }
                null
            }
        try {
            assertEquals(RankingImportRun.EXIT_FAILED, go(source = source))
        } finally {
            dsl.execute("alter table if exists ranking_raid_attempts_away rename to ranking_raid_attempts")
        }
        assert(stored("44"))
        assert(
            output.out.lines().any {
                it.endsWith("import-ranking-stats: 1 stored, 0 unchanged, 0 refused, 1 failed on our side")
            },
        )
    }

    private val mb = 1L shl 20

    @Test
    fun `memory under the floor before any raid is stored ends the run with ERROR, keeping nothing`(
        output: CapturedOutput,
    ) {
        manifest(mapOf("S43" to "20221207", "S44" to "20221221"))
        // Every night like this would leave the import standing still: that is no planned stop.
        assertEquals(RankingImportRun.EXIT_FAILED, go(available = { 150 * mb }))
        assertEquals(emptyList(), asked)
        assertNull(attempt("2022-12-21"))
        assertNull(attempt("2022-12-07"))
        val stop = "stopped early before total_assault S44 2022-12-21, available memory 150 MB is under 200 MB"
        assert(output.out.lines().any { " WARN " in it && it.endsWith("import-ranking-stats: $stop") })
        assert(errors(output).single().endsWith("ended with exit 1; no raid stored, $stop"))
    }

    @Test
    fun `memory under the floor after a raid is stored stops the run with a WARN line and no ERROR`(
        output: CapturedOutput,
    ) {
        manifest(mapOf("S43" to "20221207", "S44" to "20221221"))
        // S44: before its fetch, after its downloads; then S43 before its fetch.
        val readings = ArrayDeque(listOf(300 * mb, 300 * mb, 150 * mb))
        assertEquals(RankingImportRun.EXIT_OK, go(available = { readings.removeFirstOrNull() ?: (300 * mb) }))
        assert(stored("44") && !stored("43"))
        assertNull(attempt("2022-12-07"))
        assertEquals(emptyList(), errors(output))
        val stop = "stopped early before total_assault S43 2022-12-07, available memory 150 MB is under 200 MB"
        assert(output.out.lines().any { " WARN " in it && it.endsWith(stop) })
    }

    @Test
    fun `memory under the floor after the downloads keeps nothing and does not count`() {
        manifest(mapOf("S44" to "20221221"))
        val readings = ArrayDeque(listOf(300 * mb, 150 * mb))
        assertEquals(RankingImportRun.EXIT_FAILED, go(available = { readings.removeFirstOrNull() ?: (300 * mb) }))
        assert(!stored("44"))
        // The row made for this try goes again: the raid used no memory yet, so nothing counts.
        assertNull(attempt("2022-12-21"))
    }

    @Test
    fun `memory under the floor while the clears are read counts for that raid, and the third refuses it`(
        output: CapturedOutput,
    ) {
        manifest(mapOf("S44" to "20221221"), clears = 1_000)

        // Before the fetch, after the downloads, then at the 1,000th clear.
        fun night(): () -> Long {
            val readings = ArrayDeque(listOf(300 * mb, 300 * mb, 100 * mb))
            return { readings.removeFirstOrNull() ?: (300 * mb) }
        }
        assertEquals(RankingImportRun.EXIT_OK, go(available = night()))
        assert(!stored("44"))
        assertEquals(1, failures("2022-12-21"))
        assertEquals("available memory 100 MB is under 200 MB", attempt("2022-12-21")!!.get("failure_reason"))
        val stop = "stopped early while total_assault S44 2022-12-21 was read, available memory 100 MB is under 200 MB"
        assert(output.out.lines().any { it.endsWith(stop) })
        assertEquals(emptyList(), errors(output))
        assertEquals(RankingImportRun.EXIT_OK, go(available = night()))
        assertEquals(2, failures("2022-12-21"))
        assertEquals(RankingImportRun.EXIT_ATTENTION, go(available = night()))
        val row = attempt("2022-12-21")!!
        assertEquals("refused", row.get("outcome"))
        assertEquals("failed 3 times: available memory 100 MB is under 200 MB", row.get("reason"))
        assert(errors(output).single().contains("ended with exit 2"))
    }

    private companion object {
        const val OURS = "cast('{\"rankingRunTest\": true}' as jsonb)"
    }
}
