package mollu.archive.basedata

import mollu.archive.basedata.BaseDataSamples.boss
import mollu.archive.basedata.BaseDataSamples.context
import mollu.archive.basedata.BaseDataSamples.correction
import mollu.archive.basedata.BaseDataSamples.json
import mollu.archive.basedata.BaseDataSamples.season
import mollu.archive.basedata.BaseDataSamples.student
import org.junit.jupiter.api.Test
import kotlin.test.assertContains
import kotlin.test.assertEquals
import kotlin.test.assertIs
import kotlin.test.assertNotNull
import kotlin.test.assertNull

class BaseDataValidatorTest {
    private fun problem(correction: Correction): String =
        assertNotNull(BaseDataValidator.checkCorrection(correction), "$correction should be rejected")

    // -----------------------------------------------------------------------------------------
    // Stage 1: one correction
    // -----------------------------------------------------------------------------------------

    @Test
    fun `well-formed corrections pass stage 1`() {
        val corrections =
            listOf(
                correction(student, "name", "\"테스트학생01(보정)\""),
                correction(student, "tacticRole", "null"),
                correction(student, "releasedGlobal", "false"),
                correction(boss, "terrains", "[\"indoor\"]"),
                correction(boss, "subArmorType", "null"),
                correction(boss, "maxDifficultyJp", "\"lunatic\""),
                correction(season, "startsAt", "\"2020-11-11T00:00:00Z\""),
                correction(season, "armorTypes", "{\"elastic\": \"insane\"}"),
                correction(season, "armorTypes", "{}"),
                // A boss that does not exist is a stage 2 matter.
                correction(season, "bossKey", "\"zulu\""),
            )
        for (correction in corrections) {
            assertNull(BaseDataValidator.checkCorrection(correction), correction.toString())
        }
    }

    @Test
    fun `an unknown field is rejected`() {
        assertContains(problem(correction(student, "nickname", "\"x\"")), "unknown student field \"nickname\"")
        assertContains(problem(correction(student, "id", "91002")), "unknown student field")
        assertContains(problem(correction(student, "imageKey", "\"a.webp\"")), "unknown student field")
        assertContains(problem(correction(boss, "key", "\"zulu\"")), "unknown boss field")
        // Field names are camelCase, as in the API.
        assertContains(problem(correction(boss, "sub_armor_type", "null")), "unknown boss field")
    }

    @Test
    fun `a value of the wrong type is rejected`() {
        assertContains(problem(correction(student, "name", "5")), "name is not text")
        assertContains(problem(correction(student, "releasedJp", "\"yes\"")), "releasedJp is not true or false")
        assertContains(problem(correction(boss, "terrains", "\"indoor\"")), "terrains is not a non-empty list")
        assertContains(problem(correction(season, "startsAt", "1605000000")), "startsAt is not an ISO-8601 instant")
        assertContains(problem(correction(season, "endsAt", "\"tomorrow\"")), "endsAt is not an ISO-8601 instant")
        assertContains(problem(correction(season, "armorTypes", "[\"light\"]")), "armorTypes is not an object")
    }

    @Test
    fun `a timestamp finer than the microseconds the column keeps is rejected`() {
        assertContains(
            problem(correction(season, "startsAt", "\"2026-11-20T02:00:00.0000001Z\"")),
            "startsAt is finer than a microsecond",
        )
        assertNull(BaseDataValidator.checkCorrection(correction(season, "startsAt", "\"2026-11-20T02:00:00.000001Z\"")))
    }

    @Test
    fun `null is rejected for a field that takes no null`() {
        for (field in listOf("name", "role", "attackType", "defenseType", "releasedJp", "releasedGlobal")) {
            assertContains(problem(correction(student, field, "null")), "$field must not be null")
        }
        for (field in listOf("name", "armorType", "terrains", "supportsTotalAssault")) {
            assertContains(problem(correction(boss, field, "null")), "$field must not be null")
        }
        for (field in SeasonField.entries.map { it.fieldName }) {
            assertContains(problem(correction(season, field, "null")), "$field must not be null")
        }
    }

    @Test
    fun `a code outside the allow list is rejected, inside lists and objects too`() {
        // SchaleDB values are not codes.
        assertContains(problem(correction(student, "role", "\"Main\"")), "role is not one of striker, special")
        assertContains(problem(correction(student, "defenseType", "\"LIGHT\"")), "defenseType is not one of")
        assertContains(problem(correction(boss, "terrains", "[\"indoor\", \"rooftop\"]")), "terrains is not")
        assertContains(problem(correction(boss, "maxDifficultyJp", "\"nightmare\"")), "maxDifficultyJp is not one of")
        assertContains(problem(correction(season, "armorTypes", "{\"LightArmor\": \"insane\"}")), "armorTypes is not")
        assertContains(problem(correction(season, "armorTypes", "{\"light\": \"impossible\"}")), "armorTypes is not")
        assertContains(problem(correction(season, "armorTypes", "{\"light\": 5}")), "armorTypes is not")
    }

    @Test
    fun `a form number is 1, 2 or null and nothing else (plan step 8, test 6)`() {
        for (value in listOf("1", "2", "null")) {
            assertNull(BaseDataValidator.checkCorrection(correction(student, "formNo", value)), value)
        }
        for (value in listOf("0", "3", "-1", "99999999999")) {
            assertContains(problem(correction(student, "formNo", value)), "formNo is not a whole number from 1 to 2")
        }
        for (value in listOf("1.0", "\"1\"", "true")) {
            assertContains(problem(correction(student, "formNo", value)), "formNo is not a whole number from 1 to 2")
        }
    }

    @Test
    fun `lists and texts keep their rules`() {
        assertContains(problem(correction(boss, "terrains", "[]")), "terrains is an empty list")
        assertContains(problem(correction(boss, "terrains", "[\"indoor\", \"indoor\"]")), "has the same code twice")
        assertContains(problem(correction(student, "name", "\" \"")), "name is empty")
        assertContains(problem(correction(student, "name", "\"${"가".repeat(101)}\"")), "longer than 100")
        assertContains(problem(correction(season, "seasonDisplay", "\"${"9".repeat(17)}\"")), "longer than 16")
    }

    @Test
    fun `a key that cannot be a key of the entity is rejected`() {
        fun keyed(
            entity: BaseDataEntity,
            key: String,
        ) = Correction(entity, key, "name", json("\"x\""), CorrectionOrigin.FILE)

        for (key in listOf("abc", "091001", "-1", "0", "")) {
            assertContains(problem(keyed(BaseDataEntity.STUDENT, key)), "key")
        }
        for (key in listOf("a b", "x".repeat(33), "")) {
            assertContains(problem(keyed(BaseDataEntity.BOSS, key)), "key")
        }
        for (key in listOf("jp/total_assault", "JP/total_assault/1", "jp/raid/1", "jp/grand_assault/01")) {
            assertContains(
                problem(Correction(BaseDataEntity.SEASON, key, "terrain", json("\"indoor\""), CorrectionOrigin.FILE)),
                "a season key is region/content/SeasonId",
            )
        }
    }

    // -----------------------------------------------------------------------------------------
    // Stage 2: the merged values
    // -----------------------------------------------------------------------------------------

    @Test
    fun `the sample facts pass stage 2`() {
        for (facts in listOf(student, boss, season)) {
            assertEquals(emptyList(), BaseDataValidator.checkEffective(facts, context), facts.entityKey())
        }
    }

    @Test
    fun `a student's other form must be another student of this run`() {
        val students = ValidationContext(bossKeys = emptySet(), studentIds = setOf(91001, 91002))
        assertEquals(emptyList(), BaseDataValidator.checkEffective(student.copy(linkedStudentId = 91002), students))
        for (linked in listOf(91001, 91003)) {
            assertEquals(
                listOf(Violation(setOf("linkedStudentId"), "linkedStudentId $linked is not another known student")),
                BaseDataValidator.checkEffective(student.copy(linkedStudentId = linked), students),
                "$linked",
            )
        }
    }

    @Test
    fun `a season boss must be a boss of this run`() {
        val violations = BaseDataValidator.checkEffective(season.copy(bossKey = "zulu"), context)
        assertEquals(listOf(Violation(setOf("bossKey"), "bossKey \"zulu\" is not a known boss")), violations)
        assertEquals(emptyList(), BaseDataValidator.checkEffective(season, ValidationContext(setOf("alpha"))))
    }

    @Test
    fun `a season must start before it ends`() {
        for (endsAt in listOf(season.startsAt, season.startsAt.minusSeconds(1))) {
            val violations = BaseDataValidator.checkEffective(season.copy(endsAt = endsAt), context)
            assertEquals(1, violations.size)
            assertEquals(setOf("startsAt", "endsAt"), violations.single().fields)
        }
    }

    @Test
    fun `only a grand assault season has armor types, and always has them`() {
        val emptied = BaseDataValidator.checkEffective(season.copy(armorTypes = emptyMap()), context)
        assertEquals(listOf(Violation(setOf("armorTypes"), "armorTypes is empty for a grand assault season")), emptied)

        val totalAssault = season.copy(key = season.key.copy(content = Content.TOTAL_ASSAULT), armorTypes = emptyMap())
        assertEquals(emptyList(), BaseDataValidator.checkEffective(totalAssault, context))
        val withArmor = totalAssault.copy(armorTypes = mapOf(ArmorType.LIGHT to Difficulty.INSANE))
        assertEquals(
            listOf(Violation(setOf("armorTypes"), "armorTypes must be empty for a total assault season")),
            BaseDataValidator.checkEffective(withArmor, context),
        )
    }

    @Test
    fun `an armor types correction that does not fit the content is rejected`() {
        val emptied = correction(season, "armorTypes", "{}")
        val resolution =
            assertIs<Resolution.Valid<SeasonFacts>>(BaseDataValidator.resolve(season, listOf(emptied), context))
        assertEquals(season, resolution.effective, "the imported armor types stay")
        assertEquals(listOf(emptied), resolution.rejected.map { it.correction })

        val totalAssault = season.copy(key = season.key.copy(content = Content.TOTAL_ASSAULT), armorTypes = emptyMap())
        val added = correction(totalAssault, "armorTypes", "{\"light\": \"insane\"}")
        val rejected =
            assertIs<Resolution.Valid<SeasonFacts>>(BaseDataValidator.resolve(totalAssault, listOf(added), context))
        assertEquals(totalAssault, rejected.effective)
        assertEquals(listOf(added), rejected.rejected.map { it.correction })
    }

    @Test
    fun `typed values still keep their field rules`() {
        val violations =
            BaseDataValidator.checkEffective(
                boss.copy(name = "", terrains = listOf(Terrain.INDOOR, Terrain.INDOOR)),
                context,
            )
        assertEquals(listOf(setOf("name"), setOf("terrains")), violations.map { it.fields })
        assertEquals(1, BaseDataValidator.checkEffective(boss.copy(terrains = emptyList()), context).size)
    }

    // -----------------------------------------------------------------------------------------
    // Both stages
    // -----------------------------------------------------------------------------------------

    @Test
    fun `valid corrections are all applied`() {
        val corrections = listOf(correction(boss, "terrains", "[\"indoor\"]"), correction(boss, "subArmorType", "null"))
        val resolution = assertIs<Resolution.Valid<BossFacts>>(BaseDataValidator.resolve(boss, corrections, context))
        assertEquals(boss.copy(terrains = listOf(Terrain.INDOOR), subArmorType = null), resolution.effective)
        assertEquals(corrections, resolution.applied)
        assertEquals(emptyList(), resolution.rejected)
    }

    @Test
    fun `a stage 1 rejection leaves the other corrections in`() {
        val bad = correction(student, "role", "\"Main\"")
        val good = correction(student, "name", "\"테스트학생01(보정)\"")
        val resolution =
            assertIs<Resolution.Valid<StudentFacts>>(BaseDataValidator.resolve(student, listOf(bad, good), context))
        assertEquals(student.copy(name = "테스트학생01(보정)"), resolution.effective)
        assertEquals(listOf(good), resolution.applied)
        assertEquals(bad, resolution.rejected.single().correction)
        assertContains(resolution.rejected.single().reason, "role is not one of")
    }

    @Test
    fun `a correction to a boss that does not exist is rejected and the imported boss stays`() {
        val missingBoss = correction(season, "bossKey", "\"zulu\"")
        val terrain = correction(season, "terrain", "\"indoor\"")
        val resolution =
            assertIs<Resolution.Valid<SeasonFacts>>(
                BaseDataValidator.resolve(season, listOf(missingBoss, terrain), context),
            )
        assertEquals(season.copy(terrain = Terrain.INDOOR), resolution.effective)
        assertEquals("alpha", resolution.effective.bossKey)
        assertEquals(listOf(terrain), resolution.applied)
        assertEquals(
            listOf(RejectedCorrection(missingBoss, "bossKey \"zulu\" is not a known boss")),
            resolution.rejected,
        )
    }

    @Test
    fun `a correction that breaks the period is rejected and the merge is done again`() {
        val late = correction(season, "startsAt", "\"2030-01-01T00:00:00Z\"")
        val display = correction(season, "seasonDisplay", "\"BETA\"")
        val resolution =
            assertIs<Resolution.Valid<SeasonFacts>>(BaseDataValidator.resolve(season, listOf(late, display), context))
        assertEquals(season.copy(seasonDisplay = "BETA"), resolution.effective)
        assertEquals(listOf(late), resolution.rejected.map { it.correction })
        assertContains(resolution.rejected.single().reason, "is not before endsAt")

        // Moving both ends together is fine.
        val both =
            listOf(
                correction(season, "startsAt", "\"2030-01-01T00:00:00Z\""),
                correction(season, "endsAt", "\"2030-01-07T00:00:00Z\""),
            )
        assertIs<Resolution.Valid<SeasonFacts>>(BaseDataValidator.resolve(season, both, context))
    }

    @Test
    fun `imported values that break a rule make the row invalid`() {
        val orphanSeason = season.copy(bossKey = "zulu")
        val terrain = correction(orphanSeason, "terrain", "\"indoor\"")
        val resolution =
            assertIs<Resolution.Invalid<SeasonFacts>>(BaseDataValidator.resolve(orphanSeason, listOf(terrain), context))
        assertEquals(listOf("bossKey \"zulu\" is not a known boss"), resolution.reasons)
        assertEquals(emptyList(), resolution.rejected)

        val reversed = season.copy(endsAt = season.startsAt.minusSeconds(60))
        // Still after the imported end: rejected, and then the imported values alone are invalid.
        val start = correction(reversed, "startsAt", "\"2020-11-12T00:00:00Z\"")
        val bad = correction(reversed, "terrain", "\"rooftop\"")
        val invalid =
            assertIs<Resolution.Invalid<SeasonFacts>>(BaseDataValidator.resolve(reversed, listOf(start, bad), context))
        assertEquals(1, invalid.reasons.size)
        assertContains(invalid.reasons.single(), "is not before endsAt")
        assertEquals(listOf(bad, start), invalid.rejected.map { it.correction })
    }

    @Test
    fun `a correction can repair imported values`() {
        val orphanSeason = season.copy(bossKey = "zulu")
        val resolution =
            assertIs<Resolution.Valid<SeasonFacts>>(
                BaseDataValidator.resolve(
                    orphanSeason,
                    listOf(correction(orphanSeason, "bossKey", "\"bravo\"")),
                    context,
                ),
            )
        assertEquals("bravo", resolution.effective.bossKey)
    }
}
