package mollu.archive.basedata

import mollu.archive.basedata.schaledb.OptionalFile
import mollu.archive.basedata.schaledb.SchaleDbFiles
import mollu.archive.basedata.schaledb.SchaleDbFixtures
import mollu.archive.basedata.schaledb.SchaleDbParser
import mollu.archive.basedata.schaledb.SchaleDbSource
import mollu.archive.basedata.schaledb.copy
import mollu.archive.jooq.tables.references.OPERATION_FLAGS
import mollu.archive.jooq.tables.references.STUDENTS
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.extension.ExtendWith
import org.springframework.boot.test.system.CapturedOutput
import org.springframework.boot.test.system.OutputCaptureExtension
import tools.jackson.databind.node.ObjectNode
import java.time.OffsetDateTime
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

/**
 * The import writes the student detail (spec 6.2, 11.1; Step 12 plan A4, A7) from the made-up files:
 * the columns and `detail`, the `game_text_hidden` kinds, and the stored data kept when an optional
 * file is missing.
 */
@ExtendWith(OutputCaptureExtension::class)
class StudentDetailImportTest : BaseDataDbTest() {
    private val files: SchaleDbFiles = SchaleDbFixtures.files(students = "students-detail.min.json")

    private fun source(files: SchaleDbFiles) = SchaleDbSource { files }

    private fun run(files: SchaleDbFiles = this.files): ImportResult =
        importerWith().run(ImportTrigger.COMMAND, source(files))

    private fun row(id: Int) = dsl.selectFrom(STUDENTS).where(STUDENTS.ID.eq(id)).fetchSingle()

    private fun stored(id: Int): StudentDetail = StudentDetailJson.read(assertNotNull(row(id).detail).data())

    private fun hide(kind: GameTextKind) {
        dsl
            .insertInto(OPERATION_FLAGS)
            .set(OPERATION_FLAGS.FLAG, GAME_TEXT_HIDDEN)
            .set(OPERATION_FLAGS.SCOPE, kind.code)
            .set(OPERATION_FLAGS.SET_AT, OffsetDateTime.now())
            .execute()
    }

    /** [files] without student 91001: its row stays, so only the clearing can change it. */
    private fun without91001(): SchaleDbFiles {
        val students = SchaleDbParser.mapper.readTree(files.students) as ObjectNode
        students.remove("91001")
        return files.copy(students = SchaleDbParser.mapper.writeValueAsBytes(students))
    }

    private val parsed = SchaleDbParser("https://schaledb.example.invalid").parse(files)

    private fun parsedDetail(id: Int) =
        parsed.students.items
            .single { it.id == id }
            .detail!!

    private fun StudentDetailText.of(kind: GameTextKind): Any? =
        when (kind) {
            GameTextKind.SKILLS -> skills
            GameTextKind.WEAPON -> weapon
            GameTextKind.PROFILE -> profile
            GameTextKind.EQUIPMENT -> equipment
            GameTextKind.GEAR -> gear
            GameTextKind.GIFTS -> gifts
        }

    @Test
    fun `the columns and the detail are written for every student, and source keeps no game text`() {
        val result = run()

        assertEquals(ImportResult.EXIT_OK, result.exitCode, result.errorMessage)
        val student = row(91001)
        val expected = parsedDetail(91001)
        assertEquals("FakeSchool", student.school)
        assertEquals("FakeClub", student.club)
        assertEquals("SG", student.weaponType)
        assertEquals(
            listOf<Short?>(0, 4, null),
            listOf(student.streetAdaptation, student.outdoorAdaptation, student.indoorAdaptation),
        )
        assertEquals(listOf<Int?>(91002, 91003), student.favorAlts?.toList())
        assertEquals("가짜성", student.familyName)
        assertNull(row(91003).familyName, "a blank family name is stored empty")
        assertEquals(expected.detail, stored(91001))
        assertFalse("가짜" in student.source!!.data(), "no game text in the facts snapshot")
        assertEquals(0, dsl.fetchCount(STUDENTS, STUDENTS.DETAIL.isNull), "every student has a detail")
        assertNull(row(91002).school)
    }

    @Test
    fun `each game_text_hidden kind writes none and clears the stored text of that kind only`() {
        for (kind in GameTextKind.entries) {
            dsl.deleteFrom(OPERATION_FLAGS).execute()
            run()
            assertNotNull(stored(91001).text.of(kind), "$kind is there before the flag")

            hide(kind)
            // 91001 is not in this run: only the clearing reaches its stored text.
            run(without91001())
            val cleared = stored(91001)
            assertNull(cleared.text.of(kind), "$kind cleared")
            assertEquals(parsedDetail(91001).detail.withoutText(setOf(kind)), cleared, "$kind: the rest stays")

            // In the run: the import writes none of it.
            run()
            assertEquals(parsedDetail(91001).detail.withoutText(setOf(kind)), stored(91001), "$kind not written")
        }
        dsl.deleteFrom(OPERATION_FLAGS).execute()
        run()
        assertEquals(parsedDetail(91001).detail, stored(91001), "back after the flag is off")
    }

    @Test
    fun `without the equipment file the stored equipment tiers and names stay`(output: CapturedOutput) {
        run()
        val before = stored(91001)

        val result = run(files.copy(equipment = OptionalFile.Unavailable("refused")))

        assertEquals(ImportResult.EXIT_ATTENTION, result.exitCode, result.errorMessage)
        assertTrue("ERROR" in output.out.lines().single { "student_detail/equipment" in it && "refused" in it })
        assertTrue(
            result.details!!
                .schedule.problems
                .any { it.source == "student_detail/equipment" },
        )
        assertEquals(before, stored(91001))
        assertTrue(
            before.equipment
                .first()
                .tiers
                .isNotEmpty(),
        )

        // A readable file does replace them.
        run(files.copy(equipment = SchaleDbFixtures.optional("variants/equipment-changed.min.json")))
        assertEquals(
            listOf(listOf(999, 999)),
            stored(91001)
                .equipment
                .first()
                .tiers
                .single()
                .statValues,
        )
    }

    @Test
    fun `an items file without gifts keeps the stored gifts, with one ERROR line`(output: CapturedOutput) {
        run()
        val before = stored(91001)

        run(files.copy(items = SchaleDbFixtures.text("""{"1": {"Id": 1, "Category": "Coin", "Name": "x"}}""")))

        assertEquals(before.favoriteGifts, stored(91001).favoriteGifts)
        assertEquals(before.text.gifts, stored(91001).text.gifts)
        assertEquals(1, output.out.lines().count { "ERROR" in it && "student_detail/gifts" in it })
        assertTrue(output.out.lines().any { "data student_detail/gifts could not be read, the rest was applied" in it })
        assertTrue(output.out.lines().none { "schedule data student_detail" in it })
    }

    @Test
    fun `without the items file each student keeps its stored gifts`() {
        run()
        val before = stored(91001)
        assertTrue(before.favoriteGifts.isNotEmpty())

        run(files.copy(items = OptionalFile.Unavailable("refused")))

        assertEquals(before.favoriteGifts, stored(91001).favoriteGifts)
        assertEquals(before.text.gifts, stored(91001).text.gifts)
    }

    @Test
    fun `without a usable localization file each student keeps its stored club name`() {
        run()
        assertEquals("가짜동아리", stored(91001).clubName)
        assertNull(stored(91002).clubName)

        run(files.copy(localization = OptionalFile.Unavailable("refused")))

        assertEquals("가짜동아리", stored(91001).clubName)
    }

    @Test
    fun `a localization file without a Club map keeps the stored club names, with one ERROR line`(
        output: CapturedOutput,
    ) {
        run()

        val result =
            run(
                files.copy(
                    localization =
                        SchaleDbFixtures.text(
                            """{"EventName": {"901": "테스트이벤트하나", "902": "테스트이벤트둘", "10901": "테스트이벤트하나(복각)"}}""",
                        ),
                ),
            )

        assertEquals(ImportResult.EXIT_ATTENTION, result.exitCode, result.errorMessage)
        assertEquals("가짜동아리", stored(91001).clubName)
        assertEquals(1, output.out.lines().count { "ERROR" in it && "student_detail/clubs" in it })
        assertTrue(output.out.lines().any { "data student_detail/clubs could not be read, the rest was applied" in it })
    }

    @Test
    fun `a changed club code does not keep the old club name when the names were not read`() {
        run()
        assertEquals("가짜동아리", stored(91001).clubName)
        dsl
            .update(STUDENTS)
            .set(STUDENTS.CLUB, "OldClub")
            .where(STUDENTS.ID.eq(91001))
            .execute()

        run(files.copy(localization = OptionalFile.Unavailable("refused")))

        assertEquals("FakeClub", row(91001).club)
        assertNull(stored(91001).clubName)
    }

    @Test
    fun `the run logs one summary line counted from the database`(output: CapturedOutput) {
        run()

        // 91001 alone has the fields; its indoor 9 is no aptitude. Tiers: Shoes 2, Bag 1.
        val line =
            "Student detail: 20 students, detail 20, school 1, adaptations 0, favor_alts 1; " +
                "equipment tiers 3, gifts 3"
        assertTrue(line in output.out)
    }
}
