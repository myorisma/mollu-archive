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
                      {"Id":7,"PathName":"fake_heavyarmor","Name":"가짜 층 보스","ArmorType":"HeavyArmor",
                       "Terrain":["Indoor"],"DifficultyStartFloor":[1,4,6,8],"BulletType":["Normal","Normal","Pierce"],
                       "RaidFloors":[$floors],"RaidSkillList":[["A"],["A","B"],[]]},
                      {"Id":8,"PathName":"fake_lightarmor","Name":"가짜","ArmorType":"LightArmor","Terrain":["Indoor"],
                       "DifficultyStartFloor":[1],"BulletType":[],"RaidFloors":[{"Level":1}],"RaidSkillList":[]},
                      {"Id":9,"PathName":"fake_x"}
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
        // 9 has no floors at all: left out, not a problem.
        assertEquals(setOf(8), read.unread)
        assertEquals(listOf("raids: 8: BulletType[0] is not an attack type"), problems.map { it.message })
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
                      {"Id":1,"Level":[25,78],"BattleDuration":[180,300],
                       "Rules":[[{"Id":3000000000},{"Id":2}],[{"Id":3000000000},{"Id":5}]]},
                      {"Id":2,"Level":[25],"BattleDuration":[180,240],"Rules":[[]]},
                      {"Id":3}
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
        assertEquals(setOf(2), read.unread)
        assertEquals(1, problems.size)
    }
}
