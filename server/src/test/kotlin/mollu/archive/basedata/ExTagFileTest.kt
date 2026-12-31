package mollu.archive.basedata

import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows
import kotlin.test.assertContains
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** Reading the EX step tag file (spec 6.2 "EX 단계 태그"). */
class ExTagFileTest {
    private fun parse(text: String) = ExTagFile.parse(text.toByteArray(), "test file")

    private fun fails(
        text: String,
        message: String,
    ) {
        val error = assertThrows<ExTagFileException> { parse(text) }
        assertContains(error.message.orEmpty(), message)
    }

    /** A good tag entry with some properties replaced by raw JSON, or left out (null). */
    private fun entry(vararg changes: Pair<String, String?>): String {
        val properties =
            linkedMapOf<String, String?>(
                "key" to "\"aris-charge-2\"",
                "studentId" to "10134",
                "seedId" to "\"CH0334Ex04\"",
                "name" to "\"2충전\"",
                "mark" to "\"charge\"",
                "number" to "2",
                "order" to "2",
            )
        changes.forEach { (name, value) -> properties[name] = value }
        return properties.entries
            .filter { it.value != null }
            .joinToString(prefix = "{", postfix = "}") { "\"${it.key}\": ${it.value}" }
    }

    private fun file(vararg entries: String) = entries.joinToString(prefix = "[", postfix = "]")

    private val charge = FileExTagValues("2충전", ExTagMark.CHARGE, 2, null, 2)

    @Test
    fun `the real file holds the first tags of twelve students and reads without errors`() {
        val tags = ExTagFile.read(ExTagFile.DEFAULT_LOCATION)

        assertEquals(25, tags.size)
        assertEquals(12, tags.map { it.studentId }.distinct().size)
        assertEquals(
            FileExTag(
                "mika-swimsuit-mode-on",
                10122,
                "CH0294Ex01",
                FileExTagValues("연사모드 진입", ExTagMark.MODE, null, ExTagModeState.ON, 1),
                enabled = true,
            ),
            tags.single { it.key == "mika-swimsuit-mode-on" },
        )
        val switchOff = tags.single { it.key == "neru-uniform-extra-as-ex" }
        assertEquals(FileExTag("neru-uniform-extra-as-ex", 10111, "CH0280Ex02", null, enabled = false), switchOff)
        // A main EX's own tag has no seed.
        assertNull(tags.single { it.key == "hina-dress-start" }.seedId)
        // Only the aim of 이부키(수영복) takes two targets (spec 6.2 "Number of targets").
        assertEquals(listOf("ibuki-swimsuit-aim"), tags.filter { it.values?.targets == 2 }.map { it.key })
    }

    @Test
    fun `targets is 1 unless set, and only 1 or 2`() {
        assertEquals(1, parse(file(entry())).single().values!!.targets)
        assertEquals(2, parse(file(entry("targets" to "2"))).single().values!!.targets)
        assertEquals(1, parse(file(entry("targets" to "null"))).single().values!!.targets)
        fails(file(entry("targets" to "3")), "targets is not 1 or 2")
        fails(file(entry("targets" to "0")), "targets is not 1 or 2")
        fails(file(entry("targets" to "\"2\"")), "targets is not 1 or 2")
        fails(file(entry("targets" to "2.0")), "targets is not 1 or 2")
    }

    @Test
    fun `a tag entry is read, with the number, the seed and enabled optional`() {
        val expected = FileExTag("aris-charge-2", 10134, "CH0334Ex04", charge, enabled = true)
        assertEquals(listOf(expected), parse(file(entry())))
        assertEquals(listOf(expected.copy(seedId = null)), parse(file(entry("seedId" to null))))
        assertEquals(listOf(expected.copy(seedId = null)), parse(file(entry("seedId" to "null"))))
        assertEquals(
            listOf(expected.copy(values = charge.copy(number = null))),
            parse(file(entry("number" to null))),
        )
        assertEquals(listOf(expected.copy(enabled = false)), parse(file(entry("enabled" to "false"))))
        assertEquals(listOf(expected), parse(file(entry("enabled" to "true"))))
        assertEquals(emptyList(), parse("[]"))
    }

    @Test
    fun `a mode tag has a state and no number, and no other tag has a state`() {
        val mode = entry("mark" to "\"mode\"", "number" to null, "modeState" to "\"off\"")
        assertEquals(
            FileExTagValues("2충전", ExTagMark.MODE, null, ExTagModeState.OFF, 2),
            parse(file(mode)).single().values,
        )
        fails(file(entry("mark" to "\"mode\"", "number" to null)), "a mode tag needs a modeState")
        fails(file(entry("mark" to "\"mode\"", "modeState" to "\"on\"")), "a mode tag has no number")
        fails(file(entry("modeState" to "\"on\"")), "only a mode tag has a modeState")
        fails(file(entry("mark" to "\"mode\"", "number" to null, "modeState" to "\"ON\"")), "unknown modeState")
    }

    @Test
    fun `a switch-off entry has a seed and nothing of a tag`() {
        val off = """{"key": "aris-extra-as-ex", "studentId": 10134, "seedId": "CH0334Ex01", "enabled": false}"""
        assertEquals(listOf(FileExTag("aris-extra-as-ex", 10134, "CH0334Ex01", null, false)), parse(file(off)))

        fails(file("""{"key": "a", "studentId": 1, "seedId": "x"}"""), "no name")
        fails(file("""{"key": "a", "studentId": 1, "seedId": "x", "enabled": true}"""), "no name")
        fails(file("""{"key": "a", "studentId": 1, "enabled": false}"""), "needs a seedId")
        // Any value of a tag makes it a tag entry, which then needs the rest.
        fails(file("""{"key": "a", "studentId": 1, "seedId": "x", "enabled": false, "order": 1}"""), "mark is missing")
    }

    @Test
    fun `every mark is known by its code`() {
        for (mark in ExTagMark.entries) {
            val values =
                parse(
                    file(
                        entry(
                            "mark" to "\"${mark.code}\"",
                            "number" to null,
                            "modeState" to
                                if (mark == ExTagMark.MODE) "\"on\"" else null,
                        ),
                    ),
                ).single().values!!
            assertEquals(mark, values.mark)
        }
        assertEquals(
            listOf("start", "charge", "mode", "designate", "buff", "summon", "strike", "other"),
            ExTagMark.entries.map { it.code },
        )
        fails(file(entry("mark" to "\"hit\"")), "unknown mark \"hit\"")
    }

    @Test
    fun `numbers are 1 to 9`() {
        assertEquals(1, parse(file(entry("number" to "1"))).single().values!!.number)
        assertEquals(9, parse(file(entry("number" to "9"))).single().values!!.number)
        for (number in listOf("0", "10", "1.5", "\"2\"", "true")) {
            fails(file(entry("number" to number)), "number is not a whole number from 1 to 9")
        }
    }

    @Test
    fun `the file is strict`() {
        fails("""{"tags": []}""", "the top level is not a list")
        fails("[", "not valid JSON")
        fails("[] []", "not valid JSON")
        fails(file(entry("extra" to "1")), "unknown property \"extra\"")
        fails("""[{"key": "a", "key": "b"}]""", "not valid JSON")
        fails(file("1"), "not a JSON object")
        fails(file(entry("key" to null)), "key is missing")
        for (key in listOf("\"Aris\"", "\"aris_charge\"", "\"-aris\"", "\"aris--charge\"", "\"aris-\"")) {
            fails(file(entry("key" to key)), "is not lowercase letters and digits joined by hyphens")
        }
        fails(file(entry("studentId" to "\"10134\"")), "studentId is missing or not a whole number")
        fails(file(entry("name" to "\" \"")), "name is empty")
        fails(file(entry("name" to "\"${"가".repeat(101)}\"")), "name is longer than 100 characters")
        fails(file(entry("order" to null)), "order is missing or not a whole number")
        fails(file(entry("seedId" to "1")), "seedId is not text")
        fails(file(entry("enabled" to "\"false\"")), "enabled is not true or false")
    }

    @Test
    fun `a key is used once, and a seed once for each student`() {
        fails(file(entry(), entry("seedId" to "\"other\"")), "[1] repeats the key \"aris-charge-2\"")
        fails(file(entry(), entry("key" to "\"other\"")), "[1] repeats the seed CH0334Ex04 of student 10134")
        // The same seed for another student, and two entries without a seed, are fine.
        assertEquals(
            2,
            parse(file(entry(), entry("key" to "\"other\"", "studentId" to "10135"))).size,
        )
        assertTrue(
            parse(
                file(entry("seedId" to null), entry("key" to "\"other\"", "seedId" to null)),
            ).all { it.seedId == null },
        )
    }
}
