package mollu.archive.schedule

import mollu.archive.basedata.ArmorType
import mollu.archive.basedata.Region
import mollu.archive.basedata.Terrain
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.extension.ExtendWith
import org.springframework.boot.test.system.CapturedOutput
import org.springframework.boot.test.system.OutputCaptureExtension
import java.time.Duration
import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.OffsetDateTime
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

/**
 * The forecast against hand-worked values (plan section 8): pairing, lag, borrowed lag, forecast
 * dates, the 14 and 30 days of the lag check, the safeguard, the groups and their boundaries, late
 * forecasts, the empty period and the event pickups. Times are KST; day counts are written out in
 * the comments.
 */
@ExtendWith(OutputCaptureExtension::class)
class ForecastCalculatorTest {
    // -----------------------------------------------------------------------------------------
    // Events and the lag
    // -----------------------------------------------------------------------------------------

    @Test
    fun `events pair by run, the latest pair gives the lag, and Japan runs after it are forecast`() {
        val result =
            calculate(
                now = kst("2027-01-10T12:00"),
                events =
                    listOf(
                        // Japan 08-01 → Korea 11-14: 105 days (not the latest pair).
                        run(100, jp = "2026-08-01T11:00", global = "2026-11-14T11:00"),
                        // Japan only, before the run paired with Korea's last round: not forecast.
                        run(99, jp = "2026-08-20T11:00"),
                        // Japan 09-01 → Korea 12-11: 101 days.
                        run(101, jp = "2026-09-01T11:00", global = "2026-12-11T11:00"),
                        // Korea's last round: Japan 09-10 → Korea 12-20, 101 days. Open now.
                        run(104, jp = "2026-09-10T11:00", global = "2026-12-20T11:00", globalDays = 28),
                        // 09-20 + 101 days = 12-30, ends 01-13: its start passed, so it is late.
                        run(102, jp = "2026-09-20T11:00"),
                        // 10-10 + 101 days = 01-19.
                        run(103, jp = "2026-10-10T11:00"),
                    ),
            )

        assertEquals(
            listOf(
                Triple(ForecastGroup.ONGOING, 104, kst("2026-12-20T11:00")),
                Triple(ForecastGroup.UPCOMING, 102, kst("2026-12-30T11:00")),
                Triple(ForecastGroup.UPCOMING, 103, kst("2027-01-19T11:00")),
            ),
            result.items.map { Triple(it.group, (it.details as EventDetails).eventId, it.span!!.start) },
        )
        val late = result.items[1]
        assertEquals(ForecastState.FORECAST, late.state)
        assertTrue(late.late)
        assertEquals(kst("2027-01-13T11:00"), late.span!!.end)
        assertEquals(kst("2026-09-20T11:00"), late.jpStart)
        assertEquals(ForecastState.CONFIRMED, result.items[0].state)
        assertEquals(false, result.items[2].late)
        assertEquals(emptyList(), result.hiddenKinds)
    }

    @Test
    fun `an event without an end stays 14 days in Korea, and its Japan forecast has no end`() {
        val events =
            listOf(
                // A conquest event SchaleDB gives no end: Japan 09-10 → Korea 12-20, 101 days.
                EventRun(
                    854,
                    EventRunType.FIRST,
                    Span(kst("2026-09-10T11:00"), null),
                    Span(kst("2026-12-20T11:00"), null),
                ),
                // Japan only, no end: 10-01 + 101 days = 01-10, still without an end.
                EventRun(855, EventRunType.FIRST, Span(kst("2026-10-01T11:00"), null), null),
            )

        fun at(now: String) = calculate(now = kst(now), events = events).items

        val open = at("2027-01-03T10:59")
        assertEquals(
            listOf(
                Triple(ForecastGroup.ONGOING, kst("2026-12-20T11:00"), null),
                Triple(ForecastGroup.UPCOMING, kst("2027-01-10T11:00"), null),
            ),
            open.map { Triple(it.group, it.span!!.start, it.span!!.end) },
        )
        // 12-20 + 14 days: it has left 진행 중.
        assertEquals(listOf(855), at("2027-01-03T11:00").map { (it.details as EventDetails).eventId })
    }

    @Test
    fun `a run's confirmed entry shows instead of its record, and an unnamed one hides overlapping forecasts`() {
        val events =
            listOf(
                run(101, jp = "2026-09-01T11:00", global = "2026-12-11T11:00"),
                // 101 days: 2026-12-30 to 2027-01-13.
                run(102, jp = "2026-09-20T11:00"),
                // 101 days: 2027-01-19 to 2027-02-02.
                run(103, jp = "2026-10-10T11:00"),
            )
        val named =
            entry(
                EventDetails(101, EventRunType.FIRST),
                "2026-12-11T11:00",
                "2026-12-25T11:00",
                afterMaintenance = true,
            )
        val unnamed = entry(EventDetails(null, EventRunType.FIRST), "2027-01-19T11:00", "2027-02-02T11:00")

        val result = calculate(now = kst("2026-12-12T12:00"), events = events, entries = listOf(named, unnamed))

        val rows = result.items.map { Triple(it.state, (it.details as EventDetails).eventId, it.afterMaintenance) }
        assertEquals(
            listOf(
                Triple(ForecastState.CONFIRMED, 101, true),
                Triple(ForecastState.FORECAST, 102, false),
                Triple(ForecastState.CONFIRMED, null, false),
            ),
            rows,
        )
    }

    // -----------------------------------------------------------------------------------------
    // Total assault and grand assault
    // -----------------------------------------------------------------------------------------

    @Test
    fun `an assault pairs as the import paired it, and a confirmed season pairs by order`() {
        val seasons =
            listOf(
                season(1, jp = true, TotalAssaultDetails("binah", Terrain.STREET), "2026-09-01T11:00"),
                season(2, jp = true, TotalAssaultDetails("hod", Terrain.OUTDOOR), "2026-10-01T11:00"),
                season(3, jp = true, TotalAssaultDetails("shiro", Terrain.INDOOR), "2026-11-01T11:00"),
                // Paired with Japanese season 1: 09-01 → 12-10, 100 days.
                season(
                    11,
                    jp = false,
                    TotalAssaultDetails("binah", Terrain.STREET),
                    "2026-12-10T11:00",
                    jpSeasonId = 1,
                ),
            )

        val before = calculate(now = kst("2026-12-31T12:00"), seasons = seasons)
        // 10-01 + 100 days = 01-09; 11-01 + 100 days = 02-09.
        assertEquals(
            listOf(kst("2027-01-09T11:00"), kst("2027-02-09T11:00")),
            before.items.filter { it.state == ForecastState.FORECAST }.map { it.span!!.start },
        )

        // A confirmed season the global schedule lacks pairs with the next Japanese one: 10-01 →
        // 01-20 is 111 days, so season 3 comes 11-01 + 111 days = 02-20.
        val confirmed = entry(TotalAssaultDetails("hod", Terrain.OUTDOOR), "2027-01-20T11:00", "2027-01-27T11:00")
        val after = calculate(now = kst("2027-01-21T12:00"), seasons = seasons, entries = listOf(confirmed))
        assertEquals(
            listOf(
                Triple(ForecastGroup.ONGOING, ForecastState.CONFIRMED, kst("2027-01-20T11:00")),
                Triple(ForecastGroup.UPCOMING, ForecastState.FORECAST, kst("2027-02-20T11:00")),
            ),
            after.items.map { Triple(it.group, it.state, it.span!!.start) },
        )

        // A confirmed season that is not the next Japanese one breaks the order: hidden (4.5).
        val wrong = entry(TotalAssaultDetails("shiro", Terrain.INDOOR), "2027-01-20T11:00", "2027-01-27T11:00")
        val hidden = calculate(now = kst("2027-01-21T12:00"), seasons = seasons, entries = listOf(wrong))
        assertEquals(listOf(ScheduleKind.TOTAL_ASSAULT), hidden.hiddenKinds)
        assertEquals(listOf(ForecastState.CONFIRMED), hidden.items.map { it.state })
    }

    /** Spec 8 v1.185: the Global number of a Korean round, then +1 for each later round. */
    @Test
    fun `an assault's season is the Global number, and each later round one more`() {
        val seasons =
            listOf(
                season(1, jp = true, TotalAssaultDetails("binah", Terrain.STREET), "2026-09-01T11:00"),
                season(2, jp = true, TotalAssaultDetails("hod", Terrain.OUTDOOR), "2026-10-01T11:00"),
                season(3, jp = true, TotalAssaultDetails("shiro", Terrain.INDOOR), "2026-11-01T11:00"),
                season(
                    11,
                    jp = false,
                    TotalAssaultDetails("binah", Terrain.STREET),
                    "2026-12-10T11:00",
                    jpSeasonId = 1,
                    display = 88,
                ),
            )

        val before = calculate(now = kst("2026-12-12T12:00"), seasons = seasons)
        assertEquals(listOf(88, 89, 90), before.items.map { it.season })

        // A confirmed round not in the Global data yet counts on from the last number.
        val confirmed = entry(TotalAssaultDetails("hod", Terrain.OUTDOOR), "2027-01-20T11:00", "2027-01-27T11:00")
        val after = calculate(now = kst("2027-01-21T12:00"), seasons = seasons, entries = listOf(confirmed))
        assertEquals(listOf(89, 90), after.items.map { it.season })

        // A Global number that is not a number ("BETA"): no number, and none counted from it.
        val beta = seasons.map { if (it.id == 11L) it.copy(display = null) else it }
        assertEquals(
            listOf(null, null, null),
            calculate(now = kst("2026-12-12T12:00"), seasons = beta).items.map { it.season },
        )

        // After a number, a Korean round without one has none, and the count goes on from the number.
        val later =
            seasons +
                season(
                    12,
                    jp = false,
                    TotalAssaultDetails("hod", Terrain.OUTDOOR),
                    "2026-12-17T11:00",
                    jpSeasonId = 2,
                    display = null,
                )
        assertEquals(
            listOf(88, null, 89),
            calculate(now = kst("2026-12-12T12:00"), seasons = later).items.map { it.season },
        )
    }

    /** Review of PR 226: the source ID is the record's when the entry has none (entries may leave it out). */
    @Test
    fun `a multi floor raid entry without an ID counts by its record, and an ID-less round has no number`() {
        fun idless(
            terrain: Terrain,
            armor: ArmorType,
        ) = MultiFloorRaidDetails(null, terrain, listOf(armor), null)
        val result =
            calculate(
                now = kst("2026-12-10T12:00"),
                globalObservations =
                    listOf(
                        observation(
                            Region.GLOBAL,
                            raid(1000002, Terrain.STREET, ArmorType.LIGHT),
                            "2026-12-09T11:00",
                            7,
                        ),
                    ),
                entries =
                    listOf(
                        // Merged with the anchor's record: the anchor still.
                        entry(idless(Terrain.STREET, ArmorType.LIGHT), "2026-12-09T11:00", "2026-12-16T11:00"),
                        // No record and no ID: no number, and the next round is still 31.
                        entry(idless(Terrain.INDOOR, ArmorType.HEAVY), "2026-12-23T11:00", "2026-12-30T11:00"),
                        entry(
                            raid(1000003, Terrain.OUTDOOR, ArmorType.SPECIAL),
                            "2027-01-06T11:00",
                            "2027-01-13T11:00",
                        ),
                    ),
            )

        assertEquals(listOf(30, null, 31), result.items.map { it.season })
    }

    /** Spec 8 v1.185: 제약해제결전 30 is ID 1000002 opened in Korea on 2026-12-09, by source ID. */
    @Test
    fun `a multi floor raid counts its season from the anchor round, folding a round seen twice`() {
        val result =
            calculate(
                now = kst("2026-12-25T12:00"),
                globalObservations =
                    listOf(
                        // The same ID months before: not the anchor.
                        observation(
                            Region.GLOBAL,
                            raid(1000002, Terrain.STREET, ArmorType.LIGHT),
                            "2026-06-03T11:00",
                            7,
                        ),
                        observation(
                            Region.GLOBAL,
                            raid(1000001, Terrain.STREET, ArmorType.LIGHT),
                            "2026-11-25T11:00",
                            7,
                        ),
                        observation(
                            Region.GLOBAL,
                            raid(1000002, Terrain.STREET, ArmorType.LIGHT),
                            "2026-12-09T11:00",
                            7,
                        ),
                        // One round recorded twice (a moved start): counted once.
                        observation(
                            Region.GLOBAL,
                            raid(1000003, Terrain.INDOOR, ArmorType.HEAVY),
                            "2026-12-23T11:00",
                            7,
                        ),
                        observation(
                            Region.GLOBAL,
                            raid(1000003, Terrain.INDOOR, ArmorType.HEAVY),
                            "2026-12-24T11:00",
                            6,
                        ),
                    ),
                entries =
                    listOf(
                        entry(
                            raid(1000004, Terrain.OUTDOOR, ArmorType.SPECIAL),
                            "2027-01-06T11:00",
                            "2027-01-13T11:00",
                        ),
                    ),
            )

        // The anchor round itself has ended and left the screen; the count goes on.
        assertEquals(
            listOf(1000003 to 31, 1000003 to 31, 1000004 to 32),
            result.items.map { (it.details as MultiFloorRaidDetails).multiFloorRaidId to it.season },
        )
        val early =
            calculate(
                now = kst("2026-12-10T12:00"),
                globalObservations =
                    listOf(
                        // A round before the anchor, still open: no number.
                        observation(
                            Region.GLOBAL,
                            raid(1000001, Terrain.STREET, ArmorType.LIGHT),
                            "2026-12-01T11:00",
                            14,
                        ),
                        observation(
                            Region.GLOBAL,
                            raid(1000002, Terrain.STREET, ArmorType.LIGHT),
                            "2026-12-09T11:00",
                            7,
                        ),
                    ),
            )
        assertEquals(listOf(null, 30), early.items.map { it.season })
    }

    /** Plan 2026-12-28-boss-pages-floor-drill 5: a drill's season is its ID, a forecast included. */
    @Test
    fun `a drill's season is its drill ID, forecasts included`() {
        val result =
            calculate(
                now = kst("2026-12-21T12:00"),
                events = borrowedLag101(),
                firstRecordDay = LocalDate.parse("2026-12-01"),
                globalObservations =
                    listOf(observation(Region.GLOBAL, timeAttack(54, DungeonType.DEFENSE), "2026-12-16T11:00", 7)),
                jpObservations =
                    listOf(
                        observation(Region.JP, timeAttack(55, DungeonType.SHOOTING), "2026-12-10T11:00", 7),
                        // Drill 56 skipped: the ID still wins.
                        observation(Region.JP, timeAttack(57, DungeonType.ESCORT), "2026-12-20T11:00", 7),
                    ),
            )

        assertEquals(
            listOf(54 to 54, 55 to 55, 57 to 57),
            result.items.filter { it.kind == ScheduleKind.TIME_ATTACK }.map {
                (it.details as TimeAttackDetails).timeAttackId to
                    it.season
            },
        )
    }

    @Test
    fun `a grand assault matches a confirmed entry by its armor types in any order`() {
        val details = GrandAssaultDetails("binah", Terrain.STREET, listOf(ArmorType.LIGHT, ArmorType.HEAVY))
        val seasons =
            listOf(
                season(1, jp = true, details, "2026-09-01T11:00"),
                season(11, jp = false, details, "2026-12-10T11:00", jpSeasonId = 1),
            )
        val entry =
            entry(
                GrandAssaultDetails("binah", Terrain.STREET, listOf(ArmorType.HEAVY, ArmorType.LIGHT)),
                "2026-12-10T11:00",
                "2026-12-17T11:00",
                afterMaintenance = true,
            )

        val result = calculate(now = kst("2026-12-11T12:00"), seasons = seasons, entries = listOf(entry))

        assertEquals(1, result.items.size)
        assertTrue(result.items.single().afterMaintenance)
    }

    // -----------------------------------------------------------------------------------------
    // The kinds forecast from the record
    // -----------------------------------------------------------------------------------------

    @Test
    fun `without a pair, every Japan round takes the borrowed lag, before the base date too`() {
        val result =
            calculate(
                now = kst("2027-01-10T12:00"),
                events = borrowedLag101(),
                firstRecordDay = LocalDate.parse("2026-12-01"),
                jpObservations =
                    listOf(
                        // Open on the first day of the record, started before it: 11-28 + 101 days = 03-09.
                        observation(Region.JP, timeAttack(1, DungeonType.SHOOTING), "2026-11-28T11:00", days = 7),
                        // 12-05 + 101 days = 03-16.
                        observation(Region.JP, timeAttack(2, DungeonType.DEFENSE), "2026-12-05T11:00", days = 7),
                    ),
            )

        val drills = result.items.filter { it.kind == ScheduleKind.TIME_ATTACK }
        assertEquals(
            listOf(
                Triple(ForecastGroup.UPCOMING, kst("2027-03-09T11:00"), kst("2026-11-28T11:00")),
                Triple(ForecastGroup.UPCOMING, kst("2027-03-16T11:00"), kst("2026-12-05T11:00")),
            ),
            drills.map { Triple(it.group, it.span?.start, it.jpStart) },
        )
        assertTrue(drills.all { it.state == ForecastState.FORECAST })
    }

    @Test
    fun `a forecast from before the base date hides when Korea opened the same round within 30 days`() {
        // Drill 1 opened in Japan 11-28, before the base date 12-01: forecast 03-09.
        fun at(koreaStart: String) =
            calculate(
                now = kst("2027-02-20T12:00"),
                events = borrowedLag101(),
                firstRecordDay = LocalDate.parse("2026-12-01"),
                jpObservations =
                    listOf(observation(Region.JP, timeAttack(1, DungeonType.SHOOTING), "2026-11-28T11:00", days = 7)),
                // Before 12-01 + 101 − 14 days = 02-26, so it looks for no first pair.
                globalObservations =
                    listOf(observation(Region.GLOBAL, timeAttack(1, DungeonType.SHOOTING), koreaStart, days = 7)),
            ).items.filter { it.state == ForecastState.FORECAST }

        // 02-07 → 03-09 is 30 days: that Korean round is it.
        assertEquals(emptyList(), at("2027-02-07T11:00"))
        // 02-06 → 03-09 is 31 days: another round, so the forecast stays.
        assertEquals(listOf(kst("2027-03-09T11:00")), at("2027-02-06T11:00").map { it.span?.start })
    }

    @Test
    fun `a forecast from before the base date that starts before the first day of the record is hidden`() {
        // Open in Japan for 150 days, so open on the first day of the record (12-01) and not ended
        // in Korea by now; 101 days moves the start to 08-22 00:00 + 101 days = 12-01 00:00.
        fun at(jpStart: String) =
            calculate(
                now = kst("2027-01-10T12:00"),
                events = borrowedLag101(),
                firstRecordDay = LocalDate.parse("2026-12-01"),
                jpObservations =
                    listOf(observation(Region.JP, raid(1, Terrain.STREET, ArmorType.LIGHT), jpStart, days = 150)),
            ).items.filter { it.kind == ScheduleKind.MULTI_FLOOR_RAID }

        // 12-01 00:00 is not before the first day: shown, and late.
        val shown = at("2026-08-22T00:00").single()
        assertEquals(kst("2026-12-01T00:00"), shown.span?.start)
        assertTrue(shown.late)
        // 11-30 23:59 is: Korea was not recorded then, so it may have had it.
        assertEquals(emptyList(), at("2026-08-21T23:59"))
    }

    @Test
    fun `a pickup from before the base date gets a forecast too`() {
        val result =
            calculate(
                now = kst("2027-01-10T12:00"),
                events = borrowedLag100(),
                firstRecordDay = LocalDate.parse("2026-12-01"),
                jpObservations =
                    listOf(observation(Region.JP, pickup(PickupRunType.FIRST, 401), "2026-11-25T11:00", days = 14)),
            )

        // 11-25 + 100 days = 03-05.
        val row = result.items.single()
        assertEquals(kst("2027-03-05T11:00"), row.span?.start)
        assertEquals(kst("2026-11-25T11:00"), row.jpStart)
        assertEquals(listOf(PickupStudent(401, PickupRunType.FIRST)), row.students)
    }

    @Test
    fun `items with no Japan date are one fallback line per kind, late after the bound, gone 30 days on`() {
        // Bound: the first day of the record + the lag, 12-01 00:00 + 101 days = 03-12 00:00.
        fun at(now: String) =
            calculate(
                now = kst(now),
                events = borrowedLag101(),
                firstRecordDay = LocalDate.parse("2026-12-01"),
                jpObservations =
                    listOf(
                        // A dated forecast: 12-20 + 101 days = 03-31.
                        observation(Region.JP, timeAttack(3, DungeonType.DEFENSE), "2026-12-20T11:00", days = 7),
                        // A dated forecast, late from 02-26: 11-17 + 101 = 02-26 (open on 12-01).
                        observation(Region.JP, pickup(PickupRunType.FIRST, 201), "2026-11-17T11:00", days = 21),
                    ),
                japanOnlyStudents = listOf(201, 203),
                japanOnlyTimeAttacks =
                    listOf(
                        timeAttack(12, DungeonType.DEFENSE),
                        timeAttack(11, DungeonType.SHOOTING),
                    ),
            ).items

        val before = at("2027-01-10T12:00")
        val lines = before.filter { it.startsBy != null }
        assertEquals(
            listOf(ScheduleKind.TIME_ATTACK, ScheduleKind.PICKUP),
            lines.map { it.kind }.sortedBy { it.ordinal },
        )
        lines.forEach {
            assertEquals(kst("2027-03-12T00:00"), it.startsBy)
            assertEquals(ForecastGroup.UPCOMING, it.group)
            assertEquals(ForecastState.FORECAST, it.state)
            assertNull(it.span)
            assertNull(it.jpStart)
            assertTrue(!it.late)
        }
        val drills = lines.single { it.kind == ScheduleKind.TIME_ATTACK }
        assertEquals(listOf(11, 12), drills.timeAttacks.map { it.timeAttackId })
        // 201 is dated by its Japan pickup, so only 203 is in the line.
        assertEquals(
            listOf(PickupStudent(203, PickupRunType.FIRST)),
            lines.single { it.kind == ScheduleKind.PICKUP }.students,
        )
        // Placed by the bound among the dated rows: 03-05 (201) < 03-12 < 03-31 (drill 3).
        assertEquals(
            listOf(kst("2027-02-26T11:00"), kst("2027-03-12T00:00"), kst("2027-03-12T00:00"), kst("2027-03-31T11:00")),
            before.map { it.span?.start ?: it.startsBy },
        )

        // From the bound on, the lines are late: with the other late forecasts, oldest first, before
        // the rows not late.
        val passed = at("2027-03-12T00:00")
        assertEquals(listOf(true, true, true, false), passed.map { it.late })
        assertEquals(listOf(true, false, false, true), passed.map { it.span != null })
        // Shown until 30 days after the bound (04-11 00:00), then gone.
        assertEquals(2, at("2027-04-10T23:59").count { it.startsBy != null })
        assertEquals(0, at("2027-04-11T00:00").count { it.startsBy != null })
    }

    @Test
    fun `a first pair skips the Japan rerun the lag check catches, then rounds pair by order`() {
        val jp =
            listOf(
                // Open on the first day, the same raid as the real pair: 11-20 → 04-05 is 136 days,
                // 35 off the borrowed 101, so it is skipped.
                observation(Region.JP, raid(1, Terrain.STREET, ArmorType.LIGHT), "2026-11-20T11:00", days = 7),
                // The real pair: 12-25 → 04-05, 101 days.
                observation(Region.JP, raid(1, Terrain.STREET, ArmorType.LIGHT), "2026-12-25T11:00", days = 7),
                observation(Region.JP, raid(2, Terrain.OUTDOOR, ArmorType.HEAVY), "2027-01-25T11:00", days = 7),
                observation(Region.JP, raid(3, Terrain.INDOOR, ArmorType.SPECIAL), "2027-02-10T11:00", days = 7),
            )
        val global =
            mutableListOf(
                // Before base date + lag − 14 days (12-01 + 101 − 14 = 02-26): no first pair.
                observation(Region.GLOBAL, raid(1, Terrain.STREET, ArmorType.LIGHT), "2027-01-15T11:00", days = 7),
                observation(Region.GLOBAL, raid(1, Terrain.STREET, ArmorType.LIGHT), "2027-04-05T11:00", days = 7),
                // By order: 01-25 → 05-06, 101 days.
                observation(Region.GLOBAL, raid(2, Terrain.OUTDOOR, ArmorType.HEAVY), "2027-05-06T11:00", days = 7),
            )

        fun at(now: String) =
            calculate(
                now = kst(now),
                events = borrowedLag101(),
                firstRecordDay = LocalDate.parse("2026-12-01"),
                jpObservations = jp,
                globalObservations = global,
            )

        val paired = at("2027-05-10T12:00").items.filter { it.kind == ScheduleKind.MULTI_FLOOR_RAID }
        // Raid 3: 02-10 + 101 days = 05-22.
        assertEquals(
            listOf(
                Triple(ForecastGroup.ONGOING, ForecastState.CONFIRMED, kst("2027-05-06T11:00")),
                Triple(ForecastGroup.UPCOMING, ForecastState.FORECAST, kst("2027-05-22T11:00")),
            ),
            paired.map { Triple(it.group, it.state, it.span!!.start) },
        )

        // Korea opens raid 1 where Japan's next is raid 3: the order broke, the kind is hidden.
        global += observation(Region.GLOBAL, raid(1, Terrain.STREET, ArmorType.LIGHT), "2027-05-14T11:00", days = 7)
        val broken = at("2027-05-15T12:00")
        assertEquals(listOf(ScheduleKind.MULTI_FLOOR_RAID), broken.hiddenKinds)
        assertTrue(broken.items.none { it.kind == ScheduleKind.MULTI_FLOOR_RAID && it.state == ForecastState.FORECAST })

        // The next Korean round finds a first pair again (raid 3, 101 days) and lifts the hiding.
        global += observation(Region.GLOBAL, raid(3, Terrain.INDOOR, ArmorType.SPECIAL), "2027-05-22T11:00", days = 7)
        assertEquals(emptyList(), at("2027-05-23T12:00").hiddenKinds)
    }

    @Test
    fun `a pair more than 30 days off the previous lag is not made by order`() {
        val jp =
            listOf(
                observation(Region.JP, raid(1, Terrain.STREET, ArmorType.LIGHT), "2026-12-25T11:00", days = 7),
                observation(Region.JP, raid(2, Terrain.OUTDOOR, ArmorType.HEAVY), "2027-01-25T11:00", days = 7),
            )
        val global =
            listOf(
                observation(Region.GLOBAL, raid(1, Terrain.STREET, ArmorType.LIGHT), "2027-04-05T11:00", days = 7),
                // 01-25 → 06-26 is 152 days, 51 off 101.
                observation(Region.GLOBAL, raid(2, Terrain.OUTDOOR, ArmorType.HEAVY), "2027-06-26T11:00", days = 7),
            )

        val result =
            calculate(
                now = kst("2027-06-27T12:00"),
                events = borrowedLag101(),
                firstRecordDay = LocalDate.parse("2026-12-01"),
                jpObservations = jp,
                globalObservations = global,
            )

        assertEquals(listOf(ScheduleKind.MULTI_FLOOR_RAID), result.hiddenKinds)
    }

    @Test
    fun `a backfilled Japan item becomes the first pair only for its kind`() {
        val drill = timeAttack(7, DungeonType.ESCORT)
        // Copied from a Japan notice: 10-20 → 01-29 is 101 days.
        val backfill = entry(drill, "2026-10-20T11:00", "2026-10-27T11:00", region = EntryRegion.JP)
        val korea = listOf(observation(Region.GLOBAL, drill, "2027-01-29T11:00", days = 7))
        val japanNext = listOf(observation(Region.JP, timeAttack(8, DungeonType.DEFENSE), "2026-12-10T11:00", days = 7))

        fun at(backfillFrom: Map<ScheduleKind, LocalDate>) =
            calculate(
                now = kst("2027-01-30T12:00"),
                events = borrowedLag101(),
                firstRecordDay = LocalDate.parse("2026-12-01"),
                jpObservations = japanNext,
                globalObservations = korea,
                entries = listOf(backfill),
                backfillFrom = backfillFrom,
            )

        // Base date 10-15: 01-29 is after 10-15 + 101 − 14 days, so it pairs with the backfilled
        // item, and drill 8 follows by order: 12-10 + 101 days = 03-21.
        val set = at(mapOf(ScheduleKind.TIME_ATTACK to LocalDate.parse("2026-10-15")))
        assertEquals(
            listOf(kst("2027-03-21T11:00")),
            set.items.filter { it.state == ForecastState.FORECAST }.map { it.span?.start },
        )
        // Without it the base date is the first day of the record: 01-29 is before 12-01 + 101 −
        // 14 days = 02-26, so there is no pair; drill 8 still has the borrowed lag. The backfilled
        // item (it has a date) would be forecast at 01-29 too, but that is the confirmed round.
        val unset = at(emptyMap())
        assertEquals(
            listOf(kst("2027-03-21T11:00")),
            unset.items.filter { it.state == ForecastState.FORECAST }.map { it.span?.start },
        )
        // A backfill start with no Japan item after it is ignored: the base date stays 12-01.
        val unbacked = at(mapOf(ScheduleKind.TIME_ATTACK to LocalDate.parse("2026-10-25")))
        assertEquals(unset.items, unbacked.items)
    }

    @Test
    fun `Japan-only time attacks are in the fallback line until something of ours names them`() {
        val result =
            calculate(
                now = kst("2027-01-10T12:00"),
                events = borrowedLag101(),
                firstRecordDay = LocalDate.parse("2026-12-01"),
                // Open in Japan before the first day of the record: forecast, 11-28 + 101 days = 03-09.
                jpObservations =
                    listOf(
                        observation(Region.JP, timeAttack(12, DungeonType.SHOOTING), "2026-11-28T11:00", days = 7),
                    ),
                // Open on Global: Korea's.
                globalObservations =
                    listOf(
                        observation(Region.GLOBAL, timeAttack(13, DungeonType.DEFENSE), "2027-01-08T11:00", days = 7),
                    ),
                entries =
                    listOf(
                        // Confirmed for Korea.
                        entry(timeAttack(14, DungeonType.ESCORT), "2027-01-12T11:00", "2027-01-19T11:00"),
                        // Copied from a Japan notice: forecast from it (12-20 + 101 days = 03-31).
                        entry(
                            timeAttack(15, DungeonType.ESCORT),
                            "2026-12-20T11:00",
                            "2026-12-27T11:00",
                            region = EntryRegion.JP,
                        ),
                    ),
                japanOnlyStudents = listOf(201),
                japanOnlyTimeAttacks = (11..15).map { timeAttack(it, DungeonType.ESCORT) },
            )

        // Drill 11 only from the list: the fallback line holds it alone.
        val line = result.items.single { it.kind == ScheduleKind.TIME_ATTACK && it.startsBy != null }
        assertEquals(listOf(11), line.timeAttacks.map { it.timeAttackId })
        assertEquals(
            listOf(
                13 to ForecastState.CONFIRMED,
                14 to ForecastState.CONFIRMED,
                12 to ForecastState.FORECAST,
                15 to ForecastState.FORECAST,
            ),
            result.items
                .filter { it.kind == ScheduleKind.TIME_ATTACK && it.startsBy == null }
                .map { (it.details as TimeAttackDetails).timeAttackId to it.state },
        )
        assertEquals(
            kst("2027-03-09T11:00"),
            result.items
                .single {
                    (it.details as? TimeAttackDetails)?.timeAttackId ==
                        12
                }.span
                ?.start,
        )
    }

    @Test
    fun `the fallback line shows when its kind is hidden`() {
        val jp =
            listOf(
                observation(Region.JP, timeAttack(1, DungeonType.SHOOTING), "2026-12-02T11:00", days = 7),
                observation(Region.JP, timeAttack(2, DungeonType.DEFENSE), "2027-01-05T11:00", days = 7),
            )
        val global =
            listOf(
                observation(Region.GLOBAL, timeAttack(1, DungeonType.SHOOTING), "2027-03-13T11:00", days = 7),
                // Japan's next is drill 2: the order broke.
                observation(Region.GLOBAL, timeAttack(3, DungeonType.ESCORT), "2027-03-20T11:00", days = 7),
            )

        val result =
            calculate(
                now = kst("2027-03-21T12:00"),
                events = borrowedLag101(),
                firstRecordDay = LocalDate.parse("2026-12-01"),
                jpObservations = jp,
                globalObservations = global,
                japanOnlyTimeAttacks = listOf(timeAttack(11, DungeonType.SHOOTING)),
            )

        assertEquals(listOf(ScheduleKind.TIME_ATTACK), result.hiddenKinds)
        // Its own lag, 12-02 → 03-13 = 101 days: 12-01 + 101 days = 03-12, late but within 30 days.
        val line = result.items.single { it.startsBy != null }
        assertEquals(kst("2027-03-12T00:00"), line.startsBy)
        assertTrue(line.late)
    }

    // -----------------------------------------------------------------------------------------
    // Pickups
    // -----------------------------------------------------------------------------------------

    @Test
    fun `pickups pair per student even when Korea bundles them differently`() {
        val result =
            calculate(
                now = kst("2027-03-21T12:00"),
                events = borrowedLag100(),
                firstRecordDay = LocalDate.parse("2026-12-01"),
                jpObservations =
                    listOf(
                        observation(Region.JP, pickup(PickupRunType.RERUN, 401, 402), "2026-12-05T11:00", days = 14),
                        observation(Region.JP, pickup(PickupRunType.RERUN, 401), "2027-01-20T11:00", days = 14),
                    ),
                globalObservations =
                    listOf(
                        // 12-05 → 03-15: 100 days.
                        observation(Region.GLOBAL, pickup(PickupRunType.RERUN, 401), "2027-03-15T11:00", days = 14),
                        // 12-05 → 03-20: 105 days, the latest pair.
                        observation(Region.GLOBAL, pickup(PickupRunType.RERUN, 402), "2027-03-20T11:00", days = 14),
                    ),
            )

        val forecast = result.items.single { it.state == ForecastState.FORECAST }
        // Student 401's next Japan pickup: 01-20 + 105 days = 05-05.
        assertEquals(kst("2027-05-05T11:00"), forecast.span!!.start)
        assertEquals(listOf(PickupStudent(401, PickupRunType.RERUN)), forecast.students)
        assertEquals(
            listOf(ForecastGroup.ONGOING, ForecastGroup.ONGOING, ForecastGroup.UPCOMING),
            result.items.map { it.group },
        )
    }

    @Test
    fun `the pickup pairs are handed out per student and Korean start, without changing the rows`() {
        val jpObservations =
            listOf(
                observation(Region.JP, pickup(PickupRunType.RERUN, 401, 402), "2026-12-05T11:00", days = 14),
                observation(Region.JP, pickup(PickupRunType.RERUN, 401), "2027-01-20T11:00", days = 14),
            )
        val globalObservations =
            listOf(
                observation(Region.GLOBAL, pickup(PickupRunType.RERUN, 401), "2027-03-15T11:00", days = 14),
                observation(Region.GLOBAL, pickup(PickupRunType.RERUN, 402), "2027-03-20T11:00", days = 14),
                // Korea's next 401 pickup pairs with Japan's 01-20 one by order.
                observation(Region.GLOBAL, pickup(PickupRunType.RERUN, 401), "2027-05-01T11:00", days = 14),
            )
        val result =
            calculate(
                now = kst("2027-03-21T12:00"),
                events = borrowedLag100(),
                firstRecordDay = LocalDate.parse("2026-12-01"),
                jpObservations = jpObservations,
                globalObservations = globalObservations,
            )

        assertEquals(
            mapOf(
                (PickupStudent(401, PickupRunType.RERUN) to kst("2027-03-15T11:00")) to kst("2026-12-05T11:00"),
                (PickupStudent(402, PickupRunType.RERUN) to kst("2027-03-20T11:00")) to kst("2026-12-05T11:00"),
                (PickupStudent(401, PickupRunType.RERUN) to kst("2027-05-01T11:00")) to kst("2027-01-20T11:00"),
            ),
            result.pickupJapanStarts,
        )
        assertEquals(emptyMap(), result.runJapanStarts)
        // The rows are what they were: three confirmed pickups and no forecast (01-20 is paired).
        assertEquals(
            listOf(kst("2027-03-15T11:00"), kst("2027-03-20T11:00"), kst("2027-05-01T11:00")),
            result.items.map { it.span!!.start },
        )
        assertTrue(result.items.all { it.state == ForecastState.CONFIRMED })
    }

    @Test
    fun `a student whose order breaks is left out of the pickup forecasts, and the kind stays shown`(
        output: CapturedOutput,
    ) {
        val result =
            calculate(
                now = kst("2027-03-26T12:00"),
                events = borrowedLag100(),
                firstRecordDay = LocalDate.parse("2026-12-01"),
                jpObservations =
                    listOf(
                        observation(Region.JP, pickup(PickupRunType.RERUN, 401, 402), "2026-12-05T11:00", days = 14),
                        observation(Region.JP, pickup(PickupRunType.RERUN, 401, 402), "2027-01-20T11:00", days = 14),
                        observation(Region.JP, pickup(PickupRunType.RERUN, 402), "2027-02-01T11:00", days = 14),
                    ),
                globalObservations =
                    listOf(
                        // 12-05 → 03-15: 100 days for both.
                        observation(
                            Region.GLOBAL,
                            pickup(PickupRunType.RERUN, 401, 402),
                            "2027-03-15T11:00",
                            days = 14,
                        ),
                        // 402's next Japan pickup is 01-20: 01-20 → 03-25 is 64 days, 36 off 100.
                        observation(Region.GLOBAL, pickup(PickupRunType.RERUN, 402), "2027-03-25T11:00", days = 7),
                    ),
            )

        assertEquals(emptyList(), result.hiddenKinds, "only the student is hidden, not the kind")
        // 01-20 + 100 days = 04-30, without 402; the 02-01 pickup had only 402, so no row.
        assertEquals(
            listOf(kst("2027-04-30T11:00") to listOf(PickupStudent(401, PickupRunType.RERUN))),
            result.items.filter { it.state == ForecastState.FORECAST }.map { it.span!!.start to it.students },
        )
        // One INFO line for the dropped 02-01 pickup, none for the 01-20 one that keeps 401.
        val dropped = output.all.lines().filter { "Pickup forecast dropped" in it }
        assertEquals(1, dropped.size, "$dropped")
        val line = dropped.single()
        assertTrue("INFO" in line && "starting 2027-02-01T02:00:00Z (rerun)" in line, line)
        assertTrue("every one (402) is hidden" in line, line)
    }

    @Test
    fun `a pickup dropped by a broken order that opened in Japan before the base date logs nothing`(
        output: CapturedOutput,
    ) {
        val result =
            calculate(
                now = kst("2027-03-26T12:00"),
                events = borrowedLag100(),
                firstRecordDay = LocalDate.parse("2026-12-01"),
                jpObservations =
                    listOf(
                        // Before the base date 12-01; 10-01 → 03-15 is 165 days, too far to pair.
                        observation(Region.JP, pickup(PickupRunType.RERUN, 402), "2026-10-01T11:00", days = 14),
                        observation(Region.JP, pickup(PickupRunType.RERUN, 401, 402), "2026-12-05T11:00", days = 14),
                        observation(Region.JP, pickup(PickupRunType.RERUN, 401, 402), "2027-01-20T11:00", days = 14),
                    ),
                globalObservations =
                    listOf(
                        observation(
                            Region.GLOBAL,
                            pickup(PickupRunType.RERUN, 401, 402),
                            "2027-03-15T11:00",
                            days = 14,
                        ),
                        observation(Region.GLOBAL, pickup(PickupRunType.RERUN, 402), "2027-03-25T11:00", days = 7),
                    ),
            )

        // 402 is left out as before, and its 10-01 pickup with it, but that one opened before 12-01.
        assertEquals(
            listOf(kst("2027-04-30T11:00") to listOf(PickupStudent(401, PickupRunType.RERUN))),
            result.items.filter { it.state == ForecastState.FORECAST }.map { it.span!!.start to it.students },
        )
        assertEquals(emptyList(), output.all.lines().filter { "Pickup forecast dropped" in it })
    }

    @Test
    fun `without any lag there is no forecast and no fallback line`() {
        val result =
            calculate(
                now = kst("2027-01-10T12:00"),
                firstRecordDay = LocalDate.parse("2026-12-01"),
                jpObservations =
                    listOf(observation(Region.JP, pickup(PickupRunType.FIRST, 201), "2026-12-10T11:00", days = 14)),
                japanOnlyStudents = listOf(201, 203),
            )

        // No event pair, so no lag: neither a Korean date nor a bound can be worked out.
        assertEquals(emptyList(), result.items)
    }

    @Test
    fun `a forecast pickup goes into its event's row, and Japan-only students without a date go to the line`() {
        val events =
            borrowedLag100() +
                // Japan only: 12-10 + 100 days = 03-20.
                run(300, jp = "2026-12-10T11:00")
        val result =
            calculate(
                now = kst("2027-01-10T12:00"),
                events = events,
                firstRecordDay = LocalDate.parse("2026-12-01"),
                jpObservations =
                    listOf(
                        observation(Region.JP, pickup(PickupRunType.FIRST, 201, 202), "2026-12-10T11:00", days = 14),
                    ),
                japanOnlyStudents = listOf(201, 202, 203),
            )

        val event = result.items.single { it.kind == ScheduleKind.EVENT && it.state == ForecastState.FORECAST }
        assertEquals(kst("2027-03-20T11:00"), event.span!!.start)
        val pickup = event.pickups.single()
        assertEquals(listOf(201, 202), pickup.students.map { it.studentId })
        assertEquals(event.span, pickup.span)
        val line = result.items.single { it.kind == ScheduleKind.PICKUP }
        assertEquals(listOf(PickupStudent(203, PickupRunType.FIRST)), line.students)
        // 12-01 + 100 days = 03-11.
        assertEquals(kst("2027-03-11T00:00"), line.startsBy)
        assertNull(line.span)
        assertNull(line.jpStart)
    }

    @Test
    fun `a welfare student is its event's, never on the fallback line`() {
        val result =
            calculate(
                now = kst("2027-01-10T12:00"),
                events = listOf(run(300, jp = "2026-12-10T11:00")) + borrowedLag100(),
                firstRecordDay = LocalDate.parse("2026-12-01"),
                japanOnlyStudents = listOf(203, 204),
                welfareEvents = mapOf(203 to 300),
            )

        val line = result.items.single { it.kind == ScheduleKind.PICKUP }
        assertEquals(listOf(PickupStudent(204, PickupRunType.FIRST)), line.students, "203 is event 300's")
        // In its event's row, with the run's run type; other rows have none.
        val event = result.items.single { (it.details as? EventDetails)?.eventId == 300 }
        assertEquals(listOf(PickupStudent(203, PickupRunType.FIRST)), event.welfareStudents)
        assertTrue(result.items.filter { it !== event }.all { it.welfareStudents.isEmpty() })
    }

    @Test
    fun `a welfare student of a rerun is a rerun, and one whose event has no row is not shown`() {
        val result =
            calculate(
                now = kst("2027-01-10T12:00"),
                events = listOf(run(300, jp = "2026-12-10T11:00", runType = EventRunType.RERUN)) + borrowedLag100(),
                firstRecordDay = LocalDate.parse("2026-12-01"),
                japanOnlyStudents = listOf(203, 205),
                welfareEvents = mapOf(203 to 300, 205 to 999),
            )

        val event = result.items.single { (it.details as? EventDetails)?.eventId == 300 }
        assertEquals(listOf(PickupStudent(203, PickupRunType.RERUN)), event.welfareStudents)
        assertTrue(result.items.none { it.kind == ScheduleKind.PICKUP }, "205 comes with event 999, not alone")
    }

    @Test
    fun `a confirmed pickup follows eventBound, and otherwise the start within an hour`() {
        val notice = "https://forum.nexon.com/bluearchive/board_view?board=1076&thread=1"
        val event = entry(EventDetails(500, EventRunType.FIRST), "2027-01-12T11:00", "2027-01-26T11:00", url = notice)

        fun bound(
            eventBound: Boolean?,
            start: String,
        ) = entry(
            PickupDetails(listOf(601), PickupRunType.FIRST, eventBound),
            start,
            "2027-01-26T11:00",
            url = notice,
        )

        fun rows(vararg pickups: StoredEntry) =
            calculate(now = kst("2027-01-10T12:00"), entries = listOf(event) + pickups).items

        assertEquals(1, rows(bound(true, "2027-01-12T11:00")).single().pickups.size)
        assertEquals(2, rows(bound(false, "2027-01-12T11:00")).size)
        // The record rule: 59 minutes away belongs; two hours away is its own row, after the event.
        assertEquals(1, rows(bound(null, "2027-01-12T11:59")).single().pickups.size)
        assertEquals(
            listOf(ScheduleKind.EVENT, ScheduleKind.PICKUP),
            rows(bound(null, "2027-01-12T13:00")).map { it.kind },
        )
    }

    // -----------------------------------------------------------------------------------------
    // Groups
    // -----------------------------------------------------------------------------------------

    @Test
    fun `the groups follow the start and end, and items without an end leave after 14 days`() {
        val now = "2027-01-10T12:00"
        val entries =
            listOf(
                other("ends now", "2027-01-03T12:00", now),
                other("starts now", now, "2027-01-20T12:00"),
                other("ends sooner", "2027-01-01T12:00", "2027-01-15T12:00"),
                other("later", "2027-01-11T12:00", "2027-01-20T12:00"),
                entry(MainStoryDetails(2, "Vol.9", 1), "2026-12-28T12:00:01", null),
                entry(MainStoryDetails(2, "Vol.9", 2), "2026-12-27T12:00", null),
                entry(MainStoryDetails(2, "Vol.9", 3), "2027-01-05T12:00", null),
            )

        val items = calculate(now = kst(now), entries = entries).items

        assertEquals(
            listOf(
                // The main story tier comes before 기타 (plan section 5, 2026-12-22). Without an
                // end, newest start first; 9-2 started 14 days ago and is gone.
                ForecastGroup.ONGOING to "Vol.9-3",
                ForecastGroup.ONGOING to "Vol.9-1",
                ForecastGroup.ONGOING to "ends sooner",
                ForecastGroup.ONGOING to "starts now",
                ForecastGroup.UPCOMING to "later",
            ),
            items.map { item ->
                item.group to
                    when (val d = item.details) {
                        is OtherDetails -> d.label
                        is MainStoryDetails -> "${d.volume}-${d.chapter}"
                        else -> "?"
                    }
            },
        )
    }

    @Test
    fun `ongoing goes by kind tier first, then ending soonest inside a tier`() {
        val entries =
            listOf(
                // Ends soonest of all, but 기타 is the last tier.
                other("기타", "2027-01-01T12:00", "2027-01-11T12:00"),
                entry(raid(30, Terrain.STREET, ArmorType.LIGHT), "2027-01-02T12:00", "2027-01-12T12:00"),
                entry(timeAttack(14, DungeonType.ESCORT), "2027-01-03T12:00", "2027-01-13T12:00"),
                entry(
                    GrandAssaultDetails("binah", Terrain.STREET, listOf(ArmorType.LIGHT)),
                    "2027-01-04T12:00",
                    "2027-01-15T12:00",
                ),
                entry(TotalAssaultDetails("hod", Terrain.OUTDOOR), "2027-01-05T12:00", "2027-01-14T12:00"),
                entry(MainStoryDetails(2, "Vol.9", 1), "2027-01-05T12:00", null),
                // Not the events' start, so not nested in one.
                entry(pickup(PickupRunType.FIRST, 501), "2027-01-06T12:00", "2027-01-16T12:00"),
                // After the pickups, ending sooner than them or not (plan 4.8).
                entry(RecollectDetails(RecollectMode.ENCORE, listOf(502)), "2027-01-07T12:00", "2027-01-11T11:00"),
                entry(EventDetails(101, EventRunType.FIRST), "2027-01-01T12:00", "2027-01-20T12:00"),
                entry(EventDetails(102, EventRunType.FIRST), "2027-01-02T12:00", "2027-01-17T12:00"),
            )

        val items = calculate(now = kst("2027-01-10T12:00"), entries = entries).items

        assertTrue(items.all { it.group == ForecastGroup.ONGOING })
        assertEquals(
            listOf(
                ScheduleKind.EVENT to 102,
                ScheduleKind.EVENT to 101,
                ScheduleKind.PICKUP to null,
                ScheduleKind.RECOLLECT to null,
                ScheduleKind.MAIN_STORY to null,
                ScheduleKind.TOTAL_ASSAULT to null,
                ScheduleKind.GRAND_ASSAULT to null,
                ScheduleKind.TIME_ATTACK to null,
                ScheduleKind.MULTI_FLOOR_RAID to null,
                ScheduleKind.OTHER to null,
            ),
            items.map { it.kind to (it.details as? EventDetails)?.eventId },
        )
    }

    @Test
    fun `a late forecast without an end stays 14 days after its estimated start`() {
        val japan = entry(MainStoryDetails(2, "Vol.10", 1), "2026-10-01T11:00", null, region = EntryRegion.JP)
        val paired = entry(MainStoryDetails(2, "Vol.9", 9), "2026-09-01T11:00", null, region = EntryRegion.JP)
        // 09-01 → 12-10: 100 days, so chapter 10-1 comes 10-01 + 100 days = 01-09.
        val korea = entry(MainStoryDetails(2, "Vol.9", 9), "2026-12-10T11:00", null)

        fun at(now: String) = calculate(now = kst(now), entries = listOf(japan, paired, korea)).items

        val late = at("2027-01-23T10:59").single { it.state == ForecastState.FORECAST }
        assertEquals(kst("2027-01-09T11:00"), late.span!!.start)
        assertNull(late.span!!.end)
        assertTrue(late.late)
        assertTrue(at("2027-01-23T11:00").none { it.state == ForecastState.FORECAST })
    }

    /** Spec 6.2 v1.219: chapters pair by part, volume, chapter and half; titles, originals and pictures differ. */
    @Test
    fun `a main story pairs whatever its titles, originals and picture`() {
        val japan =
            entry(
                MainStoryDetails(2, "Vol.9", 9, MainStoryHalf.FIRST, "가제", "仮編", "仮の題"),
                "2026-09-01T11:00",
                null,
                region = EntryRegion.JP,
            )
        val next = entry(MainStoryDetails(2, "Vol.10", 1), "2026-10-01T11:00", null, region = EntryRegion.JP)

        fun forecastStart(korean: MainStoryDetails) =
            calculate(
                now = kst("2026-12-20T12:00"),
                entries = listOf(japan, next, entry(korean, "2026-12-10T11:00", null)),
            ).items.singleOrNull { it.state == ForecastState.FORECAST }?.span?.start

        val korean =
            MainStoryDetails(2, "Vol.9", 9, MainStoryHalf.FIRST, "정식 제목", pictureKey = "stories/main-volume/vol-4")
        assertEquals(kst("2027-01-09T11:00"), forecastStart(korean))
        // Another half or part is another chapter: no pair, so no lag to forecast with.
        assertNull(forecastStart(korean.copy(half = MainStoryHalf.SECOND)))
        assertNull(forecastStart(korean.copy(part = 1)))
    }

    /** Spec 6.2, plan 4.1 v1.187: a text volume pairs when written the same, the rest by Japan start. */
    @Test
    fun `a main story with a text volume pairs Japan to Korea, and the later Japan chapters are forecast`() {
        val lore = "Ex. 로어추적 편"
        val result =
            calculate(
                now = kst("2026-11-20T12:00"),
                entries =
                    listOf(
                        entry(
                            MainStoryDetails(2, "Vol.0 총학생회 편", 1),
                            "2026-09-01T11:00",
                            null,
                            region = EntryRegion.JP,
                        ),
                        entry(MainStoryDetails(2, lore, 1), "2026-08-01T11:00", null, region = EntryRegion.JP),
                        entry(MainStoryDetails(2, lore, 2), "2026-08-20T11:00", null, region = EntryRegion.JP),
                        entry(MainStoryDetails(2, lore, 1), "2026-11-12T11:00", null),
                    ),
            )

        // 08-01 → 11-12 is 103 days: Ex. 2 on 08-20 + 103 = 12-01, and Vol.0 1,
        // which opened later in Japan, on 09-01 + 103 = 12-13.
        assertEquals(
            listOf(
                listOf("$lore 1", ForecastState.CONFIRMED, kst("2026-11-12T11:00")),
                listOf("$lore 2", ForecastState.FORECAST, kst("2026-12-01T11:00")),
                listOf("Vol.0 총학생회 편 1", ForecastState.FORECAST, kst("2026-12-13T11:00")),
            ),
            result.items
                .filter { it.kind == ScheduleKind.MAIN_STORY }
                .sortedBy { it.span?.start }
                .map {
                    val d = it.details as MainStoryDetails
                    listOf("${d.volume} ${d.chapter}", it.state, it.span?.start)
                },
        )
    }

    /** Main story plan 3 "Unofficial dates": a Namu Wiki date neither sets the lag nor makes a forecast. */
    @Test
    fun `a main story date from Namu Wiki is left out of the 미래시`() {
        val official =
            listOf(
                entry(
                    MainStoryDetails(2, "Vol.9", 1),
                    "2026-08-01T11:00",
                    null,
                    region = EntryRegion.JP,
                    url = JP_NOTICE,
                ),
                entry(
                    MainStoryDetails(2, "Vol.9", 2),
                    "2026-08-20T11:00",
                    null,
                    region = EntryRegion.JP,
                    url = JP_NOTICE,
                ),
                entry(MainStoryDetails(2, "Vol.9", 1), "2026-11-12T11:00", null),
                entry(MainStoryDetails(2, "Vol.9", 3), "2026-11-20T11:00", null),
            )
        val wiki = "https://namu.wiki/w/test"
        val unofficial =
            listOf(
                // Paired, it would be the latest pair and set an 80-day lag; alone, a forecast of its own.
                entry(MainStoryDetails(2, "Vol.9", 3), "2026-09-01T11:00", null, region = EntryRegion.JP, url = wiki),
                entry(MainStoryDetails(2, "Vol.9", 4), "2026-09-10T11:00", null, region = EntryRegion.JP, url = wiki),
            )

        fun items(entries: List<StoredEntry>) = calculate(now = kst("2026-11-25T12:00"), entries = entries).items

        val without = items(official)
        // 08-01 → 11-12 is 103 days: Vol.9 2 on 08-20 + 103 = 12-01.
        assertEquals(
            kst("2026-12-01T11:00"),
            without.single { it.state == ForecastState.FORECAST }.span!!.start,
        )
        assertEquals(without, items(official + unofficial))
    }

    /**
     * Home plan 3a, spec 4.1: a maintenance window is a confirmed item from before its start until
     * its end, then gone, like an `other` entry. The 미래시 does not draw it; the home does.
     */
    @Test
    fun `a maintenance window is a confirmed item until its end`() {
        val window = entry(MaintenanceDetails, "2026-12-18T03:00", "2026-12-18T08:00")

        fun at(now: String) =
            calculate(now = kst(now), entries = listOf(window))
                .items
                .filter { it.kind == ScheduleKind.MAINTENANCE }
                .map { listOf(it.state, it.span?.start, it.span?.end) }

        val item = listOf(ForecastState.CONFIRMED, kst("2026-12-18T03:00"), kst("2026-12-18T08:00"))
        assertEquals(listOf(item), at("2026-12-15T12:00"))
        assertEquals(listOf(item), at("2026-12-18T05:00"))
        assertEquals(emptyList(), at("2026-12-18T08:01"))
    }

    @Test
    fun `main story pairs by volume and chapter, borrowing the event lag until it has its own`() {
        val japan =
            listOf(
                entry(MainStoryDetails(2, "Vol.9", 1), "2026-08-01T11:00", null, region = EntryRegion.JP),
                entry(MainStoryDetails(2, "Vol.9", 2), "2026-09-01T11:00", null, region = EntryRegion.JP),
            )
        val notice = other("점검 보상", "2026-12-05T11:00", "2026-12-06T11:00")

        fun at(
            now: String,
            vararg korea: StoredEntry,
        ) = calculate(now = kst(now), events = borrowedLag101(), entries = japan + notice + korea)
            .items
            .filter { it.kind == ScheduleKind.MAIN_STORY || it.kind == ScheduleKind.OTHER }
            .map { item ->
                val chapter = (item.details as? MainStoryDetails)?.let { "${it.volume}-${it.chapter}" } ?: "other"
                listOf(chapter, item.state, item.span?.start, item.span?.end)
            }

        // No Korean chapter yet: the borrowed 101 days. 08-01 + 101 = 11-10, 09-01 + 101 = 12-11.
        assertEquals(
            listOf(
                listOf("Vol.9-1", ForecastState.FORECAST, kst("2026-11-10T11:00"), null),
                listOf("other", ForecastState.CONFIRMED, kst("2026-12-05T11:00"), kst("2026-12-06T11:00")),
                listOf("Vol.9-2", ForecastState.FORECAST, kst("2026-12-11T11:00"), null),
            ),
            at("2026-11-01T12:00"),
        )
        // 9-1 opens in Korea on 11-12: 08-01 → 11-12 is 103 days, its own lag. 09-01 + 103 = 12-13.
        // The other entry is shown as it is and forecasts nothing.
        assertEquals(
            listOf(
                listOf("Vol.9-1", ForecastState.CONFIRMED, kst("2026-11-12T11:00"), null),
                listOf("other", ForecastState.CONFIRMED, kst("2026-12-05T11:00"), kst("2026-12-06T11:00")),
                listOf("Vol.9-2", ForecastState.FORECAST, kst("2026-12-13T11:00"), null),
            ),
            at("2026-11-20T12:00", entry(MainStoryDetails(2, "Vol.9", 1), "2026-11-12T11:00", null)),
        )
    }

    // -----------------------------------------------------------------------------------------
    // The empty period
    // -----------------------------------------------------------------------------------------

    @Test
    fun `the collecting line lasts until base date plus lag reaches today plus 14 days`() {
        // Base 12-01, lag 101 for all three kinds: 03-12. Today + 14 must be 03-12 or later.
        fun at(now: String) =
            calculate(now = kst(now), events = borrowedLag101(), firstRecordDay = LocalDate.parse("2026-12-01"))

        assertEquals(LocalDate.parse("2026-12-01"), at("2027-02-25T23:59").collectingSince)
        assertNull(at("2027-02-26T00:00").collectingSince)
        // Before any record there is no line.
        assertNull(calculate(now = kst("2027-01-10T12:00")).collectingSince)
    }

    // -----------------------------------------------------------------------------------------
    // Fixtures
    // -----------------------------------------------------------------------------------------

    // -----------------------------------------------------------------------------------------
    // 전술 대회 (plan 2026-12-22-tactical-challenge-jp-forecast 3.2, 3.3)
    // -----------------------------------------------------------------------------------------

    @Test
    fun `the next 전술 대회 season is the anchor event's Korean start, 예상, and ends the running season`() {
        val result =
            calculate(
                now = kst("2026-12-15T12:00"),
                // Event lag 101 days; event 300 opens in Japan 10-01, so in Korea 01-10 (예상).
                events = borrowedLag101() + run(300, jp = "2026-10-01T11:00"),
                entries =
                    listOf(
                        tactical(10, "2026-03-24T11:00"),
                        tactical(11, "2026-09-08T11:00"),
                        tactical(20, "2026-10-01T11:00", anchor = TacticalChallengeAnchor(eventId = 300)),
                    ),
            )

        val seasons = result.items.filter { it.kind == ScheduleKind.TACTICAL_CHALLENGE }
        // Season 10 ran until 11 started, so it is gone; the Japanese season 20 is on no row.
        assertEquals(listOf(11, 12), seasons.map { (it.details as TacticalChallengeDetails).season })
        val (running, next) = seasons
        assertEquals(ForecastGroup.ONGOING, running.group)
        assertEquals(ForecastState.CONFIRMED, running.state)
        assertEquals(Span(kst("2026-09-08T11:00"), kst("2027-01-10T11:00")), running.span)
        assertTrue(running.endForecast)
        assertEquals(ForecastGroup.UPCOMING, next.group)
        assertEquals(ForecastState.FORECAST, next.state)
        assertEquals(Span(kst("2027-01-10T11:00"), null), next.span)
        assertEquals(kst("2026-10-01T11:00"), next.jpStart)
        assertEquals(false, next.endForecast)
    }

    @Test
    fun `the first qualifying Japanese season is used, 예상 even when its anchor's Korean date is confirmed`() {
        val result =
            calculate(
                now = kst("2026-12-15T12:00"),
                events =
                    listOf(
                        // In Korea before the last Korean start (09-08): does not qualify.
                        run(400, jp = "2026-05-01T11:00", global = "2026-08-01T11:00"),
                        // A confirmed Korean date after it: the first that qualifies.
                        run(401, jp = "2026-09-01T11:00", global = "2026-12-20T11:00"),
                        run(402, jp = "2026-10-01T11:00", global = "2027-01-05T11:00"),
                    ),
                entries =
                    listOf(
                        tactical(11, "2026-09-08T11:00"),
                        tactical(17, "2026-04-20T11:00", japan = true),
                        tactical(18, "2026-05-01T11:00", anchor = TacticalChallengeAnchor(eventId = 400)),
                        tactical(19, "2026-09-01T11:00", anchor = TacticalChallengeAnchor(eventId = 401)),
                        tactical(20, "2026-10-01T11:00", anchor = TacticalChallengeAnchor(eventId = 402)),
                    ),
            )

        val next =
            result.items.single {
                it.kind == ScheduleKind.TACTICAL_CHALLENGE &&
                    it.state == ForecastState.FORECAST
            }
        // The last Korean season + 1, whatever Japan numbers it.
        assertEquals(12, (next.details as TacticalChallengeDetails).season)
        assertEquals(kst("2026-12-20T11:00"), next.span!!.start)
    }

    @Test
    fun `a predicted start at or before now is dropped, and the running season has no end and is late`() {
        val entries =
            listOf(
                tactical(11, "2026-09-08T11:00"),
                tactical(19, "2026-09-01T11:00", anchor = TacticalChallengeAnchor(eventId = 401)),
            )
        val events = listOf(run(401, jp = "2026-09-01T11:00", global = "2026-12-10T11:00"))
        for (now in listOf(kst("2026-12-10T11:00"), kst("2026-12-15T12:00"))) {
            val seasons =
                calculate(now = now, events = events, entries = entries).items.filter {
                    it.kind == ScheduleKind.TACTICAL_CHALLENGE
                }
            val running = seasons.single()
            assertEquals(ForecastGroup.ONGOING, running.group)
            assertEquals(Span(kst("2026-09-08T11:00"), null), running.span)
            assertEquals(false, running.endForecast)
            // The predicted next start has passed with no Korean season yet (5.14).
            assertTrue(running.late)
        }
        // Before the anchor's date, the prediction stands and the running season is not late.
        val before = calculate(now = kst("2026-12-10T10:59"), events = events, entries = entries)
        assertEquals(2, before.items.count { it.kind == ScheduleKind.TACTICAL_CHALLENGE })
        assertEquals(false, before.items.first { it.kind == ScheduleKind.TACTICAL_CHALLENGE }.late)
        // With no prediction at all the open season is not late.
        val alone = calculate(now = kst("2026-12-15T12:00"), entries = listOf(tactical(11, "2026-09-08T11:00")))
        assertEquals(false, alone.items.single().late)
    }

    @Test
    fun `a confirmed Korean season wins over the prediction, and an entered end is kept`() {
        val events = listOf(run(401, jp = "2026-09-01T11:00", global = "2026-12-20T11:00"))
        val japan = tactical(19, "2026-09-01T11:00", anchor = TacticalChallengeAnchor(eventId = 401))
        val result =
            calculate(
                now = kst("2026-12-15T12:00"),
                events = events,
                entries =
                    listOf(
                        tactical(11, "2026-09-08T11:00"),
                        tactical(12, "2027-01-05T11:00"),
                        japan,
                    ),
            )
        val seasons = result.items.filter { it.kind == ScheduleKind.TACTICAL_CHALLENGE }
        assertEquals(listOf(ForecastState.CONFIRMED, ForecastState.CONFIRMED), seasons.map { it.state })
        // 11 runs until the confirmed 12; 12 has no next season, so no end.
        assertEquals(Span(kst("2026-09-08T11:00"), kst("2027-01-05T11:00")), seasons[0].span)
        assertEquals(false, seasons[0].endForecast)
        assertEquals(Span(kst("2027-01-05T11:00"), null), seasons[1].span)
        assertEquals(ForecastGroup.UPCOMING, seasons[1].group)

        // An entered end is used as it is, the prediction standing beside it.
        val entered =
            calculate(
                now = kst("2026-12-15T12:00"),
                events = events,
                entries = listOf(tactical(11, "2026-09-08T11:00", end = "2027-02-01T11:00"), japan),
            ).items.filter { it.kind == ScheduleKind.TACTICAL_CHALLENGE }
        assertEquals(Span(kst("2026-09-08T11:00"), kst("2027-02-01T11:00")), entered[0].span)
        assertEquals(false, entered[0].endForecast)
        assertEquals(ForecastState.FORECAST, entered[1].state)
    }

    @Test
    fun `without a usable anchor, or no Korean season started, there is no prediction`() {
        val now = kst("2026-12-15T12:00")
        val korean = tactical(11, "2026-09-08T11:00")

        fun predicted(
            entries: List<StoredEntry>,
            events: List<EventRun> = emptyList(),
        ) = calculate(now = now, events = events, entries = entries).items.count {
            it.kind == ScheduleKind.TACTICAL_CHALLENGE && it.state == ForecastState.FORECAST
        }

        // No Japanese season.
        assertEquals(0, predicted(listOf(korean)))
        // A Japanese season without an anchor.
        assertEquals(0, predicted(listOf(korean, tactical(19, "2026-10-01T11:00", japan = true))))
        // An event with no Korean date yet (no lag to forecast it).
        val noDate = tactical(19, "2026-10-01T11:00", anchor = TacticalChallengeAnchor(eventId = 300))
        assertEquals(0, predicted(listOf(korean, noDate), listOf(run(300, jp = "2026-10-01T11:00"))))
        // No Korean season has started.
        val anchored = listOf(run(300, jp = "2026-10-01T11:00", global = "2026-12-20T11:00"))
        assertEquals(0, predicted(listOf(noDate), anchored))
        assertEquals(0, predicted(listOf(tactical(11, "2026-12-16T11:00"), noDate), anchored))
        // With a Korean season, the same anchor predicts.
        assertEquals(1, predicted(listOf(korean, noDate), anchored))
    }

    @Test
    fun `a pickup anchor matches the first Korean start after the Japanese one whose pickups hold its students`() {
        val now = kst("2026-12-15T12:00")
        val korean = tactical(11, "2026-09-08T11:00")
        val japan =
            tactical(19, "2026-10-01T11:00", anchor = TacticalChallengeAnchor(pickupStudents = listOf(501, 502)))

        fun next(vararg pickups: StoredEntry): Instant? =
            calculate(now = now, entries = listOf(korean, japan) + pickups)
                .items
                .singleOrNull { it.kind == ScheduleKind.TACTICAL_CHALLENGE && it.state == ForecastState.FORECAST }
                ?.span
                ?.start

        val first = entry(pickup(PickupRunType.FIRST, 501, 502), "2026-07-01T11:00", "2026-07-15T11:00")
        val rerun = entry(pickup(PickupRunType.RERUN, 502, 501), "2026-12-20T11:00", "2027-01-03T11:00")
        // The first run, before the Japanese start, does not count; the rerun after it does.
        assertEquals(kst("2026-12-20T11:00"), next(first, rerun))
        assertNull(next(first))
        // Students split over two rows at one start (two banners opening together) count as one.
        assertEquals(
            kst("2026-12-20T11:00"),
            next(
                entry(pickup(PickupRunType.RERUN, 501), "2026-12-20T11:00", "2027-01-03T11:00"),
                entry(pickup(PickupRunType.RERUN, 502, 503), "2026-12-20T11:00", "2027-01-03T11:00"),
            ),
        )
        // An earlier start that only contains the students (another banner of one of them) loses to a
        // later start of exactly them.
        assertEquals(
            kst("2026-12-27T11:00"),
            next(
                entry(pickup(PickupRunType.RERUN, 501, 502, 600), "2026-12-20T11:00", "2027-01-03T11:00"),
                entry(pickup(PickupRunType.RERUN, 501, 502), "2026-12-27T11:00", "2027-01-10T11:00"),
            ),
        )
        // Split over two starts: none.
        assertNull(
            next(
                entry(pickup(PickupRunType.RERUN, 501), "2026-12-20T11:00", "2027-01-03T11:00"),
                entry(pickup(PickupRunType.RERUN, 502), "2026-12-27T11:00", "2027-01-10T11:00"),
            ),
        )
    }

    @Test
    fun `a pickup anchor takes the forecast pickup derived from the Japanese pickup of the same update`() {
        val result =
            calculate(
                now = kst("2026-12-15T12:00"),
                events = borrowedLag101(),
                entries =
                    listOf(
                        tactical(11, "2026-09-08T11:00"),
                        tactical(
                            19,
                            "2026-10-01T11:00",
                            anchor = TacticalChallengeAnchor(pickupStudents = listOf(503)),
                        ),
                        // The Japanese pickup of the same update: forecast for Korea 10-01 + 101 days.
                        entry(
                            pickup(PickupRunType.FIRST, 503),
                            "2026-10-01T11:00",
                            "2026-10-15T11:00",
                            region = EntryRegion.JP,
                            url = JP_NOTICE,
                        ),
                    ),
            )
        val next =
            result.items.single {
                it.kind == ScheduleKind.TACTICAL_CHALLENGE &&
                    it.state == ForecastState.FORECAST
            }
        assertEquals(kst("2027-01-10T11:00"), next.span!!.start)
    }

    @Test
    fun `a pickup anchor of two Japanese banners matches their forecast pickups under the update's event`() {
        val result =
            calculate(
                now = kst("2026-12-15T12:00"),
                // Event lag 101 days: the Japanese event and its two pickups of 10-01 come to Korea 01-10.
                events = borrowedLag101() + run(300, jp = "2026-10-01T11:00"),
                entries =
                    listOf(
                        tactical(11, "2026-09-08T11:00"),
                        tactical(
                            19,
                            "2026-10-01T11:00",
                            anchor = TacticalChallengeAnchor(pickupStudents = listOf(503, 504)),
                        ),
                        entry(
                            pickup(PickupRunType.FIRST, 503),
                            "2026-10-01T11:00",
                            "2026-10-15T11:00",
                            region = EntryRegion.JP,
                            url = JP_NOTICE,
                        ),
                        entry(
                            pickup(PickupRunType.FIRST, 504),
                            "2026-10-01T11:00",
                            "2026-10-15T11:00",
                            region = EntryRegion.JP,
                            url = JP_NOTICE,
                        ),
                    ),
            )
        // The 미래시 shows the two banners as one pickup under the event, as the admin picker offers them.
        val event = result.items.single { (it.details as? EventDetails)?.eventId == 300 }
        assertEquals(
            listOf(503, 504),
            event.pickups
                .single()
                .students
                .map { it.studentId },
        )
        val next =
            result.items.single {
                it.kind == ScheduleKind.TACTICAL_CHALLENGE &&
                    it.state == ForecastState.FORECAST
            }
        assertEquals(kst("2027-01-10T11:00"), next.span!!.start)
    }

    @Test
    fun `a rerun anchor (10000 + the event ID) takes the Korean start of the event's rerun`() {
        fun next(eventId: Int): Instant? =
            calculate(
                now = kst("2026-12-15T12:00"),
                // Event 300 ran first in Korea 12-20; its rerun comes to Korea 01-10 (both confirmed).
                events =
                    borrowedLag101() +
                        run(300, jp = "2026-03-01T11:00", global = "2026-12-20T11:00") +
                        run(300, jp = "2026-10-01T11:00", global = "2027-01-10T11:00", runType = EventRunType.RERUN),
                entries =
                    listOf(
                        tactical(11, "2026-09-08T11:00"),
                        tactical(19, "2026-10-01T11:00", anchor = TacticalChallengeAnchor(eventId = eventId)),
                    ),
            ).items
                .singleOrNull { it.kind == ScheduleKind.TACTICAL_CHALLENGE && it.state == ForecastState.FORECAST }
                ?.span
                ?.start

        assertEquals(kst("2027-01-10T11:00"), next(10300))
        assertEquals(kst("2026-12-20T11:00"), next(300))
    }

    // -----------------------------------------------------------------------------------------
    // 리콜렉트 and 앙코르 (plan 4.8)
    // -----------------------------------------------------------------------------------------

    @Test
    fun `a 리콜렉트 run pairs as a whole by order and mode, and later Japan runs take the event lag`() {
        val result =
            calculate(
                now = kst("2026-12-22T12:00"),
                events = borrowedLag100(),
                entries =
                    listOf(
                        // Another mode: not the first pair, and before it, so not forecast.
                        jpEntry(recollect(RecollectMode.ENCORE, 611), "2026-08-20T11:00"),
                        // Japan 09-05 → Korea 12-20: the pair (106 days; the event lag is used).
                        jpEntry(recollect(RecollectMode.RECOLLECT, 601, 602), "2026-09-05T11:00"),
                        // 10-01 + 100 days = 01-09; 11-01 + 100 days = 02-09.
                        jpEntry(recollect(RecollectMode.ENCORE, 603), "2026-10-01T11:00"),
                        jpEntry(recollect(RecollectMode.RECOLLECT, 601, 604), "2026-11-01T11:00"),
                        entry(recollect(RecollectMode.RECOLLECT, 602, 601), "2026-12-20T11:00", "2026-12-27T10:59"),
                    ),
            )

        val runs = result.items.filter { it.kind == ScheduleKind.RECOLLECT }
        assertEquals(
            listOf(
                listOf(
                    ForecastGroup.ONGOING,
                    ForecastState.CONFIRMED,
                    kst("2026-12-20T11:00"),
                    RecollectMode.RECOLLECT,
                ),
                listOf(ForecastGroup.UPCOMING, ForecastState.FORECAST, kst("2027-01-09T11:00"), RecollectMode.ENCORE),
                listOf(
                    ForecastGroup.UPCOMING,
                    ForecastState.FORECAST,
                    kst("2027-02-09T11:00"),
                    RecollectMode.RECOLLECT,
                ),
            ),
            runs.map { listOf(it.group, it.state, it.span!!.start, (it.details as RecollectDetails).mode) },
        )
        // The candidates in the notice's order; the Japan length is kept (7 days less a minute).
        assertEquals(
            listOf(PickupStudent(602, PickupRunType.RERUN), PickupStudent(601, PickupRunType.RERUN)),
            runs[0].students,
        )
        assertEquals(listOf(601, 604), runs[2].students.map { it.studentId })
        assertEquals(kst("2027-02-16T10:59"), runs[2].span!!.end)
        assertEquals(kst("2026-11-01T11:00"), runs[2].jpStart)
        assertEquals(emptyList(), result.hiddenKinds)
        // The confirmed run's pair, as a whole run by its mode and Korean start.
        assertEquals(
            mapOf((RecollectMode.RECOLLECT to kst("2026-12-20T11:00")) to kst("2026-09-05T11:00")),
            result.runJapanStarts,
        )
    }

    @Test
    fun `older Japan 리콜렉트 history does not take Korea's first pair, which must fit the event lag`() {
        val result =
            calculate(
                now = kst("2026-12-20T12:00"),
                events = borrowedLag100(),
                entries =
                    listOf(
                        // 445 days before Korea's run: too far from the event lag to be its pair.
                        jpEntry(recollect(RecollectMode.RECOLLECT, 621), "2025-10-01T11:00"),
                        jpEntry(recollect(RecollectMode.ENCORE, 622), "2026-03-01T11:00"),
                        // 106 days: the pair. Paired with 2025-10 instead, it would come back as
                        // a forecast at 12-14, a second copy of the confirmed run.
                        jpEntry(recollect(RecollectMode.RECOLLECT, 601, 602), "2026-09-05T11:00"),
                        jpEntry(recollect(RecollectMode.RECOLLECT, 603), "2026-11-01T11:00"),
                        entry(recollect(RecollectMode.RECOLLECT, 601, 602), "2026-12-20T11:00", "2026-12-27T10:59"),
                    ),
            )

        assertEquals(
            listOf(
                listOf(ForecastState.CONFIRMED, kst("2026-12-20T11:00"), listOf(601, 602)),
                // 11-01 + 100 days = 02-09.
                listOf(ForecastState.FORECAST, kst("2027-02-09T11:00"), listOf(603)),
            ),
            result.items
                .filter { it.kind == ScheduleKind.RECOLLECT }
                .map { listOf(it.state, it.span!!.start, it.students.map { s -> s.studentId }) },
        )
    }

    @Test
    fun `a 리콜렉트 run entered on both sides drops its candidates' pickup records on both sides`() {
        val result =
            calculate(
                now = kst("2027-04-10T12:00"),
                events = borrowedLag100(),
                firstRecordDay = LocalDate.parse("2026-12-01"),
                jpObservations =
                    listOf(
                        observation(
                            Region.JP,
                            pickup(PickupRunType.RERUN, 601, 602, 603),
                            "2026-12-30T11:00",
                            days = 7,
                        ),
                    ),
                globalObservations =
                    listOf(
                        observation(
                            Region.GLOBAL,
                            pickup(PickupRunType.RERUN, 601, 602, 603),
                            "2027-04-09T11:00",
                            days = 7,
                        ),
                    ),
                entries =
                    listOf(
                        jpEntry(recollect(RecollectMode.RECOLLECT, 601, 602), "2026-12-30T11:00"),
                        entry(recollect(RecollectMode.RECOLLECT, 601, 602), "2027-04-09T11:00", "2027-04-16T10:59"),
                    ),
            )

        // No forecast is left on either kind: 603's pickup and the run each pair with Japan's.
        assertEquals(
            listOf(
                listOf(ScheduleKind.PICKUP, ForecastState.CONFIRMED, kst("2027-04-09T11:00"), listOf(603)),
                listOf(ScheduleKind.RECOLLECT, ForecastState.CONFIRMED, kst("2027-04-09T11:00"), listOf(601, 602)),
            ),
            result.items.map { listOf(it.kind, it.state, it.span!!.start, it.students.map { s -> s.studentId }) },
        )
    }

    @Test
    fun `a Japan 리콜렉트 run with no Korean pair is upcoming, and a run of another mode breaks the order`() {
        val japan = jpEntry(recollect(RecollectMode.RECOLLECT, 601), "2026-12-30T11:00")

        val upcoming = calculate(now = kst("2027-01-01T12:00"), events = borrowedLag100(), entries = listOf(japan))
        // 12-30 + 100 days = 04-09.
        assertEquals(
            listOf(kst("2027-04-09T11:00") to ForecastState.FORECAST),
            upcoming.items.map { it.span!!.start to it.state },
        )

        val first = jpEntry(recollect(RecollectMode.RECOLLECT, 601), "2026-09-05T11:00")
        val broken =
            calculate(
                now = kst("2027-01-20T12:00"),
                events = borrowedLag100(),
                entries =
                    listOf(
                        first,
                        japan,
                        entry(recollect(RecollectMode.RECOLLECT, 601), "2026-12-20T11:00", "2026-12-27T10:59"),
                        // Korea's next run is an 앙코르, Japan's next a 리콜렉트.
                        entry(recollect(RecollectMode.ENCORE, 603), "2027-01-15T11:00", "2027-01-22T10:59"),
                    ),
            )
        assertEquals(listOf(ScheduleKind.RECOLLECT), broken.hiddenKinds)
        assertTrue(broken.items.none { it.state == ForecastState.FORECAST })
    }

    @Test
    fun `a confirmed 리콜렉트 run drops the pickup record of its candidates, and their pickups pair as before`() {
        val result =
            calculate(
                now = kst("2027-03-26T12:00"),
                events = borrowedLag100(),
                firstRecordDay = LocalDate.parse("2026-12-01"),
                jpObservations =
                    listOf(
                        observation(Region.JP, pickup(PickupRunType.RERUN, 601), "2026-12-05T11:00", days = 14),
                        observation(Region.JP, pickup(PickupRunType.RERUN, 601), "2027-01-20T11:00", days = 14),
                    ),
                globalObservations =
                    listOf(
                        // 12-05 → 03-15: 100 days. It ends before the run (not shown, as ended), so
                        // the run, which drops only the records it overlaps, keeps it as 601's pair.
                        observation(Region.GLOBAL, pickup(PickupRunType.RERUN, 601), "2027-03-15T11:00", days = 7),
                        // SchaleDB's view of the run below: a pickup of every candidate. As a pickup,
                        // 601 would pair with Japan's 01-20 (64 days, 36 off) and lose its forecast.
                        observation(Region.GLOBAL, pickup(PickupRunType.RERUN, 601, 602), "2027-03-25T11:00", days = 7),
                    ),
                entries =
                    listOf(entry(recollect(RecollectMode.RECOLLECT, 601, 602), "2027-03-25T11:00", "2027-04-01T10:59")),
            )

        assertEquals(
            listOf(
                listOf(ScheduleKind.RECOLLECT, ForecastState.CONFIRMED, kst("2027-03-25T11:00"), listOf(601, 602)),
                // 601's next Japan pickup: 01-20 + 100 days = 04-30.
                listOf(ScheduleKind.PICKUP, ForecastState.FORECAST, kst("2027-04-30T11:00"), listOf(601)),
            ),
            result.items.map { listOf(it.kind, it.state, it.span!!.start, it.students.map { s -> s.studentId }) },
        )
    }

    @Test
    fun `a Japan 리콜렉트 entry takes its candidates off the Japan pickup record, and the other students stay`() {
        val result =
            calculate(
                now = kst("2027-01-02T12:00"),
                events = borrowedLag100(),
                firstRecordDay = LocalDate.parse("2026-12-01"),
                jpObservations =
                    listOf(
                        observation(
                            Region.JP,
                            pickup(PickupRunType.RERUN, 601, 602, 603),
                            "2026-12-30T11:00",
                            days = 7,
                        ),
                    ),
                entries = listOf(jpEntry(recollect(RecollectMode.RECOLLECT, 601, 602), "2026-12-30T11:00")),
            )

        // 12-30 + 100 days = 04-09, for both.
        assertEquals(
            listOf(
                listOf(ScheduleKind.PICKUP, ForecastState.FORECAST, kst("2027-04-09T11:00"), listOf(603)),
                listOf(ScheduleKind.RECOLLECT, ForecastState.FORECAST, kst("2027-04-09T11:00"), listOf(601, 602)),
            ),
            result.items.map { listOf(it.kind, it.state, it.span!!.start, it.students.map { s -> s.studentId }) },
        )
    }

    private fun calculate(
        now: Instant,
        events: List<EventRun> = emptyList(),
        seasons: List<SeasonRun> = emptyList(),
        jpObservations: List<StoredObservation> = emptyList(),
        globalObservations: List<StoredObservation> = emptyList(),
        entries: List<StoredEntry> = emptyList(),
        backfillFrom: Map<ScheduleKind, LocalDate> = emptyMap(),
        firstRecordDay: LocalDate? = null,
        japanOnlyStudents: List<Int> = emptyList(),
        japanOnlyTimeAttacks: List<TimeAttackDetails> = emptyList(),
        welfareEvents: Map<Int, Int> = emptyMap(),
    ): ForecastResult =
        ForecastCalculator(
            ForecastInput(
                now,
                events,
                seasons,
                jpObservations,
                globalObservations,
                entries,
                backfillFrom,
                firstRecordDay,
                japanOnlyStudents,
                japanOnlyTimeAttacks,
                welfareEvents,
            ),
        ).calculate()

    /** An event lag of 101 days (09-01 → 12-11), ended before any test's now. */
    private fun borrowedLag101() = listOf(run(1, jp = "2026-09-01T11:00", global = "2026-12-11T11:00"))

    /** An event lag of 100 days (09-01 → 12-10). */
    private fun borrowedLag100() = listOf(run(2, jp = "2026-09-01T11:00", global = "2026-12-10T11:00"))

    private var nextId = 1L

    private fun run(
        id: Int,
        jp: String? = null,
        global: String? = null,
        globalDays: Long = 14,
        runType: EventRunType = EventRunType.FIRST,
    ) = EventRun(
        id,
        runType,
        jp?.let { Span(kst(it), kst(it) + Duration.ofDays(14)) },
        global?.let { Span(kst(it), kst(it) + Duration.ofDays(globalDays)) },
    )

    private fun season(
        id: Long,
        jp: Boolean,
        details: ScheduleDetails,
        start: String,
        jpSeasonId: Long? = null,
        display: Int? = null,
    ) = SeasonRun(id, jp, details, Span(kst(start), kst(start) + Duration.ofDays(7)), jpSeasonId, display)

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
        offset(start),
    )

    private fun entry(
        details: ScheduleDetails,
        start: String,
        end: String?,
        afterMaintenance: Boolean = false,
        region: EntryRegion = EntryRegion.KR,
        url: String = "https://forum.nexon.com/bluearchive/board_view?board=1076&thread=0",
    ) = StoredEntry(nextId++, url, region, Span(kst(start), end?.let { kst(it) }), afterMaintenance, details)

    /** A Japan notice's entry of 7 days less a minute, as a run is written. */
    private fun jpEntry(
        details: ScheduleDetails,
        start: String,
    ) = entry(
        details,
        start,
        LocalDateTime
            .parse(start)
            .plusDays(7)
            .minusMinutes(1)
            .toString(),
        region = EntryRegion.JP,
        url = JP_NOTICE,
    )

    private fun recollect(
        mode: RecollectMode,
        vararg students: Int,
    ) = RecollectDetails(mode, students.toList())

    private fun tactical(
        season: Int,
        start: String,
        end: String? = null,
        anchor: TacticalChallengeAnchor? = null,
        japan: Boolean = anchor != null,
    ): StoredEntry =
        entry(
            TacticalChallengeDetails(season, null, anchor),
            start,
            end,
            region = if (japan) EntryRegion.JP else EntryRegion.KR,
            url = if (japan) JP_NOTICE else "https://forum.nexon.com/bluearchive/board_view?board=1076&thread=0",
        )

    private fun other(
        label: String,
        start: String,
        end: String,
    ) = entry(OtherDetails(label), start, end)

    private fun timeAttack(
        id: Int,
        type: DungeonType,
    ) = TimeAttackDetails(id, type, Terrain.STREET, listOf(ArmorType.LIGHT))

    private fun raid(
        id: Int,
        terrain: Terrain,
        armor: ArmorType,
    ) = MultiFloorRaidDetails(id, terrain, listOf(armor), null)

    private fun pickup(
        runType: PickupRunType,
        vararg students: Int,
    ) = PickupDetails(students.toList(), runType)

    private fun kst(local: String): Instant = offset(local).toInstant()

    private fun offset(local: String): OffsetDateTime = LocalDateTime.parse(local).atOffset(KST)

    private companion object {
        const val JP_NOTICE = "https://bluearchive.jp/news/newsJump/1"
    }
}
