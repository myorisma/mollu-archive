package mollu.archive.basedata.schaledb

import mollu.archive.basedata.Terrain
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
    fun `every enemy is read with its stats, names, icons and grade rises`() {
        val stats = assertNotNull(parse().enemyStats)

        assertEquals(
            listOf(
                // The icon in lower case; 4's cannot be a picture code, so it has none.
                SchaleDbEnemy(1, "Boss", null, 1000, 1000, 10, 10, 20, 20, DEFAULTS, "가짜 적 하나", icon = "fake_icon-1"),
                SchaleDbEnemy(2, "Boss", "TimeAttack", 2000, 101000, 15, 114, 25, 124, DEFAULTS, "가짜 적 둘"),
                SchaleDbEnemy(4, "Summoned", null, 4_000_000_000, 4_000_000_000, 40, 40, 0, 0, DEFAULTS, "가짜 적 넷"),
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
                    DEFAULTS,
                    "가짜 적 아홉",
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
                // Readable, but no raid lists it: a changed raids format, and the stored links stay.
                SchaleDbFixtures.text(
                    """{"Enemies": {"9": {"Id": 9, "MaxHP1": 9, "MaxHP100": 9, "AttackPower1": 9, """ +
                        """"AttackPower100": 9, "DefensePower1": 9, "DefensePower100": 9}}}""",
                ),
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
                """"AttackPower1": 5, "AttackPower100": 5, "DefensePower1": 5, "DefensePower100": 5}, """ +
                """"1": {"Id": 1, "Rank": "Boss", "MaxHP1": 1, "MaxHP100": 1, "AttackPower1": 1, """ +
                """"AttackPower100": 1, "DefensePower1": 1, "DefensePower100": 1}}}"""
        val stats = assertNotNull(parse(SchaleDbFixtures.files(enemies = SchaleDbFixtures.text(enemies))).enemyStats)

        assertEquals(listOf("Boss", "DestructibleProjectile"), stats.enemies.map { it.rank })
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

    @Test
    fun `the other stats and 그로기 are read with the Global override, a missing key takes its default`() {
        val all =
            """"HealPower1": 1, "HealPower100": 2, "DefensePenetration1": 3, "DefensePenetration100": 4, """ +
                """"AccuracyPoint": 5, "DodgePoint": 6, "CriticalPoint": 7, "CriticalResistPoint": 8, """ +
                """"CriticalDamageRate": 9, "CriticalDamageResistRate": 10, "StabilityPoint": 11, "Range": 12, """ +
                """"DamagedRatio": 13, "OppressionPower": 14, "OppressionResist": 15, "GroggyGauge": 16, """ +
                """"GroggyTime": 17"""
        val base =
            """"MaxHP1": 1000, "MaxHP100": 1000, "AttackPower1": 10, "AttackPower100": 10, """ +
                """"DefensePower1": 20, "DefensePower100": 20"""
        val file =
            SchaleDbFixtures.text(
                """{"Enemies": {
                  "1": {"Rank": "Boss", $base, $all, "ServerData": {
                    "Global": {"MaxHP1": 1100, "MaxHP100": 1100, "DodgePoint": 60},
                    "Cn": {"AttackPower1": 99, "AttackPower100": 99, "CriticalPoint": 99}}},
                  "2": {"Rank": "Boss", $base, "GroggyGauge": 5},
                  "4": {"Rank": "Summoned", $base, "GroggyGauge": "많음"}}}""",
            )
        val stats = assertNotNull(parse(SchaleDbFixtures.files(enemies = file)).enemyStats)
        val enemies = stats.enemies.associateBy { it.id }

        assertEquals(
            SchaleDbEnemy(
                1,
                "Boss",
                null,
                1100,
                1100,
                10,
                10,
                20,
                20,
                SchaleDbEnemyDetails(1, 2, 3, 4, 5, 60, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17),
            ),
            enemies[1],
            "the Global values win, the Cn ones do not count",
        )
        assertEquals(DEFAULTS.copy(groggyGauge = 5), enemies[2]?.details)
        assertEquals(1000L, enemies.getValue(4).hpLv1, "an other stat of another shape keeps the enemy")
        assertNull(enemies.getValue(4).details, "but gives it no details")
    }

    @Test
    fun `Boss enemies get the raid's terrains only where one difficulty lists one per terrain`() {
        // alpha's terrains are Outdoor then Street; 1 and 2 are bosses, 4 a summon.
        fun links(lists: String): List<SchaleDbRaidEnemy> {
            val raids = String(SchaleDbFixtures.read("raids.min.json")).replace(""""EnemyList": [[1], [2]]""", lists)
            val stats = assertNotNull(parse(SchaleDbFixtures.files().copy(raids = raids.toByteArray())).enemyStats)
            return stats.raidEnemies.filter { it.raidId == 801 }
        }

        assertEquals(
            listOf(
                SchaleDbRaidEnemy(801, 0, 0, 1),
                SchaleDbRaidEnemy(801, 1, 0, 1, Terrain.OUTDOOR),
                SchaleDbRaidEnemy(801, 1, 1, 2, Terrain.STREET),
                SchaleDbRaidEnemy(801, 2, 0, 4),
                SchaleDbRaidEnemy(801, 2, 1, 2, Terrain.OUTDOOR),
                SchaleDbRaidEnemy(801, 2, 2, 1, Terrain.STREET),
            ),
            links(""""EnemyList": [[1], [1, 2], [4, 2, 1]]"""),
        )
        assertTrue(
            links(""""EnemyList": [[1, 2], [2, 1]]""").all { it.terrain == null },
            "bosses on every difficulty fight together",
        )
        assertTrue(
            links(""""EnemyList": [[1], [1, 2, 3]]""").all { it.terrain == null },
            "enemy 3 cannot be read and may be a boss: no alternatives are guessed",
        )
    }

    private companion object {
        /** An enemy file without any other stat: the defaults. */
        val DEFAULTS = SchaleDbEnemyDetails(0, 0, 0, 0, 0, 0, 0, 100, 20000, 5000, 0, 0, 10000, 100, 100, 0, 0)
    }
}
