package mollu.archive.tactic

import mollu.archive.tactic.document.TacticJson
import org.junit.jupiter.api.Test
import org.junit.jupiter.params.ParameterizedTest
import org.junit.jupiter.params.provider.ValueSource
import tools.jackson.databind.JsonNode
import kotlin.test.assertEquals

/**
 * The draft checks (plan step 6, section 4 "초안"), without a database. Drafts are read the way
 * the request mapper reads them, so a decimal is a double here as it is in a request.
 */
class TacticDraftCheckTest {
    private fun read(json: String): JsonNode = TacticJson.mapper.readTree(json)

    private fun errors(json: String): List<TacticError> = TacticDraftCheck.errors(read(json))

    @Test
    fun `a half-filled draft with unknown items and wrong values passes`() {
        assertEquals(
            emptyList(),
            errors(
                """{"tactic":{"document":{"parties":[{"members":[{"slot":"striker9","studentId":"x"}]}]}},"extra":[1,6.50,true,null]}""",
            ),
        )
        assertEquals(emptyList(), errors("{}"))
    }

    @ParameterizedTest
    @ValueSource(strings = ["[]", "null", "\"text\"", "1", "true"])
    fun `a draft that is not an object is refused at the draft`(json: String) {
        assertEquals(listOf(TacticError(TacticReason.INVALID_VALUE, "/draft")), errors(json))
    }

    @Test
    fun `U+0000 and unpaired surrogates are refused in texts and keys`() {
        assertEquals(listOf(TacticError(TacticReason.INVALID_TEXT, "/draft/a/0")), errors("""{"a":["x\u0000"]}"""))
        assertEquals(listOf(TacticError(TacticReason.INVALID_TEXT, "/draft/a")), errors("""{"a":"\ud800"}"""))
        assertEquals(listOf(TacticError(TacticReason.INVALID_TEXT, "/draft/k\u0000")), errors("""{"k\u0000":1}"""))
        // Control characters other than U+0000 are no concern of the draft's.
        assertEquals(emptyList(), errors("""{"a":"line\nbell\u0007","b":"👍"}"""))
    }

    @Test
    fun `paths escape keys as JSON Pointer tokens`() {
        assertEquals(listOf(TacticError(TacticReason.INVALID_TEXT, "/draft/a~1b~0c")), errors("""{"a/b~c":"\u0000"}"""))
    }

    @ParameterizedTest
    @ValueSource(strings = ["1e40", "1e400", "-1e400", "1e-40", "1e-320", "1e33"])
    fun `numbers that would not read back are refused`(number: String) {
        assertEquals(listOf(TacticError(TacticReason.NUMBER_OUT_OF_RANGE, "/draft/x/0")), errors("""{"x":[$number]}"""))
    }

    @ParameterizedTest
    @ValueSource(strings = ["1e31", "-1e30", "6.50", "12345678901234567890123456789012", "0.1", "1e-29"])
    fun `numbers of up to 32 characters without an exponent pass`(number: String) {
        assertEquals(emptyList(), errors("""{"x":$number}"""))
    }

    @Test
    fun `the size is measured in the shape jsonb gives back`() {
        // 1e31 is 4 characters in the request and 32 in jsonb: far below the limit as written,
        // far above it as stored.
        val count = 40_000
        val json = "{\"x\":[" + List(count) { "1e31" }.joinToString(",") + "]}"
        val node = read(json)
        check(TacticJson.mapper.writeValueAsString(node).length < TacticLimits.DRAFT_LENGTH)
        check(TacticJson.storedLength(node) > TacticLimits.DRAFT_LENGTH)
        assertEquals(listOf(TacticError(TacticReason.TOO_LARGE, "/draft")), errors(json))

        val zeros = read("{\"x\":[" + List(100_000) { "0" }.joinToString(",") + "]}")
        assertEquals(emptyList(), TacticDraftCheck.errors(zeros))
    }
}
