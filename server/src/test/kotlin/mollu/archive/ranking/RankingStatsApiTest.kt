package mollu.archive.ranking

import mollu.archive.account.AccountDbTest
import mollu.archive.security.problem
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.springframework.http.MediaType
import org.springframework.test.web.servlet.get
import tools.jackson.databind.JsonNode
import tools.jackson.databind.json.JsonMapper
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/**
 * The ranking API (japan ranking stats plan 8) on made-up rows, written as the import writes them:
 * 총력전 S43 (two difficulties) and 대결전 S40 (one armour type). Students 301 to 306 (307 to 321
 * exist only to fill the longest filters).
 *
 * S43 insane: set A {301, 302, 303} twice (best rank 1): party 1 301 and 302 (302 borrowed once),
 * party 2 303 and 301 (301 borrowed both times); set B {302, 304} once (304 borrowed). Extreme:
 * set C {301, 305} twice.
 */
class RankingStatsApiTest : AccountDbTest() {
    private val json = JsonMapper.builder().build()
    private var ta = 0L
    private var ga = 0L

    @BeforeEach
    fun rows() {
        cleanUp()
        dsl.execute(
            "insert into bosses (key, external_id, origin, name, supports_total_assault, supports_grand_assault, " +
                "armor_type, created_at, updated_at) values ('rankapi', null, 'manual', '랭킹API보스', true, true, " +
                "'heavy', now(), now())",
        )
        ta = season("total_assault", "43", "2022-12-07")
        ga = season("grand_assault", "40", "2026-12-16")
        for (id in 301..321) {
            dsl.execute(
                "insert into students (id, origin, name, role, attack_type, defense_type, released_jp, " +
                    "released_global, created_at, updated_at) values (?, 'manual', ?, 'striker', 'mystic', 'light', " +
                    "true, true, now(), now())",
                id,
                "랭킹API$id",
            )
        }
        raid(ta, cut = null, curve = "[[1, 99999], [12, 49988]]")
        raid(
            ga,
            cut = 104888897,
            curve = "[[1, 120000000], [20000, 104888897], [30000, 90000000]]",
            scoreBars =
                """{"width": 10000, "bars": [[90000000, 10000], [104880000, 9999], [120000000, 1]],
                    "near": {"width": 200000, "bars": [[104800000, 9999], [120000000, 1]]}}""",
        )
        difficulty(ta, null, "insane", 4, 3, "1, 4, 99996, 99999")
        difficulty(ta, null, "extreme", 8, 2, "5, 12, 49988, 49995")
        difficulty(ga, "light", "torment", 10, 1, "null, null, null, null")
        composition(
            ta,
            null,
            "insane",
            "{301, 302, 303}",
            """[{"students": [301, 302], "assists": {"302": 1}, "opening": [1, 2], "openingClears": 2},
                {"students": [303, 301], "assists": {"301": 2}, "opening": null, "openingClears": 0}]""",
            clears = 2,
            best = 1,
        )
        composition(
            ta,
            null,
            "insane",
            "{302, 304}",
            """[{"students": [302, 304], "assists": {"304": 1}, "opening": [3, 1], "openingClears": 1}]""",
            clears = 1,
            best = 2,
        )
        composition(
            ta,
            null,
            "extreme",
            "{301, 305}",
            """[{"students": [301, 305], "assists": {}, "opening": null, "openingClears": 0}]""",
            clears = 2,
            best = 5,
        )
        composition(
            ga,
            "light",
            "torment",
            "{301, 306}",
            """[{"students": [306, 301], "assists": {"306": 1}, "opening": null, "openingClears": 0}]""",
            clears = 1,
            best = 3,
        )
        usage(ta, null, "insane", 301, 2, 2, 2, """{"star5": 2}""", """{"weapon2": 2}""")
        usage(ta, null, "insane", 302, 3, 2, 1, """{"weapon1": 2}""", """{"star4": 1}""")
        usage(ta, null, "insane", 303, 2, 2, 0, """{"star3": 2}""", "{}")
        usage(ta, null, "insane", 304, 1, 0, 1, "{}", """{"weapon4": 1}""")
        usage(ta, null, "extreme", 301, 2, 2, 0, """{"star5": 2}""", "{}")
        usage(ga, "light", "torment", 301, 1, 1, 0, """{"weapon3": 1}""", "{}")
        dsl.execute(
            "insert into ranking_fewest_weapon_clears (season_id, armor_type, difficulty, weapons, rank, score, " +
                "parties) values (?, null, 'insane', 0, 1, 99999, " +
                "cast('[[{\"id\": 302, \"build\": \"star5\", \"assist\": false}, " +
                "{\"id\": 301, \"build\": \"weapon2\", \"assist\": true}]]' as jsonb))",
            ta,
        )
        // The rows by rank (plan 11): S43 down to rank 1,000 and to its platinum rank 20,000 (set D {301, 306}
        // three times, 301 own, 306 borrowed once), and a 대결전 armour type by its own scores.
        partyCount(ta, null, 100, 1, 1)
        partyCount(ta, null, 1_000, 1, 1)
        partyCount(ta, null, 1_000, 2, 1)
        partyCount(ta, null, 20_000, 1, 2)
        partyCount(ta, null, 20_000, 2, 1)
        partyCount(ga, "light", 20_000, 1, 5)
        composition(
            ta,
            null,
            null,
            "{301, 306}",
            """[{"students": [301], "assists": {}, "opening": null, "openingClears": 0},
                {"students": [306], "assists": {"306": 1}, "opening": null, "openingClears": 0}]""",
            clears = 3,
            best = 1,
            rankTo = 20_000,
        )
        usage(ta, null, null, 301, 1, 1, 0, """{"star5": 1}""", "{}", rankTo = 1_000)
        usage(ta, null, null, 301, 3, 3, 0, """{"star5": 3}""", "{}", rankTo = 20_000)
        usage(ta, null, null, 306, 3, 2, 1, """{"star5": 2}""", """{"star4": 1}""", rankTo = 20_000)
        dsl.execute(
            "insert into ranking_armor_scores (season_id, armor_type, runs, cut, curve, score_bars) values " +
                "(?, 'light', 9, 39396720, '[[1, 40000000], [20000, 39396720]]', " +
                "'{\"width\": 10000, \"bars\": [[39390000, 20000]], " +
                "\"near\": {\"width\": 2000, \"bars\": [[39396000, 20000]]}}')",
            ga,
        )
        page(
            ta,
            1,
            1,
            60,
            """[[1, 99999, null, [[[301, "star5", false]], [[306, "star4", true]]]],
                [60, 99000, null, [[[302, "weapon1", false]]]]]""",
        )
        page(ta, 2, 70, 90, """[[90, 98000, null, [[[303, "star3", false]]]]]""")
        page(ga, 1, 2, 2, """[[2, 39000000, 104000000, [[[301, "weapon3", false]]]]]""", armor = "light")
        // A row stored with the opening order, before it left the answers: it is not read.
        dsl.execute(
            "insert into ranking_fewest_weapon_clears (season_id, armor_type, difficulty, weapons, rank, score, " +
                "parties) values (?, 'light', 'torment', 1, 3, 5000, " +
                "cast('[[{\"id\": 301, \"build\": \"weapon3\", \"assist\": false, \"opening\": 1}, " +
                "{\"id\": 302, \"build\": \"star5\", \"assist\": true, \"opening\": 0}]]' as jsonb))",
            ga,
        )
    }

    @AfterEach
    fun cleanUp() {
        dsl.execute("delete from schedule_observations where source_id like 'rankapi-%'")
        dsl.execute("delete from ranking_raids where season_id in (select id from seasons where boss_key = 'rankapi')")
        dsl.execute("delete from seasons where boss_key = 'rankapi'")
        dsl.execute("delete from bosses where key = 'rankapi'")
        dsl.execute("delete from students where name like '랭킹API%'")
    }

    private fun season(
        content: String,
        display: String,
        day: String,
    ): Long =
        dsl
            .fetchValue(
                "insert into seasons (region, content, external_id, season_display, boss_key, terrain, starts_at, " +
                    "ends_at, origin, created_at, updated_at) values ('jp', ?, null, ?, 'rankapi', 'indoor', " +
                    "cast(? as timestamptz), cast(? as timestamptz) + interval '7 days', 'manual', now(), now()) " +
                    "returning id",
                content,
                display,
                "${day}T04:00:00Z",
                "${day}T04:00:00Z",
            ).toString()
            .toLong()

    private fun raid(
        season: Long,
        cut: Int?,
        curve: String,
        scoreBars: String? = null,
    ) = dsl.execute(
        "insert into ranking_raids (season_id, source, manifest_entry, db_sha256, runs_sha256, runs, team_runs, " +
            "teams_complete_to_rank, has_opening_order, platinum_rank, cut, curve, score_bars, first_imported_at, " +
            "imported_at) " +
            "values (?, 'plana', '{}', repeat('a', 64), repeat('b', 64), 12, 5, 3, true, 20000, ?, " +
            "cast(? as jsonb), cast(? as jsonb), '2026-12-28T00:00:00Z', '2026-12-28T01:00:00Z')",
        season,
        cut,
        curve,
        scoreBars,
    )

    private fun difficulty(
        season: Long,
        armor: String?,
        difficulty: String?,
        runs: Int,
        teamClears: Int,
        ranges: String,
    ) = dsl.execute(
        "insert into ranking_difficulties (season_id, armor_type, difficulty, runs, team_clears, rank_from, rank_to, " +
            "score_from, score_to) values (?, ?, ?, ?, ?, $ranges)",
        season,
        armor,
        difficulty,
        runs,
        teamClears,
    )

    private fun composition(
        season: Long,
        armor: String?,
        difficulty: String?,
        students: String,
        parties: String,
        clears: Int,
        best: Int,
        rankTo: Int? = null,
    ) = dsl.execute(
        "insert into ranking_compositions (season_id, armor_type, difficulty, students, parties, party_count, " +
            "clears, best_rank, rank_to) values (?, ?, ?, cast(? as int[]), cast(? as jsonb), ?, ?, ?, ?)",
        season,
        armor,
        difficulty,
        students,
        parties,
        json.readTree(parties).size(),
        clears,
        best,
        rankTo,
    )

    private fun partyCount(
        season: Long,
        armor: String?,
        rankTo: Int,
        parties: Int,
        clears: Int,
    ) = dsl.execute(
        "insert into ranking_party_counts (season_id, armor_type, rank_to, parties, clears) values (?, ?, ?, ?, ?)",
        season,
        armor,
        rankTo,
        parties,
        clears,
    )

    private fun page(
        season: Long,
        page: Int,
        first: Int,
        last: Int,
        items: String,
        armor: String? = null,
    ) = dsl.execute(
        "insert into ranking_clear_pages (season_id, armor_type, page, first_rank, last_rank, clears, items) " +
            "values (?, ?, ?, ?, ?, ?, ?)",
        season,
        armor,
        page,
        first,
        last,
        json.readTree(items).size(),
        items,
    )

    private fun usage(
        season: Long,
        armor: String?,
        difficulty: String?,
        student: Int,
        clears: Int,
        own: Int,
        assist: Int,
        ownBuilds: String,
        assistBuilds: String,
        rankTo: Int? = null,
    ) = dsl.execute(
        "insert into ranking_student_usage (season_id, armor_type, difficulty, student_id, clears, own_clears, " +
            "assist_clears, own_builds, assist_builds, rank_to) values (?, ?, ?, ?, ?, ?, ?, cast(? as jsonb), " +
            "cast(? as jsonb), ?)",
        season,
        armor,
        difficulty,
        student,
        clears,
        own,
        assist,
        ownBuilds,
        assistBuilds,
        rankTo,
    )

    private fun read(path: String): JsonNode =
        json.readTree(
            mockMvc
                .get(path)
                .andExpect { status { isOk() } }
                .andReturn()
                .response.contentAsString,
        )

    private fun text(node: JsonNode) = if (node.isNull) null else node.stringValue()

    /** studentId to [clears, own, assist]. */
    private fun counts(body: JsonNode) =
        body["students"].values().associate {
            it["studentId"].intValue() to
                listOf(it["clears"].intValue(), it["ownClears"].intValue(), it["assistClears"].intValue())
        }

    @Test
    fun `the seasons are listed newest first with their cut and difficulties, for anyone`() {
        val seasons =
            read("/api/v1/ranking-stats/seasons")["seasons"].values().filter {
                it["seasonId"].longValue() in
                    setOf(ta, ga)
            }
        assertEquals(listOf(ga, ta), seasons.map { it["seasonId"].longValue() })
        val (grand, total) = seasons
        assertEquals("grand_assault", grand["content"].stringValue())
        assertEquals(104888897, grand["cut"].intValue())
        assertTrue(total["cut"].isNull)
        assertEquals(20000, total["platinumRank"].intValue())
        assertEquals(3, total["teamsCompleteToRank"].intValue())
        assertEquals(listOf("insane", "extreme"), total["difficulties"].values().map { it["difficulty"].stringValue() })
        assertTrue(total["difficulties"][0]["armorType"].isNull)
        assertEquals(3, total["difficulties"][0]["teamClears"].intValue())
        assertEquals("light", grand["difficulties"][0]["armorType"].stringValue())
        assertTrue(grand["difficulties"][0]["rankFrom"].isNull)
        assertTrue(total.has("curve").not())
    }

    @Test
    fun `one season has its whole curve and score bars, and a season without data is 404`() {
        val body = read("/api/v1/ranking-stats/seasons/$ga")
        assertEquals(ga, body["season"]["seasonId"].longValue())
        assertEquals(
            listOf(listOf(1, 120000000), listOf(20000, 104888897), listOf(30000, 90000000)),
            body["curve"].values().map { p ->
                p.values().map { it.intValue() }
            },
        )
        assertEquals(10000, body["scoreBars"]["width"].intValue())
        assertEquals(
            listOf(listOf(90000000, 10000), listOf(104880000, 9999), listOf(120000000, 1)),
            body["scoreBars"]["bars"].values().map { b -> b.values().map { it.intValue() } },
        )
        // A raid stored before the score bars has none.
        assertTrue(read("/api/v1/ranking-stats/seasons/$ta")["scoreBars"].isNull)
        mockMvc.get("/api/v1/ranking-stats/seasons/999999").andExpect { problem(404, "rankingSeasonNotFound") }
    }

    @Test
    fun `compositions come most clears first, with their 조력자 and no opening order`() {
        val body = read("/api/v1/ranking-stats/seasons/$ta/compositions?difficulty=insane")
        assertEquals(2, body["totalCount"].intValue())
        assertEquals(1, body["totalPages"].intValue())
        val (first, second) = body["items"].values().toList()
        assertEquals(2, first["clears"].intValue())
        assertEquals(1, first["bestRank"].intValue())
        val party = first["parties"][0]
        assertEquals(listOf(301, 302), party["students"].values().map { it.intValue() })
        assertEquals(302, party["assists"][0]["studentId"].intValue())
        assertEquals(1, party["assists"][0]["clears"].intValue())
        // Stored rows still hold it; the answer leaves it out (spec 8, 보스 통계).
        assertEquals(setOf("students", "assists"), party.propertyNames().toSet())
        assertEquals(listOf(302, 304), second["parties"][0]["students"].values().map { it.intValue() })
        // Another bucket of the same season, and a 대결전 armour type.
        assertEquals(
            1,
            read("/api/v1/ranking-stats/seasons/$ta/compositions?difficulty=extreme")["totalCount"].intValue(),
        )
        val grand = read("/api/v1/ranking-stats/seasons/$ga/compositions?armorType=light&difficulty=torment")
        assertEquals(1, grand["totalCount"].intValue())
        // No armour type is the 총력전 bucket, which a 대결전 has not.
        assertEquals(
            0,
            read("/api/v1/ranking-stats/seasons/$ga/compositions?difficulty=torment")["totalCount"].intValue(),
        )
        val past = read("/api/v1/ranking-stats/seasons/$ta/compositions?difficulty=insane&page=2")
        assertEquals(0, past["items"].size())
        assertEquals(2, past["page"].intValue())
    }

    @Test
    fun `include counts the 조력자 as part of the set, and exclude takes out every set with the student`() {
        fun students(query: String): List<Set<Int>> {
            val items = read("/api/v1/ranking-stats/seasons/$ta/compositions?difficulty=insane&$query")["items"]
            return items.values().map { item ->
                item["parties"].values().flatMap { p -> p["students"].values().map { it.intValue() } }.toSet()
            }
        }
        // 304 stands in set B only as the 조력자.
        assertEquals(listOf(setOf(302, 304)), students("include=304"))
        assertEquals(listOf(setOf(301, 302, 303), setOf(302, 304)), students("include=302"))
        assertEquals(listOf(setOf(301, 302, 303)), students("include=302&include=301"))
        assertEquals(listOf(setOf(302, 304)), students("exclude=303"))
        assertEquals(emptyList(), students("include=303&exclude=301"))
    }

    @Test
    fun `the fewest clear leaves out the opening order a row stored before still holds`() {
        val path = "/api/v1/ranking-stats/seasons/$ga/students?armorType=light&difficulty=torment"
        val members = read(path)["fewestWeapons"]["parties"][0].values()
        assertEquals(listOf(301, 302), members.map { it["studentId"].intValue() })
        assertTrue(members.none { it.has("opening") })
    }

    @Test
    fun `usage without a filter is the stored one with builds and the clear with the fewest 전용무기`() {
        val body = read("/api/v1/ranking-stats/seasons/$ta/students?difficulty=insane")
        assertEquals(3, body["clears"].intValue())
        assertEquals(listOf(302, 301, 303, 304), body["students"].values().map { it["studentId"].intValue() })
        assertEquals(listOf(3, 2, 1), counts(body).getValue(302))
        assertEquals(2, body["students"][0]["ownBuilds"]["weapon1"].intValue())
        assertEquals(1, body["students"][0]["assistBuilds"]["star4"].intValue())
        val fewest = body["fewestWeapons"]
        assertEquals(0, fewest["weapons"].intValue())
        assertEquals(99999, fewest["score"].intValue())
        assertEquals(301, fewest["parties"][0][1]["studentId"].intValue())
        assertEquals("weapon2", fewest["parties"][0][1]["build"].stringValue())
        assertTrue(fewest["parties"][0][1]["assist"].booleanValue())
        assertTrue(read("/api/v1/ranking-stats/seasons/$ta/students?difficulty=extreme")["fewestWeapons"].isNull)
    }

    @Test
    fun `usage with a filter is counted from the sets that match, and agrees with the stored one`() {
        val one = read("/api/v1/ranking-stats/seasons/$ta/students?difficulty=insane&include=303")
        assertEquals(2, one["clears"].intValue())
        // 301: own in party 1 and borrowed in party 2, in both clears.
        assertEquals(mapOf(301 to listOf(2, 2, 2), 302 to listOf(2, 1, 1), 303 to listOf(2, 2, 0)), counts(one))
        assertTrue(one["students"][0]["ownBuilds"].isNull)
        assertTrue(one["fewestWeapons"].isNull)
        // Leaving out a student no set has keeps every set: the same counts as the stored usage.
        val all = read("/api/v1/ranking-stats/seasons/$ta/students?difficulty=insane&exclude=306")
        assertEquals(3, all["clears"].intValue())
        assertEquals(counts(read("/api/v1/ranking-stats/seasons/$ta/students?difficulty=insane")), counts(all))
        val none = read("/api/v1/ranking-stats/seasons/$ta/students?difficulty=insane&include=305")
        assertEquals(0, none["clears"].intValue())
        assertEquals(0, none["students"].size())
    }

    @Test
    fun `a wrong filter is 400 invalidFilter, and a season without data 404`() {
        for (path in listOf("compositions", "students")) {
            val base = "/api/v1/ranking-stats/seasons/$ta/$path"
            // The detail tells the checks apart, so the code alone would not pass a wrong check.
            for ((query, detail) in listOf(
                "difficulty=hell" to "difficulty is not valid.",
                "armorType=paper" to "armorType is not valid.",
                "difficulty=insane&difficulty=extreme" to "difficulty is given more than once.",
                "include=abc" to "include is not valid.",
                "include=99999" to "A student does not exist.",
                "include=301&exclude=301" to "A student is in include and exclude.",
                (1..11).joinToString("&") { "include=${300 + it}" } to "include is not valid.",
                (1..21).joinToString("&") { "exclude=${300 + it}" } to "exclude is not valid.",
            )) {
                mockMvc.get("$base?$query").andExpect {
                    problem(400, "invalidFilter")
                    jsonPath("$.detail") { value(detail) }
                }
            }
            // As in the tactic list: 10 to include, 20 to exclude.
            mockMvc.get("$base?" + (2..21).joinToString("&") { "exclude=${300 + it}" }).andExpect {
                status { isOk() }
            }
            mockMvc
                .get(
                    "/api/v1/ranking-stats/seasons/999999/$path",
                ).andExpect { problem(404, "rankingSeasonNotFound") }
        }
        mockMvc.get("/api/v1/ranking-stats/seasons/$ta/compositions?page=0").andExpect { problem(400, "invalidFilter") }
    }

    @Test
    fun `an id that is not a number is Spring's 400 problem without a code`() {
        for (path in listOf("seasons/abc", "seasons/abc/compositions", "seasons/abc/students", "students/abc")) {
            mockMvc.get("/api/v1/ranking-stats/$path").andExpect {
                status { isBadRequest() }
                content { contentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON) }
                jsonPath("$.code") { doesNotExist() }
            }
        }
    }

    @Test
    fun `one student's seasons come newest first with the base of each, and an unknown student is 404`() {
        val rows = read("/api/v1/ranking-stats/students/301")["seasons"]
        assertEquals(
            listOf(listOf(ga, "light", "torment"), listOf(ta, null, "insane"), listOf(ta, null, "extreme")),
            rows.values().map { listOf(it["seasonId"].longValue(), text(it["armorType"]), text(it["difficulty"])) },
        )
        assertEquals(
            listOf(2, 2, 2, 3),
            rows[1].let {
                listOf(it["clears"], it["ownClears"], it["assistClears"], it["teamClears"]).map { n ->
                    n.intValue()
                }
            },
        )
        assertEquals(1, rows[0]["teamClears"].intValue())
        assertEquals(0, read("/api/v1/ranking-stats/students/306")["seasons"].size())
        mockMvc.get("/api/v1/ranking-stats/students/99999").andExpect { problem(404, "studentNotFound") }
    }

    @Test
    fun `pages hold 20 sets, equal clears going to the best rank first`() {
        // 22 sets in pairs of equal clears, the worse rank of each pair written first.
        val expected = mutableListOf<List<Int>>()
        for (i in 0 until 22) {
            val clears = 40 - i / 2
            val best = 100 + i / 2 * 2 + (1 - i % 2)
            composition(ta, null, "torment", "{${1000 + i}}", "[]", clears, best)
            expected += listOf(clears, best)
        }
        expected.sortWith(compareByDescending<List<Int>> { it[0] }.thenBy { it[1] })
        val pages = (1..2).map { read("/api/v1/ranking-stats/seasons/$ta/compositions?difficulty=torment&page=$it") }
        assertEquals(listOf(20, 2), pages.map { it["items"].size() })
        assertEquals(listOf(2, 2), pages.map { it["totalPages"].intValue() })
        assertEquals(22, pages[0]["totalCount"].intValue())
        assertEquals(
            expected,
            pages.flatMap { page ->
                page["items"].values().map { listOf(it["clears"].intValue(), it["bestRank"].intValue()) }
            },
        )
    }

    @Test
    fun `no difficulty is the bucket whose difficulty is not known`() {
        difficulty(ta, null, null, 3, 1, "null, null, null, null")
        composition(
            ta,
            null,
            null,
            "{301, 304}",
            """[{"students": [301, 304], "assists": {}, "opening": null, "openingClears": 0}]""",
            clears = 1,
            best = 9,
        )
        usage(ta, null, null, 304, 1, 1, 0, """{"star5": 1}""", "{}")
        val sets = read("/api/v1/ranking-stats/seasons/$ta/compositions")["items"]
        assertEquals(listOf(9), sets.values().map { it["bestRank"].intValue() })
        val usage = read("/api/v1/ranking-stats/seasons/$ta/students")
        assertEquals(1, usage["clears"].intValue())
        assertEquals(mapOf(304 to listOf(1, 1, 0)), counts(usage))
        val filtered = read("/api/v1/ranking-stats/seasons/$ta/students?include=301")
        assertEquals(mapOf(301 to listOf(1, 1, 0), 304 to listOf(1, 1, 0)), counts(filtered))
        assertEquals(
            2,
            read("/api/v1/ranking-stats/seasons/$ta/compositions?difficulty=insane")["totalCount"].intValue(),
        )
    }

    private fun ints(node: JsonNode) = node.values().map { it.intValue() }

    @Test
    fun `the seasons carry the cuts per armour type and the base of the platinum group`() {
        val seasons =
            read(
                "/api/v1/ranking-stats/seasons",
            )["seasons"].values().associateBy { it["seasonId"].longValue() }
        val grand = seasons.getValue(ga)
        assertEquals(
            listOf(listOf("light", 9, 39396720)),
            grand["armorCuts"].values().map {
                listOf(
                    it["armorType"].stringValue(),
                    it["runs"].intValue(),
                    it["cut"].intValue(),
                )
            },
        )
        assertEquals(
            listOf("light" to 5),
            grand["platinumTeamClears"].values().map {
                it["armorType"].stringValue() to
                    it["clears"].intValue()
            },
        )
        val total = seasons.getValue(ta)
        assertEquals(0, total["armorCuts"].size())
        // Only the band of the platinum rank, 20,000: 2 + 1.
        assertEquals(
            listOf(null to 3),
            total["platinumTeamClears"].values().map {
                text(it["armorType"]) to
                    it["clears"].intValue()
            },
        )
    }

    @Test
    fun `one season has its clears by number of parties per band, and its finer bars near platinum`() {
        val bands = read("/api/v1/ranking-stats/seasons/$ta")["rankPartyCounts"]
        assertEquals(listOf(100, 1_000, 20_000), bands.values().map { it["rankTo"].intValue() })
        val platinum = bands[2]
        assertTrue(platinum["armorType"].isNull)
        assertEquals(3, platinum["clears"].intValue())
        assertEquals(
            listOf(listOf(1, 2), listOf(2, 1)),
            platinum["counts"].values().map { listOf(it["parties"].intValue(), it["clears"].intValue()) },
        )
        val near = read("/api/v1/ranking-stats/seasons/$ga")["scoreBars"]["near"]
        assertEquals(200_000, near["width"].intValue())
        assertEquals(listOf(listOf(104800000, 9999), listOf(120000000, 1)), near["bars"].values().map { ints(it) })
        assertEquals(
            listOf("light" to 20_000),
            read("/api/v1/ranking-stats/seasons/$ga")["rankPartyCounts"].values().map {
                it["armorType"].stringValue() to it["rankTo"].intValue()
            },
        )
    }

    @Test
    fun `one armour type has its own cut, curve and bars, and a type or season without them is 404`() {
        val light = read("/api/v1/ranking-stats/seasons/$ga/armors/light")
        assertEquals("light", light["armorType"].stringValue())
        assertEquals(listOf(9, 39396720), listOf(light["runs"].intValue(), light["cut"].intValue()))
        assertEquals(listOf(listOf(1, 40000000), listOf(20000, 39396720)), light["curve"].values().map { ints(it) })
        assertEquals(listOf(listOf(39390000, 20000)), light["scoreBars"]["bars"].values().map { ints(it) })
        assertEquals(2000, light["scoreBars"]["near"]["width"].intValue())
        mockMvc
            .get(
                "/api/v1/ranking-stats/seasons/$ga/armors/special",
            ).andExpect { problem(404, "rankingArmorNotFound") }
        mockMvc.get("/api/v1/ranking-stats/seasons/$ta/armors/light").andExpect { problem(404, "rankingArmorNotFound") }
        mockMvc
            .get(
                "/api/v1/ranking-stats/seasons/999999/armors/light",
            ).andExpect { problem(404, "rankingSeasonNotFound") }
        mockMvc.get("/api/v1/ranking-stats/seasons/$ga/armors/paper").andExpect { problem(400, "invalidFilter") }
    }

    @Test
    fun `the clears by rank come a page at a time, by page or by the rank on it`() {
        fun clears(query: String) = read("/api/v1/ranking-stats/seasons/$ta/clears$query")
        val first = clears("")
        assertEquals(
            listOf(1, 2, 3),
            listOf(first["page"], first["totalPages"], first["totalCount"]).map { it.intValue() },
        )
        assertEquals(listOf(1, 60), first["items"].values().map { it["rank"].intValue() })
        val borrowed = first["items"][0]["parties"][1][0]
        assertEquals(
            listOf<Any>(306, "star4", true),
            listOf(
                borrowed["studentId"].intValue(),
                borrowed["build"].stringValue(),
                borrowed["assist"].booleanValue(),
            ),
        )
        assertEquals(99999, first["items"][0]["score"].intValue())
        // A 총력전 has one score; a 대결전 clear has the type's score and the total.
        assertTrue(first["items"][0]["totalScore"].isNull)
        val light = read("/api/v1/ranking-stats/seasons/$ga/clears?armorType=light")["items"][0]
        assertEquals(
            listOf(2, 39000000, 104000000),
            listOf("rank", "score", "totalScore").map { light[it].intValue() },
        )
        // A rank on a page, one between two pages, and one past the last.
        for ((rank, page) in listOf(60 to 1, 65 to 2, 90 to 2, 999 to 2, 1 to 1)) {
            assertEquals(page, clears("?rank=$rank")["page"].intValue(), "rank $rank")
        }
        assertEquals(listOf(90), clears("?page=2")["items"].values().map { it["rank"].intValue() })
        assertEquals(0, clears("?page=3")["items"].size())
        // No armour type is the 총력전 list, which a 대결전 has not.
        val none = read("/api/v1/ranking-stats/seasons/$ga/clears?rank=5")
        assertEquals(
            listOf(0, 0, 0),
            listOf(none["items"].size(), none["totalPages"].intValue(), none["totalCount"].intValue()),
        )
        for (query in listOf("page=1&rank=1", "rank=0", "page=x", "armorType=paper", "rank=1&rank=2")) {
            mockMvc.get("/api/v1/ranking-stats/seasons/$ta/clears?$query").andExpect { problem(400, "invalidFilter") }
        }
        mockMvc.get("/api/v1/ranking-stats/seasons/999999/clears").andExpect { problem(404, "rankingSeasonNotFound") }
    }

    @Test
    fun `within=platinum reads the platinum group in place of a difficulty, with its base and party counts`() {
        val sets = read("/api/v1/ranking-stats/seasons/$ta/compositions?within=platinum")
        assertEquals(1, sets["totalCount"].intValue())
        assertEquals(
            listOf(listOf(2, 3)),
            sets["partyCounts"].values().map {
                listOf(it["parties"].intValue(), it["clears"].intValue())
            },
        )
        // The rows by difficulty keep their own, and the group does not leak into them.
        assertEquals(
            listOf(listOf(1, 1), listOf(2, 2)),
            read("/api/v1/ranking-stats/seasons/$ta/compositions?difficulty=insane")["partyCounts"].values().map {
                listOf(it["parties"].intValue(), it["clears"].intValue())
            },
        )
        val usage = read("/api/v1/ranking-stats/seasons/$ta/students?within=platinum")
        assertEquals(3, usage["clears"].intValue())
        assertEquals(mapOf(301 to listOf(3, 3, 0), 306 to listOf(3, 2, 1)), counts(usage))
        assertEquals(3, usage["students"][0]["ownBuilds"]["star5"].intValue())
        assertTrue(usage["fewestWeapons"].isNull)
        val filtered = read("/api/v1/ranking-stats/seasons/$ta/students?within=platinum&include=306")
        assertEquals(mapOf(301 to listOf(3, 3, 0), 306 to listOf(3, 2, 1)), counts(filtered))
        // A season without such rows gives an empty answer.
        assertEquals(
            0,
            read("/api/v1/ranking-stats/seasons/$ga/students?armorType=light&within=platinum")["students"].size(),
        )
        for ((query, detail) in listOf(
            "within=top1000" to "within is not valid.",
            "within=platinum&difficulty=insane" to "within and difficulty are given together.",
            "within=platinum&within=platinum" to "within is given more than once.",
        )) {
            for (path in listOf("compositions", "students")) {
                mockMvc.get("/api/v1/ranking-stats/seasons/$ta/$path?$query").andExpect {
                    problem(400, "invalidFilter")
                    jsonPath("$.detail") { value(detail) }
                }
            }
        }
    }

    @Test
    fun `one student has the rank groups beside the seasons by difficulty`() {
        val body = read("/api/v1/ranking-stats/students/301")
        assertEquals(3, body["seasons"].size())
        assertEquals(
            listOf(listOf<Any?>(ta, null, "top1000", 1, 1, 0, 2), listOf<Any?>(ta, null, "platinum", 3, 3, 0, 3)),
            body["rankGroups"].values().map {
                listOf(
                    it["seasonId"].longValue(),
                    text(it["armorType"]),
                    it["within"].stringValue(),
                    it["clears"].intValue(),
                    it["ownClears"].intValue(),
                    it["assistClears"].intValue(),
                    it["teamClears"].intValue(),
                )
            },
        )
        assertEquals(0, read("/api/v1/ranking-stats/students/305")["rankGroups"].size())
    }

    @Test
    fun `one student's rows carry the builds, own and 조력자 apart`() {
        val body = read("/api/v1/ranking-stats/students/301")
        val insane = body["seasons"][1]
        assertEquals(2, insane["ownBuilds"]["star5"].intValue())
        assertEquals(2, insane["assistBuilds"]["weapon2"].intValue())
        val platinum = read("/api/v1/ranking-stats/students/306")["rankGroups"][0]
        assertEquals(2, platinum["ownBuilds"]["star5"].intValue())
        assertEquals(1, platinum["assistBuilds"]["star4"].intValue())
    }

    @Test
    fun `a student's start in Japan is the first run there, else the first stored season with the student`() {
        // 301: a Japanese first pickup before its first stored season; 302: none, so S43's day; 305: neither.
        dsl.execute(
            "insert into schedule_observations (region, kind, source_id, starts_at, ends_at, details, observed_at) " +
                "values ('jp', 'pickup', 'rankapi-301', '2020-01-01T15:30:00Z', '2020-01-08T02:00:00Z', " +
                "cast('{\"studentIds\": [301], \"runType\": \"first\"}' as jsonb), now())",
        )
        assertEquals("2020-01-02", read("/api/v1/ranking-stats/students/301")["jpReleasedOn"].stringValue())
        assertEquals("2022-12-07", read("/api/v1/ranking-stats/students/302")["jpReleasedOn"].stringValue())
        assertTrue(read("/api/v1/ranking-stats/students/305")["jpReleasedOn"].isNull)
    }

    @Test
    fun `a first stored season before the known first run in Japan wins, as nobody is used before they are out`() {
        // 302 is first used in S43 (2022-12-07); its first pickup is recorded later.
        dsl.execute(
            "insert into schedule_observations (region, kind, source_id, starts_at, ends_at, details, observed_at) " +
                "values ('jp', 'pickup', 'rankapi-302', '2023-06-01T02:00:00Z', '2023-06-08T02:00:00Z', " +
                "cast('{\"studentIds\": [302], \"runType\": \"first\"}' as jsonb), now())",
        )
        assertEquals("2022-12-07", read("/api/v1/ranking-stats/students/302")["jpReleasedOn"].stringValue())
    }

    @Test
    fun `the two 폼 of a student share the day, linked from either 폼`() {
        // 302 names 305 as its other 폼; 305 names none and was never used.
        dsl.execute("update students set linked_student_id = 305 where id = 302")
        assertEquals("2022-12-07", read("/api/v1/ranking-stats/students/305")["jpReleasedOn"].stringValue())
        dsl.execute(
            "insert into schedule_observations (region, kind, source_id, starts_at, ends_at, details, observed_at) " +
                "values ('jp', 'pickup', 'rankapi-305', '2022-01-05T02:00:00Z', '2022-01-12T02:00:00Z', " +
                "cast('{\"studentIds\": [305], \"runType\": \"first\"}' as jsonb), now())",
        )
        assertEquals("2022-01-05", read("/api/v1/ranking-stats/students/302")["jpReleasedOn"].stringValue())
    }

    @Test
    fun `the seasons carry the base of the group down to rank 1,000, empty where it is not stored`() {
        val seasons =
            read("/api/v1/ranking-stats/seasons")["seasons"].values().associateBy { it["seasonId"].longValue() }
        assertEquals(
            listOf(null to 2),
            seasons.getValue(ta)["top1000TeamClears"].values().map { text(it["armorType"]) to it["clears"].intValue() },
        )
        assertEquals(0, seasons.getValue(ga)["top1000TeamClears"].size())
    }
}
