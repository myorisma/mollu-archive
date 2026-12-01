package mollu.archive.basedata

import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows
import tools.jackson.databind.json.JsonMapper
import tools.jackson.databind.node.NullNode
import kotlin.test.assertContains
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

class CorrectionsFileTest {
    private val json = JsonMapper.builder().build()

    private fun parse(text: String) = CorrectionsFile.parse(text.toByteArray(), "test file")

    private fun fails(
        text: String,
        message: String,
    ) {
        val error = assertThrows<CorrectionsFileException> { parse(text) }
        assertContains(error.message.orEmpty(), message)
    }

    private fun entry(body: String) = """{"corrections": [$body]}"""

    @Test
    fun `the real corrections file passes the format and the allow lists`() {
        val corrections = CorrectionsFile.read(CorrectionsFile.DEFAULT_LOCATION)
        assertTrue(corrections.isNotEmpty())
        for (correction in corrections) {
            assertNull(BaseDataValidator.checkCorrection(correction), correction.toString())
            assertEquals(CorrectionOrigin.FILE, correction.origin)
        }

        val nightmare = corrections.single { it.entity == BaseDataEntity.BOSS && it.entityKey == "nightmare" }
        assertEquals("terrains", nightmare.field)
        assertEquals(json.readTree("""["indoor"]"""), nightmare.value)
        assertEquals("spec 5: season label is indoor", nightmare.note)

        // Spec 5 "시즌", 14 item 63: the three swapped early total assault seasons.
        assertEquals(
            mapOf(
                "global/total_assault/4" to "jp/total_assault/7",
                "global/total_assault/19" to "jp/total_assault/23",
                "global/total_assault/48" to "jp/total_assault/52",
            ),
            corrections
                .filter(SeasonPairing::isPairingCorrection)
                .associate { it.entityKey to SeasonPairing.target(it).toString() },
        )
    }

    @Test
    fun `the real corrections file says that it takes facts only`() {
        val bytes =
            checkNotNull(javaClass.classLoader.getResourceAsStream("base-data/corrections.json")).use { it.readBytes() }
        val comment = json.readTree(bytes).get("_comment").stringValue()
        assertContains(comment, "Facts only")
        assertContains(comment, "never put original game texts here")
    }

    @Test
    fun `the test corrections file reads and passes stage 1`() {
        val corrections = CorrectionsFile.read("classpath:basedata/corrections-test.json")
        assertEquals(
            listOf(
                "student 91001 name",
                "boss alpha subArmorType",
                "season jp/total_assault/3 bossKey",
                "student 99999 name",
            ),
            corrections.map { it.toString() },
        )
        assertEquals(NullNode.instance, corrections[1].value)
        for (correction in corrections) {
            assertNull(BaseDataValidator.checkCorrection(correction), correction.toString())
        }
    }

    @Test
    fun `an entry becomes a correction with origin file`() {
        val corrections =
            parse(
                """
                {"_comment": "facts only", "corrections": [
                  {"entity": "student", "key": "91001", "field": "name", "value": "테스트학생01(보정)"},
                  {"entity": "boss", "key": "alpha", "field": "subArmorType", "value": null, "note": null}
                ]}
                """.trimIndent(),
            )
        assertEquals(
            listOf(
                Correction(
                    BaseDataEntity.STUDENT,
                    "91001",
                    "name",
                    json.readTree("\"테스트학생01(보정)\""),
                    CorrectionOrigin.FILE,
                ),
                Correction(BaseDataEntity.BOSS, "alpha", "subArmorType", NullNode.instance, CorrectionOrigin.FILE),
            ),
            corrections,
        )
        assertEquals(emptyList(), parse("""{"corrections": []}"""))
    }

    @Test
    fun `a field that does not fit is not a file error`() {
        // Stage 1 is checked per correction by the import, so that one bad entry fails alone.
        val corrections = parse(entry("""{"entity": "student", "key": "91001", "field": "nickname", "value": 5}"""))
        assertContains(BaseDataValidator.checkCorrection(corrections.single()).orEmpty(), "unknown student field")
    }

    @Test
    fun `a file that is not a corrections file fails as a whole`() {
        fails("""{"corrections": [""", "not valid JSON")
        fails("""{"corrections": []} {}""", "not valid JSON")
        fails("""[]""", "the top level is not a JSON object")
        fails("""{}""", "corrections is missing or not a list")
        fails("""{"corrections": {}}""", "corrections is missing or not a list")
        fails("""{"corrections": [], "comment": "x"}""", "unknown property \"comment\"")
        fails("""{"_comment": ["x"], "corrections": []}""", "_comment is not text")
        fails("""{"corrections": [], "corrections": []}""", "not valid JSON")
    }

    @Test
    fun `an entry that does not fit the table fails the file`() {
        fails(entry("""42"""), "corrections[0]: not a JSON object")
        fails(
            entry("""{"entity": "student", "key": "91001", "field": "name", "value": "x", "origin": "admin"}"""),
            "unknown property \"origin\"",
        )
        fails(
            entry("""{"entity": "teacher", "key": "1", "field": "name", "value": "x"}"""),
            "unknown entity \"teacher\"",
        )
        fails(
            entry("""{"entity": "student", "key": 91001, "field": "name", "value": "x"}"""),
            "key is missing or not text",
        )
        fails(entry("""{"entity": "student", "field": "name", "value": "x"}"""), "key is missing or not text")
        fails(entry("""{"entity": "student", "key": "91001", "value": "x"}"""), "field is missing or not text")
        fails(entry("""{"entity": "student", "key": "91001", "field": "name"}"""), "value is missing")
        fails(
            entry("""{"entity": "boss", "key": "${"k".repeat(65)}", "field": "name", "value": "x"}"""),
            "key is longer than 64 characters",
        )
        fails(
            entry("""{"entity": "boss", "key": "alpha", "field": "${"f".repeat(33)}", "value": "x"}"""),
            "field is longer than 32 characters",
        )
        fails(
            entry("""{"entity": "boss", "key": "alpha", "field": "name", "value": "x", "note": 1}"""),
            "note is not text",
        )
        fails(
            entry(
                """{"entity": "boss", "key": "alpha", "field": "name", "value": "x", "note": "${"n".repeat(501)}"}""",
            ),
            "note is longer than 500 characters",
        )
        fails(
            entry("""{"entity": "boss", "key": "alpha", "field": "name", "value": "x", "value": "y"}"""),
            "not valid JSON",
        )
    }

    @Test
    fun `the same entity, key and field twice fails the file`() {
        fails(
            entry(
                """
                {"entity": "boss", "key": "alpha", "field": "name", "value": "x"},
                {"entity": "boss", "key": "alpha", "field": "name", "value": "y"}
                """.trimIndent(),
            ),
            "corrections[1] repeats boss alpha name",
        )
        // Different fields of one row are fine.
        assertEquals(
            2,
            parse(
                entry(
                    """
                    {"entity": "boss", "key": "alpha", "field": "name", "value": "x"},
                    {"entity": "boss", "key": "alpha", "field": "subArmorType", "value": null}
                    """.trimIndent(),
                ),
            ).size,
        )
    }

    @Test
    fun `a file that does not exist fails`() {
        val error = assertThrows<CorrectionsFileException> { CorrectionsFile.read("classpath:basedata/nothing.json") }
        assertContains(error.message.orEmpty(), "cannot be read")
    }
}
