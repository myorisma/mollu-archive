package mollu.archive.basedata.schaledb

import org.junit.jupiter.api.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

/** The stage details of `events.min.json` and the groups of `groups.min.json` (spec 7, 11.2); made-up data. */
class SchaleDbStageDetailsTest {
    private fun json(text: String) = SchaleDbParser.mapper.readTree(text)

    @Test
    fun `the entry cost is an item when the items file has its ID, else a currency, and none without the items`() {
        val row = json("""{"EntryCost": [[80001, 15]]}""")
        assertEquals(StageEntryCost("item", 80001, 15), SchaleDbStageDetails.entryCost(row, setOf(80001)))
        assertEquals(
            StageEntryCost("currency", 5, 10),
            SchaleDbStageDetails.entryCost(json("""{"EntryCost": [[5, 10]]}"""), setOf(80001)),
        )
        assertNull(SchaleDbStageDetails.entryCost(row, null))
        assertNull(SchaleDbStageDetails.entryCost(json("""{"EntryCost": []}"""), setOf(80001)))
        assertNull(SchaleDbStageDetails.entryCost(json("""{"EntryCost": [[5, "많이"]]}"""), setOf(80001)))
    }

    @Test
    fun `rewards keep their kind, amounts, chance and reward type, and one of another shape is left out`() {
        val row =
            json(
                """{"Rewards": [
                  {"Type": "Currency", "Id": 1, "AmountMin": 400, "AmountMax": 1600, "Amount": 1},
                  {"Type": "GachaGroup", "Id": 900, "Amount": 2},
                  {"Type": "Item", "Id": 12, "Amount": 1, "Chance": 0.5},
                  {"Type": "Item", "Id": 13, "Amount": 1, "Chance": 1},
                  {"Type": "Item", "Id": 80000, "Amount": 50, "RewardType": "FirstClear"},
                  {"Type": "Currency", "Id": 3, "Amount": 50, "RewardType": "ThreeStar"},
                  {"Type": "Sticker", "Id": 1, "Amount": 1},
                  {"Type": "Item", "Id": 14, "Amount": 1, "RewardType": "Daily"},
                  {"Type": "Item", "Id": 15, "Amount": 1, "Chance": 0}
                ]}""",
            )
        assertEquals(
            listOf(
                StageReward("currency", 1, 1, 400, 1600, null, "default"),
                StageReward("group", 900, 2, null, null, null, "default"),
                StageReward("item", 12, 1, null, null, 5000, "default"),
                StageReward("item", 13, 1, null, null, null, "default"),
                StageReward("item", 80000, 50, null, null, null, "first_clear"),
                StageReward("currency", 3, 50, null, null, null, "three_star"),
            ),
            SchaleDbStageDetails.rewards(row),
        )
    }

    @Test
    fun `the Global server's rewards take the place of the row's`() {
        val row =
            json(
                """{"Rewards": [{"Type": "Item", "Id": 12, "Amount": 1}],
                  "ServerData": {"Global": {"Rewards": [{"Type": "Item", "Id": 21, "Amount": 2}]}}}""",
            )
        assertEquals(
            listOf(StageReward("item", 21, 2, null, null, null, "default")),
            SchaleDbStageDetails.rewards(row),
        )
    }

    @Test
    fun `every formation's places come with that formation's levels, and the rank picks the level`() {
        val row =
            json(
                """{"Formations": [
                  {"Id": 1, "LevelMinion": 15, "LevelChampion": 6, "GradeMinion": 1, "EnemyList": [9, 1]},
                  {"Id": 2, "LevelMinion": 30, "EnemyList": [9, "x", 0]}
                ]}""",
            )
        val places = SchaleDbStageDetails.enemies(row)
        assertEquals(
            listOf(
                StageEnemyPlace(0, 0, 9, mapOf("Minion" to 15, "Champion" to 6)),
                StageEnemyPlace(0, 1, 1, mapOf("Minion" to 15, "Champion" to 6)),
                StageEnemyPlace(1, 0, 9, mapOf("Minion" to 30)),
            ),
            places,
        )
        assertEquals(6, places[1].levelFor("Champion"))
        // No LevelElite in the formation: the minions' level.
        assertEquals(15, places[1].levelFor("Elite"))
        assertEquals(15, places[0].levelFor(null))
    }

    @Test
    fun `the rerun row puts VersionData Rerun over the row, its own rewards over the Global ones`() {
        val row =
            json(
                """{"Level": 20, "EntryCost": [[5, 10]], "Rewards": [{"Type": "Item", "Id": 12, "Amount": 1}],
                  "ServerData": {"Global": {"Rewards": [{"Type": "Item", "Id": 21, "Amount": 2}]}},
                  "VersionData": {"Rerun": {"Level": 25, "Rewards": [{"Type": "Item", "Id": 31, "Amount": 3}]}}}""",
            )
        val rerun = SchaleDbStageDetails.rerunRow(row)!!
        assertEquals(25, rerun.get("Level").intValue())
        assertEquals(
            10,
            rerun
                .get("EntryCost")
                .get(0)
                .get(1)
                .intValue(),
        )
        assertEquals(
            listOf(StageReward("item", 31, 3, null, null, null, "default")),
            SchaleDbStageDetails.rewards(rerun),
        )
        // Without its own rewards the rerun keeps the Global ones.
        val sameRewards =
            json(
                """{"Level": 20, "ServerData": {"Global": {"Rewards": []}}, "VersionData": {"Rerun": {"Level": 25}}}""",
            )
        assertEquals(true, SchaleDbStageDetails.rerunRow(sameRewards)!!.has("ServerData"))
        assertNull(SchaleDbStageDetails.rerunRow(json("""{"Level": 20, "VersionData": {}}""")))
        assertNull(SchaleDbStageDetails.rerunRow(json("""{"Level": 20}""")))
    }

    @Test
    fun `groups give their items, ItemsGlobal first, a Recursive group without chances, and only the wanted ones`() {
        val (groups, problem) =
            SchaleDbStageDetails.groups(SchaleDbFixtures.optional("groups.min.json"), setOf(900, 901, 902, 903))
        assertNull(problem)
        assertEquals(
            mapOf(
                900 to
                    listOf(
                        RewardGroupItem(0, "item", 7001, 7500, 1, 2),
                        RewardGroupItem(1, "equipment", 7002, 2500, 1, 1),
                    ),
                901 to listOf(RewardGroupItem(0, "item", 7003, null, 1, 1)),
                902 to listOf(RewardGroupItem(0, "item", 7005, 10000, 4, 4)),
            ),
            groups,
        )
    }

    @Test
    fun `a groups file that cannot be had or read is one problem line`() {
        val (none, unavailable) = SchaleDbStageDetails.groups(OptionalFile.Unavailable("GET failed"), setOf(900))
        assertNull(none)
        assertEquals(ScheduleProblem(SchaleDbStageDetails.GROUPS, "GET failed"), unavailable)
        assertEquals(
            "groups: the top level is not a JSON object",
            SchaleDbStageDetails.groups(SchaleDbFixtures.text("[]"), setOf(900)).second!!.message,
        )
        assertEquals(
            "groups: no group of any event stage could be read",
            SchaleDbStageDetails.groups(SchaleDbFixtures.text("{}"), setOf(900)).second!!.message,
        )
    }
}
