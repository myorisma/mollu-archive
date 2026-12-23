package mollu.archive.recruitment

import org.junit.jupiter.api.DynamicTest
import org.junit.jupiter.api.TestFactory
import tools.jackson.databind.JsonNode
import tools.jackson.databind.json.JsonMapper
import kotlin.test.assertEquals

/**
 * The 천장 rule against `recruitment/pity-vectors.json`, the file the screen's port
 * (web/src/recruitmentPity.ts) is checked against too: the server is the reference, and the two
 * cannot drift apart (recruitment record plan 12.7).
 */
class RecruitmentPityVectorsTest {
    private val root: JsonNode by lazy {
        val text =
            checkNotNull(javaClass.getResource("/recruitment/pity-vectors.json")) {
                "The test vectors are missing."
            }.readText()
        JsonMapper.builder().build().readTree(text)
    }

    private fun JsonNode.int(name: String): Int = get(name).intValue()

    @TestFactory
    fun derive(): List<DynamicTest> =
        root["derive"].values().map { case ->
            DynamicTest.dynamicTest(case["name"].stringValue()) {
                val expect = case["expect"]
                val derived = RecruitmentPity.derive(case.int("s"), case.int("n"), case.int("e"), case.int("k"))
                val actual =
                    derived?.let { mapOf("tags" to it.tags.map(PityTag::code), "halfFailures" to it.halfFailures) }
                val expected =
                    if (expect.isNull) {
                        null
                    } else {
                        mapOf(
                            "tags" to expect["tags"].values().map { it.stringValue() },
                            "halfFailures" to expect.int("halfFailures"),
                        )
                    }
                assertEquals(expected, actual)
            }
        }

    @TestFactory
    fun counted(): List<DynamicTest> =
        root["counted"].values().map { case ->
            DynamicTest.dynamicTest(case["name"].stringValue()) {
                val s = case["s"].takeUnless { it.isNull }?.intValue()
                val e = case["e"].takeUnless { it.isNull }?.intValue()
                val byCode = PityTag.entries.associateBy { it.code }
                val tags =
                    case["tags"].values().map { tag ->
                        tag.takeUnless { it.isNull }?.let { byCode[it.stringValue()] }
                    }
                assertEquals(case.int("expect"), RecruitmentPity.countedHalfFailures(s, case.int("n"), e, tags))
            }
        }

    @TestFactory
    fun warnings(): List<DynamicTest> =
        root["warnings"].values().map { case ->
            DynamicTest.dynamicTest(case["name"].stringValue()) {
                val others = case["others"].takeUnless { it.isNull }?.intValue()
                val actual =
                    RecruitmentPity
                        .warnings(case.int("s"), case.int("n"), case.int("e"), case.int("k"), others)
                        .map { it.code.code to it.value }
                val expected =
                    case["expect"].values().map { warning ->
                        warning["code"].stringValue() to warning["value"]?.takeUnless { it.isNull }?.intValue()
                    }
                assertEquals(expected, actual)
            }
        }
}
