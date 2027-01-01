package mollu.archive.basedata.schaledb

import mollu.archive.basedata.ArmorType
import mollu.archive.basedata.BossAttackType
import mollu.archive.basedata.Terrain
import org.junit.jupiter.api.Test
import kotlin.test.assertEquals

/** The 구간 and 단계 of made-up raids and drills (plan 2026-12-28-boss-pages-floor-drill, section 3). */
class SchaleDbFloorDrillParserTest {
    private fun raids(json: String) = SchaleDbParser.mapper.readTree(json)

    private val skills = mapOf("A" to BossSkillText("가짜 스킬", "<b>가짜</b> 설명"))

    @Test
    fun `a start past the last floor is skipped, the top 구간 ends at the last floor, an unread raid is kept`() {
        val problems = mutableListOf<ScheduleProblem>()
        val floors = (1..7).joinToString(",") { """{"Level":${it * 10}}""" }
        val read =
            SchaleDbFloorDrillParser.multiFloorRaids(
                raids(
                    """{"MultiFloorRaid":[
                      {"Id":7,"IsReleased":[true,true,false],"PathName":"fake_heavyarmor","Name":"가짜 층 보스","ArmorType":"HeavyArmor",
                       "Terrain":["Indoor"],"DifficultyStartFloor":[1,4,6,8],"BulletType":["Normal","Normal","Pierce"],
                       "RaidFloors":[$floors],"RaidSkillList":[["A"],["A","B"],[]]},
                      {"Id":8,"IsReleased":[true,false,false],"PathName":"fake_lightarmor","Name":"가짜","ArmorType":"LightArmor","Terrain":["Indoor"],
                       "DifficultyStartFloor":[1],"BulletType":[],"RaidFloors":[{"Level":1}],"RaidSkillList":[[]]},
                      {"Id":9,"IsReleased":[true,true,true],"PathName":"fake_x","Terrain":["Indoor"]},
                      {"Id":10,"IsReleased":[false,false,true],"PathName":"fake_cn","Name":"가짜","ArmorType":"LightArmor",
                       "Terrain":["Indoor"],"DifficultyStartFloor":[1],"BulletType":["Normal"],"RaidFloors":[{"Level":1}],
                       "RaidSkillList":[[]]}
                    ]}""",
                ),
                skills,
                { it.replace("<b>", "").replace("</b>", "") },
                problems,
            )!!

        val skill = BossSkillText("가짜 스킬", "가짜 설명")
        assertEquals(
            mapOf(
                7 to
                    SchaleDbMultiFloorRaid(
                        7,
                        "fake",
                        "가짜 층 보스",
                        ArmorType.HEAVY,
                        Terrain.INDOOR,
                        listOf(
                            SchaleDbFloorSection(1, 3, 10, 30, BossAttackType.NORMAL, listOf(skill)),
                            SchaleDbFloorSection(4, 5, 40, 50, BossAttackType.NORMAL, listOf(skill)),
                            SchaleDbFloorSection(6, 7, 60, 70, BossAttackType.PIERCE, emptyList()),
                        ),
                    ),
            ),
            read.items,
        )
        // 9 has no floors: not read, so its stored rows stay. 10 is out on neither server: left out.
        assertEquals(setOf(8, 9), read.unread)
        assertEquals(
            listOf(
                "raids: 7: skill B is left out: unknown",
                "raids: 8: BulletType[0] is not an attack type",
                "raids: 9: DifficultyStartFloor is not a list",
            ),
            problems.map { it.message },
        )
    }

    @Test
    fun `each 단계 has its level, time and rules, without the terrain and armor rules`() {
        val problems = mutableListOf<ScheduleProblem>()
        val read =
            SchaleDbFloorDrillParser.drillSteps(
                raids(
                    """{"TimeAttackRules":[
                      {"Id":3000000000,"Icon":"timeattackgeas_icon_terrain_indoor","Name":"지형","Desc":"지형 설명"},
                      {"Id":2,"Icon":"timeattackgeas_icon_armortype_heavyarmor","Name":"방어","Desc":"방어 설명"},
                      {"Id":5,"Icon":"timeattackgeas_icon_fake","Name":"가짜 규칙","Desc":"<b>가짜</b> 규칙 설명"}],
                     "TimeAttack":[
                      {"Id":1,"IsReleased":[true,true,true],"Level":[25,78],"BattleDuration":[180,300],
                       "Rules":[[{"Id":3000000000},{"Id":2}],[{"Id":3000000000},{"Id":5}]]},
                      {"Id":2,"IsReleased":[true,true,true],"Level":[25],"BattleDuration":[180,240],"Rules":[[]]},
                      {"Id":3,"IsReleased":[true,true,true]},
                      {"Id":4,"IsReleased":[true,true,true],"Level":[40000],"BattleDuration":[180],"Rules":[[]]}
                    ]}""",
                ),
                { it.replace("<b>", "").replace("</b>", "") },
                problems,
            )!!

        assertEquals(
            mapOf(
                1 to
                    listOf(
                        SchaleDbDrillStep(1, 25, 180, emptyList()),
                        SchaleDbDrillStep(
                            2,
                            78,
                            300,
                            listOf(SchaleDbDrillRule("가짜 규칙", "timeattackgeas_icon_fake", "가짜 규칙 설명")),
                        ),
                    ),
            ),
            read.items,
        )
        // 3 has no 단계 and 4 a level past the column's range: not read, a problem each.
        assertEquals(setOf(2, 3, 4), read.unread)
        assertEquals(3, problems.size)
    }

    private fun floorRaid(
        id: String,
        level: Int = 10,
        start: Int = 1,
        skillList: String = "[[]]",
    ) = """{"Id":$id,"IsReleased":[true,true,true],"PathName":"fake_a","Name":"가짜","ArmorType":"LightArmor",
        "Terrain":["Indoor"],"DifficultyStartFloor":[$start],"BulletType":["Normal"],"RaidFloors":[{"Level":$level}],
        "RaidSkillList":$skillList}"""

    /** What [SchaleDbFloorDrillParser.multiFloorRaids] reads from [entries], and its problem lines. */
    private fun floorList(vararg entries: String): Pair<FloorDrillList<SchaleDbMultiFloorRaid>?, List<String>> {
        val problems = mutableListOf<ScheduleProblem>()
        val read =
            SchaleDbFloorDrillParser.multiFloorRaids(
                raids("""{"MultiFloorRaid":[${entries.joinToString(",")}]}"""),
                skills,
                { it },
                problems,
            )
        return read to problems.map { it.message }
    }

    @Test
    fun `a repeated Id is not read, and a level past the column's range fails its raid only`() {
        val (read, problems) =
            floorList(floorRaid("7"), floorRaid("7", level = 0), floorRaid("8", level = 40000), floorRaid("9"))

        assertEquals(setOf(9), read!!.items.keys)
        assertEquals(setOf(7, 8), read.unread)
        assertEquals(listOf("raids: 7: Id repeats", "raids: 8: a floor has no usable Level"), problems)
    }

    @Test
    fun `a list with an entry without a usable Id, or with no entry read, is not read at all`() {
        val (badId, badIdProblems) = floorList(floorRaid("7"), floorRaid("\"x\""))
        val (none, noneProblems) = floorList(floorRaid("8", level = 0))
        val (empty, emptyProblems) = floorList()

        assertEquals(null, badId)
        assertEquals(listOf("raids: an entry has no usable Id"), badIdProblems)
        assertEquals(null, none)
        assertEquals(listOf("raids: 8: a floor has no usable Level", "raids: no entry reads"), noneProblems)
        assertEquals(null, empty)
        assertEquals(listOf("raids: no entry reads"), emptyProblems)
    }

    @Test
    fun `a 구간 without its skill list, or a start below 1, fails its raid, and a skill left out is a problem line`() {
        val long = mapOf("L" to BossSkillText("긴 스킬", "가".repeat(2001)))
        val entries =
            listOf(
                floorRaid("1", skillList = "[]"),
                floorRaid("2", skillList = "[7]"),
                floorRaid("3", start = 0),
                floorRaid("4", skillList = """[["L","A"]]"""),
            )
        val problems = mutableListOf<ScheduleProblem>()
        val read =
            SchaleDbFloorDrillParser.multiFloorRaids(
                raids("""{"MultiFloorRaid":[${entries.joinToString(",")}]}"""),
                skills + long,
                { it },
                problems,
            )!!

        assertEquals(setOf(4), read.items.keys)
        assertEquals(
            listOf("가짜 스킬"),
            read.items[4]!!
                .sections
                .single()
                .skills
                .map { it.name },
        )
        assertEquals(setOf(1, 2, 3), read.unread)
        assertEquals(
            listOf(
                "raids: 1: RaidSkillList[0] is no list",
                "raids: 2: RaidSkillList[0] is no list",
                "raids: 3: DifficultyStartFloor[0] is below 1",
                "raids: 4: skill L is left out: over 2000 characters",
            ),
            problems.map { it.message },
        )
    }

    @Test
    fun `a missing raid list is a problem line`() {
        val problems = mutableListOf<ScheduleProblem>()

        assertEquals(null, SchaleDbFloorDrillParser.multiFloorRaids(raids("{}"), skills, { it }, problems))
        assertEquals(listOf("raids: MultiFloorRaid is missing"), problems.map { it.message })
    }

    @Test
    fun `a drill with no 단계, or a rule Id past the Long range, fails that drill only`() {
        val problems = mutableListOf<ScheduleProblem>()
        val read =
            SchaleDbFloorDrillParser.drillSteps(
                raids(
                    """{"TimeAttackRules":[{"Id":5,"Icon":"timeattackgeas_icon_fake","Name":"가짜 규칙","Desc":"설명"}],
                     "TimeAttack":[
                      {"Id":1,"IsReleased":[true,true,true],"Level":[25],"BattleDuration":[180],"Rules":[[{"Id":5}]]},
                      {"Id":2,"IsReleased":[true,true,true],"Level":[],"BattleDuration":[],"Rules":[]},
                      {"Id":3,"IsReleased":[true,true,true],"Level":[25],"BattleDuration":[180],
                       "Rules":[[{"Id":99999999999999999999}]]}
                    ]}""",
                ),
                { it },
                problems,
            )!!

        assertEquals(setOf(1), read.items.keys)
        assertEquals(setOf(2, 3), read.unread)
        assertEquals(listOf("raids: 2: there is no 단계", "raids: 3: a rule is not listed"), problems.map { it.message })
    }
}
