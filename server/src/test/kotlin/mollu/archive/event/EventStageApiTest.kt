package mollu.archive.event

import mollu.archive.basedata.BossAttackType
import mollu.archive.basedata.Terrain
import mollu.archive.basedata.schaledb.EventStageArmor
import mollu.archive.schedule.EventRunType
import org.jooq.DSLContext
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.get
import java.time.Instant
import kotlin.test.assertEquals

/** `GET /api/v1/events/{eventId}/stages/{stageId}` (spec 7 "Stage details", 8); made-up data only. */
@SpringBootTest
@AutoConfigureMockMvc
class EventStageApiTest {
    @Autowired
    lateinit var dsl: DSLContext

    @Autowired
    lateinit var stages: EventStageService

    @Autowired
    lateinit var mockMvc: MockMvc

    private val now = Instant.parse("2027-01-10T03:00:00Z")

    @BeforeEach
    fun data() {
        dsl.execute(
            "truncate table game_events, event_stages, reward_group_items, enemy_stats, reward_items " +
                "restart identity cascade",
        )
        // Neither table is in the truncate above: no test sees another's picture rows or flags.
        dsl.execute(
            "delete from detail_pictures where kind in " +
                "('enemy', 'reward_item', 'reward_equipment', 'reward_currency', 'reward_furniture')",
        )
        dsl.execute(
            "delete from operation_flags where flag = 'assets_taken_down' " +
                "or (flag = 'game_text_hidden' and scope in ('rewards', 'enemy_names'))",
        )
        dsl.execute(
            "insert into game_events (event_id, run_type, jp_starts_at, jp_ends_at, name, created_at, updated_at) " +
                "values " +
                "(844, 'first', '2026-08-01T02:00:00Z', '2026-08-15T02:00:00Z', null, now(), now()), " +
                "(845, 'first', '2027-08-01T02:00:00Z', '2027-08-15T02:00:00Z', null, now(), now())",
        )
        dsl.execute(
            "insert into event_stages (stage_id, event_id, kind, number, area, level, terrain, armor_types, " +
                "other_armor, star_condition, challenge_seconds, entry_cost_kind, entry_cost_id, entry_cost_amount, " +
                "in_first, in_rerun, updated_at) values " +
                "(9010201, 844, 'challenge', 1, null, 50, 'indoor', '{special}', '{}', '{150,1}', 75, " +
                "'currency', 5, 20, true, true, now()), " +
                "(9010202, 844, 'challenge', 2, null, 55, 'outdoor', '{}', '{}', '{90,1}', null, " +
                "'currency', 5, 15, false, true, now()), " +
                "(9010101, 844, 'quest', 1, null, 55, 'street', '{}', '{}', '{120,1}', null, " +
                "null, null, null, true, false, now()), " +
                "(9017301, 844, 'challenge', null, 3, 23, 'outdoor', '{light}', '{}', '{60,1}', null, " +
                "null, null, null, true, false, now()), " +
                "(9050101, 845, 'quest', 1, null, 10, 'street', '{light}', '{}', null, null, " +
                "null, null, null, true, false, now())",
        )
        dsl.execute(
            "insert into event_stage_reruns (stage_id, level, terrain, armor_types, other_armor, star_condition, " +
                "challenge_seconds, entry_cost_kind, entry_cost_id, entry_cost_amount) values " +
                "(9010201, 60, 'indoor', '{special,light}', '{}', '{140,1}', 70, 'item', 80001, 1)",
        )
        dsl.execute(
            "insert into event_stage_rewards (stage_id, run_type, position, kind, item_id, amount, amount_min, " +
                "amount_max, chance_bp, reward_type) values " +
                "(9010201, 'first', 1, 'group', 900, 1, null, null, null, 'default'), " +
                "(9010201, 'first', 0, 'currency', 1, 1, 400, 1600, null, 'default'), " +
                "(9010201, 'first', 2, 'group', 903, 1, null, null, null, 'default'), " +
                "(9010201, 'first', 3, 'item', 80001, 50, null, null, 5000, 'first_clear'), " +
                "(9010201, 'rerun', 0, 'item', 80002, 2, null, null, null, 'three_star'), " +
                "(9010202, 'rerun', 0, 'item', 80003, 4, null, null, null, 'default')",
        )
        dsl.execute(
            "insert into reward_group_items (group_id, position, kind, item_id, chance_bp, amount_min, amount_max) " +
                "values " +
                "(900, 1, 'equipment', 7002, null, 1, 1), (900, 0, 'item', 7001, 7500, 1, 2)",
        )
        dsl.execute(
            "insert into event_stage_enemies (stage_id, run_type, formation, position, enemy_id, level, grade) " +
                "values " +
                "(9010201, 'first', 0, 1, 2, 6, 1), (9010201, 'first', 0, 0, 1, 1, 1), " +
                "(9010201, 'first', 1, 0, 3, 100, 1), (9010201, 'first', 1, 1, 4, 9, 1), " +
                "(9010201, 'rerun', 0, 0, 1, 7, 1), (9010101, 'first', 0, 0, 5, 55, 2)",
        )
        // 2 grows from 0 to 990,000: at level 6, 0.0505 of the way, 49,995 (not 50,000).
        dsl.execute(
            "insert into enemy_stats (enemy_id, rank, stat_level_up_type, hp_lv1, hp_lv100, attack_lv1, " +
                "attack_lv100, " +
                "defense_lv1, defense_lv100, attack_type, armor_type, size, attack_grade_bp, hp_grade_bp) values " +
                "(1, 'Minion', null, 100, 100, 10, 10, 1, 1, 'explosion', 'light', 'small', null, null), " +
                "(2, 'Champion', null, 0, 990000, 1000, 1000, 0, 99, 'mystic', 'special', 'medium', null, null), " +
                "(3, 'Elite', 'TimeAttack', 5, 5, 5, 5, 5, 5, null, null, null, null, null), " +
                // ★2 adds 30% attack and 400% HP: 83,933 HP and 7,501 attack at level 55 become 419,665 and 9,752.
                "(5, 'Champion', null, 4050, 150490, 1269, 12694, 60, 360, null, null, null, " +
                "'{0,3000,0,0,0}', '{0,40000,0,0,0}')",
        )
    }

    private fun enemy(
        id: Int,
        formation: Int,
        level: Int,
        types: Triple<BossAttackType?, EventStageArmor?, EnemySize?>,
        stats: Triple<Long, Long, Long>?,
        grade: Int = 1,
        iconUrl: String? = null,
    ) = StageEnemyResponse(
        id,
        formation,
        level,
        types.first,
        types.second,
        types.third,
        grade,
        stats?.first,
        stats?.second,
        stats?.third,
        iconUrl,
        null,
    )

    @Test
    fun `a stage gives its first run and its differing rerun, with rewards, group items and enemies at their level`() {
        val first =
            StageRunResponse(
                runType = EventRunType.FIRST,
                level = 50,
                terrain = Terrain.INDOOR,
                armorTypes = listOf(EventStageArmor.SPECIAL),
                seconds = 75,
                turns = null,
                starSeconds = 150,
                entryCost = StageEntryCostResponse(RewardKind.CURRENCY, 5, 20, null),
                rewards =
                    listOf(
                        StageRewardResponse(
                            RewardKind.CURRENCY,
                            1,
                            1,
                            400,
                            1600,
                            null,
                            StageRewardType.DEFAULT,
                            null,
                            null,
                            null,
                        ),
                        StageRewardResponse(
                            RewardKind.GROUP,
                            900,
                            1,
                            null,
                            null,
                            null,
                            StageRewardType.DEFAULT,
                            listOf(
                                RewardGroupItemResponse(RewardKind.ITEM, 7001, 7500, 1, 2, null, null),
                                RewardGroupItemResponse(RewardKind.EQUIPMENT, 7002, null, 1, 1, null, null),
                            ),
                            null,
                            null,
                        ),
                        // Its items are not known: the screen says only that a random reward exists.
                        StageRewardResponse(
                            RewardKind.GROUP,
                            903,
                            1,
                            null,
                            null,
                            null,
                            StageRewardType.DEFAULT,
                            null,
                            null,
                            null,
                        ),
                        StageRewardResponse(
                            RewardKind.ITEM,
                            80001,
                            50,
                            null,
                            null,
                            5000,
                            StageRewardType.FIRST_CLEAR,
                            null,
                            null,
                            null,
                        ),
                    ),
                enemies =
                    listOf(
                        enemy(
                            1,
                            0,
                            1,
                            Triple(BossAttackType.EXPLOSION, EventStageArmor.LIGHT, EnemySize.SMALL),
                            Triple(100, 10, 1),
                        ),
                        enemy(
                            2,
                            0,
                            6,
                            Triple(BossAttackType.MYSTIC, EventStageArmor.SPECIAL, EnemySize.MEDIUM),
                            Triple(49_995, 1000, 5),
                        ),
                        // Another growth, and no stats row at all: no numbers.
                        enemy(3, 1, 100, Triple(null, null, null), null),
                        enemy(4, 1, 9, Triple(null, null, null), null),
                    ),
            )
        val rerun =
            first.copy(
                runType = EventRunType.RERUN,
                level = 60,
                armorTypes = listOf(EventStageArmor.SPECIAL, EventStageArmor.LIGHT),
                seconds = 70,
                starSeconds = 140,
                entryCost = StageEntryCostResponse(RewardKind.ITEM, 80001, 1, null),
                rewards =
                    listOf(
                        StageRewardResponse(
                            RewardKind.ITEM,
                            80002,
                            2,
                            null,
                            null,
                            null,
                            StageRewardType.THREE_STAR,
                            null,
                            null,
                            null,
                        ),
                    ),
                enemies =
                    listOf(
                        enemy(
                            1,
                            0,
                            7,
                            Triple(BossAttackType.EXPLOSION, EventStageArmor.LIGHT, EnemySize.SMALL),
                            Triple(100, 10, 1),
                        ),
                    ),
            )
        assertEquals(EventStageDetailResponse(9010201, listOf(first, rerun)), stages.detail(844, 9010201, now))
    }

    @Test
    fun `a stage without a rerun row has one run, and a field stage no star time`() {
        val detail = stages.detail(844, 9017301, now)
        assertEquals(listOf(EventRunType.FIRST), detail.runs.map { it.runType })
        val run = detail.runs.single()
        assertEquals(null, run.starSeconds)
        assertEquals(null, run.entryCost)
        assertEquals(emptyList(), run.rewards)
        assertEquals(emptyList(), run.enemies)
    }

    @Test
    fun `anyone may read it, and a stage of another event or of an event not opened is not found`() {
        mockMvc.get("/api/v1/events/844/stages/9010201").andExpect {
            status { isOk() }
            jsonPath("$.runs[0].rewards[3].rewardType") { value("first_clear") }
            jsonPath("$.runs[0].enemies[1].attackType") { value("mystic") }
        }
        for (path in listOf("/api/v1/events/845/stages/9010201", "/api/v1/events/845/stages/9050101")) {
            mockMvc.get(path).andExpect {
                status { isNotFound() }
                jsonPath("$.code") { value("eventStageNotFound") }
            }
        }
    }

    @Test
    fun `a rerun-only stage gives only its rerun, with the stage's own values`() {
        val detail = stages.detail(844, 9010202, now)

        assertEquals(listOf(EventRunType.RERUN), detail.runs.map { it.runType })
        val run = detail.runs.single()
        assertEquals(55, run.level)
        assertEquals(90, run.starSeconds)
        assertEquals(StageEntryCostResponse(RewardKind.CURRENCY, 5, 15, null), run.entryCost)
        assertEquals(listOf(80003), run.rewards.map { it.itemId })
    }

    @Test
    fun `a 퀘스트 gives its star time, and an enemy's grade raises its HP and attack`() {
        val run = stages.detail(844, 9010101, now).runs.single()

        assertEquals(120, run.starSeconds)
        assertEquals(
            listOf(enemy(5, 0, 55, Triple(null, null, null), Triple(419_665, 9_752, 224), grade = 2)),
            run.enemies,
        )
    }

    @Test
    fun `the event's stage list tells the runs each stage is in`() {
        mockMvc.get("/api/v1/events/844").andExpect {
            status { isOk() }
            jsonPath("$.stages[0].stageId") { value(9010101) }
            jsonPath("$.stages[0].runs.length()") { value(1) }
            jsonPath("$.stages[0].runs[0]") { value("first") }
            jsonPath("$.stages[1].runs.length()") { value(2) }
            jsonPath("$.stages[1].runs[1]") { value("rerun") }
            jsonPath("$.stages[2].stageId") { value(9010202) }
            jsonPath("$.stages[2].runs.length()") { value(1) }
            jsonPath("$.stages[2].runs[0]") { value("rerun") }
        }
    }

    @Test
    fun `a stage in both runs with differing rerun values lists them as rerun, every other stage null`() {
        mockMvc.get("/api/v1/events/844").andExpect {
            status { isOk() }
            jsonPath("$.stages[0].rerun") { value(null) }
            jsonPath("$.stages[1].stageId") { value(9010201) }
            jsonPath("$.stages[1].rerun.level") { value(60) }
            jsonPath("$.stages[1].rerun.terrain") { value("indoor") }
            jsonPath("$.stages[1].rerun.armorTypes[0]") { value("special") }
            jsonPath("$.stages[1].rerun.armorTypes[1]") { value("light") }
            jsonPath("$.stages[1].rerun.seconds") { value(70) }
            jsonPath("$.stages[1].rerun.turns") { value(null) }
            jsonPath("$.stages[1].rerun.starSeconds") { value(140) }
            // In the rerun only: its own values are the stage's.
            jsonPath("$.stages[2].rerun") { value(null) }
        }
        // A rerun row with the first run's values differs in nothing.
        dsl.execute(
            "update event_stage_reruns set level = 50, armor_types = '{special}', star_condition = '{150,1}', " +
                "challenge_seconds = 75",
        )
        mockMvc.get("/api/v1/events/844").andExpect { jsonPath("$.stages[1].rerun") { value(null) } }
    }

    private fun rerunDiffers(expected: Boolean) =
        mockMvc.get("/api/v1/events/844").andExpect {
            status { isOk() }
            jsonPath("$.rerunDiffers") { value(expected) }
        }

    @Test
    fun `the rerun differs when a stage is in only one run`() {
        rerunDiffers(true)
    }

    @Test
    fun `the rerun differs when a stage in both runs has its own rerun values, and not when none has`() {
        dsl.execute("update event_stages set in_first = true, in_rerun = true where event_id = 844")
        rerunDiffers(true)

        dsl.execute("delete from event_stage_reruns")
        rerunDiffers(false)
    }

    private fun iconUrls() =
        stages
            .detail(844, 9010201, now)
            .runs[0]
            .enemies
            .map { it.iconUrl }

    @Test
    fun `an enemy gives its filled picture's address, none while its row or the prefix is taken down`() {
        dsl.execute("update enemy_stats set icon = 'fake_enemy_' || enemy_id where enemy_id in (1, 2, 3)")
        assertEquals(listOf(null, null, null, null), iconUrls(), "no picture before the fill")

        dsl.execute(
            "insert into detail_pictures (kind, code, storage_key, taken_down, created_at, updated_at) values " +
                "('enemy', 'fake_enemy_1', 'enemies/icon/fake_enemy_1-000000000000.png', false, now(), now()), " +
                "('enemy', 'fake_enemy_2', null, true, now(), now())",
        )
        assertEquals(listOf("/images/enemies/icon/fake_enemy_1-000000000000.png", null, null, null), iconUrls())
        mockMvc.get("/api/v1/events/844/stages/9010201").andExpect {
            jsonPath("$.runs[0].enemies[0].iconUrl") { value("/images/enemies/icon/fake_enemy_1-000000000000.png") }
            jsonPath("$.runs[0].enemies[1].iconUrl") { value(null) }
        }

        dsl.execute(
            "insert into operation_flags (flag, scope, note, set_at) " +
                "values ('assets_taken_down', 'enemies/icon/', 'test', now())",
        )
        assertEquals(listOf(null, null, null, null), iconUrls(), "the prefix taken down")
    }

    @Test
    fun `a reward and a group item give their name and their filled picture, none without one or while hidden`() {
        dsl.execute(
            "insert into reward_items (kind, item_id, name) values " +
                "('item', 80001, '가짜 쿠키'), ('item', 7001, '가짜 노트'), ('equipment', 7002, '가짜 장갑'), " +
                // A group's id is no item: this row never names group 900.
                "('item', 900, '가짜 묶음')",
        )
        dsl.execute(
            "insert into detail_pictures (kind, code, storage_key, created_at, updated_at) values " +
                "('reward_item', '80001', 'items/reward/item/80001-000000000000.png', now(), now()), " +
                "('reward_equipment', '7002', 'items/reward/equipment/7002-000000000000.png', now(), now()), " +
                // Not filled yet: no address.
                "('reward_item', '7001', null, now(), now()), " +
                // A group's id is no item: this picture never shows for group 900.
                "('reward_item', '900', 'items/reward/item/900-000000000000.png', now(), now())",
        )
        // This one row is taken down; the others stay.
        dsl.execute(
            "insert into detail_pictures (kind, code, storage_key, taken_down, created_at, updated_at) values " +
                "('reward_currency', '1', 'items/reward/currency/1-000000000000.png', true, now(), now())",
        )
        val cookie = "/images/items/reward/item/80001-000000000000.png"
        val gloves = "/images/items/reward/equipment/7002-000000000000.png"
        mockMvc.get("/api/v1/events/844/stages/9010201").andExpect {
            jsonPath("$.runs[0].rewards[0].name") { value(null) }
            jsonPath("$.runs[0].rewards[0].imageUrl") { value(null) }
            jsonPath("$.runs[0].rewards[1].name") { value(null) }
            jsonPath("$.runs[0].rewards[1].imageUrl") { value(null) }
            jsonPath("$.runs[0].rewards[1].groupItems[0].name") { value("가짜 노트") }
            jsonPath("$.runs[0].rewards[1].groupItems[0].imageUrl") { value(null) }
            jsonPath("$.runs[0].rewards[1].groupItems[1].name") { value("가짜 장갑") }
            jsonPath("$.runs[0].rewards[1].groupItems[1].imageUrl") { value(gloves) }
            jsonPath("$.runs[0].rewards[3].name") { value("가짜 쿠키") }
            jsonPath("$.runs[0].rewards[3].imageUrl") { value(cookie) }
            jsonPath("$.runs[0].entryCost.name") { value(null) }
            jsonPath("$.runs[1].entryCost.name") { value("가짜 쿠키") }
        }

        // The names taken down: the pictures stay.
        dsl.execute(
            "insert into operation_flags (flag, scope, note, set_at) values ('game_text_hidden', 'rewards', 'test', now())",
        )
        mockMvc.get("/api/v1/events/844/stages/9010201").andExpect {
            jsonPath("$.runs[0].rewards[3].name") { value(null) }
            jsonPath("$.runs[0].rewards[3].imageUrl") { value(cookie) }
            jsonPath("$.runs[0].rewards[1].groupItems[1].name") { value(null) }
            jsonPath("$.runs[0].rewards[1].groupItems[1].imageUrl") { value(gloves) }
            jsonPath("$.runs[1].entryCost.name") { value(null) }
        }

        // The pictures taken down by their prefix, the names back.
        dsl.execute("delete from operation_flags where flag = 'game_text_hidden'")
        dsl.execute(
            "insert into operation_flags (flag, scope, note, set_at) values ('assets_taken_down', 'items/reward/', 'test', now())",
        )
        mockMvc.get("/api/v1/events/844/stages/9010201").andExpect {
            jsonPath("$.runs[0].rewards[3].name") { value("가짜 쿠키") }
            jsonPath("$.runs[0].rewards[3].imageUrl") { value(null) }
            jsonPath("$.runs[0].rewards[1].groupItems[1].name") { value("가짜 장갑") }
            jsonPath("$.runs[0].rewards[1].groupItems[1].imageUrl") { value(null) }
        }
    }

    @Test
    fun `a student reward gives the student's name and face icon, no icon while taken down`() {
        dsl.execute(
            "insert into students (id, origin, name, role, attack_type, defense_type, released_jp, released_global, " +
                "image_key, created_at, updated_at) values " +
                "(99101, 'manual', '가짜학생', 'striker', 'explosion', 'light', true, true, " +
                "'students/icon/99101-000000000000.webp', now(), now()), " +
                "(99102, 'manual', '가짜학생2', 'striker', 'explosion', 'light', true, true, null, now(), now())",
        )
        dsl.execute(
            "insert into event_stage_rewards (stage_id, run_type, position, kind, item_id, amount, amount_min, " +
                "amount_max, chance_bp, reward_type) values " +
                "(9010201, 'first', 4, 'character', 99101, 1, null, null, null, 'first_clear'), " +
                // No such student: no name, no picture.
                "(9010201, 'first', 5, 'character', 99199, 1, null, null, null, 'default'), " +
                // A student without an icon: the name only.
                "(9010201, 'first', 6, 'character', 99102, 1, null, null, null, 'default')",
        )
        // A reward item of the same id is no student: its name never shows for the student.
        dsl.execute("insert into reward_items (kind, item_id, name) values ('item', 99101, '가짜 엘레프')")
        val face = "/images/students/icon/99101-000000000000.webp"
        try {
            mockMvc.get("/api/v1/events/844/stages/9010201").andExpect {
                jsonPath("$.runs[0].rewards[4].kind") { value("character") }
                jsonPath("$.runs[0].rewards[4].name") { value("가짜학생") }
                jsonPath("$.runs[0].rewards[4].imageUrl") { value(face) }
                jsonPath("$.runs[0].rewards[5].name") { value(null) }
                jsonPath("$.runs[0].rewards[5].imageUrl") { value(null) }
                jsonPath("$.runs[0].rewards[6].name") { value("가짜학생2") }
                jsonPath("$.runs[0].rewards[6].imageUrl") { value(null) }
            }

            // Student names are no reward item names: the `rewards` scope keeps them.
            dsl.execute(
                "insert into operation_flags (flag, scope, note, set_at) " +
                    "values ('game_text_hidden', 'rewards', 'test', now())",
            )
            dsl.execute(
                "insert into operation_flags (flag, scope, note, set_at) " +
                    "values ('assets_taken_down', 'students/icon/', 'test', now())",
            )
            mockMvc.get("/api/v1/events/844/stages/9010201").andExpect {
                jsonPath("$.runs[0].rewards[4].name") { value("가짜학생") }
                jsonPath("$.runs[0].rewards[4].imageUrl") { value(null) }
            }
        } finally {
            dsl.execute("delete from students where id in (99101, 99102)")
        }
    }

    @Test
    fun `an enemy gives its stored name, none without one or while enemy names are hidden`() {
        dsl.execute("update enemy_stats set name = '가짜 적 ' || enemy_id where enemy_id in (1, 2)")

        fun names() =
            stages
                .detail(844, 9010201, now)
                .runs[0]
                .enemies
                .map { it.name }

        // 3 has a stats row without a name, 4 no row at all.
        assertEquals(listOf("가짜 적 1", "가짜 적 2", null, null), names())
        mockMvc.get("/api/v1/events/844/stages/9010201").andExpect {
            jsonPath("$.runs[0].enemies[0].name") { value("가짜 적 1") }
        }

        dsl.execute(
            "insert into operation_flags (flag, scope, note, set_at) " +
                "values ('game_text_hidden', 'enemy_names', 'test', now())",
        )
        assertEquals(listOf(null, null, null, null), names(), "the names hidden")
    }

    @Test
    fun `an enemy takes only an enemy row with a key, not another kind's row of the same code`() {
        dsl.execute("update enemy_stats set icon = 'fake_enemy_' || enemy_id where enemy_id in (1, 2)")
        dsl.execute("delete from detail_pictures where code in ('fake_enemy_1', 'fake_enemy_2')")
        dsl.execute(
            "insert into detail_pictures (kind, code, storage_key, created_at, updated_at) values " +
                "('boss_skill', 'fake_enemy_1', 'bosses/skill-icon/fake_enemy_1-000000000000.png', now(), now()), " +
                "('enemy', 'fake_enemy_2', null, now(), now())",
        )
        try {
            assertEquals(listOf(null, null, null, null), iconUrls())
        } finally {
            dsl.execute("delete from detail_pictures where code in ('fake_enemy_1', 'fake_enemy_2')")
        }
    }

    @Test
    fun `V85 keeps an enemy picture's key under enemies icon`() {
        val error =
            kotlin
                .runCatching {
                    dsl.execute(
                        "insert into detail_pictures (kind, code, storage_key, created_at, updated_at) " +
                            "values ('enemy', 'x', 'bosses/skill-icon/x-000000000000.png', now(), now())",
                    )
                }.exceptionOrNull()
        assertEquals(true, error?.message?.contains("detail_pictures_key_check"), error?.message)
    }

    @Test
    fun `an event whose stages are all first-run only has no rerun to differ`() {
        dsl.execute("update event_stages set in_first = true, in_rerun = false where event_id = 844")
        dsl.execute("delete from event_stage_reruns")
        rerunDiffers(false)
    }
}
