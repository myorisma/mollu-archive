package mollu.archive.basedata

import mollu.archive.basedata.schaledb.OptionalFile
import mollu.archive.basedata.schaledb.SchaleDbFixtures
import mollu.archive.basedata.schaledb.SchaleDbSource
import mollu.archive.jooq.tables.references.ENEMY_STATS
import mollu.archive.jooq.tables.references.EVENT_STAGES
import mollu.archive.jooq.tables.references.EVENT_STAGE_ENEMIES
import mollu.archive.jooq.tables.references.EVENT_STAGE_RERUNS
import mollu.archive.jooq.tables.references.EVENT_STAGE_REWARDS
import mollu.archive.jooq.tables.references.REWARD_GROUP_ITEMS
import org.junit.jupiter.api.Test
import kotlin.test.assertEquals

/** The V83 stage details from the events, enemies and groups files (spec 7, 11.2); made-up data. */
class EventStageDetailImportTest : BaseDataDbTest() {
    private val stages =
        """{"9010101": {"Id": 9010101, "EventId": 901, "Difficulty": 1, "Stage": 1, "Name": "가짜 퀘스트",
          "Level": 20, "Terrain": "Street", "ArmorTypes": ["LightArmor"], "StarCondition": [120, 1],
          "ChallengeCondition": [], "EntryCost": [[80001, 15]],
          "Rewards": [{"Type": "Item", "Id": 70001, "Amount": 1, "Chance": 0.5},
            {"Type": "GachaGroup", "Id": 900, "Amount": 1},
            {"Type": "Currency", "Id": 3, "Amount": 40, "RewardType": "FirstClear"}],
          "Formations": [{"Id": 1, "LevelMinion": 15, "LevelBoss": 18, "EnemyList": [9, 1]}],
          "VersionData": {"Rerun": {"EntryCost": [[5, 10]], "Level": 25,
            "Rewards": [{"Type": "GachaGroup", "Id": 902, "Amount": 2}],
            "Formations": [{"Id": 2, "LevelMinion": 30, "EnemyList": [9]}]}}},
         "9010201": {"Id": 9010201, "EventId": 901, "Difficulty": 2, "Stage": 1, "Level": 50, "Terrain": "Indoor",
          "ArmorTypes": ["Unarmed"], "EntryCost": [[5, 20]], "Rewards": [], "Formations": []}}"""

    private val enemies =
        """{"Enemies": {
          "1": {"Id": 1, "Rank": "Boss", "BulletType": "Mystic", "ArmorType": "Unarmed", "Size": "Large",
            "MaxHP1": 1000, "MaxHP100": 1000, "AttackPower1": 10, "AttackPower100": 10, "DefensePower1": 20, "DefensePower100": 20},
          "9": {"Id": 9, "Rank": "Minion", "BulletType": "Laser", "ArmorType": "LightArmor", "Size": "Huge",
            "MaxHP1": 9, "MaxHP100": 9, "AttackPower1": 9, "AttackPower100": 9, "DefensePower1": 9, "DefensePower100": 9}
        }}"""

    private fun source(
        stages: String = this.stages,
        groups: OptionalFile = SchaleDbFixtures.optional("groups.min.json"),
    ) = SchaleDbSource {
        val events = String((SchaleDbFixtures.files().events as OptionalFile.Read).bytes)
        val old = Regex("\"Stages\": \\{.*?\\n  \\},", RegexOption.DOT_MATCHES_ALL)
        SchaleDbFixtures.files(
            events = SchaleDbFixtures.text(events.replace(old, "\"Stages\": $stages,")),
            enemies = SchaleDbFixtures.text(enemies),
            groups = groups,
        )
    }

    private fun rewards() =
        dsl
            .selectFrom(
                EVENT_STAGE_REWARDS,
            ).orderBy(
                EVENT_STAGE_REWARDS.STAGE_ID,
                EVENT_STAGE_REWARDS.RUN_TYPE,
                EVENT_STAGE_REWARDS.POSITION,
            ).fetch()
            .map {
                "${it.stageId} ${it.runType} ${it.position} ${it.kind} ${it.itemId} ${it.amount} " +
                    "${it.chanceBp} ${it.rewardType}"
            }

    private fun enemyRows() =
        dsl
            .selectFrom(
                EVENT_STAGE_ENEMIES,
            ).orderBy(EVENT_STAGE_ENEMIES.RUN_TYPE, EVENT_STAGE_ENEMIES.POSITION)
            .fetch()
            .map {
                "${it.stageId} ${it.runType} ${it.formation} ${it.position} ${it.enemyId} ${it.level}"
            }

    private fun groups() =
        dsl
            .selectFrom(
                REWARD_GROUP_ITEMS,
            ).orderBy(REWARD_GROUP_ITEMS.GROUP_ID, REWARD_GROUP_ITEMS.POSITION)
            .fetch()
            .map {
                "${it.groupId} ${it.position} ${it.kind} ${it.itemId} ${it.chanceBp} ${it.amountMin}-${it.amountMax}"
            }

    @Test
    fun `the import writes the entry cost, the rerun, the rewards, the enemies at their level and the groups`() {
        val result = importerWith().run(ImportTrigger.COMMAND, source())
        assertEquals(ImportResult.EXIT_OK, result.exitCode)

        assertEquals(
            listOf("9010101 item 80001 15", "9010201 currency 5 20"),
            dsl.selectFrom(EVENT_STAGES).orderBy(EVENT_STAGES.STAGE_ID).fetch().map {
                "${it.stageId} ${it.entryCostKind} ${it.entryCostId} ${it.entryCostAmount}"
            },
        )
        assertEquals(
            listOf("9010101 25 street currency 5 10"),
            dsl.selectFrom(EVENT_STAGE_RERUNS).fetch().map {
                "${it.stageId} ${it.level} ${it.terrain} ${it.entryCostKind} ${it.entryCostId} ${it.entryCostAmount}"
            },
        )
        assertEquals(
            listOf(
                "9010101 first 0 item 70001 1 5000 default",
                "9010101 first 1 group 900 1 null default",
                "9010101 first 2 currency 3 40 null first_clear",
                "9010101 rerun 0 group 902 2 null default",
            ),
            rewards(),
        )
        assertEquals(
            listOf("9010101 first 0 0 9 15", "9010101 first 0 1 1 18", "9010101 rerun 0 0 9 30"),
            enemyRows(),
        )
        // Only the groups a stage lists; ItemsGlobal in place of Items.
        assertEquals(
            listOf("900 0 item 7001 7500 1-2", "900 1 equipment 7002 2500 1-1", "902 0 item 7005 10000 4-4"),
            groups(),
        )
        // The stage enemies are in enemy_stats with their types; a type we have no code for is null.
        assertEquals(
            listOf("1 mystic special large", "9 null light null"),
            dsl.selectFrom(ENEMY_STATS).orderBy(ENEMY_STATS.ENEMY_ID).fetch().map {
                "${it.enemyId} ${it.attackType} ${it.armorType} ${it.size}"
            },
        )
    }

    @Test
    fun `a second run replaces the details, and a run without the groups file keeps the stored groups`() {
        importerWith().run(ImportTrigger.COMMAND, source())

        val result =
            importerWith().run(
                ImportTrigger.COMMAND,
                source(
                    stages
                        .replace(
                            "\"VersionData\"",
                            "\"OldVersionData\"",
                        ).replace("\"Chance\": 0.5", "\"Chance\": 0.25"),
                    OptionalFile.Unavailable("GET failed"),
                ),
            )

        assertEquals(ImportResult.EXIT_ATTENTION, result.exitCode)
        assertEquals(0, dsl.fetchCount(EVENT_STAGE_RERUNS))
        assertEquals(
            listOf(
                "9010101 first 0 item 70001 1 2500 default",
                "9010101 first 1 group 900 1 null default",
                "9010101 first 2 currency 3 40 null first_clear",
            ),
            rewards(),
        )
        assertEquals(listOf("9010101 first 0 0 9 15", "9010101 first 0 1 1 18"), enemyRows())
        assertEquals(3, groups().size)
    }

    @Test
    fun `a stage that did not read keeps its details, and a stage gone takes them with it`() {
        importerWith().run(ImportTrigger.COMMAND, source())

        importerWith().run(
            ImportTrigger.COMMAND,
            source(
                """{"9010101": {"Id": 9010101, "EventId": 901, "Difficulty": 1, "Stage": 1, "Terrain": "Moon"},
                  "9010301": {"Id": 9010301, "EventId": 901, "Difficulty": 2, "Stage": 3, "Level": 5,
                  "Terrain": "Indoor", "ArmorTypes": []}}""",
            ),
        )

        assertEquals(
            listOf(9010101, 9010301),
            dsl.selectFrom(EVENT_STAGES).orderBy(EVENT_STAGES.STAGE_ID).fetch().map {
                it.stageId
            },
        )
        assertEquals(4, rewards().size)
        assertEquals(1, dsl.fetchCount(EVENT_STAGE_RERUNS))
    }
}
