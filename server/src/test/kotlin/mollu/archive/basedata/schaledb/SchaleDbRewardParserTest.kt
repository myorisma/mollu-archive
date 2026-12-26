package mollu.archive.basedata.schaledb

import mollu.archive.basedata.Content
import mollu.archive.basedata.RaidGrade
import mollu.archive.basedata.Region
import mollu.archive.basedata.RewardKind
import mollu.archive.basedata.Terrain
import org.junit.jupiter.api.Test
import tools.jackson.databind.node.ObjectNode
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** Score tiers, reward item names and trophies (spec 4.1 "점수 보상", 11.2); made-up data. */
class SchaleDbRewardParserTest {
    private val parser = SchaleDbParser("https://schaledb.example")

    private fun parse(files: SchaleDbFiles = SchaleDbFixtures.files()) = parser.parse(files)

    private fun SchaleDbData.rewardProblems() = schedule.problems.filter { it.source == SchaleDbRewardParser.REWARDS }

    @Test
    fun `each season gets its set's tiers, cut to RewardSetMax, with bad tiers and kinds left out`() {
        val data = parse()
        val tiers = assertNotNull(data.rewards.scoreTiers)

        assertEquals(
            listOf(
                SchaleDbScoreTier(250_000, listOf(SchaleDbReward(RewardKind.EQUIPMENT, 1, 12))),
                SchaleDbScoreTier(
                    500_000,
                    listOf(SchaleDbReward(RewardKind.ITEM, 80003, 5), SchaleDbReward(RewardKind.CURRENCY, 3, 100)),
                ),
            ),
            tiers[SeasonKey(Region.JP, Content.TOTAL_ASSAULT, 1)],
            "RewardSetMax 2 cuts set 1's three tiers",
        )
        assertEquals(3, tiers[SeasonKey(Region.JP, Content.TOTAL_ASSAULT, 2)]?.size, "no RewardSetMax: every tier")
        assertEquals(
            listOf(SchaleDbScoreTier(1_000_000, listOf(SchaleDbReward(RewardKind.CURRENCY, 1, 200_000)))),
            tiers[SeasonKey(Region.JP, Content.TOTAL_ASSAULT, 3)],
            "a tier of another shape is left out",
        )
        assertEquals(
            listOf(SchaleDbScoreTier(500_000, listOf(SchaleDbReward(RewardKind.FURNITURE, 500, 1)))),
            tiers[SeasonKey(Region.GLOBAL, Content.GRAND_ASSAULT, 1)],
            "대결전 from EliminateRewardSets",
        )
        assertEquals(emptyList(), data.rewardProblems())
    }

    @Test
    fun `a reward of an unknown kind is left out with one problem line counting each season's`() {
        val raids =
            String(SchaleDbFixtures.read("raids.min.json"))
                .replace("""["Currency", 1, 200000]""", """["Currency", 1, 200000], ["Bogus", 1, 1], ["Bogus", 2, 1]""")
                .toByteArray()
        val data = parse(SchaleDbFixtures.files().copy(raids = raids))

        assertEquals(
            listOf(SchaleDbScoreTier(1_000_000, listOf(SchaleDbReward(RewardKind.CURRENCY, 1, 200_000)))),
            data.rewards.scoreTiers?.get(SeasonKey(Region.JP, Content.TOTAL_ASSAULT, 3)),
        )
        assertEquals(
            listOf("raids: 6 score rewards of an unknown kind left out (Bogus)"),
            data.rewardProblems().map { it.message },
        )
    }

    @Test
    fun `the names of items, equipment and currencies are read, and only the trophies' ids from the furniture`() {
        val rewards = parse().rewards

        assertEquals(mapOf(1 to "가짜 크레딧", 3 to "가짜 보석"), rewards.names[RewardKind.CURRENCY], "a blank name is none")
        assertEquals("가짜 재료", rewards.names[RewardKind.ITEM]?.get(80003))
        assertEquals("가짜 신발 T1", rewards.names[RewardKind.EQUIPMENT]?.get(1))
        assertNull(rewards.names[RewardKind.FURNITURE], "furniture names are not kept")
        assertEquals(
            listOf(
                SchaleDbTrophy(801, Terrain.STREET, RaidGrade.PLATINUM, 520),
                SchaleDbTrophy(801, Terrain.OUTDOOR, RaidGrade.PLATINUM, 500),
                SchaleDbTrophy(801, Terrain.OUTDOOR, RaidGrade.GOLD, 501),
            ),
            rewards.trophies,
            "a name given twice matches neither",
        )
    }

    @Test
    fun `a file that cannot be used leaves its part out with a problem line`() {
        val data =
            parse(
                SchaleDbFixtures.files().copy(
                    currency = OptionalFile.Unavailable("refused"),
                    furniture = SchaleDbFixtures.text("1"),
                    raids =
                        String(SchaleDbFixtures.read("raids.min.json"))
                            .replace("\"EliminateRewardSets\"", "\"Renamed\"")
                            .toByteArray(),
                ),
            )

        assertNull(data.rewards.names[RewardKind.CURRENCY])
        assertNotNull(data.rewards.names[RewardKind.ITEM])
        assertNull(data.rewards.trophies)
        assertNull(data.rewards.scoreTiers, "one missing set list: none, so the stored tiers stay")
        val problems = data.rewardProblems().map { it.message }
        assertEquals(3, problems.size, problems.toString())
        assertTrue(problems.any { "currency" in it && "refused" in it })
        assertTrue(problems.any { "furniture" in it })
        assertTrue(problems.any { "EliminateRewardSets" in it })
    }

    @Test
    fun `a currency file with no usable name keeps the stored names`() {
        for (json in listOf("[]", """[{"Id": 1, "Title": "가짜 크레딧"}]""")) {
            val data = parse(SchaleDbFixtures.files().copy(currency = SchaleDbFixtures.text(json)))

            assertNull(data.rewards.names[RewardKind.CURRENCY], json)
            assertNotNull(data.rewards.names[RewardKind.ITEM], json)
            assertTrue(data.rewardProblems().any { "currency: no entry" in it.message }, json)
        }
    }

    @Test
    fun `a furniture file whose trophy names all changed keeps the stored trophies`() {
        val furniture = String(SchaleDbFixtures.read("furniture.min.json")).replace(") ", ")  ")
        val data = parse(SchaleDbFixtures.files().copy(furniture = SchaleDbFixtures.text(furniture)))

        assertNull(data.rewards.trophies)
        assertTrue(data.rewardProblems().any { "no boss trophy name matched" in it.message })
    }

    @Test
    fun `set lists with no tier keep the stored tiers`() {
        val root = SchaleDbParser.mapper.readTree(SchaleDbFixtures.read("raids.min.json"))
        for (slot in root.get("RaidSeasons").values()) {
            if (!slot.has("RewardSets")) continue
            (slot as ObjectNode).putObject("RewardSets")
            slot.putObject("EliminateRewardSets")
        }
        val empty = SchaleDbParser.mapper.writeValueAsBytes(root)
        val data = parse(SchaleDbFixtures.files().copy(raids = empty))

        assertNull(data.rewards.scoreTiers)
        assertTrue(data.rewardProblems().any { "no score tier in any season" in it.message })
    }
}
