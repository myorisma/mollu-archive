package mollu.archive.ranking

import mollu.archive.basedata.ArmorType
import mollu.archive.basedata.Content
import mollu.archive.basedata.Difficulty
import mollu.archive.basedata.Terrain
import org.jooq.DSLContext
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.extension.ExtendWith
import org.junit.jupiter.api.io.TempDir
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.boot.test.system.CapturedOutput
import org.springframework.boot.test.system.OutputCaptureExtension
import tools.jackson.databind.json.JsonMapper
import java.nio.file.Path
import java.sql.DriverManager
import java.time.Instant
import java.time.LocalDate
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

/**
 * One raid from its two files into the tables (plan 4 to 7). The files are small made-up ones,
 * written here with DuckDB in the tables and column types the real files have.
 */
@SpringBootTest
@ExtendWith(OutputCaptureExtension::class)
class RankingImportTest {
    @Autowired
    lateinit var dsl: DSLContext

    @Autowired
    lateinit var import: RankingImport

    @TempDir
    lateinit var dir: Path

    private val json = JsonMapper.builder().build()

    @BeforeEach
    fun rows() {
        cleanUp()
        dsl.execute(
            "insert into bosses (key, external_id, origin, name, supports_total_assault, " +
                "supports_grand_assault, armor_type, " +
                "created_at, updated_at) values ('chesed', null, 'manual', '랭킹보스', true, true, 'heavy', now(), now()) on conflict do nothing",
        )
        for ((content, display, day) in listOf(
            Triple("total_assault", "43", "2022-12-07"),
            Triple("total_assault", "80", "2025-07-30"),
            Triple("grand_assault", "40", "2026-12-16"),
        )) {
            dsl.execute(
                "insert into seasons (region, content, external_id, season_display, boss_key, terrain, " +
                    "starts_at, ends_at, origin, source, " +
                    "created_at, updated_at) values ('jp', ?, null, ?, 'chesed', 'indoor', cast(? as timestamptz), " +
                    "cast(? as timestamptz) + interval '7 days', 'manual', $OURS, now(), now())",
                content,
                display,
                "${day}T04:00:00Z",
                "${day}T04:00:00Z",
            )
        }
        for (id in STUDENTS) {
            dsl.execute(
                "insert into students (id, origin, name, role, attack_type, defense_type, released_jp, " +
                    "released_global, created_at, " +
                    "updated_at) values (?, 'manual', ?, 'striker', 'mystic', 'light', true, true, now(), now()) on conflict do nothing",
                id,
                "랭킹$id",
            )
        }
    }

    @AfterEach
    fun cleanUp() {
        dsl.execute("delete from ranking_raids where season_id in (select id from seasons where source = $OURS)")
        dsl.execute("delete from seasons where source = $OURS")
        dsl.execute("delete from bosses where key = 'chesed' and name = '랭킹보스'")
        dsl.execute("delete from students where name like '랭킹%'")
    }

    /** A 총력전 file of the old kind: INTEGER ids, mulligan as a BOOLEAN. */
    private fun totalAssault(
        name: String,
        teams: String,
        runs: Int = 12,
        stats: String? =
            "('Insane', 4, 1, 4, 99996, 99999), " +
                "('Extreme', ${runs - 4}, 5, $runs, ${50000 - runs}, 49995)",
    ): Pair<RankingDownload, RankingDownload> {
        val db = dir.resolve("$name.db")
        val parquet = dir.resolve("$name.parquet")
        duck(db) {
            execute("create table complete_runs (crunid INTEGER, point INTEGER, rank INTEGER)")
            execute("create table runs (runid UINTEGER, crunid UINTEGER)")
            execute(
                "create table students (sid INTEGER, build ENUM('one', 'two', 'three', 'four', 'five', " +
                    "'UE30', 'UE40', 'UE50', 'UE60'), " +
                    "level UTINYINT, slot UTINYINT, assist BOOLEAN, runid UINTEGER, mulligan BOOLEAN)",
            )
            if (stats != null) {
                execute(
                    "create table difficulty_stats (difficulty_level VARCHAR, run_count UINTEGER, start_rank " +
                        "UINTEGER, end_rank UINTEGER, min_point INTEGER, max_point INTEGER)",
                )
                execute("insert into difficulty_stats values $stats")
            }
            // Ranks 1 to 4 Insane (score 100,000 - rank), 5 to [runs] Extreme (50,000 - rank).
            execute(
                "create table all_runs as select (r * 7)::INTEGER crunid, (case when r <= 4 then 100000 - r else 50000 - r end)::INTEGER point, r::INTEGER rank from range(1, ${runs + 1}) t(r)",
            )
            execute(teams)
            execute("copy (select * from all_runs order by rank) to '${sql(parquet)}' (format parquet)")
            execute("drop table all_runs")
        }
        return RankingDownload(db, "\"db-1\"", null) to RankingDownload(parquet, null, "Wed, 07 Dec 2022 00:00:00 GMT")
    }

    private fun duck(
        path: Path,
        block: java.sql.Statement.() -> Unit,
    ) = DriverManager.getConnection("jdbc:duckdb:${sql(path)}").use { c -> c.createStatement().use { it.block() } }

    private fun sql(path: Path) = path.toAbsolutePath().toString().replace('\\', '/')

    private fun raid(
        content: Content,
        season: String,
        date: String,
        tops: Map<ArmorType, Difficulty> = emptyMap(),
    ) = ManifestRaid(
        content,
        season,
        LocalDate.parse(date),
        "Chesed_Indoor",
        setOf(Terrain.INDOOR),
        "herdatasam",
        "JP/x.db",
        "JP/x.parquet",
        tops,
        json.readTree("""{"season": "$season", "x": 1}"""),
    )

    // Clear rank 1 (crunid 7): one party, recorded twice (folded); rank 2: own 101..104, 105 borrowed
    // with 전용무기; rank 5: the same set in another order; rank 6: one party with two 전용무기.
    private val teams =
        """
        insert into complete_runs select crunid, point, rank from all_runs where rank in (1, 2, 3, 5, 6);
        insert into runs values (1, 7), (2, 7), (3, 14), (4, 21), (5, 35), (6, 42);
        insert into students values
          (101, 'five', 90, 0, false, 1, false), (102, 'UE30', 90, 1, false, 1, false), (105, 'UE40', 90, 2, true, 1, false),
          (101, 'five', 90, 0, false, 2, false), (102, 'UE30', 90, 1, false, 2, false), (105, 'UE40', 90, 2, true, 2, false),
          (101, 'four', 90, 0, false, 3, false), (102, 'four', 90, 1, false, 3, false), (105, 'UE60', 90, 2, true, 3, false),
          (103, 'four', 90, 0, false, 4, false), (104, 'five', 90, 1, false, 4, false),
          (104, 'five', 90, 0, false, 5, false), (103, 'four', 90, 1, false, 5, false),
          (101, 'UE40', 90, 0, false, 6, false), (102, 'UE50', 90, 1, false, 6, false), (106, 'five', 90, 2, false, 6, false);
        """.trimIndent()

    @Test
    fun `a 총력전 raid is stored with its cut, curve, score bars, difficulties, sets, usage and the fewest 전용무기`() {
        val (db, runs) = totalAssault("s43", teams)
        val seasonId =
            import.import(
                raid(Content.TOTAL_ASSAULT, "S43", "2022-12-07"),
                db,
                runs,
                Instant.parse("2026-12-28T00:00:00Z"),
            )

        val raid = dsl.fetchOne("select * from ranking_raids where season_id = ?", seasonId)!!
        assertEquals(12, raid.get("runs"))
        assertEquals(5, raid.get("team_runs"))
        assertEquals(3, raid.get("teams_complete_to_rank"))
        assertEquals(false, raid.get("has_opening_order"))
        assertNull(raid.get("teams_left_out"))
        assertEquals(10_000, raid.get("platinum_rank"))
        assertNull(raid.get("cut"))
        assertEquals("\"db-1\"", raid.get("db_etag"))
        assertEquals("Wed, 07 Dec 2022 00:00:00 GMT", raid.get("runs_last_modified"))
        assertEquals(64, (raid.get("db_sha256") as String).length)
        assertTrue(
            raid
                .get("manifest_entry")
                .toString()
                .replace(" ", "")
                .contains("\"x\":1"),
        )
        assertTrue(
            raid
                .get("curve")
                .toString()
                .replace(" ", "")
                .startsWith("[[1,99999],[2,99998]"),
        )
        // Every rank counted, by its 10,000 points: 4 runs under 100,000 and 8 under 50,000.
        assertEquals(
            """{"bars":[[40000,8],[90000,4]],"width":10000}""",
            raid.get("score_bars").toString().replace(" ", ""),
        )

        val difficulties =
            dsl.fetch(
                "select difficulty, runs, team_clears, rank_from, rank_to from ranking_difficulties where season_id = ? order by rank_from",
                seasonId,
            )
        assertEquals(listOf("insane", "extreme"), difficulties.map { it.get(0) })
        assertEquals(listOf(4, 8), difficulties.map { it.get(1) })
        assertEquals(listOf(3, 2), difficulties.map { it.get(2) })

        val sets =
            dsl.fetch(
                "select difficulty, students, party_count, clears, best_rank, parties::text parties from ranking_compositions where season_id = ? order by difficulty, best_rank",
                seasonId,
            )
        // Insane: {101, 102, 105} twice, {103, 104}; Extreme: {103, 104}, {101, 102, 106}.
        assertEquals(listOf("extreme", "extreme", "insane", "insane"), sets.map { it.get("difficulty") })
        val insane = sets.first { it.get("difficulty") == "insane" }
        assertEquals(2, insane.get("clears"))
        assertEquals(1, insane.get("party_count", Int::class.java))
        assertEquals(1, insane.get("best_rank"))
        assertEquals(
            """[{"assists": {"105": 2}, "students": [101, 102, 105]}]""",
            insane.get("parties").toString(),
        )
        val extreme = sets.filter { it.get("difficulty") == "extreme" }.map { it.get("clears") }
        assertEquals(listOf(1, 1), extreme)

        val usage =
            dsl.fetch(
                "select student_id, clears, own_clears, assist_clears, own_builds::text, assist_builds::text from ranking_student_usage where season_id = ? and difficulty = 'insane' order by student_id",
                seasonId,
            )
        assertEquals(listOf(101, 102, 103, 104, 105), usage.map { it.get(0) })
        val borrowed = usage.single { it.get(0) == 105 }
        assertEquals(listOf(2, 0, 2), listOf(borrowed.get(1), borrowed.get(2), borrowed.get(3)))
        assertEquals("""{"weapon2": 1, "weapon4": 1}""", borrowed.get(5))

        val fewest =
            dsl.fetch(
                "select difficulty, weapons, rank, score, parties::text from ranking_fewest_weapon_clears where season_id = ? order by difficulty",
                seasonId,
            )
        val insaneFewest = fewest.single { it.get(0) == "insane" }
        // Rank 2 has no 전용무기 of its own (105 is borrowed); rank 1 has one.
        assertEquals(
            listOf<Any?>(0, 2, 99998),
            listOf(insaneFewest.get(1, Int::class.java), insaneFewest.get(2), insaneFewest.get(3)),
        )
        assertTrue(insaneFewest.get(4).toString().contains(""""id": 105, "build": "weapon4", "assist": true}"""))
    }

    @Test
    fun `importing again replaces the season and keeps the first import time`() {
        val (db, runs) = totalAssault("again", teams, runs = 10_050)
        val raid = raid(Content.TOTAL_ASSAULT, "S43", "2022-12-07")
        val seasonId = import.import(raid, db, runs, Instant.parse("2026-12-28T00:00:00Z"))
        import.import(raid, db, runs, Instant.parse("2026-12-29T00:00:00Z"))
        val row =
            dsl.fetchOne(
                "select cut, first_imported_at, imported_at from ranking_raids where season_id = ?",
                seasonId,
            )!!
        assertEquals(50_000 - 10_000, row.get("cut"))
        assertEquals(
            Instant.parse("2026-12-28T00:00:00Z"),
            row.get("first_imported_at", java.time.OffsetDateTime::class.java).toInstant(),
        )
        assertEquals(
            Instant.parse("2026-12-29T00:00:00Z"),
            row.get("imported_at", java.time.OffsetDateTime::class.java).toInstant(),
        )
        assertEquals(2, dsl.fetchCount(dsl.selectFrom("ranking_difficulties").where("season_id = ?", seasonId)))
    }

    @Test
    fun `a student own twice in one clear leaves the team tables out, not the cut and the curve`() {
        val broken = teams.replace("(102, 'four', 90, 1, false, 3, false)", "(101, 'four', 90, 1, false, 3, false)")
        val (db, runs) = totalAssault("broken", broken)
        val seasonId = import.import(raid(Content.TOTAL_ASSAULT, "S43", "2022-12-07"), db, runs)
        assertEquals(
            "1 clears with a student twice, the first: student 101 own twice at rank 2",
            dsl.fetchValue("select teams_left_out from ranking_raids where season_id = ?", seasonId),
        )
        assertEquals(0, dsl.fetchCount(dsl.selectFrom("ranking_compositions").where("season_id = ?", seasonId)))
        assertEquals(0, dsl.fetchCount(dsl.selectFrom("ranking_student_usage").where("season_id = ?", seasonId)))
        assertEquals(0, dsl.fetchCount(dsl.selectFrom("ranking_fewest_weapon_clears").where("season_id = ?", seasonId)))
        assertEquals(2, dsl.fetchCount(dsl.selectFrom("ranking_difficulties").where("season_id = ?", seasonId)))
        // The clears by rank are left out with the sets.
        assertEquals(0, dsl.fetchCount(dsl.selectFrom("ranking_clear_pages").where("season_id = ?", seasonId)))
    }

    @Test
    fun `a parquet whose ranks have a gap refuses the raid`() {
        val (db, runs) = totalAssault("gap", teams)
        val gap = dir.resolve("gap-runs.parquet")
        DriverManager.getConnection("jdbc:duckdb:").use { c ->
            c.createStatement().use {
                it.execute(
                    "copy (select * from read_parquet('${sql(
                        runs.path,
                    )}') where rank <> 3) to '${sql(gap)}' (format parquet)",
                )
            }
        }
        val error =
            assertFailsWith<RaidRefusedException> {
                import.import(raid(Content.TOTAL_ASSAULT, "S43", "2022-12-07"), db, runs.copy(path = gap))
            }
        assertEquals("the parquet's ranks have a gap or a repeat at 3", error.message)
    }

    @Test
    fun `an unknown student refuses the raid`() {
        val (db, runs) = totalAssault("unknown", teams.replace("(106, 'five'", "(99999, 'five'"))
        val error =
            assertFailsWith<UnknownStudentsException> {
                import.import(
                    raid(Content.TOTAL_ASSAULT, "S43", "2022-12-07"),
                    db,
                    runs,
                )
            }
        assertEquals("unknown students [99999]", error.message)
        assertEquals(listOf(99999), error.ids)
    }

    @Test
    fun `one clear with more students than any real one leaves the teams out`() {
        val crafted = "insert into students select 101, 'five', 90, 0, false, 1, false from range(601)"
        val (db, runs) = totalAssault("crafted-clear", "$teams\n$crafted")
        val seasonId = import.import(raid(Content.TOTAL_ASSAULT, "S43", "2022-12-07"), db, runs)
        assertEquals(
            "a clear in runs has more than 600 students",
            dsl.fetchValue("select teams_left_out from ranking_raids where season_id = ?", seasonId),
        )
    }

    @Test
    fun `a runid twice in the team tables leaves the teams out and keeps the cut and the curve`() {
        val (db, runs) = totalAssault("runid-twice", "$teams\ninsert into runs values (1, 7)", runs = 10_050)
        val seasonId = import.import(raid(Content.TOTAL_ASSAULT, "S43", "2022-12-07"), db, runs)
        assertEquals(
            "runid-twice.db table runs has a runid twice",
            dsl.fetchValue("select teams_left_out from ranking_raids where season_id = ?", seasonId),
        )
        assertEquals(40_000, dsl.fetchValue("select cut from ranking_raids where season_id = ?", seasonId))
        assertEquals(0, dsl.fetchCount(dsl.selectFrom("ranking_compositions").where("season_id = ?", seasonId)))
        assertEquals(2, dsl.fetchCount(dsl.selectFrom("ranking_difficulties").where("season_id = ?", seasonId)))
    }

    @Test
    fun `a 대결전 whose every type has empty team tables is teams left out`() {
        val (db, runs) =
            grandAssault(
                "no-type-teams",
                "insert into combined_difficulty_stats values (['Insane', 'Torment'], 2, 0, 0, 0), " +
                    "(['Insane', 'Insane'], 2, 0, 0, 0), (['Extreme', 'Insane'], 1, 0, 0, 0), (['Extreme', 'None'], 1, 0, 0, 0)",
            )
        duck(db.path) {
            execute(
                "delete from students_Special; delete from runs_Special; delete from students_Light; delete from runs_Light",
            )
        }
        val seasonId = import.import(raid(Content.GRAND_ASSAULT, "S40", "2026-12-16", tops), db, runs)
        assertEquals(
            "no type has a run with teams",
            dsl.fetchValue("select teams_left_out from ranking_raids where season_id = ?", seasonId),
        )
    }

    @Test
    fun `a NUL in the entry or a header longer than its column refuses the raid with a reason`() {
        val (db, runs) = totalAssault("unstorable", teams)
        val nul =
            raid(Content.TOTAL_ASSAULT, "S43", "2022-12-07")
                .copy(entry = json.readTree("""{"season": "S43", "x": "a\u0000b"}"""))
        assertEquals(
            "the manifest entry holds a NUL character",
            assertFailsWith<RaidRefusedException> { import.import(nul, db, runs) }.message,
        )
        val longTag = db.copy(etag = "\"" + "e".repeat(300) + "\"")
        assertEquals(
            "an ETag is longer than 200",
            assertFailsWith<RaidRefusedException> {
                import.import(raid(Content.TOTAL_ASSAULT, "S43", "2022-12-07"), longTag, runs)
            }.message,
        )
        val longDate = runs.copy(lastModified = "x".repeat(65))
        assertEquals(
            "a Last-Modified is longer than 64",
            assertFailsWith<RaidRefusedException> {
                import.import(raid(Content.TOTAL_ASSAULT, "S43", "2022-12-07"), db, longDate)
            }.message,
        )
        assertEquals(
            0,
            dsl.fetchCount(
                dsl.selectFrom("ranking_raids").where("season_id in (select id from seasons where source = $OURS)"),
            ),
        )
    }

    @Test
    fun `the S80 rule leaves out one run only when season, rank, student and build all match`() {
        val (db, runs) = totalAssault("s80", teams)
        val raid = raid(Content.TOTAL_ASSAULT, "S80", "2025-07-30")
        val season =
            JapanSeason(0, Content.TOTAL_ASSAULT, "80", "chesed", Terrain.INDOOR, LocalDate.parse("2025-07-30"))

        fun clears(rule: LeftOutRun) =
            RankingFiles(db.path, runs.path).use { files ->
                import
                    .read(
                        "test",
                        raid,
                        season,
                        files,
                        STUDENTS.toSet(),
                        listOf(rule),
                    ).buckets.values
                    .sumOf { it.clears }
            }
        val rule = LeftOutRun(Content.TOTAL_ASSAULT, LocalDate.parse("2025-07-30"), 6, 106, Build.STAR5)
        assertEquals(5, clears(rule.copy(build = null)))
        assertEquals(5, clears(rule.copy(build = Build.WEAPON1)))
        assertEquals(5, clears(rule.copy(rank = 5)))
        assertEquals(5, clears(rule.copy(startDay = LocalDate.parse("2022-12-07"))))
        assertEquals(4, clears(rule))
        // The ranks, the cut and the curve keep it.
        assertEquals(
            12,
            RankingFiles(db.path, runs.path).use {
                import.read("test", raid, season, it, STUDENTS.toSet(), listOf(rule)).runs
            },
        )
    }

    /** A 대결전 file of the new kind: tables per armour type, UBIGINT ids, mulligan as numbers. */
    private fun grandAssault(
        name: String,
        combined: String,
    ): Pair<RankingDownload, RankingDownload> {
        val db = dir.resolve("$name.db")
        val parquet = dir.resolve("$name.parquet")
        duck(db) {
            // Six runs. Light: 2 Torment (900, 890), 3 Insane (500, 490, 480), one 0. Special: 4 Insane, 2 Extreme.
            execute(
                "create table all_runs as select * from (values " +
                    "(11::UBIGINT, 1300::UINTEGER, 1::UINTEGER, 400::INTEGER, 900::INTEGER), (12, 1290, 2, " +
                    "400, 890), " +
                    "(13, 900, 3, 400, 500), (14, 890, 4, 400, 490), (15, 580, 5, 100, 480), (16, 100, 6, 100, 0)) " +
                    "t(crunid, point, rank, Special_point, Light_point)",
            )
            execute("create table complete_runs as select * from all_runs where rank <= 3")
            execute(
                "create table combined_difficulty_stats (difficulties VARCHAR[], run_count UINTEGER, avg_total_points DOUBLE, min_total_points UINTEGER, max_total_points UINTEGER)",
            )
            execute(combined)
            for (armor in listOf("Light", "Special")) {
                execute("create table runs_$armor (runid UINTEGER, crunid UBIGINT)")
                execute(
                    "create table students_$armor (sid INTEGER, build ENUM('one', 'two', 'three', 'four', " +
                        "'five', 'UE30', 'UE40', 'UE50', 'UE60'), " +
                        "level UTINYINT, slot UTINYINT, assist BOOLEAN, runid UINTEGER, mulligan UTINYINT)",
                )
            }
            execute("insert into runs_Light values (1, 11), (2, 13)")
            execute(
                "insert into students_Light values (101, 'UE30', 90, 0, false, 1, 1), (102, 'five', 90, 1, true, 1, 0), (101, 'UE30', 90, 0, false, 2, 0)",
            )
            execute("insert into runs_Special values (1, 12)")
            execute("insert into students_Special values (103, 'UE60', 90, 0, false, 1, 0)")
            execute("copy (select * from all_runs order by rank) to '${sql(parquet)}' (format parquet)")
            execute("drop table all_runs")
        }
        return RankingDownload(db, null, null) to RankingDownload(parquet, null, null)
    }

    private val tops = mapOf(ArmorType.LIGHT to Difficulty.TORMENT, ArmorType.SPECIAL to Difficulty.INSANE)

    @Test
    fun `a 대결전 raid takes each armour type's difficulty from the counts, in the order of the score columns`() {
        // Lists in the order of the score columns: Special, then Light.
        val (db, runs) =
            grandAssault(
                "s40",
                "insert into combined_difficulty_stats values (['Insane', 'Torment'], 2, 0, 0, 0), " +
                    "(['Insane', 'Insane'], 2, 0, 0, 0), " +
                    "(['Extreme', 'Insane'], 1, 0, 0, 0), (['Extreme', 'None'], 1, 0, 0, 0)",
            )
        val seasonId = import.import(raid(Content.GRAND_ASSAULT, "S40", "2026-12-16", tops), db, runs)
        val rows =
            dsl.fetch(
                "select armor_type, difficulty, runs, team_clears, score_from, score_to from ranking_difficulties where season_id = ? order by armor_type, score_to desc",
                seasonId,
            )
        assertEquals(
            listOf(
                listOf<Any?>("light", "torment", 2, 1, 890, 900),
                listOf<Any?>("light", "insane", 3, 1, 480, 500),
                listOf<Any?>("light", null, 1, 0, 0, 0),
                listOf<Any?>("special", "insane", 4, 1, 400, 400),
                listOf<Any?>("special", "extreme", 2, 0, 100, 100),
            ),
            rows.map { it.intoList() },
        )
        // The opening order is no longer read (spec 8, 보스 통계), even from a file that has it.
        assertEquals(false, dsl.fetchValue("select has_opening_order from ranking_raids where season_id = ?", seasonId))
        val fewest =
            dsl.fetch(
                "select armor_type, difficulty, rank, score from ranking_fewest_weapon_clears where season_id = ? order by armor_type, difficulty",
                seasonId,
            )
        // The armour type's own score, the season's rank.
        assertEquals(listOf<Any?>("special", "insane", 2, 400), fewest.last().intoList())
        // The fewest clear keeps no opening order (`mulligan`), and no set does.
        val lightFewest =
            dsl
                .fetchValue(
                    "select parties::text from ranking_fewest_weapon_clears " +
                        "where season_id = ? and armor_type = 'light' and difficulty = 'torment'",
                    seasonId,
                ).toString()
        val members =
            listOf(
                """"id": 101, "build": "weapon1", "assist": false}""",
                """"id": 102, "build": "star5", "assist": true}""",
            )
        for (member in members) {
            assertTrue(lightFewest.contains(member), lightFewest)
        }
        assertEquals(
            """[{"assists": {"102": 1}, "students": [101, 102]}]""",
            dsl.fetchValue(
                "select parties::text from ranking_compositions where season_id = ? and difficulty = 'torment'",
                seasonId,
            ),
        )
    }

    @Test
    fun `a 대결전 file whose counts fail a check stores its rows without a difficulty`() {
        // Light's 0 is counted as Insane: the score 0 check fails.
        val (db, runs) =
            grandAssault(
                "bad",
                "insert into combined_difficulty_stats values (['Insane', 'Torment'], 2, 0, 0, 0), " +
                    "(['Insane', 'Insane'], 2, 0, 0, 0), " +
                    "(['Extreme', 'Insane'], 2, 0, 0, 0)",
            )
        val seasonId = import.import(raid(Content.GRAND_ASSAULT, "S40", "2026-12-16", tops), db, runs)
        val rows =
            dsl.fetch(
                "select armor_type, difficulty, runs, team_clears from ranking_difficulties where season_id = ? order by armor_type",
                seasonId,
            )
        assertEquals(
            listOf(listOf<Any?>("light", null, 6, 2), listOf<Any?>("special", null, 6, 1)),
            rows.map { it.intoList() },
        )
    }

    @Test
    fun `a 대결전 parquet with two score columns of one armour type refuses the raid`() {
        val (db, runs) =
            grandAssault(
                "two-light",
                "insert into combined_difficulty_stats values (['Insane', 'Torment'], 2, 0, 0, 0), " +
                    "(['Insane', 'Insane'], 2, 0, 0, 0), (['Extreme', 'Insane'], 1, 0, 0, 0), (['Extreme', 'None'], 1, 0, 0, 0)",
            )
        val twice = dir.resolve("two-light-runs.parquet")
        DriverManager.getConnection("jdbc:duckdb:").use { c ->
            c.createStatement().use {
                it.execute(
                    "copy (select *, {'light_point': 1} extra from read_parquet('${sql(runs.path)}')) " +
                        "to '${sql(twice)}' (format parquet)",
                )
            }
        }
        val error =
            assertFailsWith<RaidRefusedException> {
                import.import(raid(Content.GRAND_ASSAULT, "S40", "2026-12-16", tops), db, runs.copy(path = twice))
            }
        assertEquals("the parquet has two score columns of one armour type: [special, light, light]", error.message)
    }

    @Test
    fun `a 대결전 file naming a difficulty we do not know stores its rows without a difficulty`() {
        val (db, runs) =
            grandAssault(
                "unknown-difficulty",
                "insert into combined_difficulty_stats values (['Insane', 'Torment'], 2, 0, 0, 0), " +
                    "(['Insane', 'Insane'], 2, 0, 0, 0), (['Extreme', 'Insane'], 1, 0, 0, 0), (['Ultra', 'None'], 1, 0, 0, 0)",
            )
        val seasonId = import.import(raid(Content.GRAND_ASSAULT, "S40", "2026-12-16", tops), db, runs)
        assertEquals(
            listOf<Any?>(null, null),
            dsl.fetch("select difficulty from ranking_difficulties where season_id = ?", seasonId).map { it.get(0) },
        )
    }

    @Test
    fun `missing team tables or teams that join no run are logged as left out, not a quiet success`() {
        fun leftOut(teams: String): Any? {
            val (db, runs) = totalAssault("teams${teams.hashCode()}", teams)
            val seasonId = import.import(raid(Content.TOTAL_ASSAULT, "S43", "2022-12-07"), db, runs)
            assertEquals(0, dsl.fetchCount(dsl.selectFrom("ranking_compositions").where("season_id = ?", seasonId)))
            return dsl.fetchValue("select teams_left_out from ranking_raids where season_id = ?", seasonId)
        }
        assertEquals("no team tables", leftOut("$teams\nalter table students rename to students_old"))
        val noJoin =
            teams.replace("insert into runs values", "insert into runs values (99, 999),") +
                "\ndelete from runs where runid < 99"
        assertEquals("no run with teams joins its students", leftOut(noJoin))
    }

    @Test
    fun `a 대결전 type with empty team tables keeps the teams of the other types`() {
        val (db, runs) =
            grandAssault(
                "empty-special",
                "insert into combined_difficulty_stats values (['Insane', 'Torment'], 2, 0, 0, 0), " +
                    "(['Insane', 'Insane'], 2, 0, 0, 0), (['Extreme', 'Insane'], 1, 0, 0, 0), (['Extreme', 'None'], 1, 0, 0, 0)",
            )
        duck(db.path) { execute("delete from students_Special; delete from runs_Special") }
        val seasonId = import.import(raid(Content.GRAND_ASSAULT, "S40", "2026-12-16", tops), db, runs)
        assertNull(dsl.fetchValue("select teams_left_out from ranking_raids where season_id = ?", seasonId))
        assertEquals(
            listOf<Any?>("light"),
            dsl
                .fetch(
                    "select distinct armor_type from ranking_compositions where season_id = ?",
                    seasonId,
                ).map { it.get(0) },
        )
    }

    @Test
    fun `a 대결전 clear with an empty total leaves the teams out, with a log line`(output: CapturedOutput) {
        val (db, runs) =
            grandAssault(
                "empty-total",
                "insert into combined_difficulty_stats values (['Insane', 'Torment'], 2, 0, 0, 0), " +
                    "(['Insane', 'Insane'], 2, 0, 0, 0), (['Extreme', 'Insane'], 1, 0, 0, 0), (['Extreme', 'None'], 1, 0, 0, 0)",
            )
        duck(db.path) { execute("update complete_runs set point = null where rank = 3") }
        val seasonId = import.import(raid(Content.GRAND_ASSAULT, "S40", "2026-12-16", tops), db, runs)
        assertEquals(
            "a total point is empty",
            dsl.fetchValue("select teams_left_out from ranking_raids where season_id = ?", seasonId),
        )
        assertEquals(0, dsl.fetchCount(dsl.selectFrom("ranking_clear_pages").where("season_id = ?", seasonId)))
        assertTrue(output.all.lines().any { " WARN " in it && "team tables left out, a total point is empty" in it })
    }

    @Test
    fun `an empty students table is teams left out, in a 총력전 and for a 대결전 type with runs`() {
        val (db, runs) = totalAssault("no-students", "$teams\ndelete from students")
        val seasonId = import.import(raid(Content.TOTAL_ASSAULT, "S43", "2022-12-07"), db, runs)
        assertEquals(
            "no run with teams joins its students",
            dsl.fetchValue("select teams_left_out from ranking_raids where season_id = ?", seasonId),
        )
        val (gaDb, gaRuns) =
            grandAssault(
                "special-runs-only",
                "insert into combined_difficulty_stats values (['Insane', 'Torment'], 2, 0, 0, 0), " +
                    "(['Insane', 'Insane'], 2, 0, 0, 0), (['Extreme', 'Insane'], 1, 0, 0, 0), (['Extreme', 'None'], 1, 0, 0, 0)",
            )
        duck(gaDb.path) { execute("delete from students_Special") }
        val gaSeason = import.import(raid(Content.GRAND_ASSAULT, "S40", "2026-12-16", tops), gaDb, gaRuns)
        assertEquals(
            "no run with teams joins its students for special",
            dsl.fetchValue("select teams_left_out from ranking_raids where season_id = ?", gaSeason),
        )
    }

    @Test
    fun `an empty complete_runs is logged as teams left out`() {
        val (db, runs) = totalAssault("no-complete", "$teams\ndelete from complete_runs")
        val seasonId = import.import(raid(Content.TOTAL_ASSAULT, "S43", "2022-12-07"), db, runs)
        assertEquals(
            "complete_runs is empty",
            dsl.fetchValue("select teams_left_out from ranking_raids where season_id = ?", seasonId),
        )
    }

    @Test
    fun `unknown students are named up to ten, then counted`() {
        val many = (1..12).joinToString(", ") { "(${90_000 + it}, 'five', 90, 3, false, 6, false)" }
        val (db, runs) = totalAssault("many-unknown", "$teams\ninsert into students values $many")
        val error =
            assertFailsWith<RaidRefusedException> {
                import.import(raid(Content.TOTAL_ASSAULT, "S43", "2022-12-07"), db, runs)
            }
        assertEquals("unknown students ${(90_001..90_010).toList()} and 2 more", error.message)
    }

    @Test
    fun `a file that cannot be read refuses the raid with the cause`() {
        val (db, runs) = totalAssault("no-column", "$teams\nalter table students drop column slot")
        val error =
            assertFailsWith<RaidRefusedException> {
                import.import(raid(Content.TOTAL_ASSAULT, "S43", "2022-12-07"), db, runs)
            }
        assertTrue(error.message!!.startsWith("the files could not be read: "))
        assertTrue(error.cause is java.sql.SQLException)
    }

    @Test
    fun `a broken file refuses the raid, logs one line with its name and changes nothing`(output: CapturedOutput) {
        val (db, runs) = totalAssault("garbage", teams)
        val seasonId = import.import(raid(Content.TOTAL_ASSAULT, "S43", "2022-12-07"), db, runs)
        val before = dsl.fetchValue("select imported_at from ranking_raids where season_id = ?", seasonId)
        java.nio.file.Files
            .write(db.path, ByteArray(4096) { (it * 31).toByte() })
        val error =
            assertFailsWith<RaidRefusedException> {
                import.import(raid(Content.TOTAL_ASSAULT, "S43", "2022-12-07"), db, runs)
            }
        assertTrue(error.cause is java.sql.SQLException)
        val lines = output.all.lines().filter { "could not be read" in it }
        assertEquals(1, lines.size)
        assertTrue(" WARN " in lines.single() && "garbage.db or garbage.parquet could not be read" in lines.single())
        assertFalse(dir.toString() in lines.single() || sql(dir) in lines.single())
        assertEquals(before, dsl.fetchValue("select imported_at from ranking_raids where season_id = ?", seasonId))
    }

    @Test
    fun `difficulty_stats that is missing, overlaps or misses runs gives no difficulty`() {
        fun difficulties(stats: String?): List<Any?> {
            val (db, runs) = totalAssault("stats${stats.hashCode()}", teams, stats = stats)
            val seasonId = import.import(raid(Content.TOTAL_ASSAULT, "S43", "2022-12-07"), db, runs)
            return dsl.fetch("select difficulty, runs from ranking_difficulties where season_id = ?", seasonId).map {
                it.intoList()
            }
        }
        val none = listOf<Any?>(listOf(null, 12))
        assertEquals(none, difficulties(null))
        assertEquals(none, difficulties("('Insane', 5, 1, 5, 0, 0), ('Extreme', 8, 5, 12, 0, 0)"))
        assertEquals(none, difficulties("('Insane', 4, 1, 4, 0, 0), ('Extreme', 7, 5, 11, 0, 0)"))
        // One difficulty in two ranges would be two rows of one key.
        assertEquals(none, difficulties("('Insane', 4, 1, 4, 0, 0), ('Insane', 8, 5, 12, 0, 0)"))
    }

    @Test
    fun `importing one season again leaves the other seasons alone`() {
        val (db, runs) = totalAssault("first", teams)
        val first = import.import(raid(Content.TOTAL_ASSAULT, "S43", "2022-12-07"), db, runs)
        val other = import.import(raid(Content.TOTAL_ASSAULT, "S80", "2025-07-30"), db, runs)
        import.import(raid(Content.TOTAL_ASSAULT, "S43", "2022-12-07"), db, runs)
        assertTrue(first != other)
        assertEquals(1, dsl.fetchCount(dsl.selectFrom("ranking_raids").where("season_id = ?", other)))
        assertEquals(2, dsl.fetchCount(dsl.selectFrom("ranking_difficulties").where("season_id = ?", other)))
        assertEquals(4, dsl.fetchCount(dsl.selectFrom("ranking_compositions").where("season_id = ?", other)))
    }

    @Test
    fun `a season is matched by its start day in Japan, not in UTC`() {
        // 2025-07-29 16:30 UTC is 2025-07-30 01:30 in Japan.
        dsl.execute(
            "update seasons set starts_at = cast('2025-07-29T16:30:00Z' as timestamptz) where source = $OURS and season_display = '80'",
        )
        val (db, runs) = totalAssault("japan-day", teams)
        val seasonId = import.import(raid(Content.TOTAL_ASSAULT, "S80", "2025-07-30"), db, runs)
        assertEquals(
            "80",
            dsl.fetchValue("select season_display from seasons where id = ?", seasonId),
        )
        assertFailsWith<RaidRefusedException> {
            import.import(
                raid(Content.TOTAL_ASSAULT, "S80", "2025-07-29"),
                db,
                runs,
            )
        }
    }

    // Every run of 10,050 has teams: 102 on odd ranks and 101 on even ones; below rank 100 a second party
    // with 105 borrowed.
    private val everyRun =
        """
        insert into complete_runs select crunid, point, rank from all_runs;
        insert into runs select rank, crunid from all_runs;
        insert into students select case when rank % 2 = 0 then 101 else 102 end, 'five', 90, 0, false, rank, false
          from all_runs;
        insert into runs select rank + 100000, crunid from all_runs where rank > 100;
        insert into students select 105, 'UE40', 90, 0, true, rank + 100000, false from all_runs where rank > 100;
        """.trimIndent()

    @Test
    fun `a 총력전 raid stores its rows by rank down to the platinum rank, in one pass`() {
        val (db, runs) = totalAssault("by-rank", everyRun, runs = 10_050)
        val seasonId = import.import(raid(Content.TOTAL_ASSAULT, "S43", "2022-12-07"), db, runs)

        // Every band to the platinum rank of 2022-12-07 (10,000), none past the last run.
        val bands =
            dsl
                .fetch(
                    "select rank_to, parties::int, clears from ranking_party_counts " +
                        "where season_id = ? and armor_type is null order by rank_to, parties",
                    seasonId,
                ).map { it.intoList() }
        assertEquals(
            listOf<List<Any?>>(
                listOf(100, 1, 100),
                listOf(500, 1, 100),
                listOf(500, 2, 400),
            ),
            bands.take(3),
        )
        assertEquals(listOf(10_000, 2, 9_900), bands.last())
        assertEquals(setOf(100, 500, 1_000, 2_000, 5_000, 10_000), bands.map { it[0] }.toSet())

        // The platinum group of the sets has no difficulty; the rows by difficulty have no rank_to.
        assertEquals(
            listOf<List<Any?>>(listOf(null, 10_000, 4), listOf("extreme", null, 4), listOf("insane", null, 2)),
            dsl
                .fetch(
                    "select difficulty, rank_to, count(*)::int from ranking_compositions where season_id = ? " +
                        "group by 1, 2 order by 1 nulls first",
                    seasonId,
                ).map { it.intoList() },
        )
        assertEquals(
            listOf<List<Any?>>(listOf(1_000, 500, 0, 900), listOf(10_000, 5_000, 0, 9_900)),
            dsl
                .fetch(
                    "select rank_to, (select clears from ranking_student_usage x where x.season_id = u.season_id " +
                        "and x.rank_to = u.rank_to and x.student_id = 101), own_clears, assist_clears " +
                        "from ranking_student_usage u where season_id = ? and student_id = 105 " +
                        "and rank_to is not null order by rank_to",
                    seasonId,
                ).map { it.intoList() },
        )
        assertEquals(
            0,
            dsl.fetchCount(
                dsl.selectFrom("ranking_fewest_weapon_clears").where("season_id = ? and difficulty is null", seasonId),
            ),
        )

        // The clears to the platinum rank, 50 a page.
        val pages =
            dsl.fetch(
                "select page, first_rank, last_rank, clears::int, items from ranking_clear_pages where season_id = ? order by page",
                seasonId,
            )
        assertEquals(200, pages.size)
        assertEquals(listOf<Any?>(1, 1, 50, 50), pages.first().intoList().take(4))
        assertEquals(listOf<Any?>(200, 9_951, 10_000, 50), pages.last().intoList().take(4))
        assertTrue(
            pages
                .first()
                .get("items")
                .toString()
                .startsWith("""[[1,99999,null,[[[102,"star5",false]]]],"""),
        )
        assertTrue(
            pages
                .last()
                .get("items")
                .toString()
                .endsWith("""[10000,40000,null,[[[101,"star5",false]],[[105,"weapon2",true]]]]]"""),
        )

        // The cut is 40,000, 59,999 points under 1위: finer bars of 1,000 points, over the whole shorter file.
        val bars = dsl.fetchValue("select score_bars::text from ranking_raids where season_id = ?", seasonId)
        val near = json.readTree(bars.toString())["near"]
        assertEquals(1_000, near["width"].intValue())
        assertEquals(10_050, near["bars"].values().sumOf { it[1].intValue() })
        assertEquals(0, dsl.fetchCount(dsl.selectFrom("ranking_armor_scores").where("season_id = ?", seasonId)))
    }

    @Test
    fun `a 대결전 raid stores a cut, a curve and score bars per armour type, without the zeros`() {
        val (db, runs) =
            grandAssault(
                "per-type",
                "insert into combined_difficulty_stats values (['Insane', 'Torment'], 2, 0, 0, 0), " +
                    "(['Insane', 'Insane'], 2, 0, 0, 0), " +
                    "(['Extreme', 'Insane'], 1, 0, 0, 0), (['Extreme', 'None'], 1, 0, 0, 0)",
            )
        val seasonId = import.import(raid(Content.GRAND_ASSAULT, "S40", "2026-12-16", tops), db, runs)
        assertEquals(
            listOf<List<Any?>>(
                listOf("light", 5, null, "[[1,900],[2,890],[3,500],[4,490],[5,480]]", BARS.format(5)),
                listOf("special", 6, null, "[[1,400],[2,400],[3,400],[4,400],[5,100],[6,100]]", BARS.format(6)),
            ),
            dsl
                .fetch(
                    "select armor_type, runs, cut, curve::text, score_bars::text from ranking_armor_scores " +
                        "where season_id = ? order by armor_type",
                    seasonId,
                ).map { row -> row.intoList().map { if (it is String) it.replace(" ", "") else it } },
        )
        // The pages of each type, by the season's rank, with that type's score and the total.
        assertEquals(
            listOf<List<Any?>>(
                listOf(
                    "light",
                    """[[1,900,1300,[[[101,"weapon1",false],[102,"star5",true]]]],[3,500,900,[[[101,"weapon1",false]]]]]""",
                ),
                listOf("special", """[[2,400,1290,[[[103,"weapon4",false]]]]]"""),
            ),
            dsl
                .fetch(
                    "select armor_type, items from ranking_clear_pages where season_id = ? order by armor_type",
                    seasonId,
                ).map { it.intoList() },
        )
    }

    @Test
    fun `a 대결전 raid stores its bands, rank groups and pages under each armour type`() {
        // 1,200 ranks, every one with teams in both types. Light: 101 alone; Special: 103, and on even
        // ranks a second party with 104. The counts fail their checks, so the rows have no difficulty.
        val db = dir.resolve("ga-by-rank.db")
        val parquet = dir.resolve("ga-by-rank.parquet")
        duck(db) {
            execute(
                "create table all_runs as select (r * 7)::UBIGINT crunid, (3000000 - 2 * r)::UINTEGER point, " +
                    "r::UINTEGER rank, (1000000 - r)::INTEGER Special_point, (2000000 - r)::INTEGER Light_point " +
                    "from range(1, 1201) t(r)",
            )
            execute("create table complete_runs as select * from all_runs")
            execute(
                "create table combined_difficulty_stats (difficulties VARCHAR[], run_count UINTEGER, " +
                    "avg_total_points DOUBLE, min_total_points UINTEGER, max_total_points UINTEGER)",
            )
            execute("insert into combined_difficulty_stats values (['Insane', 'Torment'], 1, 0, 0, 0)")
            for (armor in listOf("Light", "Special")) {
                execute("create table runs_$armor (runid UINTEGER, crunid UBIGINT)")
                execute(
                    "create table students_$armor (sid INTEGER, build ENUM('one', 'two', 'three', 'four', " +
                        "'five', 'UE30', 'UE40', 'UE50', 'UE60'), " +
                        "level UTINYINT, slot UTINYINT, assist BOOLEAN, runid UINTEGER, mulligan UTINYINT)",
                )
                execute("insert into runs_$armor select rank, crunid from all_runs")
            }
            execute("insert into students_Light select 101, 'five', 90, 0, false, rank, 0 from all_runs")
            execute("insert into students_Special select 103, 'five', 90, 0, false, rank, 0 from all_runs")
            execute("insert into runs_Special select rank + 10000, crunid from all_runs where rank % 2 = 0")
            execute(
                "insert into students_Special select 104, 'four', 90, 0, false, rank + 10000, 0 " +
                    "from all_runs where rank % 2 = 0",
            )
            execute("copy (select * from all_runs order by rank) to '${sql(parquet)}' (format parquet)")
            execute("drop table all_runs")
        }
        val seasonId =
            import.import(
                raid(Content.GRAND_ASSAULT, "S40", "2026-12-16", tops),
                RankingDownload(db, null, null),
                RankingDownload(parquet, null, null),
            )

        assertEquals(
            1_200,
            dsl.fetchValue("select teams_complete_to_rank from ranking_raids where season_id = ?", seasonId),
        )
        assertEquals(
            listOf<List<Any?>>(
                listOf("light", 100, 1, 100),
                listOf("light", 500, 1, 500),
                listOf("light", 1_000, 1, 1_000),
                listOf("special", 100, 1, 50),
                listOf("special", 100, 2, 50),
                listOf("special", 500, 1, 250),
                listOf("special", 500, 2, 250),
                listOf("special", 1_000, 1, 500),
                listOf("special", 1_000, 2, 500),
            ),
            dsl
                .fetch(
                    "select armor_type, rank_to, parties::int, clears from ranking_party_counts " +
                        "where season_id = ? order by 1, 2, 3",
                    seasonId,
                ).map { it.intoList() },
        )
        // The usage to rank 1,000 per type; no platinum group, as the teams stop before rank 20,000.
        assertEquals(
            listOf<List<Any?>>(
                listOf("light", 101, 1_000),
                listOf("special", 103, 1_000),
                listOf("special", 104, 500),
            ),
            dsl
                .fetch(
                    "select armor_type, student_id, clears from ranking_student_usage " +
                        "where season_id = ? and rank_to = 1000 order by 1, 2",
                    seasonId,
                ).map { it.intoList() },
        )
        assertEquals(
            0,
            dsl.fetchValue(
                "select count(*)::int from ranking_compositions where season_id = ? and rank_to is not null",
                seasonId,
            ),
        )
        assertEquals(
            listOf<List<Any?>>(listOf("light", 24, 1_200), listOf("special", 24, 1_200)),
            dsl
                .fetch(
                    "select armor_type, count(*)::int, sum(clears)::int from ranking_clear_pages " +
                        "where season_id = ? group by 1 order by 1",
                    seasonId,
                ).map { it.intoList() },
        )
    }

    @Test
    fun `an armour type's curve keeps both sides of its difficulty borders, and every place under 100 runs`() {
        // A straight line of 1,000 runs: without borders the curve needs nothing between its ends.
        val line = IntArray(1_000) { 1_000_000 - it }
        val bands =
            ArmorBands(
                ArmorType.LIGHT,
                listOf(
                    Band(Difficulty.TORMENT, 300, 999_701, 1_000_000),
                    Band(Difficulty.INSANE, 700, 999_001, 999_700),
                ),
                0,
            )

        fun ranks(bands: ArmorBands?) =
            import
                .armorScore("line", ArmorType.LIGHT, line, bands, 500)!!
                .curve
                .map { it[0] }
                .toSet()
        assertTrue(ranks(bands).containsAll(listOf(300, 301, 500, 501)))
        val plain = ranks(null)
        assertTrue(plain.containsAll(listOf(500, 501)))
        assertFalse(300 in plain || 301 in plain)

        // Under 100 runs, every place; no cut above the last one.
        val few = import.armorScore("few", ArmorType.LIGHT, IntArray(50) { 5_000 - it * 7 }, bands, 500)!!
        assertEquals((1..50).toList(), few.curve.map { it[0] })
        assertNull(few.cut)
    }

    @Test
    fun `an armour type whose curve passes its limits gets no row and a log line`(output: CapturedOutput) {
        // A step of 1,000 points every two places: a point at every place, past the 20,000 allowed.
        val stairs = IntArray(50_000) { 100_000_000 - it / 2 * 1_000 }
        assertNull(import.armorScore("stairs", ArmorType.LIGHT, stairs, null, 20_000))
        assertTrue(
            output.all.lines().any {
                " WARN " in it &&
                    "stairs: armour type light has no cut or graph of its own: the curve needs more than" in it
            },
        )
        val zeros = intArrayOf(300, 200, 0, 0)
        val kept = import.armorScore("zeros", ArmorType.SPECIAL, zeros, null, 2)!!
        assertEquals(listOf(2, 200), listOf(kept.runs, kept.cut))
    }

    private companion object {
        val STUDENTS = listOf(101, 102, 103, 104, 105, 106)

        /** One bar of 10,000 points from 0, with a count of clears. */
        const val BARS = """{"bars":[[0,%d]],"width":10000}"""

        /** Marks the seasons this test writes. */
        const val OURS = "cast('{\"rankingTest\": true}' as jsonb)"
    }
}
