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
            "truncate table game_events, event_stages, reward_group_items, enemy_stats restart identity cascade",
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
                "updated_at) values " +
                "(9010201, 844, 'challenge', 1, null, 50, 'indoor', '{special}', '{}', '{150,1}', 75, " +
                "'currency', 5, 20, now()), " +
                "(9017301, 844, 'challenge', null, 3, 23, 'outdoor', '{light}', '{}', '{60,1}', null, " +
                "null, null, null, now()), " +
                "(9050101, 845, 'quest', 1, null, 10, 'street', '{light}', '{}', null, null, " +
                "null, null, null, now())",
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
                "(9010201, 'rerun', 0, 'item', 80002, 2, null, null, null, 'three_star')",
        )
        dsl.execute(
            "insert into reward_group_items (group_id, position, kind, item_id, chance_bp, amount_min, amount_max) " +
                "values " +
                "(900, 1, 'equipment', 7002, null, 1, 1), (900, 0, 'item', 7001, 7500, 1, 2)",
        )
        dsl.execute(
            "insert into event_stage_enemies (stage_id, run_type, formation, position, enemy_id, level) values " +
                "(9010201, 'first', 0, 1, 2, 6), (9010201, 'first', 0, 0, 1, 1), " +
                "(9010201, 'first', 1, 0, 3, 100), (9010201, 'first', 1, 1, 4, 9), (9010201, 'rerun', 0, 0, 1, 7)",
        )
        // 2 grows from 0 to 990,000: at level 6, 0.0505 of the way, 49,995 (not 50,000).
        dsl.execute(
            "insert into enemy_stats (enemy_id, rank, stat_level_up_type, hp_lv1, hp_lv100, attack_lv1, " +
                "attack_lv100, " +
                "defense_lv1, defense_lv100, attack_type, armor_type, size) values " +
                "(1, 'Minion', null, 100, 100, 10, 10, 1, 1, 'explosion', 'light', 'small'), " +
                "(2, 'Champion', null, 0, 990000, 1000, 1000, 0, 99, 'mystic', 'special', 'medium'), " +
                "(3, 'Elite', 'TimeAttack', 5, 5, 5, 5, 5, 5, null, null, null)",
        )
    }

    private fun enemy(
        id: Int,
        formation: Int,
        level: Int,
        types: Triple<BossAttackType?, EventStageArmor?, EnemySize?>,
        stats: Triple<Long, Long, Long>?,
    ) = StageEnemyResponse(
        id,
        formation,
        level,
        types.first,
        types.second,
        types.third,
        stats?.first,
        stats?.second,
        stats?.third,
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
                entryCost = StageEntryCostResponse(RewardKind.CURRENCY, 5, 20),
                rewards =
                    listOf(
                        StageRewardResponse(RewardKind.CURRENCY, 1, 1, 400, 1600, null, StageRewardType.DEFAULT, null),
                        StageRewardResponse(
                            RewardKind.GROUP,
                            900,
                            1,
                            null,
                            null,
                            null,
                            StageRewardType.DEFAULT,
                            listOf(
                                RewardGroupItemResponse(RewardKind.ITEM, 7001, 7500, 1, 2),
                                RewardGroupItemResponse(RewardKind.EQUIPMENT, 7002, null, 1, 1),
                            ),
                        ),
                        // Its items are not known: the screen says only that a random reward exists.
                        StageRewardResponse(RewardKind.GROUP, 903, 1, null, null, null, StageRewardType.DEFAULT, null),
                        StageRewardResponse(
                            RewardKind.ITEM,
                            80001,
                            50,
                            null,
                            null,
                            5000,
                            StageRewardType.FIRST_CLEAR,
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
                entryCost = StageEntryCostResponse(RewardKind.ITEM, 80001, 1),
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
}
