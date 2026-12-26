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
import kotlin.test.assertNotNull
import kotlin.test.assertTrue

/** The V83 stage details from the events, enemies and groups files (spec 7, 11.2); made-up data. */
class EventStageDetailImportTest : BaseDataDbTest() {
    private val stages =
        """{"9010101": {"Id": 9010101, "EventId": 901, "Difficulty": 1, "Stage": 1, "Name": "가짜 퀘스트",
          "Level": 20, "Terrain": "Street", "ArmorTypes": ["LightArmor"], "StarCondition": [120, 1],
          "ChallengeCondition": [], "EntryCost": [[80001, 15]], "Versions": ["Original", "Rerun"],
          "Rewards": [{"Type": "Item", "Id": 70001, "Amount": 1, "Chance": 0.5},
            {"Type": "GachaGroup", "Id": 900, "Amount": 1},
            {"Type": "Currency", "Id": 3, "Amount": 40, "RewardType": "FirstClear"}],
          "Formations": [{"Id": 1, "LevelMinion": 15, "LevelBoss": 18, "GradeBoss": 2, "EnemyList": [9, 1]}],
          "VersionData": {"Rerun": {"EntryCost": [[5, 10]], "Level": 25,
            "Rewards": [{"Type": "GachaGroup", "Id": 902, "Amount": 2}],
            "Formations": [{"Id": 2, "LevelMinion": 30, "EnemyList": [9]}]}}},
         "9010201": {"Id": 9010201, "EventId": 901, "Difficulty": 2, "Stage": 1, "Level": 50, "Terrain": "Indoor",
          "ArmorTypes": ["Unarmed"], "EntryCost": [[5, 20]], "Rewards": [], "Formations": []},
         "9010202": {"Id": 9010202, "EventId": 901, "Difficulty": 2, "Stage": 2, "Level": 60, "Terrain": "Outdoor",
          "ArmorTypes": [], "Versions": ["Rerun"], "Rewards": [{"Type": "Item", "Id": 70002, "Amount": 3}],
          "Formations": [{"Id": 3, "LevelMinion": 60, "EnemyList": [9]}]}}"""

    private val enemies =
        """{"Enemies": {
          "1": {"Id": 1, "Rank": "Boss", "BulletType": "Mystic", "ArmorType": "Unarmed", "Size": "Large",
            "MaxHP1": 1000, "MaxHP100": 1000, "AttackPower1": 10, "AttackPower100": 10, "DefensePower1": 20,
            "DefensePower100": 20, "Transcendence": [[0, 3000, 0, 0, 0], [0, 40000, 0, 0, 0], [0, 0, 0, 0, 0]]},
          "7": {"Id": 7, "Rank": "Elite",
            "MaxHP1": 7, "MaxHP100": 7, "AttackPower1": 7, "AttackPower100": 7, "DefensePower1": 7, "DefensePower100": 7},
          "9": {"Id": 9, "Rank": "Minion", "BulletType": "Laser", "ArmorType": "LightArmor", "Size": "Huge",
            "MaxHP1": 9, "MaxHP100": 9, "AttackPower1": 9, "AttackPower100": 9, "DefensePower1": 9, "DefensePower100": 9}
        }}"""

    private fun source(
        stages: String = this.stages,
        groups: OptionalFile = SchaleDbFixtures.optional("groups.min.json"),
        items: OptionalFile? = null,
    ) = SchaleDbSource {
        val events = String((SchaleDbFixtures.files().events as OptionalFile.Read).bytes)
        val old = Regex("\"Stages\": \\{.*?\\n  \\},", RegexOption.DOT_MATCHES_ALL)
        SchaleDbFixtures.files(
            events = SchaleDbFixtures.text(events.replace(old, "\"Stages\": $stages,")),
            enemies = SchaleDbFixtures.text(enemies),
            groups = groups,
            items = items,
        )
    }

    private fun stageRows() =
        dsl.selectFrom(EVENT_STAGES).orderBy(EVENT_STAGES.STAGE_ID).fetch().map {
            "${it.stageId} ${it.entryCostKind} ${it.entryCostId} ${it.entryCostAmount} ${it.inFirst} ${it.inRerun}"
        }

    private fun reruns() =
        dsl.selectFrom(EVENT_STAGE_RERUNS).fetch().map {
            "${it.stageId} ${it.level} ${it.terrain} ${it.entryCostKind} ${it.entryCostId} ${it.entryCostAmount}"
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
            ).orderBy(
                EVENT_STAGE_ENEMIES.STAGE_ID,
                EVENT_STAGE_ENEMIES.RUN_TYPE,
                EVENT_STAGE_ENEMIES.FORMATION,
                EVENT_STAGE_ENEMIES.POSITION,
            ).fetch()
            .map {
                "${it.stageId} ${it.runType} ${it.formation} ${it.position} ${it.enemyId} ${it.level} ${it.grade}"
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

    private fun schedule(result: ImportResult) = assertNotNull(result.details?.schedule)

    @Test
    fun `the import writes the runs, the entry cost, the rerun, the rewards, the enemies and the groups`() {
        val result = importerWith().run(ImportTrigger.COMMAND, source())
        assertEquals(ImportResult.EXIT_OK, result.exitCode)

        // No Versions: the first run only; Versions ["Rerun"]: the rerun only.
        assertEquals(
            listOf(
                "9010101 item 80001 15 true true",
                "9010201 currency 5 20 true false",
                "9010202 null null null false true",
            ),
            stageRows(),
        )
        assertEquals(listOf("9010101 25 street currency 5 10"), reruns())
        assertEquals(
            listOf(
                "9010101 first 0 item 70001 1 5000 default",
                "9010101 first 1 group 900 1 null default",
                "9010101 first 2 currency 3 40 null first_clear",
                "9010101 rerun 0 group 902 2 null default",
                "9010202 rerun 0 item 70002 3 null default",
            ),
            rewards(),
        )
        // The level and the grade by the enemy's rank; no grade for it: ★1.
        assertEquals(
            listOf(
                "9010101 first 0 0 9 15 1",
                "9010101 first 0 1 1 18 2",
                "9010101 rerun 0 0 9 30 1",
                "9010202 rerun 0 0 9 60 1",
            ),
            enemyRows(),
        )
        // Only the groups a stored reward names; ItemsGlobal in place of Items.
        assertEquals(
            listOf("900 0 item 7001 7500 1-2", "900 1 equipment 7002 2500 1-1", "902 0 item 7005 10000 4-4"),
            groups(),
        )
        // Every enemy of the file, with its types and grade rises; a type we have no code for is null.
        assertEquals(
            listOf(
                "1 mystic special large [0, 3000, 0, 0, 0] [0, 40000, 0, 0, 0]",
                "7 null null null null null",
                "9 null light null null null",
            ),
            dsl.selectFrom(ENEMY_STATS).orderBy(ENEMY_STATS.ENEMY_ID).fetch().map {
                "${it.enemyId} ${it.attackType} ${it.armorType} ${it.size} " +
                    "${it.attackGradeBp?.toList()} ${it.hpGradeBp?.toList()}"
            },
        )
    }

    @Test
    fun `a second run replaces the details, a rerun has the stage's values without its own, groups stay`() {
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
        assertEquals(emptyList(), reruns())
        assertEquals(
            listOf(
                "9010101 first 0 item 70001 1 2500 default",
                "9010101 first 1 group 900 1 null default",
                "9010101 first 2 currency 3 40 null first_clear",
                "9010101 rerun 0 item 70001 1 2500 default",
                "9010101 rerun 1 group 900 1 null default",
                "9010101 rerun 2 currency 3 40 null first_clear",
                "9010202 rerun 0 item 70002 3 null default",
            ),
            rewards(),
        )
        assertEquals(
            listOf(
                "9010101 first 0 0 9 15 1",
                "9010101 first 0 1 1 18 2",
                "9010101 rerun 0 0 9 15 1",
                "9010101 rerun 0 1 1 18 2",
                "9010202 rerun 0 0 9 60 1",
            ),
            enemyRows(),
        )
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
                  "Terrain": "Indoor", "ArmorTypes": [], "Rewards": [{"Type": "Item", "Id": 70003, "Amount": 1}],
                  "Formations": [{"Id": 4, "LevelMinion": 5, "EnemyList": [7]}]}}""",
            ),
        )

        assertEquals(listOf(9010101, 9010301), stageRows().map { it.substringBefore(' ').toInt() })
        assertEquals(4, rewards().count { it.startsWith("9010101 ") })
        assertEquals(3, enemyRows().count { it.startsWith("9010101 ") })
        assertEquals(1, reruns().size)
        // The groups its rewards name stay.
        assertEquals(3, groups().size)
    }

    @Test
    fun `a rerun that does not read keeps the stored rerun and the first run is written`() {
        importerWith().run(ImportTrigger.COMMAND, source())

        val result =
            importerWith().run(
                ImportTrigger.COMMAND,
                source(
                    stages.replace("\"Level\": 25", "\"Level\": \"높음\"").replace("\"Chance\": 0.5", "\"Chance\": 0.25"),
                ),
            )

        assertEquals(ImportResult.EXIT_ATTENTION, result.exitCode)
        assertEquals("9010101 item 80001 15 true true", stageRows().first())
        assertEquals(listOf("9010101 25 street currency 5 10"), reruns())
        assertEquals("9010101 first 0 item 70001 1 2500 default", rewards().first())
        assertEquals("9010101 rerun 0 group 902 2 null default", rewards().first { it.startsWith("9010101 rerun") })
        assertEquals("9010101 rerun 0 0 9 30 1", enemyRows().first { it.startsWith("9010101 rerun") })
    }

    @Test
    fun `a new stage whose rerun does not read is in the first run only until a rerun is stored`() {
        importerWith().run(ImportTrigger.COMMAND, source(stages.replace("\"Level\": 25", "\"Level\": \"높음\"")))

        assertEquals("9010101 item 80001 15 true false", stageRows().first())
        assertEquals(emptyList(), reruns())
        assertEquals(emptyList(), rewards().filter { it.startsWith("9010101 rerun") })
    }

    @Test
    fun `when no stage gives a reward or an enemy, the stored ones stay and a problem says so`() {
        importerWith().run(ImportTrigger.COMMAND, source())
        val before = rewards() to enemyRows()

        val result =
            importerWith().run(
                ImportTrigger.COMMAND,
                source(stages.replace("\"Rewards\"", "\"Drops\"").replace("\"Formations\"", "\"Squads\"")),
            )

        assertEquals(ImportResult.EXIT_ATTENTION, result.exitCode)
        assertEquals(before, rewards() to enemyRows())
        val problems = schedule(result).problems.map { it.message }
        assertTrue("events: no stage gives a reward: the stored stay" in problems, "$problems")
        assertTrue("events: no stage gives an enemy: the stored stay" in problems, "$problems")
    }

    @Test
    fun `a group no stored reward names is deleted, and a named group the file lacks stays`() {
        importerWith().run(ImportTrigger.COMMAND, source())

        importerWith().run(
            ImportTrigger.COMMAND,
            source(
                stages.replace("\"Type\": \"GachaGroup\", \"Id\": 902", "\"Type\": \"Item\", \"Id\": 902"),
                SchaleDbFixtures.text(
                    """{"902": {"Items": [{"Type": "Item", "Id": 7004, "Chance": 1, "AmountMin": 3, "AmountMax": 3}]}}""",
                ),
            ),
        )

        assertEquals(listOf("900 0 item 7001 7500 1-2", "900 1 equipment 7002 2500 1-1"), groups())
    }

    @Test
    fun `a Recursive that is null or not true or false is not recursive, and the import goes on`() {
        val item = """{"Type": "Item", "Id": 7004, "Chance": 0.5, "AmountMin": 1, "AmountMax": 1}"""
        val result =
            importerWith().run(
                ImportTrigger.COMMAND,
                source(
                    groups =
                        SchaleDbFixtures.text(
                            """{"900": {"Recursive": null, "Items": [$item]}, """ +
                                """"902": {"Recursive": "yes", "Items": [$item]}}""",
                        ),
                ),
            )

        assertEquals(ImportResult.EXIT_OK, result.exitCode)
        assertEquals(listOf("900 0 item 7004 5000 1-1", "902 0 item 7004 5000 1-1"), groups())
    }

    @Test
    fun `without the items file the entry cost goes by its ID and stays`() {
        importerWith().run(ImportTrigger.COMMAND, source())
        val before = stageRows() to reruns()

        importerWith().run(ImportTrigger.COMMAND, source(items = OptionalFile.Unavailable("GET failed")))

        assertEquals(before, stageRows() to reruns())
    }

    @Test
    fun `a place whose enemy has no stored rank is left out with one failure line`() {
        val result = importerWith().run(ImportTrigger.COMMAND, source(stages.replace("[9, 1]", "[9, 77]")))

        assertEquals(ImportResult.EXIT_ATTENTION, result.exitCode)
        assertEquals(listOf("9010101 first 0 0 9 15 1"), enemyRows().filter { it.startsWith("9010101 first") })
        assertEquals(
            listOf("1 enemies with no stored rank, or no usable level or grade, left out: [77]"),
            schedule(result).failures.filter { it.entity == "eventStageEnemy" }.map { it.message },
        )
    }
}
