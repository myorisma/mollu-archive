package mollu.archive.basedata

import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows
import org.springframework.core.io.ByteArrayResource
import java.time.LocalDate
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/** The hand-kept rank reward file (spec 4.1 "순위 보상 data, kept by hand"). */
class RankRewardsFileTest {
    private fun read(json: String) = RankRewardsFile.read(ByteArrayResource(json.toByteArray()))

    private fun table(grades: String) =
        """{"tables": [{"content": "total_assault", "server": "kr", "notice": "1", "noticeDate": "2024-07-29", "grades": [$grades]}]}"""

    private fun grade(
        grade: String,
        extra: String = "",
    ) =
        """{"grade": "$grade", "fromRank": 1, "toRank": 2, "rewards": [{"kind": "Item", "id": 7, "amount": 5$extra}], "trophies": ["bronze"]}"""

    private val four = listOf("platinum", "gold", "silver", "bronze")

    @Test
    fun `the file in the JAR has the four tables, the Korean bands and the notices' amounts`() {
        val tables = RankRewardsFile.tables

        assertEquals(
            listOf(
                Content.TOTAL_ASSAULT to RankServer.KR,
                Content.TOTAL_ASSAULT to RankServer.JP,
                Content.GRAND_ASSAULT to RankServer.KR,
                Content.GRAND_ASSAULT to RankServer.JP,
            ),
            tables.map { it.content to it.server },
        )
        val kr = tables.first()
        assertEquals("2612350", kr.notice)
        assertEquals(LocalDate.of(2024, 7, 29), kr.noticeDate)
        assertEquals(
            listOf(1 to 12_000, 12_001 to 55_000, 55_001 to 100_000, 100_001 to null),
            kr.grades.map { it.fromRank to it.toRank },
        )
        assertEquals(
            listOf(
                RankReward(RewardKind.CURRENCY, 3, 1200, false),
                RankReward(RewardKind.ITEM, 9, 300, false),
                RankReward(RewardKind.ITEM, 7, 575, false),
            ),
            kr.grades.first().rewards,
        )
        assertEquals(RaidGrade.entries, kr.grades.first().trophies, "플래티넘 gets its own and each lower trophy")
        assertEquals(listOf(RaidGrade.BRONZE), kr.grades.last().trophies)
        assertTrue(
            tables[2].grades.all { g ->
                g.rewards.single { it.id == 6999 }.expires
            },
            "the ticket has an end date",
        )
        assertTrue(tables[3].grades.all { it.fromRank == null && it.toRank == null }, "Japan 대결전: 확인 안 됨")
    }

    @Test
    fun `a good table reads, and anything off fails the whole file`() {
        val good = read(table(four.joinToString { grade(it) }))
        assertEquals(four, good.single().grades.map { it.grade.code })

        val bad =
            listOf(
                table(four.drop(1).joinToString { grade(it) }) to "grades",
                table(four.reversed().joinToString { grade(it) }) to "grades",
                table(four.joinToString { grade(it, ", \"note\": 1") }) to "unknown property note",
                table(four.joinToString { grade(it, ", \"expires\": 1") }) to "expires",
                table(four.joinToString { grade(it).replace("\"Item\"", "\"Pet\"") }) to "unknown value Pet",
                table(four.joinToString { grade(it).replace("\"toRank\": 2", "\"toRank\": 0") }) to "toRank",
                table(four.joinToString { grade(it).replace("\"fromRank\": 1", "\"fromRank\": null") }) to "toRank",
                table(four.joinToString { grade(it) }).replace("2024-07-29", "soon") to "noticeDate",
                table(four.joinToString { grade(it) }).replace("[{\"content\"", "[{\"x\": 1, \"content\"") to "unknown",
                """{"tables": [${table(
                    four.joinToString { grade(it) },
                ).removePrefix("{\"tables\": [").removeSuffix("]}")}, """ +
                    """${table(
                        four.joinToString { grade(it) },
                    ).removePrefix("{\"tables\": [").removeSuffix("]}")}]}""" to
                    "twice",
                "{" to "JSON",
            )
        for ((json, words) in bad) {
            val e = assertThrows<RankRewardsFileException>(json) { read(json) }
            assertTrue(words in e.message.orEmpty(), "${e.message} for $json")
        }
    }
}
