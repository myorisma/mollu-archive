package mollu.archive.basedata

import mollu.archive.basedata.schaledb.OptionalFile
import mollu.archive.basedata.schaledb.SchaleDbEnemy
import mollu.archive.basedata.schaledb.SchaleDbEnemyStats
import mollu.archive.basedata.schaledb.SchaleDbFixtures
import mollu.archive.basedata.schaledb.SchaleDbSource
import mollu.archive.basedata.schaledb.copy
import mollu.archive.jooq.tables.references.BOSS_HP_BARS
import mollu.archive.jooq.tables.references.ENEMY_STATS
import mollu.archive.jooq.tables.references.RAID_ENEMIES
import mollu.archive.jooq.tables.references.RAID_ENEMY_EXTRA_STATS
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.extension.ExtendWith
import org.springframework.boot.test.system.CapturedOutput
import org.springframework.boot.test.system.OutputCaptureExtension
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/** `enemy_stats`, `raid_enemies` and `raid_enemy_extra_stats` (spec 11.2 "Enemy stats from SchaleDB"). */
@ExtendWith(OutputCaptureExtension::class)
class EnemyStatsImportTest : BaseDataDbTest() {
    private fun enemies(file: OptionalFile) = SchaleDbSource { SchaleDbFixtures.files().copy(enemies = file) }

    private fun run(source: SchaleDbSource? = null) = importerWith().run(ImportTrigger.COMMAND, source)

    private fun stored() =
        Triple(
            dsl.selectFrom(ENEMY_STATS).orderBy(ENEMY_STATS.ENEMY_ID).fetch().map {
                "${it.enemyId} ${it.rank} ${it.statLevelUpType} ${it.hpLv1}/${it.hpLv100} " +
                    "${it.attackLv1}/${it.attackLv100} ${it.defenseLv1}/${it.defenseLv100}"
            },
            dsl
                .selectFrom(RAID_ENEMIES)
                .orderBy(RAID_ENEMIES.RAID_ID, RAID_ENEMIES.DIFFICULTY, RAID_ENEMIES.POSITION)
                .fetch()
                .map { "${it.raidId} ${it.difficulty} ${it.position} ${it.enemyId}" },
            dsl
                .selectFrom(RAID_ENEMY_EXTRA_STATS)
                .orderBy(
                    RAID_ENEMY_EXTRA_STATS.RAID_ID,
                    RAID_ENEMY_EXTRA_STATS.ENEMY_ID,
                    RAID_ENEMY_EXTRA_STATS.POSITION,
                ).fetch()
                .map {
                    "${it.raidId} ${it.enemyId} ${it.position} ${it.stat} ${it.amount} " +
                        "${it.difficultyFrom}-${it.difficultyTo} ${it.labelStacks}"
                },
        )

    @Test
    fun `more enemies than one insert of 1,000 rows can bind are all stored`() {
        // The real file holds well over 1,000 enemies; each row binds every enemy_stats column.
        val many =
            (1..1_500).map { id ->
                SchaleDbEnemy(id, "Minion", null, 1, 2, 3, 4, 5, 6, name = "가짜 적 $id", icon = "fake_icon_$id")
            }
        BaseDataTables(dsl).replaceEnemyStats(SchaleDbEnemyStats(many, emptyList(), emptyList()), withNames = true)
        assertEquals(1_500, dsl.fetchCount(ENEMY_STATS, ENEMY_STATS.ICON.isNotNull))
    }

    @Test
    fun `the import stores the raid enemies' stats and links, and a second run changes nothing`() {
        val result = run()

        assertEquals(ImportResult.EXIT_OK, result.exitCode)
        val expected =
            Triple(
                listOf(
                    "1 Boss null 1000/1000 10/10 20/20",
                    "2 Boss TimeAttack 2000/101000 15/114 25/124",
                    "4 Summoned null 4000000000/4000000000 40/40 0/0",
                    // In no raid: every enemy of the file is stored, for the event stages.
                    "9 Minion null 9/9 9/9 9/9",
                ),
                listOf("801 0 0 1", "801 1 0 2", "802 0 0 3", "803 0 0 4"),
                listOf("803 4 0 MaxHP_Base 1000 1-2 null", "803 4 1 MaxHP_Coefficient 20000 null-null 3"),
            )
        assertEquals(expected, stored())

        run()
        assertEquals(expected, stored())
    }

    @Test
    fun `a run follows the source, and a run without a usable file keeps the rows and leaves an ERROR line`(
        output: CapturedOutput,
    ) {
        run()
        run(
            enemies(
                SchaleDbFixtures.text(
                    """{"Enemies": {"1": {"Id": 1, "Rank": "Boss", "MaxHP1": 5, "MaxHP100": 6, "AttackPower1": 7, """ +
                        """"AttackPower100": 8, "DefensePower1": 9, "DefensePower100": 10}}}""",
                ),
            ),
        )
        val after = stored()
        assertEquals(listOf("1 Boss null 5/6 7/8 9/10"), after.first, "enemies gone from the source are removed")

        val unavailable = run(enemies(OptionalFile.Unavailable("refused")))

        assertEquals(ImportResult.EXIT_ATTENTION, unavailable.exitCode)
        assertEquals(after, stored(), "the stored rows are kept")
        assertTrue(output.all.lines().any { " ERROR " in it && "enemies" in it && "refused" in it })
    }

    @Test
    fun `the import stores the other stats, the names and the terrain, and no name while they are taken down`() {
        run()

        val e = ENEMY_STATS
        val row = dsl.selectFrom(e).where(e.ENEMY_ID.eq(1)).fetchSingle()
        assertEquals(
            listOf<Long?>(100, 5000, 10000, 0),
            listOf(row.criticalResist, row.criticalDamageResistRate, row.damagedRatio, row.groggyTime),
            "the fixture has no other stat: the defaults",
        )
        assertEquals("가짜 적 하나", row.name)
        assertEquals("fake_icon-1", row.icon, "the picture code, in lower case (V85)")
        assertEquals(0, dsl.fetchCount(RAID_ENEMIES, RAID_ENEMIES.TERRAIN.isNotNull), "no difficulty of alternatives")

        dsl.execute(
            "insert into operation_flags (flag, scope, note, set_at) " +
                "values ('game_text_hidden', 'enemy_names', 'test', now())",
        )
        run()
        assertEquals(0, dsl.fetchCount(e, e.NAME.isNotNull), "cleared, and none written")
        // The picture code is not game text: the name takedown keeps it (pictures go by their prefix).
        assertEquals(1, dsl.fetchCount(e, e.ICON.isNotNull))
    }

    @Test
    fun `the import stores a terrain and an other stat, and keeps the typed HP bars over runs`() {
        // alpha (801) lists its two made-up bosses together on Hard: one per terrain.
        val raids =
            String(SchaleDbFixtures.read("raids.min.json"))
                .replace(""""EnemyList": [[1], [2]]""", """"EnemyList": [[1], [1, 2]]""")
        val enemies =
            String(SchaleDbFixtures.read("enemies.min.json"))
                .replace(""""MaxHP1": 1000,""", """"GroggyGauge": 1234, "MaxHP1": 1000,""")
        val source =
            SchaleDbSource {
                SchaleDbFixtures.files().copy(raids = raids.toByteArray(), enemies = SchaleDbFixtures.text(enemies))
            }
        run(source)
        dsl.execute("insert into boss_hp_bars values ('alpha', 7, 0, 3, 'a made-up video')")
        run(source)

        val one = dsl.fetchSingle(ENEMY_STATS, ENEMY_STATS.ENEMY_ID.eq(1))
        assertEquals(1234L, one.groggyGauge)
        assertEquals(
            listOf("801 1 0 outdoor", "801 1 1 street"),
            dsl
                .selectFrom(RAID_ENEMIES)
                .where(RAID_ENEMIES.TERRAIN.isNotNull)
                .orderBy(RAID_ENEMIES.DIFFICULTY, RAID_ENEMIES.POSITION)
                .fetch()
                .map { "${it.raidId} ${it.difficulty} ${it.position} ${it.terrain}" },
        )
        assertEquals(1, dsl.fetchCount(BOSS_HP_BARS), "the import never touches the typed counts")
    }

    @Test
    fun `taking the names down clears them even when the enemies file cannot be used`() {
        run()
        dsl.execute(
            "insert into operation_flags (flag, scope, note, set_at) " +
                "values ('game_text_hidden', 'enemy_names', 'test', now())",
        )

        run(enemies(OptionalFile.Unavailable("refused")))

        assertEquals(0, dsl.fetchCount(ENEMY_STATS, ENEMY_STATS.NAME.isNotNull))
        assertTrue(dsl.fetchCount(ENEMY_STATS) > 0, "the stats stay")
    }
}
