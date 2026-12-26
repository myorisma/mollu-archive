package mollu.archive.basedata.schaledb

import org.junit.jupiter.api.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** `enemies.min.json` and the raid links (spec 11.2 "Enemy stats from SchaleDB"); made-up data. */
class SchaleDbEnemyParserTest {
    private val parser = SchaleDbParser("https://schaledb.example")

    private fun parse(files: SchaleDbFiles = SchaleDbFixtures.files()) = parser.parse(files)

    @Test
    fun `every enemy is read with its stats and grade rises, without names or icons`() {
        val stats = assertNotNull(parse().enemyStats)

        assertEquals(
            listOf(
                SchaleDbEnemy(1, "Boss", null, 1000, 1000, 10, 10, 20, 20),
                SchaleDbEnemy(2, "Boss", "TimeAttack", 2000, 101000, 15, 114, 25, 124),
                SchaleDbEnemy(4, "Summoned", null, 4_000_000_000, 4_000_000_000, 40, 40, 0, 0),
                // In no raid, but an event stage may list it.
                SchaleDbEnemy(
                    9,
                    "Minion",
                    null,
                    9,
                    9,
                    9,
                    9,
                    9,
                    9,
                    attackGradeBp = listOf(0, 3000, 0, 0, 0),
                    hpGradeBp = listOf(0, 40000, 0, 0, 0),
                ),
            ),
            stats.enemies,
            "3 has an unreadable stat",
        )
        assertEquals(
            listOf(
                SchaleDbRaidEnemy(801, 0, 0, 1),
                SchaleDbRaidEnemy(801, 1, 0, 2),
                SchaleDbRaidEnemy(802, 0, 0, 3),
                SchaleDbRaidEnemy(803, 0, 0, 4),
            ),
            stats.raidEnemies,
        )
        assertEquals(
            listOf(
                SchaleDbEnemyExtraStat(803, 4, 0, "MaxHP_Base", 1000, 1, 2, null),
                SchaleDbEnemyExtraStat(803, 4, 1, "MaxHP_Coefficient", 20000, null, null, 3),
            ),
            stats.extraStats,
            "an entry without an amount is left out",
        )
        assertTrue(parse().schedule.problems.none { it.source == SchaleDbEnemyParser.ENEMIES })
    }

    @Test
    fun `an enemies file that cannot be had or read gives no stats and one problem`() {
        val cases =
            listOf(
                OptionalFile.Unavailable("refused"),
                SchaleDbFixtures.text("<html>"),
                SchaleDbFixtures.text("""{"Skills": {}}"""),
                // Readable, but no enemy: a changed format, not an empty game.
                SchaleDbFixtures.text("""{"Enemies": {"9": {"Id": 9, "MaxHP1": 1}}}"""),
            )
        for (file in cases) {
            val data = parse(SchaleDbFixtures.files(enemies = file))

            assertNull(data.enemyStats)
            assertEquals(1, data.schedule.problems.count { it.source == SchaleDbEnemyParser.ENEMIES })
            assertEquals(3, data.bosses.items.size, "the rest is read")
        }
    }

    @Test
    fun `a raid without an enemy list has no links, and a bad list item is left out`() {
        val raids =
            String(SchaleDbFixtures.read("raids.min.json"))
                .replace(""""EnemyList": [[1], [2]]""", """"EnemyList": [[1, "x"], 2]""")
                .replace(""""EnemyList": [[3]], """, "")
        val stats = assertNotNull(parse(SchaleDbFixtures.files().copy(raids = raids.toByteArray())).enemyStats)

        assertEquals(listOf(SchaleDbRaidEnemy(801, 0, 0, 1), SchaleDbRaidEnemy(803, 0, 0, 4)), stats.raidEnemies)
    }

    @Test
    fun `an extra stats key that is not the plain enemy number, or a value past a small number, is left out`() {
        val extra =
            """"EnemyExtraStats": {"4": [{"Stat": "MaxHP_Base", "Amount": 1, "Difficulty": [1, 40000]}, """ +
                """{"Stat": "MaxHP_Base", "Amount": 2, "LabelStacks": 40000}, """ +
                """{"Stat": "MaxHP_Base", "Amount": 3}], """ +
                """"04": [{"Stat": "MaxHP_Base", "Amount": 4}], "+4": [{"Stat": "MaxHP_Base", "Amount": 5}]}"""
        val raids =
            String(
                SchaleDbFixtures.read("raids.min.json"),
            ).replace(Regex(""""EnemyExtraStats": \{.*?]}, "RaidSkillList""""), "$extra, \"RaidSkillList\"")
        val stats = assertNotNull(parse(SchaleDbFixtures.files().copy(raids = raids.toByteArray())).enemyStats)

        assertEquals(listOf(SchaleDbEnemyExtraStat(803, 4, 2, "MaxHP_Base", 3, null, null, null)), stats.extraStats)
    }

    @Test
    fun `a long rank such as DestructibleProjectile is kept`() {
        val enemies =
            """{"Enemies": {"5": {"Id": 5, "Rank": "DestructibleProjectile", "MaxHP1": 5, "MaxHP100": 5, """ +
                """"AttackPower1": 5, "AttackPower100": 5, "DefensePower1": 5, "DefensePower100": 5}}}"""
        val stats = assertNotNull(parse(SchaleDbFixtures.files(enemies = SchaleDbFixtures.text(enemies))).enemyStats)

        assertEquals(listOf("DestructibleProjectile"), stats.enemies.map { it.rank })
    }

    @Test
    fun `a listed enemy whose stats cannot be read is counted`() {
        assertEquals(1, assertNotNull(parse().enemyStats).droppedEnemies, "fixture enemy 3")
    }

    @Test
    fun `a raid Id listed twice gives no links or extra stats, as its bosses fail`() {
        val raids =
            String(SchaleDbFixtures.read("raids.min.json")).replace(""""Id": 802,""", """"Id": 803,""")
        val stats = assertNotNull(parse(SchaleDbFixtures.files().copy(raids = raids.toByteArray())).enemyStats)

        assertEquals(listOf(SchaleDbRaidEnemy(801, 0, 0, 1), SchaleDbRaidEnemy(801, 1, 0, 2)), stats.raidEnemies)
        assertEquals(emptyList(), stats.extraStats)
    }
}
