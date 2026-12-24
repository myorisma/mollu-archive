package mollu.archive.basedata.schaledb

import mollu.archive.basedata.BaseDataJson
import mollu.archive.basedata.EquipmentName
import mollu.archive.basedata.EquipmentSlot
import mollu.archive.basedata.EquipmentTier
import mollu.archive.basedata.FavoriteGift
import mollu.archive.basedata.GameTextKind
import mollu.archive.basedata.GearText
import mollu.archive.basedata.GiftGrade
import mollu.archive.basedata.GiftName
import mollu.archive.basedata.ProfileText
import mollu.archive.basedata.SkillKind
import mollu.archive.basedata.SkillText
import mollu.archive.basedata.StudentDetail
import mollu.archive.basedata.StudentDetailJson
import mollu.archive.basedata.StudentDetailText
import mollu.archive.basedata.StudentGear
import mollu.archive.basedata.StudentProfile
import mollu.archive.basedata.StudentSkill
import mollu.archive.basedata.StudentStats
import mollu.archive.basedata.StudentWeapon
import mollu.archive.basedata.Terrain
import mollu.archive.basedata.TerrainAptitude
import mollu.archive.basedata.WeaponText
import mollu.archive.basedata.toFacts
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows
import tools.jackson.core.JacksonException
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** The student detail's fields (Step 12 plan A4.1, A4.2, A7) from the made-up files. */
class SchaleDbDetailParserTest {
    private val parser = SchaleDbParser("https://schaledb.example.invalid")

    private fun parse(files: SchaleDbFiles = SchaleDbFixtures.files(students = "students-detail.min.json")) =
        parser.parse(files)

    private fun SchaleDbData.detailOf(id: Int) = students.items.single { it.id == id }.detail!!

    /** 91001's EX description, the one with the marks. */
    private fun SchaleDbData.exDescription(): String? {
        val skills = detailOf(91001).detail.text.skills!!
        return skills.single { it.kind == SkillKind.EX }.description
    }

    private val shoes =
        listOf(
            EquipmentTier(1, 10, listOf("AttackPower_Coefficient"), listOf(listOf(250, 400))),
            EquipmentTier(
                2,
                20,
                listOf("AttackPower_Coefficient", "MaxHP_Coefficient"),
                listOf(listOf(500, 650), listOf(300, 600)),
            ),
        )

    private val bag = listOf(EquipmentTier(1, 10, listOf("DefensePower_Base"), listOf(listOf(10, 20))))

    private val fullText =
        StudentDetailText(
            skills =
                listOf(
                    SkillText(SkillKind.NORMAL, null, null, emptyList()),
                    // The marks carry the localization's BuffName words, or the mark's own label.
                    SkillText(
                        SkillKind.EX,
                        "가짜 EX",
                        "가짜 EX 설명 <?1> <b:가짜 능력치> <d:가짜 능력치 감소> <c:가짜 기절> <s:가짜 특수> <s:가짜 형태>",
                        listOf(listOf("1%", "2%")),
                    ),
                    SkillText(SkillKind.BASIC, "가짜 기본", "가짜 기본 설명", listOf(listOf("3%"))),
                    SkillText(SkillKind.BASIC_PLUS, "가짜 기본+", "가짜 기본+ 설명", emptyList()),
                    SkillText(SkillKind.ENHANCED, "가짜 강화", "가짜 강화 설명", listOf(listOf("4%"))),
                    SkillText(SkillKind.ENHANCED_PLUS, "가짜 강화+", "가짜 강화+ 설명", listOf(listOf("5%"))),
                    SkillText(SkillKind.SUB, "가짜 서브", "가짜 서브 설명", listOf(listOf("6%"))),
                ),
            weapon = WeaponText("가짜 무기", "가짜 무기 설명"),
            profile = ProfileText("가짜 소개", "가짜 취미"),
            equipment =
                listOf(
                    EquipmentName("Shoes", 1, "가짜 신발 T1"),
                    EquipmentName("Shoes", 2, "가짜 신발 T2"),
                    EquipmentName("Bag", 1, "가짜 가방 T1"),
                ),
            gear = GearText("가짜 애용품"),
            gifts =
                listOf(
                    GiftName(70001, "가짜 선물 하나"),
                    GiftName(70002, "가짜 선물 둘"),
                    GiftName(70005, "가짜 선물 다섯"),
                ),
        )

    @Test
    fun `every field is mapped into the columns and our own detail shape`() {
        val expected =
            SchaleDbStudentDetail(
                school = "FakeSchool",
                club = "FakeClub",
                weaponType = "SG",
                streetAdaptation = 0,
                outdoorAdaptation = 4,
                // 9 is no aptitude: none.
                indoorAdaptation = null,
                favorAlts = listOf(91002, 91003),
                familyName = "가짜성",
                detail =
                    StudentDetail(
                        stats =
                            StudentStats(
                                maxHp1 = 101,
                                maxHp100 = 1001,
                                attack1 = 102,
                                attack100 = 1002,
                                defense1 = 103,
                                defense100 = 1003,
                                heal1 = 104,
                                heal100 = 1004,
                                accuracy = 105,
                                dodge = 106,
                                critical = 107,
                                criticalDamage = 20000,
                                stability = 108,
                                range = 350,
                                regenCost = 700,
                                ammoCount = 8,
                                ammoCost = 1,
                                defensePenetration1 = null,
                                defensePenetration100 = null,
                                bondStatTypes = listOf("AttackPower", "MaxHP"),
                                bondStatValues = listOf(listOf(1, 2), listOf(3, 4)),
                            ),
                        weapon =
                            StudentWeapon(
                                imageCode = "fake_weapon_91001",
                                adaptationTerrain = Terrain.OUTDOOR,
                                adaptationValue = 1,
                                attack1 = 11,
                                attack100 = 111,
                                maxHp1 = 12,
                                maxHp100 = 112,
                                heal1 = 13,
                                heal100 = 113,
                                levelUpType = "Standard",
                            ),
                        gear =
                            StudentGear(
                                releasedJp = true,
                                releasedGlobal = false,
                                statTypes = listOf("FakeStat_Base"),
                                statValues = listOf(listOf(5, 10)),
                                bondRanks = listOf(15, 20),
                            ),
                        skills =
                            listOf(
                                StudentSkill(SkillKind.NORMAL, emptyList(), null, null),
                                StudentSkill(SkillKind.EX, listOf(3, 3, 3, 2, 2), 400, "FAKE_ICON_EX"),
                                StudentSkill(SkillKind.BASIC, emptyList(), null, "FAKE_ICON_PUBLIC"),
                                StudentSkill(SkillKind.BASIC_PLUS, emptyList(), null, "FAKE_ICON_PUBLIC"),
                                StudentSkill(SkillKind.ENHANCED, emptyList(), null, "FAKE_ICON_PASSIVE"),
                                StudentSkill(SkillKind.ENHANCED_PLUS, emptyList(), null, "FAKE_ICON_PASSIVE"),
                                StudentSkill(SkillKind.SUB, emptyList(), null, "FAKE_ICON_SUB"),
                            ),
                        equipment =
                            listOf(
                                EquipmentSlot("Shoes", shoes),
                                EquipmentSlot("Bag", bag),
                                // A category the equipment file does not have: no tiers.
                                EquipmentSlot("FakeCategory", emptyList()),
                            ),
                        profile =
                            StudentProfile(
                                schoolYear = "가짜 학년",
                                age = "가짜 나이",
                                height = "가짜 키",
                                birthday = "가짜 생일",
                                voiceActor = "가짜 성우",
                                designer = "가짜 디자인",
                                illustrator = "가짜 일러스트",
                            ),
                        // 70001: own Ta and common Zc, two tags; 70002: own Tb alone; 70005: Ta, Tb and Zc.
                        // 70003 only the common tag (every student's) and 70004 none of them are not listed.
                        favoriteGifts =
                            listOf(
                                FavoriteGift(70001, GiftGrade.LOVE),
                                FavoriteGift(70002, GiftGrade.LIKE),
                                FavoriteGift(70005, GiftGrade.BEST),
                            ),
                        text = fullText,
                        clubName = "가짜동아리",
                    ),
            )

        val data = parse()

        assertEquals(expected, data.detailOf(91001))
        assertNull(data.equipmentProblem)
        assertTrue(data.giftsRead)
        assertEquals(emptyList(), data.schedule.problems.filter { it.source.startsWith("student_detail") })
    }

    @Test
    fun `a missing field is null or empty, and the student still imports`() {
        val detail = parse().detailOf(91002)

        assertEquals(
            SchaleDbStudentDetail(
                school = null,
                club = null,
                weaponType = null,
                streetAdaptation = null,
                outdoorAdaptation = null,
                indoorAdaptation = null,
                favorAlts = emptyList(),
                familyName = null,
                detail =
                    StudentDetail(
                        stats =
                            StudentStats(
                                null,
                                null,
                                null,
                                null,
                                null,
                                null,
                                null,
                                null,
                                null,
                                null,
                                null,
                                null,
                                null,
                                null,
                                null,
                                null,
                                null,
                                null,
                                null,
                                emptyList(),
                                emptyList(),
                            ),
                        weapon = null,
                        gear = null,
                        skills = emptyList(),
                        equipment = emptyList(),
                        profile = StudentProfile(null, null, null, null, null, null, null),
                        favoriteGifts = emptyList(),
                        text =
                            StudentDetailText(
                                skills = emptyList(),
                                profile = ProfileText(null, null),
                                equipment = emptyList(),
                                gifts = emptyList(),
                            ),
                    ),
            ),
            detail,
        )
    }

    @Test
    fun `a blank FamilyName is none, as a missing one, and the student still imports`() {
        val data = parse()

        assertNull(data.detailOf(91003).familyName)
        assertNull(data.detailOf(91002).familyName)
    }

    @Test
    fun `the terrain number 0 to 5 is D to SS, and nothing else is an aptitude`() {
        assertEquals(
            listOf("d", "c", "b", "a", "s", "ss"),
            (0..5).map { TerrainAptitude.fromSchaleDb(it)?.code },
        )
        assertNull(TerrainAptitude.fromSchaleDb(-1))
        assertNull(TerrainAptitude.fromSchaleDb(6))
    }

    @Test
    fun `without the equipment file the tiers are empty and the problem says why`() {
        val data =
            parse(
                SchaleDbFixtures.files(
                    students = "students-detail.min.json",
                    equipment = OptionalFile.Unavailable("refused"),
                ),
            )

        assertEquals("refused", data.equipmentProblem)
        // In the run details and an ERROR line, as the items file's problems.
        assertEquals(
            listOf(ScheduleProblem(SchaleDbDetailParser.EQUIPMENT, "refused")),
            data.schedule.problems.filter { it.source == SchaleDbDetailParser.EQUIPMENT },
        )
        assertEquals(
            listOf("Shoes", "Bag", "FakeCategory"),
            data
                .detailOf(91001)
                .detail.equipment
                .map { it.category },
        )
        assertTrue(
            data
                .detailOf(91001)
                .detail.equipment
                .all { it.tiers.isEmpty() },
        )
        assertEquals(
            emptyList(),
            data
                .detailOf(91001)
                .detail.text.equipment,
        )
    }

    @Test
    fun `an equipment file without equipment is a problem too`() {
        val data =
            parse(
                SchaleDbFixtures.files(
                    students = "students-detail.min.json",
                    equipment = SchaleDbFixtures.text("""{"1": {"Category": "Shoes", "Tier": 1, "StatType": []}}"""),
                ),
            )

        assertEquals("equipment: no equipment with a tier and stats", data.equipmentProblem)
    }

    @Test
    fun `a club code with no name in the map has no club name, and an unusable file is told`() {
        val noName =
            parse(
                SchaleDbFixtures.files(
                    students = "students-detail.min.json",
                    localization = SchaleDbFixtures.text("""{"EventName": {}, "Club": {"OtherClub": "다른동아리"}}"""),
                ),
            )
        assertTrue(noName.clubsRead)
        assertNull(noName.detailOf(91001).detail.clubName)

        val unusable =
            parse(
                SchaleDbFixtures.files(
                    students = "students-detail.min.json",
                    localization = OptionalFile.Unavailable("refused"),
                ),
            )
        assertFalse(unusable.clubsRead)
        assertNull(unusable.detailOf(91001).detail.clubName)
    }

    @Test
    fun `a mark whose key has no name keeps its code and is a problem`() {
        val data =
            parse(
                SchaleDbFixtures.files(
                    students = "students-detail.min.json",
                    localization =
                        SchaleDbFixtures.text(
                            """
                            {"EventName": {"901": "이름"}, "Club": {"FakeClub": "가짜동아리"},
                             "BuffName": {"Buff_FakeStat": "가짜 능력치", "CC_FakeCc": "가짜 기절", "Special_FakeSpecial": "가짜 특수"}}
                            """.trimIndent(),
                        ),
                ),
            )

        assertEquals(
            "가짜 EX 설명 <?1> <b:가짜 능력치> <d:FakeStat> <c:가짜 기절> <s:가짜 특수> <s:가짜 형태>",
            data.exDescription(),
        )
        val problem = data.schedule.problems.single { it.source == SchaleDbDetailParser.SKILL_MARKS }
        assertEquals("localization: no BuffName for d:FakeStat", problem.message)
    }

    @Test
    fun `a description that names push past the length limit is dropped, as an over-long raw one is`() {
        // 2000 characters raw; the long name makes the named form 2006.
        val longDesc = "가".repeat(1988) + "<b:FakeStat>"
        val files = SchaleDbFixtures.files(students = "students-detail.min.json")
        val fixtureDesc = "가짜 EX 설명 <?1> <b:FakeStat> <d:FakeStat> <c:FakeCc> <s:FakeSpecial> <s:FakeForm='가짜 형태'>"
        val students = String(files.students).replace(fixtureDesc, longDesc)
        assertTrue(students.contains(longDesc))
        val data =
            parse(
                files.copy(
                    students = students.toByteArray(),
                    localization =
                        SchaleDbFixtures.text(
                            """{"EventName": {"901": "이름"}, "Club": {}, "BuffName": {"Buff_FakeStat": "가짜 능력치 아주 긴 이름"}}""",
                        ),
                ),
            )

        assertEquals(2000, longDesc.length)
        assertNull(data.exDescription())
    }

    @Test
    fun `with no localization file the marks keep their codes, and only the file is told`() {
        val data =
            parse(
                SchaleDbFixtures.files(
                    students = "students-detail.min.json",
                    localization = OptionalFile.Unavailable("refused"),
                ),
            )

        assertEquals(
            "가짜 EX 설명 <?1> <b:FakeStat> <d:FakeStat> <c:FakeCc> <s:FakeSpecial> <s:가짜 형태>",
            data.exDescription(),
        )
        assertTrue(data.schedule.problems.none { it.source == SchaleDbDetailParser.SKILL_MARKS })
    }

    @Test
    fun `a good localization file without a Club map is a clubs problem, an unusable one is not`() {
        val noClub =
            parse(
                SchaleDbFixtures.files(
                    students = "students-detail.min.json",
                    localization = SchaleDbFixtures.text("""{"EventName": {"901": "이름"}}"""),
                ),
            )
        assertFalse(noClub.clubsRead)
        // No BuffName either: the skill marks are a problem of their own.
        assertEquals(
            listOf(SchaleDbDetailParser.CLUBS, SchaleDbDetailParser.SKILL_MARKS),
            noClub.schedule.problems.map { it.source },
        )

        val noNames =
            parse(
                SchaleDbFixtures.files(
                    students = "students-detail.min.json",
                    localization = SchaleDbFixtures.text("""{"UI": {}}"""),
                ),
            )
        assertEquals(listOf("eventNames"), noNames.schedule.problems.map { it.source })
    }

    @Test
    fun `without the items file there are no gifts and the import is told`() {
        val data =
            parse(
                SchaleDbFixtures.files(
                    students = "students-detail.min.json",
                    items = OptionalFile.Unavailable("refused"),
                ),
            )

        assertFalse(data.giftsRead)
        assertEquals(emptyList(), data.detailOf(91001).detail.favoriteGifts)
        assertNull(
            data
                .detailOf(91001)
                .detail.text.gifts,
        )
    }

    @Test
    fun `an items file without gifts is a problem, so the stored gifts stay`() {
        val data =
            parse(
                SchaleDbFixtures.files(
                    students = "students-detail.min.json",
                    items = SchaleDbFixtures.text("""{"1": {"Id": 1, "Category": "Coin", "Name": "x"}}"""),
                ),
            )

        assertFalse(data.giftsRead)
        assertEquals(
            listOf(ScheduleProblem(SchaleDbDetailParser.GIFTS, "items: no gift (Category Favor)")),
            data.schedule.problems.filter { it.source == SchaleDbDetailParser.GIFTS },
        )
    }

    @Test
    fun `each game text kind is taken out alone`() {
        val detail = parse().detailOf(91001).detail
        for (kind in GameTextKind.entries) {
            val text = detail.withoutText(setOf(kind)).text
            val keys =
                mapOf(
                    GameTextKind.SKILLS to text.skills,
                    GameTextKind.WEAPON to text.weapon,
                    GameTextKind.PROFILE to text.profile,
                    GameTextKind.EQUIPMENT to text.equipment,
                    GameTextKind.GEAR to text.gear,
                    GameTextKind.GIFTS to text.gifts,
                )
            assertEquals(setOf(kind), keys.filterValues { it == null }.keys, "$kind")
        }
        // The numbers and codes stay.
        assertEquals(detail.copy(text = StudentDetailText()), detail.withoutText(GameTextKind.entries.toSet()))
    }

    @Test
    fun `the detail goes through the strict mapper and back`() {
        val detail = parse().detailOf(91001).detail
        val json = StudentDetailJson.write(detail)

        assertEquals(detail, StudentDetailJson.read(json))
        assertTrue("\"kind\":\"enhancedPlus\"" in json, json)
        assertTrue("\"adaptationTerrain\":\"outdoor\"" in json, json)
        assertThrows<JacksonException> { StudentDetailJson.read(json.replaceFirst("{", """{"extra": 1, """)) }
        // A kind cleared by the operations doc's SQL (the key set to null) still reads.
        val cleared = StudentDetailJson.read(json.replace(Regex(""""gear":\{"name":"[^"]*"\}"""), "\"gear\":null"))
        assertNull(cleared.text.gear)
    }

    @Test
    fun `the facts snapshot carries no game text`() {
        val source =
            BaseDataJson.mapper.writeValueAsString(
                parse()
                    .students.items
                    .single { it.id == 91001 }
                    .toFacts(),
            )

        assertFalse("가짜" in source, source)
    }
}
