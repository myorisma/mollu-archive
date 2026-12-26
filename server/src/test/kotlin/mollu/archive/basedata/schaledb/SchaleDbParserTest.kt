package mollu.archive.basedata.schaledb

import mollu.archive.basedata.ArmorType
import mollu.archive.basedata.AttackType
import mollu.archive.basedata.BossAttackType
import mollu.archive.basedata.BossSkillKind
import mollu.archive.basedata.Content
import mollu.archive.basedata.Difficulty
import mollu.archive.basedata.Position
import mollu.archive.basedata.RecruitKind
import mollu.archive.basedata.Region
import mollu.archive.basedata.Role
import mollu.archive.basedata.TacticRole
import mollu.archive.basedata.Terrain
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows
import java.time.Instant
import java.time.MonthDay
import kotlin.test.assertContains
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

class SchaleDbParserTest {
    private val parser = SchaleDbParser("https://schaledb.test/")

    private val data = parser.parse(SchaleDbFixtures.files())
    private val students = data.students.items.associateBy { it.id }
    private val bosses = data.bosses.items.associateBy { it.pathName }
    private val seasons = data.seasons.items.associateBy { it.key() }

    @Test
    fun `the fixture files read without failures`() {
        assertEquals("1700000001", data.sourceVersion)
        assertEquals(20, data.students.items.size)
        assertEquals(3, data.bosses.items.size)
        assertEquals(12, data.seasons.items.size)
        for (result in listOf(data.students, data.bosses, data.seasons)) {
            assertEquals(emptyMap(), result.failedKeys)
            assertEquals(emptyList(), result.unkeyedFailures)
        }
    }

    @Test
    fun `a student is read by the mapping table`() {
        assertEquals(
            SchaleDbStudent(
                id = 91001,
                name = "테스트학생01",
                role = Role.STRIKER,
                attackType = AttackType.EXPLOSION,
                defenseType = ArmorType.LIGHT,
                tacticRole = TacticRole.DEALER,
                releasedJp = true,
                releasedGlobal = true,
                imageSourceUrl = "https://schaledb.test/images/student/icon/91001.webp",
                devName = "fake_dev_91001",
            ),
            // The detail's fields: SchaleDbDetailParserTest.
            students.getValue(91001).copy(detail = null),
        )
    }

    /** Spec 6.2 `has_unique_item` and `linked_student_id`, read leniently. */
    @Test
    fun `a unique item is a Gear released in Japan, and the other form is LinkedCharacterId`() {
        val gear = parser.parse(SchaleDbFixtures.files(students = "students-gear.min.json"))
        assertEquals(emptyMap(), gear.students.failedKeys, "odd values never fail a student")
        val read = gear.students.items.associateBy { it.id }
        assertEquals(
            mapOf(
                91001 to true,
                91002 to false,
                91003 to false,
                91004 to false,
                91005 to true,
                91006 to false,
                91007 to false,
                91008 to false,
                91009 to false,
            ),
            read.mapValues { it.value.hasUniqueItem },
        )
        assertEquals(91006, read.getValue(91005).linkedStudentId)
        assertEquals(91005, read.getValue(91006).linkedStudentId)
        // The parser keeps an ID it cannot check; the import drops one that names no student.
        assertEquals(99998, read.getValue(91007).linkedStudentId)
        assertNull(read.getValue(91008).linkedStudentId, "not a whole number")
        assertNull(read.getValue(91009).linkedStudentId, "the student itself")
        assertNull(read.getValue(91001).linkedStudentId)
    }

    /**
     * The pickup kind (design standard 43.5 item 6): `IsLimited` at the global slot, 0 통상, 1 한정,
     * 2 배포, 3 페스, 4 아카이브. Another value, no list or no field is no kind, never a failure.
     */
    @Test
    fun `the recruit kind is IsLimited at the global slot, and an odd value is none`() {
        val kinds = parser.parse(SchaleDbFixtures.files(students = "students-kind.min.json"))
        assertEquals(emptyMap(), kinds.students.failedKeys, "odd values never fail a student")
        assertEquals(
            mapOf(
                91001 to RecruitKind.REGULAR,
                91002 to RecruitKind.LIMITED,
                91003 to RecruitKind.WELFARE,
                91004 to RecruitKind.FES,
                91005 to RecruitKind.ARCHIVE,
                91006 to null,
                91007 to null,
                91008 to null,
            ),
            kinds.students.items.associate { it.id to it.recruitKind },
        )
    }

    /** The initial ★ (spec 6.2 `star_grade`): `StarGrade` 1 to 3; another value or none is none, never a failure. */
    @Test
    fun `the star grade is StarGrade from 1 to 3, and an odd value is none`() {
        val grades = parser.parse(SchaleDbFixtures.files(students = "students-kind.min.json"))
        assertEquals(emptyMap(), grades.students.failedKeys)
        assertEquals(
            listOf(3, 2, null, null, null),
            (91001..91005).map { id ->
                grades.students.items
                    .single { it.id == id }
                    .starGrade
            },
        )
    }

    /** The position (spec 6.2 `position`): `Position` Front, Middle or Back; another value or none is none. */
    @Test
    fun `the position is Position, and an unknown value is none`() {
        val students = parser.parse(SchaleDbFixtures.files(students = "students-kind.min.json")).students
        assertEquals(emptyMap(), students.failedKeys)
        assertEquals(
            listOf(Position.FRONT, Position.BACK, Position.MIDDLE, null, null),
            (91001..91005).map { id -> students.items.single { it.id == id }.position },
        )
    }

    /**
     * The 명함's recruit line (spec 11.1): `CharacterSSRNew`, trimmed, its own line breaks kept. No
     * text, a blank one or one over 200 characters is none, never a failure. The parser keeps it
     * for every student; the import decides by the Global release. Made-up lines only.
     */
    @Test
    fun `the recruit line is CharacterSSRNew, and an odd value is none`() {
        val lines = parser.parse(SchaleDbFixtures.files(students = "students-line.min.json"))
        assertEquals(emptyMap(), lines.students.failedKeys, "odd values never fail a student")
        assertEquals(
            mapOf(
                91001 to "지어낸 모집 대사입니다.\n두 번째 줄도 지어냈어요.",
                91002 to "일본 서버에만 있는 지어낸 대사.",
                91003 to null,
                91004 to null,
                91005 to null,
                91006 to null,
                91007 to "가".repeat(200),
            ),
            lines.students.items.associate { it.id to it.officialLine },
        )
    }

    /**
     * The birthday for the home (spec 6.2, home plan 4): `BirthDay` "M/D", trimmed. A value that is not
     * a real month and day ("-", "13/1", "2/30"), not text or missing is none and never fails the
     * student. Made-up students only.
     */
    @Test
    fun `the birthday is BirthDay as a month and day, and an odd value is none`() {
        val days = parser.parse(SchaleDbFixtures.files(students = "students-birthday.min.json"))
        assertEquals(emptyMap(), days.students.failedKeys, "odd values never fail a student")
        assertEquals(
            mapOf(
                91001 to MonthDay.of(3, 12),
                91002 to null,
                91003 to null,
                91004 to null,
                91005 to null,
                91006 to MonthDay.of(2, 29),
                91007 to null,
                91008 to MonthDay.of(12, 31),
            ),
            days.students.items.associate { it.id to it.birthday },
        )
    }

    /** Spec 6.2 "EX 단계 태그": the seeds are the extra skills of type `Ex`, in source order. */
    @Test
    fun `the extra EX skills are read as seeds, and a student without them has none`() {
        assertEquals(listOf("fake_91003Ex02", "fake_91003Ex03"), students.getValue(91003).exSeedIds)
        // `Skills.Ex` without `ExtraSkills`, and no `Skills` at all.
        assertEquals(emptyList(), students.getValue(91004).exSeedIds)
        assertEquals(emptyList(), students.getValue(91001).exSeedIds)
    }

    @Test
    fun `odd extra skills are left out without failing the student`() {
        val skills =
            listOf(
                // Not a list, a list of odd items, an Id that is no text, a blank or repeated Id.
                """{"Ex": {"ExtraSkills": {"Id": "x", "Type": "Ex"}}}""",
                """{"Ex": {"ExtraSkills": [1, "Ex", null, {"Type": "Ex"}, {"Id": "a"}, {"Id": "b", "Type": "ex"}]}}""",
                """{"Ex": {"ExtraSkills": [{"Id": 7, "Type": "Ex"}, {"Id": " ", "Type": "Ex"}]}}""",
                """{"Ex": {"ExtraSkills": [{"Id": "c", "Type": "Ex"}, {"Id": "c", "Type": "Ex"}]}}""",
                """{"Ex": null}""",
                """[]""",
            )
        val expected = listOf(emptyList(), emptyList(), emptyList(), listOf("c"), emptyList(), emptyList<String>())
        for ((index, json) in skills.withIndex()) {
            val file =
                """{"1": {"Id": 1, "Name": "테스트학생", "SquadType": "Main", "BulletType": "Sonic",
                   "ArmorType": "LightArmor", "IsReleased": [true, true], "Skills": $json}}"""
            val data = parser.parse(SchaleDbFixtures.files().copy(students = file.toByteArray()))
            assertEquals(emptyMap(), data.students.failedKeys, json)
            assertEquals(
                expected[index],
                data.students.items
                    .single()
                    .exSeedIds,
                json,
            )
        }
    }

    @Test
    fun `student codes cover special, composite armor and every tactic role`() {
        assertEquals(Role.SPECIAL, students.getValue(91009).role)
        assertEquals(ArmorType.SPECIAL, students.getValue(91003).defenseType)
        assertEquals(
            listOf(91006, 91007),
            students.values.filter { it.defenseType == ArmorType.COMPOSITE }.map { it.id },
        )
        assertEquals(TacticRole.entries.toSet(), students.values.mapNotNull { it.tacticRole }.toSet())
        // 분해 has its own variant file (BaseDataImportTest): no student has it yet.
        assertEquals(AttackType.entries.toSet() - AttackType.CHEMICAL, students.values.map { it.attackType }.toSet())
    }

    @Test
    fun `a Japan-only student is read, and the China slot is ignored`() {
        val japanOnly = students.getValue(91018)
        assertTrue(japanOnly.releasedJp)
        assertEquals(false, japanOnly.releasedGlobal)
        // Released in China but not globally.
        assertEquals(false, students.getValue(91017).releasedGlobal)
    }

    @Test
    fun `two students with the same name are told apart by the tactic role`() {
        val twins = students.values.filter { it.name == "테스트학생19" }
        assertEquals(
            listOf(91019 to TacticRole.TANKER, 91020 to TacticRole.DEALER),
            twins.map { it.id to it.tacticRole },
        )
    }

    @Test
    fun `a boss is read by the mapping table`() {
        assertEquals(
            SchaleDbBoss(
                externalId = 801,
                pathName = "alpha",
                name = "테스트보스알파",
                supportsTotalAssault = true,
                supportsGrandAssault = true,
                armorType = ArmorType.HEAVY,
                subArmorType = ArmorType.LIGHT,
                terrains = listOf(Terrain.STREET, Terrain.OUTDOOR),
                maxDifficultyJp = Difficulty.LUNATIC,
                maxDifficultyGlobal = Difficulty.LUNATIC,
                attackType = BossAttackType.EXPLOSION,
                attackTypeInsane = BossAttackType.PIERCE,
                battleSeconds = listOf(180, 180, 180, 180, 240, 240, 270, 270),
                skills = ALPHA_SKILLS,
            ),
            bosses.getValue("alpha"),
        )
    }

    @Test
    fun `a boss's skills follow RaidSkillList to RaidSkills - each name once, by difficulty, the highest wins`() {
        // FakeSkill02 has another ID per difficulty: its Hard text and kind win, and each text is kept by
        // difficulty (an unknown SkillType is none). 03 has no Desc, 99 is unknown.
        // The mark is named; the formatting tags go.
        assertEquals(ALPHA_SKILLS, bosses.getValue("alpha").skills)
        assertEquals(emptyList(), bosses.getValue("bravo").skills, "an empty RaidSkillList")

        val raids = String(SchaleDbFixtures.read("raids.min.json"))
        val other = raids.replace(""""RaidSkills": {""", """"RaidSkills": [], "Unused": {""")
        check(other != raids)
        val result = parser.parse(SchaleDbFixtures.files().copy(raids = other.toByteArray())).bosses
        assertEquals(emptyList(), result.items.first { it.pathName == "alpha" }.skills, "another shape is none")
        assertEquals(emptyMap(), result.failedKeys, "the boss still comes")
        // Told, so that the import keeps the stored skills instead of emptying every boss.
        val data = parser.parse(SchaleDbFixtures.files().copy(raids = other.toByteArray()))
        assertEquals(false, data.bossSkillsRead)
        assertEquals(
            listOf(ScheduleProblem(SchaleDbParser.BOSS_SKILLS, "raids: RaidSkills is missing or has no usable skill")),
            data.schedule.problems.filter { it.source == SchaleDbParser.BOSS_SKILLS },
        )
        assertEquals(true, this.data.bossSkillsRead)

        // An Icon that cannot be a picture code is none; the skill still comes.
        val odd = raids.replace("SKILLICON_FAKE_EX01", "fake icon!")
        check(odd != raids)
        val oddAlpha =
            parser
                .parse(SchaleDbFixtures.files().copy(raids = odd.toByteArray()))
                .bosses.items
                .first { it.pathName == "alpha" }
        assertEquals(listOf(null, "skillicon_fake_passive02"), oddAlpha.skills.map { it.icon })
    }

    @Test
    fun `a boss's battle time is read leniently - none or a bad list is empty, the boss still comes`() {
        assertEquals(emptyList(), bosses.getValue("bravo").battleSeconds, "no BattleDuration")
        assertEquals(emptyList(), bosses.getValue("charlie").battleSeconds, "a list with a non-number")
    }

    @Test
    fun `a boss's attack types are read, and an unknown one fails that boss only`() {
        assertEquals(BossAttackType.SONIC, bosses.getValue("charlie").attackTypeInsane)

        val raids = String(SchaleDbFixtures.read("raids.min.json"))
        val bad = raids.replace(""""BulletTypeInsane": "Pierce"""", """"BulletTypeInsane": "Laser"""")
        check(bad != raids)
        val result = parser.parse(SchaleDbFixtures.files().copy(raids = bad.toByteArray())).bosses

        assertEquals(mapOf(801 to "unknown BulletTypeInsane \"Laser\""), result.failedKeys)
        assertEquals(listOf("bravo", "charlie"), result.items.map { it.pathName })
    }

    @Test
    fun `an unreleased region has no max difficulty, even though SchaleDB writes 0`() {
        val bravo = bosses.getValue("bravo")
        assertEquals(Difficulty.TORMENT, bravo.maxDifficultyJp)
        assertNull(bravo.maxDifficultyGlobal)
        assertTrue(bravo.supportsTotalAssault)
        assertNull(bravo.subArmorType)
    }

    @Test
    fun `grand assault support comes from the Japan and global seasons only`() {
        assertTrue(bosses.getValue("bravo").supportsGrandAssault)
        // charlie has a grand assault season only in the China slot.
        val charlie = bosses.getValue("charlie")
        assertEquals(false, charlie.supportsGrandAssault)
        assertNull(charlie.subArmorType)
        assertEquals(listOf(Terrain.STREET, Terrain.INDOOR), charlie.terrains)
        assertEquals(Difficulty.TORMENT, charlie.maxDifficultyJp)
        assertEquals(Difficulty.INSANE, charlie.maxDifficultyGlobal)
    }

    @Test
    fun `a season is read by the mapping table`() {
        assertEquals(
            SchaleDbSeason(
                region = Region.JP,
                content = Content.GRAND_ASSAULT,
                externalId = 2,
                seasonDisplay = "2",
                raidId = 802,
                terrain = Terrain.INDOOR,
                startsAt = Instant.ofEpochSecond(1606000000),
                endsAt = Instant.ofEpochSecond(1606500000),
                armorTypes =
                    mapOf(
                        ArmorType.HEAVY to Difficulty.INSANE,
                        ArmorType.ELASTIC to Difficulty.TORMENT,
                        ArmorType.COMPOSITE to Difficulty.INSANE,
                    ),
            ),
            seasons.getValue(SeasonKey(Region.JP, Content.GRAND_ASSAULT, 2)),
        )
    }

    @Test
    fun `open difficulty is kept in armor type order, total assault has none`() {
        val open = seasons.getValue(SeasonKey(Region.GLOBAL, Content.GRAND_ASSAULT, 2)).armorTypes
        assertEquals(listOf(ArmorType.HEAVY, ArmorType.SPECIAL, ArmorType.ELASTIC), open.keys.toList())
        assertEquals(emptyMap(), seasons.getValue(SeasonKey(Region.GLOBAL, Content.TOTAL_ASSAULT, 2)).armorTypes)
    }

    @Test
    fun `BETA appears twice in one region and content, as two seasons`() {
        val beta =
            data.seasons.items.filter {
                it.region == Region.JP && it.content == Content.TOTAL_ASSAULT && it.seasonDisplay == "BETA"
            }
        assertEquals(listOf(1 to 801, 2 to 803), beta.map { it.externalId to it.raidId })
        assertEquals("1", seasons.getValue(SeasonKey(Region.JP, Content.TOTAL_ASSAULT, 3)).seasonDisplay)
    }

    @Test
    fun `the same season ID in another region or content is another season`() {
        val firsts =
            data.seasons.items
                .filter { it.externalId == 1 }
                .map { it.key().toString() }
        assertEquals(
            listOf("jp/total_assault/1", "jp/grand_assault/1", "global/total_assault/1", "global/grand_assault/1"),
            firsts,
        )
    }

    @Test
    fun `the China season slot is not read`() {
        // Its seasons carry an unknown terrain and difficulty. Reading them would fail them.
        assertEquals(
            setOf(Region.JP, Region.GLOBAL),
            data.seasons.items
                .map { it.region }
                .toSet(),
        )
    }

    @Test
    fun `an unknown code fails that student only, by key`() {
        val result = parser.parse(SchaleDbFixtures.files(students = "students-bad-armor.min.json")).students

        assertEquals(mapOf(91003 to "unknown ArmorType \"FakeArmor\""), result.failedKeys)
        assertEquals(19, result.items.size)
        assertEquals(emptyList(), result.unkeyedFailures)
    }

    @Test
    fun `an unknown raid ID is left to the import`() {
        val result = parser.parse(SchaleDbFixtures.files(raids = "raids-unknown-raidid.min.json")).seasons

        assertEquals(12, result.items.size)
        assertEquals(899, result.items.single { it.key() == SeasonKey(Region.JP, Content.TOTAL_ASSAULT, 5) }.raidId)
    }

    @Test
    fun `broken JSON is a file error`() {
        val error =
            assertThrows<SchaleDbFileException> {
                parser.parse(
                    SchaleDbFiles(
                        config = SchaleDbFixtures.read("config.min.json"),
                        students = SchaleDbFixtures.read("students.min.json"),
                        raids = SchaleDbFixtures.read("variants/broken.json"),
                        events = SchaleDbFixtures.optional("events.min.json"),
                        localization = SchaleDbFixtures.optional("localization.min.json"),
                        items = SchaleDbFixtures.optional("items.min.json"),
                        equipment = SchaleDbFixtures.optional("equipment.min.json"),
                        enemies = SchaleDbFixtures.optional("enemies.min.json"),
                        groups = SchaleDbFixtures.optional("groups.min.json"),
                        currency = SchaleDbFixtures.optional("currency.min.json"),
                        furniture = SchaleDbFixtures.optional("furniture.min.json"),
                    ),
                )
            }
        assertContains(error.message!!, "raids: not valid JSON")
    }

    @Test
    fun `regions in another order are a file error`() {
        val error =
            assertThrows<SchaleDbFileException> {
                parser.parse(SchaleDbFixtures.files(config = "config-regions-swapped.min.json"))
            }
        assertEquals("config: Regions[0].Name is Global, expected Jp", error.message)
    }

    @Test
    fun `missing raid lists and too few region slots are file errors`() {
        fun parseRaids(raids: String) =
            assertThrows<SchaleDbFileException> {
                parser.parse(
                    SchaleDbFixtures.files().copy(students = "{}".toByteArray(), raids = raids.toByteArray()),
                )
            }.message

        assertEquals("raids: Raid is missing or not a list", parseRaids("""{"RaidSeasons": []}"""))
        assertEquals("raids: RaidSeasons is missing or not a list", parseRaids("""{"Raid": []}"""))
        assertEquals(
            "raids: RaidSeasons has 1 entries, at least 2 expected",
            parseRaids("""{"Raid": [], "RaidSeasons": [{"Seasons": [], "EliminateSeasons": []}]}"""),
        )
        assertEquals(
            "raids: RaidSeasons[1].EliminateSeasons is missing or not a list",
            parseRaids("""{"Raid": [], "RaidSeasons": [{"Seasons": [], "EliminateSeasons": []}, {"Seasons": []}]}"""),
        )
        assertEquals("raids: the top level is not a JSON object", parseRaids("[]"))
    }

    @Test
    fun `entries without a key, duplicates and bad fields fail one by one`() {
        val students =
            """
            {
              "a": {"Name": "테스트학생A", "SquadType": "Main", "BulletType": "Sonic", "ArmorType": "LightArmor", "IsReleased": [true, true]},
              "b": "not an object",
              "1": {"Id": 1, "Name": "테스트학생B", "SquadType": "Main", "BulletType": "Sonic", "ArmorType": "LightArmor", "IsReleased": [true, true]},
              "2": {"Id": 1, "Name": "테스트학생C", "SquadType": "Main", "BulletType": "Sonic", "ArmorType": "LightArmor", "IsReleased": [true, true]},
              "3": {"Id": 3, "Name": "테스트학생D", "SquadType": "Main", "BulletType": "Sonic", "ArmorType": "LightArmor", "IsReleased": [true]},
              "4": {"Id": 4, "Name": "", "SquadType": "Main", "BulletType": "Sonic", "ArmorType": "LightArmor", "IsReleased": [true, true]},
              "5": {"Id": 5, "Name": "테스트학생E", "SquadType": "Main", "BulletType": "Sonic", "ArmorType": "LightArmor", "IsReleased": [true, false]}
            }
            """.trimIndent()
        val raids =
            """
            {
              "Raid": [
                {"Id": 1, "PathName": "delta", "Name": "테스트보스델타", "ArmorType": "HeavyArmor", "Terrain": ["Street"], "IsReleased": [true, true], "MaxDifficulty": [7]},
                {"Id": 2, "PathName": "echo", "Name": "테스트보스에코", "ArmorType": "HeavyArmor", "Terrain": ["Street"], "IsReleased": [true, true], "MaxDifficulty": [7, 6]},
                {"Id": 3, "PathName": "echo", "Name": "테스트보스에코2", "ArmorType": "HeavyArmor", "Terrain": ["Street"], "IsReleased": [true, false], "MaxDifficulty": [7]},
                {"Id": 4, "PathName": "foxtrot", "Name": "테스트보스폭스", "ArmorType": "HeavyArmor", "Terrain": [], "IsReleased": [false, false]},
                {"Id": 5, "PathName": "golf", "Name": "테스트보스골프", "ArmorType": "HeavyArmor", "Terrain": ["Street"], "IsReleased": [true, true], "MaxDifficulty": [7, 8]}
              ],
              "RaidSeasons": [
                {"Seasons": [{"SeasonDisplay": 1}], "EliminateSeasons": [
                  {"SeasonId": 1, "SeasonDisplay": 1, "RaidId": 1, "Terrain": "Street", "Start": 1, "End": 2},
                  {"SeasonId": 2, "SeasonDisplay": 1.5, "RaidId": 1, "Terrain": "Street", "Start": 1, "End": 2, "OpenDifficulty": {"LightArmor": 6}}
                ]},
                {"Seasons": [], "EliminateSeasons": []}
              ]
            }
            """.trimIndent()

        val data =
            parser.parse(
                SchaleDbFixtures.files().copy(students = students.toByteArray(), raids = raids.toByteArray()),
            )

        assertEquals(listOf(5), data.students.items.map { it.id })
        assertEquals(
            mapOf(1 to "duplicate Id", 3 to "IsReleased[1] is missing", 4 to "Name is empty"),
            data.students.failedKeys,
        )
        assertEquals(
            listOf("students[\"a\"]: Id is missing", "students[\"b\"]: not a JSON object"),
            data.students.unkeyedFailures,
        )

        assertEquals(emptyList(), data.bosses.items)
        assertEquals(
            mapOf(
                1 to "MaxDifficulty[1] is missing",
                5 to "unknown MaxDifficulty[1] 8",
                4 to "Terrain is empty",
                2 to "duplicate PathName",
                3 to "duplicate PathName",
            ),
            data.bosses.failedKeys,
        )

        assertEquals(emptyList(), data.seasons.items)
        assertEquals(
            mapOf(
                SeasonKey(Region.JP, Content.GRAND_ASSAULT, 1) to "OpenDifficulty is missing",
                SeasonKey(Region.JP, Content.GRAND_ASSAULT, 2) to "SeasonDisplay is neither a whole number nor text",
            ),
            data.seasons.failedKeys,
        )
        assertEquals(listOf("RaidSeasons[0].Seasons[0]: SeasonId is missing"), data.seasons.unkeyedFailures)
    }

    companion object {
        /** The fixture's made-up skills of alpha, the mark named from the localization's BuffName. */
        val ALPHA_SKILLS =
            listOf(
                BossSkillText(
                    "가짜 스킬",
                    "가짜 설명",
                    BossSkillKind.EX,
                    mapOf(0 to "가짜 설명", 1 to "가짜 설명"),
                    "skillicon_fake_ex01",
                ),
                // "FakeKind" is no kind; the highest difficulty's Passive and Icon win, the icon in lower case.
                BossSkillText(
                    "가짜 스킬 둘",
                    "<b:가짜 능력치>이 오르는 가짜 설명!",
                    BossSkillKind.PASSIVE,
                    mapOf(0 to "약한 가짜 설명", 1 to "<b:가짜 능력치>이 오르는 가짜 설명!"),
                    "skillicon_fake_passive02",
                ),
            )
    }
}
