package mollu.archive.recruitment

import org.junit.jupiter.api.DynamicTest
import org.junit.jupiter.api.TestFactory
import tools.jackson.databind.JsonNode
import tools.jackson.databind.json.JsonMapper
import kotlin.test.assertEquals

/**
 * The automatic 청휘석 against `recruitment/gem-vectors.json`, the file the screen's port
 * (web/src/recruitmentGems.ts) is checked against too: the server is the reference.
 */
class RecruitmentGemsVectorsTest {
    private val root: JsonNode by lazy {
        val text =
            checkNotNull(javaClass.getResource("/recruitment/gem-vectors.json")) {
                "The test vectors are missing."
            }.readText()
        JsonMapper.builder().build().readTree(text)
    }

    private fun JsonNode.int(name: String): Int = get(name).intValue()

    @TestFactory
    fun periods(): List<DynamicTest> =
        root["periods"].values().map { case ->
            DynamicTest.dynamicTest(case["name"].stringValue()) {
                val periods =
                    case["periods"].values().map { period ->
                        RecruitmentGems.Period(
                            period["banners"].values().map {
                                RecruitmentGems.Banner(it.int("pulls"), it.int("otherTicketPulls"), it.int("freePulls"))
                            },
                        )
                    }
                val expected =
                    case["expect"].values().map {
                        RecruitmentGems.Result(
                            carriedIn = it.int("carriedIn"),
                            ticketsUsed = it.int("ticketsUsed"),
                            mileageEarned = it.int("mileageEarned"),
                            carriedOut = it.int("carriedOut"),
                            leftTickets = it.int("leftTickets"),
                            paidPulls = it.int("paidPulls"),
                            gems = it.int("gems"),
                            paidBelowZero = it["paidBelowZero"].booleanValue(),
                        )
                    }
                assertEquals(expected, RecruitmentGems.periods(periods, case.int("carriedIn")))
            }
        }
}
