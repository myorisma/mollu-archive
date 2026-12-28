package mollu.archive.ranking

import mollu.archive.basedata.Content
import mollu.archive.basedata.Terrain
import tools.jackson.databind.json.JsonMapper
import java.time.LocalDate
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith

/** Matching a manifest raid with our season (plan 5), made-up rows only. */
class RankingSeasonsTest {
    private fun raid(
        season: String = "S7",
        date: String = "2026-11-04",
        internal: String = "EN0023",
        terrains: Set<Terrain> = setOf(Terrain.INDOOR, Terrain.STREET),
        content: Content = Content.TOTAL_ASSAULT,
    ) = ManifestRaid(
        content,
        season,
        LocalDate.parse(date),
        internal,
        terrains,
        "plana",
        "a",
        "b",
        emptyMap(),
        JsonMapper.builder().build().createObjectNode(),
    )

    private val seasons =
        listOf(
            JapanSeason(1, Content.TOTAL_ASSAULT, "7", "nightmare", Terrain.INDOOR, LocalDate.parse("2026-11-04")),
            JapanSeason(2, Content.GRAND_ASSAULT, "BETA", "binah", Terrain.STREET, LocalDate.parse("2023-06-28")),
            JapanSeason(3, Content.TOTAL_ASSAULT, "8", "chesed", Terrain.OUTDOOR, LocalDate.parse("2026-12-02")),
            JapanSeason(4, Content.TOTAL_ASSAULT, "9", "chesed", Terrain.OUTDOOR, LocalDate.parse("2026-12-02")),
        )

    @Test
    fun `kind and start day name the season, and number, boss and terrain are checks`() {
        assertEquals(1, RankingSeasons.match(raid(), seasons).id)
        assertEquals(
            2,
            RankingSeasons
                .match(
                    raid("B1", "2023-06-28", "Binah_Street", setOf(Terrain.STREET), Content.GRAND_ASSAULT),
                    seasons,
                ).id,
        )
    }

    @Test
    fun `no guess when anything does not fit`() {
        fun refused(raid: ManifestRaid) =
            assertFailsWith<RaidRefusedException> { RankingSeasons.match(raid, seasons) }.message
        assertEquals("0 seasons start on 2026-11-05", refused(raid(date = "2026-11-05")))
        assertEquals("0 seasons start on 2026-11-04", refused(raid(content = Content.GRAND_ASSAULT)))
        assertEquals("2 seasons start on 2026-12-02", refused(raid(date = "2026-12-02")))
        assertEquals("number S8 is not our 7", refused(raid(season = "S8")))
        assertEquals("boss 'EN0099' is not in the name map", refused(raid(internal = "EN0099")))
        assertEquals("boss 'Binah' is not our nightmare", refused(raid(internal = "Binah_Indoor")))
        assertEquals("terrain [STREET] has not our indoor", refused(raid(terrains = setOf(Terrain.STREET))))
    }

    @Test
    fun `each beta is tied to its own start day`() {
        val betas =
            seasons +
                JapanSeason(5, Content.GRAND_ASSAULT, "BETA", "binah", Terrain.STREET, LocalDate.parse("2023-07-12"))

        fun beta(
            season: String,
            date: String,
        ) = raid(season, date, "Binah_Street", setOf(Terrain.STREET), Content.GRAND_ASSAULT)

        fun refused(raid: ManifestRaid) =
            assertFailsWith<RaidRefusedException> { RankingSeasons.match(raid, betas) }.message
        assertEquals(5, RankingSeasons.match(beta("B2", "2023-07-12"), betas).id)
        assertEquals("number B2 is not our BETA", refused(beta("B2", "2023-06-28")))
        assertEquals("number B1 is not our BETA", refused(beta("B1", "2023-07-12")))
    }

    @Test
    fun `the platinum rank changes on each border day, not the day before`() {
        fun total(day: String) = RankingSeasons.platinumRank(Content.TOTAL_ASSAULT, LocalDate.parse(day))

        fun grand(day: String) = RankingSeasons.platinumRank(Content.GRAND_ASSAULT, LocalDate.parse(day))
        assertEquals(listOf(10_000, 15_000), listOf(total("2023-02-28"), total("2023-03-01")))
        assertEquals(listOf(15_000, 20_000), listOf(total("2023-08-29"), total("2023-08-30")))
        assertEquals(listOf(15_000, 20_000), listOf(grand("2023-09-12"), grand("2023-09-13")))
    }
}
