package mollu.archive.schedule

import mollu.archive.basedata.ArmorType
import mollu.archive.basedata.Region
import mollu.archive.basedata.Terrain
import org.junit.jupiter.api.Test
import java.time.LocalDateTime
import java.time.OffsetDateTime
import kotlin.test.assertEquals

/**
 * The seasons of the 제약해제결전 and 종합전술시험 pages (plan 2026-12-28-boss-pages-floor-drill,
 * section 5), on made-up rounds: raid ID 1000002 is the anchor of round 30 on each server.
 */
class FloorDrillSeasonsTest {
    private var nextId = 1L

    private fun offset(local: String) = LocalDateTime.parse(local).atOffset(KST)

    private fun observation(
        region: Region,
        details: ScheduleDetails,
        start: String,
        days: Long,
    ) = StoredObservation(
        nextId++,
        region,
        ScheduleJson.kindOf(details),
        "source",
        offset(start),
        offset(start).plusDays(days),
        details,
        OffsetDateTime.now(),
    )

    private fun entry(
        region: EntryRegion,
        details: ScheduleDetails,
        start: String,
        end: String?,
    ) = StoredEntry(
        nextId++,
        "https://example.com/notice",
        region,
        Span(offset(start).toInstant(), end?.let { offset(it).toInstant() }),
        false,
        details,
    )

    private fun raid(id: Int) = MultiFloorRaidDetails(id, Terrain.OUTDOOR, listOf(ArmorType.HEAVY), null)

    private fun drill(
        id: Int?,
        type: DungeonType = DungeonType.SHOOTING,
    ) = TimeAttackDetails(id, type, Terrain.STREET, listOf(ArmorType.LIGHT))

    private fun seasons(
        jp: List<StoredObservation> = emptyList(),
        global: List<StoredObservation> = emptyList(),
        entries: List<StoredEntry> = emptyList(),
        forecast: List<ForecastItem> = emptyList(),
    ) = FloorDrillSeasons(
        ForecastInput(
            now = offset("2027-01-01T12:00").toInstant(),
            events = emptyList(),
            seasons = emptyList(),
            jpObservations = jp,
            globalObservations = global,
            entries = entries,
            backfillFrom = emptyMap(),
            firstRecordDay = null,
            japanOnlyStudents = emptyList(),
        ),
        forecast,
    )

    private fun predicted(
        details: ScheduleDetails,
        start: String,
        season: Int?,
    ) = ForecastItem(
        ForecastGroup.UPCOMING,
        ForecastState.FORECAST,
        ScheduleJson.kindOf(details),
        Span(offset(start).toInstant(), offset(start).plusDays(14).toInstant()),
        false,
        null,
        false,
        details,
        emptyList(),
        emptyList(),
        season = season,
    )

    /** `number: jp id / kr id (예상)` per season, newest first. */
    private fun List<FloorDrillSeason>.lines() =
        map { s ->
            fun id(run: FloorDrillRun?) =
                run?.let { ForecastCalculator.raidId(it.details).toString() + if (it.forecast) " 예상" else "" } ?: "—"
            "${s.season ?: "—"}: ${id(s.jp)} / ${id(s.kr)}"
        }

    @Test
    fun `제약해제결전 counts each server from its round 30, back and forth, and pairs the same numbers`() {
        val result =
            seasons(
                jp =
                    listOf(
                        observation(Region.JP, raid(1000001), "2026-08-12T11:00", 14),
                        observation(Region.JP, raid(1000002), "2026-08-27T11:00", 14),
                        observation(Region.JP, raid(1000003), "2026-09-11T11:00", 14),
                    ),
                global =
                    listOf(
                        observation(Region.GLOBAL, raid(1000001), "2026-11-25T11:00", 14),
                        // The anchor, recorded twice (a moved start): one round.
                        observation(Region.GLOBAL, raid(1000002), "2026-12-09T11:00", 13),
                        observation(Region.GLOBAL, raid(1000002), "2026-12-10T11:00", 12),
                    ),
                // An entry the same as a record is one run, with the entry's dates.
                entries = listOf(entry(EntryRegion.KR, raid(1000001), "2026-11-25T11:00", "2026-12-09T04:00")),
                forecast = listOf(predicted(raid(1000003), "2026-12-23T11:00", 31)),
            ).multiFloorRaids()

        assertEquals(
            listOf("31: 1000003 / 1000003 예상", "30: 1000002 / 1000002", "29: 1000001 / 1000001"),
            result.lines(),
        )
        assertEquals(
            offset("2026-12-09T04:00").toInstant(),
            result
                .last()
                .kr!!
                .span.end,
        )
    }

    @Test
    fun `a gap of more than 7 days stops the count, and a run with no end does not`() {
        val result =
            seasons(
                global =
                    listOf(
                        // Ends 2026-11-01: 8 days before the next start, so the count stops before it.
                        observation(Region.GLOBAL, raid(1000004), "2026-10-18T11:00", 14),
                        observation(Region.GLOBAL, raid(1000001), "2026-11-09T11:00", 30),
                        observation(Region.GLOBAL, raid(1000002), "2026-12-09T11:00", 14),
                    ),
                // No end: no gap to test, so the next round is counted.
                entries = listOf(entry(EntryRegion.KR, raid(1000003), "2026-12-23T11:00", null)),
            ).multiFloorRaids()
        val later =
            seasons(
                entries =
                    listOf(
                        entry(EntryRegion.KR, raid(1000002), "2026-12-09T11:00", null),
                        entry(EntryRegion.KR, raid(1000003), "2027-02-23T11:00", "2027-03-01T11:00"),
                    ),
            ).multiFloorRaids()

        assertEquals(
            listOf("31: — / 1000003", "30: — / 1000002", "29: — / 1000001", "—: — / 1000004"),
            result.lines(),
        )
        assertEquals(listOf("31: — / 1000003", "30: — / 1000002"), later.lines())
    }

    @Test
    fun `runs of one number with other IDs are not paired, and the Japanese run and those beyond lose the number`() {
        val result =
            seasons(
                jp =
                    listOf(
                        observation(Region.JP, raid(1000002), "2026-08-27T11:00", 14),
                        observation(Region.JP, raid(1000005), "2026-09-11T11:00", 14),
                        observation(Region.JP, raid(1000003), "2026-09-26T11:00", 14),
                    ),
                global =
                    listOf(
                        observation(Region.GLOBAL, raid(1000002), "2026-12-09T11:00", 14),
                        observation(Region.GLOBAL, raid(1000004), "2026-12-23T11:00", 14),
                    ),
            ).multiFloorRaids()

        assertEquals(
            listOf("31: — / 1000004", "30: 1000002 / 1000002", "—: 1000003 / —", "—: 1000005 / —"),
            result.lines(),
        )
    }

    @Test
    fun `종합전술시험 numbers a season by its drill ID and pairs the servers' runs of one ID`() {
        val result =
            seasons(
                jp =
                    listOf(
                        observation(Region.JP, drill(8), "2022-09-01T11:00", 7),
                        observation(Region.JP, drill(10), "2022-10-01T11:00", 7),
                        observation(Region.JP, drill(56, DungeonType.ESCORT), "2026-12-01T11:00", 7),
                    ),
                global = listOf(observation(Region.GLOBAL, drill(9), "2023-03-01T11:00", 7)),
                entries =
                    listOf(
                        entry(EntryRegion.KR, drill(8), "2023-02-01T11:00", "2023-02-08T11:00"),
                        // An entry that cannot name its drill: its own season, with no number.
                        entry(EntryRegion.KR, drill(null), "2022-12-01T11:00", "2022-12-08T11:00"),
                    ),
                forecast = listOf(predicted(drill(56, DungeonType.ESCORT), "2027-01-10T11:00", 56)),
            ).drills()

        assertEquals(
            listOf("56: 56 / 56 예상", "10: 10 / —", "9: — / 9", "8: 8 / 8", "—: — / null"),
            result.lines(),
        )
    }
}
