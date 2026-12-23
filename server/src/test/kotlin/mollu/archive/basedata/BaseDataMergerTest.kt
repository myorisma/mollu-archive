package mollu.archive.basedata

import mollu.archive.basedata.BaseDataSamples.boss
import mollu.archive.basedata.BaseDataSamples.correction
import mollu.archive.basedata.BaseDataSamples.season
import mollu.archive.basedata.BaseDataSamples.student
import mollu.archive.basedata.schaledb.SchaleDbFixtures
import mollu.archive.basedata.schaledb.SchaleDbParser
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows
import java.time.Instant
import kotlin.test.assertEquals
import kotlin.test.assertNull

class BaseDataMergerTest {
    @Test
    fun `the allow lists are the fields of the plan, without keys and image_key`() {
        assertEquals(
            listOf(
                "name",
                "role",
                "attackType",
                "defenseType",
                "tacticRole",
                "releasedJp",
                "releasedGlobal",
                "imageSourceUrl",
                "formNo",
                "hasUniqueItem",
                "linkedStudentId",
                "recruitKind",
            ),
            BaseDataEntity.STUDENT.fields.map { it.fieldName },
        )
        assertEquals(
            listOf(
                "name",
                "supportsTotalAssault",
                "supportsGrandAssault",
                "armorType",
                "subArmorType",
                "terrains",
                "maxDifficultyJp",
                "maxDifficultyGlobal",
                "attackType",
                "attackTypeInsane",
            ),
            BaseDataEntity.BOSS.fields.map { it.fieldName },
        )
        assertEquals(
            listOf("seasonDisplay", "bossKey", "terrain", "startsAt", "endsAt", "armorTypes"),
            BaseDataEntity.SEASON.fields.map { it.fieldName },
        )
        for (entity in BaseDataEntity.entries) {
            for (key in listOf("id", "key", "externalId", "imageKey", "image_key")) {
                assertNull(entity.field(key), "${entity.code} $key")
            }
        }
    }

    @Test
    fun `no corrections give the imported values`() {
        assertEquals(student, BaseDataMerger.effective(student, emptyList()))
        assertEquals(boss, BaseDataMerger.effective(boss, emptyList()))
        assertEquals(season, BaseDataMerger.effective(season, emptyList()))
    }

    @Test
    fun `each student field is overlaid on its own`() {
        val cases =
            listOf(
                Triple("name", "\"테스트학생01(보정)\"", student.copy(name = "테스트학생01(보정)")),
                Triple("role", "\"special\"", student.copy(role = Role.SPECIAL)),
                Triple("attackType", "\"sonic\"", student.copy(attackType = AttackType.SONIC)),
                Triple("defenseType", "\"composite\"", student.copy(defenseType = ArmorType.COMPOSITE)),
                Triple("tacticRole", "\"vehicle\"", student.copy(tacticRole = TacticRole.VEHICLE)),
                Triple("releasedJp", "false", student.copy(releasedJp = false)),
                Triple("releasedGlobal", "false", student.copy(releasedGlobal = false)),
                Triple(
                    "imageSourceUrl",
                    "\"https://img.test/1.webp\"",
                    student.copy(imageSourceUrl = "https://img.test/1.webp"),
                ),
                Triple("formNo", "2", student.copy(formNo = 2)),
                Triple("hasUniqueItem", "true", student.copy(hasUniqueItem = true)),
                Triple("linkedStudentId", "91002", student.copy(linkedStudentId = 91002)),
                Triple("recruitKind", "\"fes\"", student.copy(recruitKind = RecruitKind.FES)),
            )
        assertEquals(BaseDataEntity.STUDENT.fields.size, cases.size)
        for ((field, value, expected) in cases) {
            assertEquals(expected, BaseDataMerger.effective(student, listOf(correction(student, field, value))), field)
        }
    }

    @Test
    fun `each boss field is overlaid on its own`() {
        val cases =
            listOf(
                Triple("name", "\"테스트보스(보정)\"", boss.copy(name = "테스트보스(보정)")),
                Triple("supportsTotalAssault", "false", boss.copy(supportsTotalAssault = false)),
                Triple("supportsGrandAssault", "false", boss.copy(supportsGrandAssault = false)),
                Triple("armorType", "\"elastic\"", boss.copy(armorType = ArmorType.ELASTIC)),
                Triple("subArmorType", "\"special\"", boss.copy(subArmorType = ArmorType.SPECIAL)),
                Triple("terrains", "[\"indoor\"]", boss.copy(terrains = listOf(Terrain.INDOOR))),
                Triple("maxDifficultyJp", "\"torment\"", boss.copy(maxDifficultyJp = Difficulty.TORMENT)),
                Triple("maxDifficultyGlobal", "\"very_hard\"", boss.copy(maxDifficultyGlobal = Difficulty.VERY_HARD)),
                Triple("attackType", "\"normal\"", boss.copy(attackType = BossAttackType.NORMAL)),
                Triple("attackTypeInsane", "null", boss.copy(attackTypeInsane = null)),
            )
        assertEquals(BaseDataEntity.BOSS.fields.size, cases.size)
        for ((field, value, expected) in cases) {
            assertEquals(expected, BaseDataMerger.effective(boss, listOf(correction(boss, field, value))), field)
        }
    }

    @Test
    fun `each season field is overlaid on its own`() {
        val cases =
            listOf(
                Triple("seasonDisplay", "\"BETA\"", season.copy(seasonDisplay = "BETA")),
                Triple("bossKey", "\"bravo\"", season.copy(bossKey = "bravo")),
                Triple("terrain", "\"street\"", season.copy(terrain = Terrain.STREET)),
                Triple(
                    "startsAt",
                    "\"2020-11-11T00:00:00Z\"",
                    season.copy(startsAt = Instant.parse("2020-11-11T00:00:00Z")),
                ),
                Triple(
                    "endsAt",
                    "\"2020-11-17T00:00:00Z\"",
                    season.copy(endsAt = Instant.parse("2020-11-17T00:00:00Z")),
                ),
                Triple("armorTypes", "{}", season.copy(armorTypes = emptyMap())),
            )
        assertEquals(BaseDataEntity.SEASON.fields.size, cases.size)
        for ((field, value, expected) in cases) {
            assertEquals(expected, BaseDataMerger.effective(season, listOf(correction(season, field, value))), field)
        }
    }

    @Test
    fun `several corrections of one row are all applied`() {
        val effective =
            BaseDataMerger.effective(
                student,
                listOf(
                    correction(student, "name", "\"테스트학생01(보정)\""),
                    correction(student, "releasedGlobal", "false"),
                ),
            )
        assertEquals(student.copy(name = "테스트학생01(보정)", releasedGlobal = false), effective)
    }

    @Test
    fun `JSON null empties a field that takes null`() {
        assertEquals(
            boss.copy(subArmorType = null),
            BaseDataMerger.effective(boss, listOf(correction(boss, "subArmorType", "null"))),
        )
        assertEquals(
            boss.copy(maxDifficultyGlobal = null),
            BaseDataMerger.effective(boss, listOf(correction(boss, "maxDifficultyGlobal", "null"))),
        )
        assertEquals(
            student.copy(tacticRole = null, imageSourceUrl = null),
            BaseDataMerger.effective(
                student,
                listOf(correction(student, "tacticRole", "null"), correction(student, "imageSourceUrl", "null")),
            ),
        )
    }

    @Test
    fun `lists and objects come out in declaration order`() {
        val terrains =
            BaseDataMerger.effective(boss, listOf(correction(boss, "terrains", "[\"indoor\", \"street\"]")))
        assertEquals(listOf(Terrain.STREET, Terrain.INDOOR), terrains.terrains)

        val armorTypes =
            BaseDataMerger.effective(
                season,
                listOf(correction(season, "armorTypes", "{\"composite\": \"torment\", \"light\": \"insane\"}")),
            )
        assertEquals(listOf(ArmorType.LIGHT, ArmorType.COMPOSITE), armorTypes.armorTypes.keys.toList())
        assertEquals(Difficulty.TORMENT, armorTypes.armorTypes[ArmorType.COMPOSITE])
    }

    @Test
    fun `a correction that was not checked is a programming error`() {
        assertThrows<IllegalArgumentException> {
            BaseDataMerger.effective(student, listOf(correction(student, "name", "null")))
        }
        assertThrows<IllegalArgumentException> {
            BaseDataMerger.effective(student, listOf(correction(student, "nickname", "\"x\"")))
        }
        assertThrows<IllegalArgumentException> {
            BaseDataMerger.effective(student, listOf(correction(student.copy(id = 91002), "name", "\"x\"")))
        }
        assertThrows<IllegalArgumentException> {
            BaseDataMerger.effective(student, listOf(correction(boss, "name", "\"x\"")))
        }
        assertThrows<IllegalArgumentException> {
            BaseDataMerger.effective(
                student,
                listOf(correction(student, "name", "\"a\""), correction(student, "name", "\"b\"")),
            )
        }
    }

    @Test
    fun `correctedSourceChanged names corrected fields whose imported value changed`() {
        val renamed = student.copy(name = "테스트학생01(변경)", releasedGlobal = false)
        val nameCorrection = correction(student, "name", "\"테스트학생01(보정)\"")
        val roleCorrection = correction(student, "role", "\"special\"")

        assertEquals(
            listOf("name"),
            BaseDataMerger.correctedSourceChanged(student, renamed, listOf(nameCorrection, roleCorrection)),
        )
        assertEquals(emptyList(), BaseDataMerger.correctedSourceChanged(student, renamed, listOf(roleCorrection)))
        assertEquals(emptyList(), BaseDataMerger.correctedSourceChanged(student, student, listOf(nameCorrection)))
    }

    @Test
    fun `SchaleDB items become facts`() {
        val parsed = SchaleDbParser("https://schaledb.test").parse(SchaleDbFixtures.files())
        assertEquals(
            student,
            parsed.students.items
                .single { it.id == 91001 }
                .toFacts(),
        )

        val alpha = parsed.bosses.items.single { it.pathName == "alpha" }
        assertEquals(boss.copy(battleSeconds = listOf(180, 180, 180, 180, 240, 240, 270, 270)), alpha.toFacts())
        assertEquals("kept", alpha.toFacts(key = "kept").key)

        val jpGrand = parsed.seasons.items.single { it.key() == season.key }
        assertEquals(season, jpGrand.toFacts(bossKey = "alpha"))
        assertEquals("jp/grand_assault/1", season.entityKey())
    }
}
