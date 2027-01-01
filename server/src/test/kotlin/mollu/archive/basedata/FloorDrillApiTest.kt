package mollu.archive.basedata

import mollu.archive.account.TestAuthClock
import mollu.archive.account.TestAuthClockConfiguration
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc
import org.springframework.context.annotation.Import
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.get
import java.time.Duration
import java.time.Instant
import kotlin.test.assertEquals

/**
 * The 제약해제결전 and 종합전술시험 boss pages (plan 2026-12-28-boss-pages-floor-drill, V95): the
 * import stores the made-up fixture's 구간 and 단계, the API gives them with the seasons of our own
 * schedule rows (the fixture's SchaleDB runs too) and the 미래시, and the two takedown scopes clear
 * the game text. The clock stands at 2027-01-01, as the 미래시 keeps only what has not ended.
 */
@AutoConfigureMockMvc
@Import(TestAuthClockConfiguration::class)
class FloorDrillApiTest : BaseDataDbTest() {
    @Autowired
    lateinit var mockMvc: MockMvc

    @Autowired
    lateinit var clock: TestAuthClock

    @AfterEach
    fun resetClock() = clock.reset()

    @BeforeEach
    fun clearIcons() {
        clock.freeze()
        clock.offset = Duration.between(clock.now(), Instant.parse("2027-01-01T02:00:00Z"))
        dsl.execute("delete from detail_pictures where kind = 'boss_skill'")
        dsl.execute("delete from raid_pictures")
    }

    private fun json(path: String) =
        mockMvc
            .get(path)
            .andExpect { status { isOk() } }
            .andReturn()
            .response.contentAsString

    private fun hide(scope: String) {
        dsl.execute(
            "insert into operation_flags (flag, scope, note, set_at) values ('game_text_hidden', ?, 'test', now())",
            scope,
        )
    }

    private fun observation(
        region: String,
        kind: String,
        details: String,
        start: String,
        end: String,
    ) {
        dsl.execute(
            "insert into schedule_observations (region, kind, source_id, starts_at, ends_at, details, observed_at) " +
                "values (?, ?, ?, cast(? as timestamptz), cast(? as timestamptz), cast(? as jsonb), now())",
            region,
            kind,
            "$region-$start",
            start,
            end,
            details,
        )
    }

    private val sections =
        """"sections":[{"fromFloor":1,"toFloor":2,"minLevel":10,"maxLevel":12,"attackType":"normal",""" +
            """"skills":[{"name":"가짜 스킬","description":"가짜 설명","kind":"ex","iconUrl":null}]},""" +
            """{"fromFloor":3,"toFloor":4,"minLevel":20,"maxLevel":22,"attackType":"normal",""" +
            """"skills":[{"name":"가짜 스킬","description":"가짜 설명","kind":"ex","iconUrl":null},""" +
            """{"name":"가짜 스킬 둘","description":"<b:가짜 능력치>이 오르는 가짜 설명!","kind":"passive","iconUrl":null}]}]"""

    private val boss =
        """"boss":{"bossKey":"fake","name":"테스트층보스알파","armorTypes":["light"],"terrains":["street"],""" +
            """"portraitUrl":null,"lobbyBgUrl":null,"portraitFace":{"x":50,"y":50,"scale":1.0}}"""

    @Test
    fun `a boss page gives the 구간 of the import and the seasons of the schedule rows`() {
        runImport()
        // Round 30 in Korea (the anchor), of another boss: the page leaves it out, the count keeps it.
        val details = """{"multiFloorRaidId":1000002,"terrain":"outdoor","armorTypes":["heavy"],"bossKey":"other"}"""
        observation("global", "multi_floor_raid", details, "2026-12-09T02:00:00Z", "2026-12-23T02:00:00Z")
        val own = """{"multiFloorRaidId":1000001,"terrain":"street","armorTypes":["light"]}"""
        observation("global", "multi_floor_raid", own, "2026-12-23T02:00:00Z", "2027-01-06T02:00:00Z")

        assertEquals(
            "{$boss,$sections," +
                // The 미래시's Korean 32 for the fixture's Japan run of 1000002, first; 31 is our entry
                // folded with the fixture's Korean run of the same ID; the Japan run has no number, as
                // Japan's round 30 is not in the rows.
                """"seasons":[{"season":32,"multiFloorRaidId":1000002,""" +
                """"armorType":"heavy","terrain":"outdoor","jp":null,""" +
                """"kr":{"startsAt":"2027-04-29T12:00:00Z","endsAt":"2027-05-22T15:33:20Z","forecast":true}},""" +
                """{"season":31,"multiFloorRaidId":1000001,"armorType":"light","terrain":"street","jp":null,""" +
                """"kr":{"startsAt":"2026-12-23T02:00:00Z","endsAt":"2027-01-15T08:00:00Z","forecast":false}},""" +
                """{"season":null,"multiFloorRaidId":1000002,"armorType":"heavy","terrain":"outdoor",""" +
                """"jp":{"startsAt":"2027-01-15T08:00:00Z","endsAt":"2027-02-07T11:33:20Z","forecast":false},"kr":null}]}""",
            json("/api/v1/multi-floor-raids/fake"),
        )
        assertEquals("{\"bosses\":[{${boss.removePrefix("\"boss\":{")}]}", json("/api/v1/multi-floor-raids"))
        mockMvc.get("/api/v1/multi-floor-raids/nope").andExpect { status { isNotFound() } }
    }

    @Test
    fun `a drill page gives each season's 단계 and rules, without the terrain and armor rules`() {
        runImport()
        val details = """{"timeAttackId":1,"dungeonType":"shooting","terrain":"outdoor","armorTypes":["light"]}"""
        observation("jp", "time_attack", details, "2022-03-09T02:00:00Z", "2022-03-16T02:00:00Z")

        assertEquals(
            """{"drill":{"dungeonType":"shooting","artUrl":null,"groundUrl":null},"seasons":[{"season":1,""" +
                """"armorType":"light","terrain":"outdoor","attackType":"normal",""" +
                """"jp":{"startsAt":"2022-03-09T02:00:00Z","endsAt":"2022-03-16T02:00:00Z","forecast":false},""" +
                // The fixture's Korean run of drill 1 pairs with it by ID.
                """"kr":{"startsAt":"2027-01-03T18:13:20Z","endsAt":"2027-01-09T13:06:40Z","forecast":false},""" +
                """"steps":[{"step":1,"level":25,"battleSeconds":180,"rules":[]},""" +
                """{"step":2,"level":40,"battleSeconds":240,""" +
                """"rules":[{"name":"가짜 규칙 하나","description":"가짜 설명","iconUrl":null},""" +
                """{"name":"가짜 규칙 둘","description":"가짜 설명","iconUrl":null}]}]}]}""",
            json("/api/v1/drills/shooting"),
        )
        assertEquals(
            """{"drill":{"dungeonType":"escort","artUrl":null,"groundUrl":null},"seasons":[]}""",
            json("/api/v1/drills/escort"),
        )
        assertEquals(
            4,
            BaseDataJson.mapper
                .readTree(json("/api/v1/drills"))
                .get("drills")
                .size(),
        )
        mockMvc.get("/api/v1/drills/nope").andExpect { status { isNotFound() } }
    }

    @Test
    fun `boss_skills takes the skills down and drill_rules the rule descriptions, for the import and the API`() {
        runImport()
        hide("boss_skills")
        hide("drill_rules")
        val details = """{"timeAttackId":1,"dungeonType":"shooting","terrain":"outdoor","armorTypes":["light"]}"""
        observation("jp", "time_attack", details, "2022-03-09T02:00:00Z", "2022-03-16T02:00:00Z")

        // The API hides them at once, before the import clears them.
        val page = BaseDataJson.mapper.readTree(json("/api/v1/multi-floor-raids/fake"))
        assertEquals(listOf(true, true), page.get("sections").values().map { it.get("skills").isNull })
        val rules = BaseDataJson.mapper.readTree(json("/api/v1/drills/shooting")).findValues("description")
        assertEquals(listOf(true, true), rules.map { it.isNull })
        runImport()
        assertEquals(0, dsl.fetchCount(dsl.selectFrom("multi_floor_raid_skills")))
        assertEquals(0, dsl.fetchCount(dsl.selectFrom("time_attack_step_rules").where("description is not null")))
        assertEquals(2, dsl.fetchCount(dsl.selectFrom("time_attack_step_rules")), "the names and icons stay")
    }
}
