package mollu.archive.basedata

import mollu.archive.basedata.schaledb.OptionalFile
import mollu.archive.basedata.schaledb.SchaleDbFixtures
import mollu.archive.basedata.schaledb.SchaleDbSource
import mollu.archive.basedata.schaledb.copy
import mollu.archive.jooq.tables.references.BOSS_TROPHIES
import mollu.archive.jooq.tables.references.REWARD_ITEMS
import mollu.archive.jooq.tables.references.SEASONS
import mollu.archive.jooq.tables.references.SEASON_SCORE_REWARDS
import org.jooq.impl.DSL
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.postgresql.util.PSQLException
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.get
import tools.jackson.databind.JsonNode
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertTrue

/**
 * The boss page's rewards (spec 4.1 "점수 보상", "Reward pictures and 순위 보상"; V82): the import
 * stores the made-up fixture's score tiers, item names and trophies, `GET /bosses/{key}/rewards`
 * gives them with the hand-kept rank rewards, and `game_text_hidden` `rewards` takes the names down.
 */
@AutoConfigureMockMvc
class BossRewardsTest : BaseDataDbTest() {
    @Autowired
    lateinit var mockMvc: MockMvc

    @BeforeEach
    fun noPictures() {
        dsl.execute("truncate table detail_pictures")
    }

    private fun tiers() =
        dsl
            .select(
                SEASONS.REGION,
                SEASONS.CONTENT,
                SEASONS.EXTERNAL_ID,
                SEASON_SCORE_REWARDS.TIER,
                SEASON_SCORE_REWARDS.SCORE,
                SEASON_SCORE_REWARDS.KIND,
                SEASON_SCORE_REWARDS.ITEM_ID,
                SEASON_SCORE_REWARDS.AMOUNT,
            ).from(SEASON_SCORE_REWARDS)
            .join(SEASONS)
            .on(SEASONS.ID.eq(SEASON_SCORE_REWARDS.SEASON_ID))
            .orderBy(
                SEASONS.REGION,
                SEASONS.CONTENT,
                SEASONS.EXTERNAL_ID,
                SEASON_SCORE_REWARDS.TIER,
                SEASON_SCORE_REWARDS.POSITION,
            ).fetch()
            .map { it.intoList().joinToString(" ") }

    private fun names() =
        dsl.selectFrom(REWARD_ITEMS).orderBy(REWARD_ITEMS.KIND, REWARD_ITEMS.ITEM_ID).fetch().map {
            "${it.kind} ${it.itemId} ${it.name}"
        }

    private fun trophies() =
        dsl.selectFrom(BOSS_TROPHIES).orderBy(BOSS_TROPHIES.FURNITURE_ID).fetch().map {
            "${it.bossKey} ${it.terrain} ${it.grade} ${it.furnitureId}"
        }

    private fun flag(
        flag: String,
        scope: String,
    ) {
        dsl.execute("insert into operation_flags (flag, scope, note, set_at) values (?, ?, 'test', now())", flag, scope)
    }

    private fun picture(
        kind: String,
        code: String,
        key: String,
    ) {
        dsl.execute(
            "insert into detail_pictures (kind, code, storage_key, source_url, copied_from, created_at, updated_at) " +
                "values (?, ?, ?, 'upload', 'upload', now(), now())",
            kind,
            code,
            key,
        )
    }

    private fun rewards(key: String): JsonNode =
        BaseDataJson.mapper.readTree(
            mockMvc
                .get("/api/v1/bosses/$key/rewards")
                .andExpect { status { isOk() } }
                .andReturn()
                .response
                .getContentAsString(Charsets.UTF_8),
        )

    private fun refused(
        constraint: String,
        sql: String,
    ) {
        val error = assertFailsWith<RuntimeException>(sql) { dsl.execute(sql) }
        val cause = generateSequence<Throwable>(error) { it.cause }.filterIsInstance<PSQLException>().firstOrNull()
        assertEquals(constraint, cause?.serverErrorMessage?.constraint, sql)
    }

    @Test
    fun `the import stores the tiers per season row, the names and the trophies, and a second run keeps them`() {
        runImport()
        val stored = Triple(tiers(), names(), trophies())

        assertEquals(
            listOf(
                "jp total_assault 1 0 250000 equipment 1 12",
                "jp total_assault 1 1 500000 item 80003 5",
                "jp total_assault 1 1 500000 currency 3 100",
            ),
            stored.first.filter { it.startsWith("jp total_assault 1 ") },
        )
        assertTrue("global grand_assault 1 0 500000 furniture 500 1" in stored.first)
        assertTrue("currency 3 가짜 보석" in stored.second)
        assertTrue("item 80003 가짜 재료" in stored.second)
        assertTrue("equipment 1 가짜 신발 T1" in stored.second)
        assertEquals(
            listOf("alpha outdoor platinum 500", "alpha outdoor gold 501", "alpha street platinum 520"),
            stored.third,
        )

        runImport()
        assertEquals(stored, Triple(tiers(), names(), trophies()))
    }

    @Test
    fun `a season or boss the run does not give keeps its rewards`() {
        runImport()
        val stored = Triple(tiers(), names(), trophies())
        val raids =
            String(SchaleDbFixtures.read("raids.min.json"))
                .replace(""""End": 1600500000, "RewardSet": 1""", """"End": 1600500000, "RewardSet": 9""")
                .toByteArray()

        runImport(SchaleDbSource { SchaleDbFixtures.files().copy(raids = raids) })

        assertEquals(stored, Triple(tiers(), names(), trophies()), "Japan 1 names a set that is not there")
    }

    @Test
    fun `a season or boss the run gives nothing for keeps its rewards`() {
        runImport()
        val stored = Triple(tiers(), names(), trophies())
        val raids =
            String(SchaleDbFixtures.read("raids.min.json"))
                .replace(
                    """"1": [[250000, [["Equipment", 1, 12]]], """ +
                        """[500000, [["Item", 80003, 5], ["Currency", 3, 100]]], [750000, [["Item", 80001, 1]]]]""",
                    """"1": []""",
                ).toByteArray()
        // Alpha's trophies no longer match; charlie's second bronze becomes its gold, so the list is not empty.
        val furniture =
            String(SchaleDbFixtures.read("furniture.min.json"))
                .replace("테스트보스알파(", "다른보스(")
                .replace("""브론즈 트로피"},"600"""", """골드 트로피"},"600"""")

        runImport(
            SchaleDbSource {
                SchaleDbFixtures.files().copy(raids = raids, furniture = SchaleDbFixtures.text(furniture))
            },
        )

        assertEquals(stored.first, tiers(), "Japan 1's set is empty")
        assertEquals(stored.second, names())
        assertEquals(
            stored.third + listOf("charlie indoor bronze 530", "charlie indoor gold 531"),
            trophies(),
            "alpha has none",
        )
    }

    @Test
    fun `a run without a usable file or set list keeps that part`() {
        runImport()
        val stored = Triple(tiers(), names(), trophies())
        val raids =
            String(SchaleDbFixtures.read("raids.min.json")).replace("\"RewardSets\"", "\"Renamed\"").toByteArray()

        val result =
            runImport(
                SchaleDbSource {
                    SchaleDbFixtures.files().copy(
                        raids = raids,
                        currency = OptionalFile.Unavailable("refused"),
                        furniture = OptionalFile.Unavailable("refused"),
                    )
                },
            )

        assertEquals(ImportResult.EXIT_ATTENTION, result.exitCode)
        assertEquals(stored, Triple(tiers(), names(), trophies()))
    }

    @Test
    fun `the API gives rank rewards for the boss's kinds, its trophies and each season's tiers`() {
        runImport()
        val alpha = rewards("alpha")

        val rank = alpha.get("rankRewards").values().toList()
        assertEquals(
            listOf("total_assault kr", "total_assault jp", "grand_assault kr", "grand_assault jp"),
            rank.map { "${it.get("content").stringValue()} ${it.get("server").stringValue()}" },
        )
        val platinum = rank.first().get("grades").get(0)
        assertEquals(
            "platinum 1 12000",
            "${platinum.get("grade").stringValue()} ${platinum.get("fromRank")} ${platinum.get("toRank")}",
        )
        assertEquals(
            """{"kind":"currency","id":3,"amount":1200,"name":"가짜 보석","imageUrl":null,"expires":false}""",
            platinum.get("rewards").get(0).toString(),
        )
        assertTrue(
            platinum
                .get("rewards")
                .get(1)
                .get("name")
                .isNull,
            "no SchaleDB name: null",
        )
        assertEquals("""["platinum","gold","silver","bronze"]""", platinum.get("trophies").toString())
        assertTrue(
            rank
                .first()
                .get("grades")
                .get(3)
                .get("toRank")
                .isNull,
        )
        assertTrue(
            rank[2]
                .get("grades")
                .get(0)
                .get("rewards")
                .get(0)
                .get("expires")
                .booleanValue(),
        )
        assertEquals(
            listOf("street platinum", "outdoor platinum", "outdoor gold"),
            alpha
                .get(
                    "trophies",
                ).values()
                .map { "${it.get("terrain").stringValue()} ${it.get("grade").stringValue()}" },
        )

        val jpFirst =
            dsl
                .select(SEASONS.ID)
                .from(SEASONS)
                .where(SEASONS.REGION.eq("jp"), SEASONS.CONTENT.eq("total_assault"), SEASONS.EXTERNAL_ID.eq(1))
                .fetchOne(SEASONS.ID)
        val first =
            alpha.get("scoreRewards").values().single {
                it.get("seasonId").asLong() == jpFirst &&
                    it.get("region").stringValue() == "jp"
            }
        assertEquals(
            """[{"score":250000,"rewards":""" +
                """[{"kind":"equipment","id":1,"amount":12,"name":"가짜 신발 T1","imageUrl":null,"expires":false}]},""" +
                """{"score":500000,"rewards":""" +
                """[{"kind":"item","id":80003,"amount":5,"name":"가짜 재료","imageUrl":null,"expires":false},""" +
                """{"kind":"currency","id":3,"amount":100,"name":"가짜 보석","imageUrl":null,"expires":false}]}]""",
            first.get("tiers").toString(),
        )
        // A global row is given under its merged season's id (V11).
        val merged =
            dsl
                .select(DSL.coalesce(SEASONS.JP_SEASON_ID, SEASONS.ID))
                .from(SEASONS)
                .where(SEASONS.REGION.eq("global"), SEASONS.BOSS_KEY.eq("alpha"))
                .fetch()
                .map { it.value1() }
                .toSet()
        assertEquals(
            merged,
            alpha
                .get("scoreRewards")
                .values()
                .filter {
                    it.get("region").stringValue() == "global"
                }.map { it.get("seasonId").asLong() }
                .toSet(),
        )

        assertEquals(
            listOf("total_assault kr", "total_assault jp"),
            rewards("charlie").get("rankRewards").values().map {
                "${it.get("content").stringValue()} ${it.get("server").stringValue()}"
            },
            "no 대결전 season: no 대결전 table",
        )
        assertEquals("[]", rewards("charlie").get("trophies").toString(), "a name SchaleDB gives twice matches nothing")
        mockMvc.get("/api/v1/bosses/nope/rewards").andExpect { status { isNotFound() } }
    }

    @Test
    fun `pictures show once filled and go with a takedown of their prefix`() {
        runImport()
        picture("reward_currency", "3", "items/reward/currency/3-000000000000.png")
        picture("reward_furniture", "520", "items/reward/furniture/520-000000000000.png")
        picture("raid_grade", "gold", "ui/raid-grade/gold-000000000000.png")

        val shown = rewards("alpha")
        val kr = shown.get("rankRewards").get(0).get("grades")
        assertEquals(
            "/images/items/reward/currency/3-000000000000.png",
            kr
                .get(0)
                .get("rewards")
                .get(0)
                .get("imageUrl")
                .stringValue(),
        )
        assertEquals("/images/ui/raid-grade/gold-000000000000.png", kr.get(1).get("imageUrl").stringValue())
        assertTrue(kr.get(0).get("imageUrl").isNull)
        assertEquals(
            "/images/items/reward/furniture/520-000000000000.png",
            shown
                .get("trophies")
                .get(0)
                .get("imageUrl")
                .stringValue(),
        )

        flag("assets_taken_down", "items/reward/")
        val down = rewards("alpha")
        assertTrue(
            down
                .get("rankRewards")
                .get(0)
                .get("grades")
                .get(0)
                .get("rewards")
                .get(0)
                .get("imageUrl")
                .isNull,
        )
        assertTrue(
            down
                .get("trophies")
                .get(0)
                .get("imageUrl")
                .isNull,
        )
        assertEquals(
            "/images/ui/raid-grade/gold-000000000000.png",
            down
                .get("rankRewards")
                .get(0)
                .get("grades")
                .get(1)
                .get("imageUrl")
                .stringValue(),
            "the grade pictures have their own prefix",
        )
    }

    @Test
    fun `with the rewards flag the API gives no names at once, and the import deletes them and writes none`() {
        runImport()
        flag("game_text_hidden", "rewards")
        val firstName = {
            rewards(
                "alpha",
            ).get("rankRewards").get(0).get("grades").get(0).get("rewards").get(0).get("name")
        }

        assertTrue(firstName().isNull)
        assertTrue(names().isNotEmpty(), "stored until the next import")
        runImport()
        assertEquals(emptyList(), names())
        assertTrue(firstName().isNull)
        assertTrue(tiers().isNotEmpty(), "the tiers stay: they are numbers")

        dsl.execute("delete from operation_flags")
        runImport()
        assertEquals("가짜 보석", firstName().stringValue(), "reopening: the next import fills them again")
    }

    @Test
    fun `V82 takes the rewards scope and keeps kinds, grades and keys in their shape`() {
        flag("game_text_hidden", "rewards")
        refused(
            "operation_flags_scope_check",
            "insert into operation_flags (flag, scope, note, set_at) values ('game_text_hidden', 'reward', 'test', now())",
        )
        refused("reward_items_kind_check", "insert into reward_items (kind, item_id, name) values ('pet', 1, 'a')")
        refused(
            "season_score_rewards_season_id_fkey",
            "insert into season_score_rewards (season_id, tier, position, score, kind, item_id, amount) " +
                "values (999, 0, 0, 1, 'item', 1, 1)",
        )
        refused(
            "boss_trophies_boss_key_fkey",
            "insert into boss_trophies (boss_key, terrain, grade, furniture_id) values ('nope', 'street', 'gold', 1)",
        )
        refused(
            "detail_pictures_key_check",
            "insert into detail_pictures (kind, code, storage_key, created_at, updated_at) " +
                "values ('reward_item', '7', 'items/reward/currency/7-000000000000.png', now(), now())",
        )
    }
}
