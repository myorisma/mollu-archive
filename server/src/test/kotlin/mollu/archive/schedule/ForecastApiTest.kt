package mollu.archive.schedule

import mollu.archive.basedata.ArmorType
import mollu.archive.basedata.BossAttackType
import mollu.archive.basedata.RecruitKind
import mollu.archive.basedata.Terrain
import mollu.archive.tactic.PortraitFace
import org.jooq.DSLContext
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.get
import java.time.Instant
import java.time.LocalDateTime
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

/**
 * `GET /api/v1/forecast` against the test database (spec 8): what it reads, the names and picture
 * addresses it adds (null when missing or taken down; a rerun's own event ID finds the event's
 * pictures), the last applied import, and that anyone may call it. The calculation itself is
 * [ForecastCalculatorTest].
 */
@SpringBootTest
@AutoConfigureMockMvc
class ForecastApiTest {
    @Autowired
    lateinit var dsl: DSLContext

    @Autowired
    lateinit var forecasts: ForecastService

    @Autowired
    lateinit var mockMvc: MockMvc

    private val now = kst("2027-01-10T12:00")

    @BeforeEach
    fun data() {
        dsl.execute(
            "truncate table game_events, schedule_observations, schedule_entries, forecast_baselines, " +
                "event_pictures, import_runs, operation_flags, students, jp_only_time_attacks, raid_pictures, " +
                "time_attack_rules restart identity cascade",
        )
        // Japan 08-01 → Korea 11-10: 101 days.
        event(844, "first", "2026-08-01T11:00", "2026-11-10T11:00", "테스트 이벤트")
        // The rerun as the import stores it (event 844, run "rerun"), without a name of its own:
        // 10-01 + 101 days = 01-10, late.
        event(844, "rerun", "2026-10-01T11:00", null, null)
        // 10-20 + 101 days = 01-29; no pictures.
        event(845, "first", "2026-10-20T11:00", null, null)
        picture(844, "banner")
        picture(844, "enter")
        student(10001, keys = true, kind = "limited")
        student(10002, keys = false)
        student(10003, keys = false)
        // The rerun's pickup starts with it in Japan, so it is drawn in the rerun's row.
        dsl.execute(
            "insert into schedule_observations (region, kind, source_id, starts_at, ends_at, details, observed_at) " +
                "values ('jp', 'pickup', '10001-10002', $T, $T, cast(? as jsonb), $T)",
            ts("2026-10-01T11:00"),
            ts("2026-10-15T11:00"),
            """{"studentIds": [10001, 10002], "runType": "first"}""",
            ts("2026-10-01T12:00"),
        )
        importRun("2027-01-10T06:10", """{"schedule": {"problems": [{"source": "events", "message": "x"}]}}""")
        // Later, but its schedule record was not saved: not the last applied one.
        importRun("2027-01-10T07:00", """{"schedule": {"problems": [{"source": "record", "message": "x"}]}}""")
    }

    @Test
    fun `events carry their pictures and name, a rerun its event's, and pickups their portraits`() {
        val response = forecasts.forecast(now)

        assertEquals(kst("2027-01-10T06:10"), response.lastImportAt)
        assertEquals(emptyList(), response.hiddenKinds)
        // The Japan-only student no record names: the pickup fallback line, its bound the first day of
        // the record (10-01) + 101 days = 01-10 00:00, passed, so late and first.
        val line = response.items[0]
        assertEquals(ForecastGroup.UPCOMING, line.group)
        assertEquals(kst("2027-01-10T00:00"), line.startsBy)
        assertEquals(true, line.late)
        assertNull(line.startsAt)
        assertEquals(listOf(10003), line.students.map { it.id })
        val rerun = response.items[1]
        assertEquals(ForecastGroup.UPCOMING, rerun.group)
        assertEquals(true, rerun.late)
        assertEquals(kst("2027-01-10T11:00"), rerun.startsAt)
        assertEquals(
            ForecastEventResponse(
                844,
                EventRunType.RERUN,
                "테스트 이벤트",
                "/images/events/banner/844-0123456789ab.png",
                "/images/events/enter/844-0123456789ab.png",
                null,
                null,
                null,
            ),
            rerun.event,
        )
        assertEquals(
            listOf(
                ForecastStudentResponse(
                    10001,
                    "학생10001",
                    PickupRunType.FIRST,
                    "/images/students/collection/10001-0123456789ab.webp",
                    "/images/students/icon/10001-0123456789ab.webp",
                    RecruitKind.LIMITED,
                ),
                // No kind in the data: the band shows the run alone.
                ForecastStudentResponse(10002, "학생10002", PickupRunType.FIRST, null, null, null),
            ),
            rerun.pickups.single().students,
        )
        val other = response.items[2]
        assertEquals(ForecastEventResponse(845, EventRunType.FIRST, null, null, null, null, null, null), other.event)
        assertEquals(kst("2027-01-29T11:00"), other.startsAt)
        assertEquals(3, response.items.size)
    }

    /** Spec 4.1 v1.283: campaigns are on the home only, never a 미래시 item. */
    @Test
    fun `a campaign is not a forecast item`() {
        entry("campaign", """{"areas": ["bounty"], "multiplier": 2}""")

        assertTrue(forecasts.forecast(now).items.none { it.kind == ScheduleKind.CAMPAIGN })
    }

    /** Plan 4.8: a 리콜렉트 or 앙코르 run is its own row, with its mode and its candidates' portraits. */
    @Test
    fun `a recollect run is its own row with its mode and candidates`() {
        entry("recollect", """{"mode": "encore", "studentIds": [10002, 10001]}""")

        val run = forecasts.forecast(now).items.single { it.kind == ScheduleKind.RECOLLECT }
        assertEquals(ForecastState.CONFIRMED, run.state)
        assertEquals(ForecastRecollectResponse(RecollectMode.ENCORE), run.recollect)
        assertEquals(listOf(10002, 10001), run.students.map { it.id })
        assertEquals("/images/students/icon/10001-0123456789ab.webp", run.students[1].imageUrl)
        assertTrue(run.pickups.isEmpty())
    }

    /** Home plan H2: the home's maintenance line links the notice of its own entry. */
    @Test
    fun `a confirmed entry carries its notice address, a forecast none`() {
        entry("maintenance", "{}")

        val items = forecasts.forecast(now).items
        assertEquals(
            "https://forum.nexon.com/bluearchive/board_view?board=1076&thread=1",
            items.single { it.kind == ScheduleKind.MAINTENANCE }.sourceUrl,
        )
        assertTrue(items.filter { it.state == ForecastState.FORECAST }.all { it.sourceUrl == null })
    }

    @Test
    fun `a confirmed entry naming a rerun by its own ID (10000 + the event ID) is that rerun`() {
        entry("event", """{"eventId": 10844, "runType": "rerun"}""")

        val confirmed = forecasts.forecast(now).items.single { it.state == ForecastState.CONFIRMED }

        assertEquals(
            ForecastEventResponse(
                844,
                EventRunType.RERUN,
                "테스트 이벤트",
                "/images/events/banner/844-0123456789ab.png",
                "/images/events/enter/844-0123456789ab.png",
                null,
                null,
                null,
            ),
            confirmed.event,
        )
    }

    @Test
    fun `a confirmed rerun named 10844 and the global record of (844, rerun) are one row`() {
        dsl.execute(
            "update game_events set global_starts_at = $T, global_ends_at = $T " +
                "where event_id = 844 and run_type = 'rerun'",
            ts("2027-01-12T11:00"),
            ts("2027-01-20T11:00"),
        )
        // The rerun ID with another run type is still the rerun (logged).
        entry("event", """{"eventId": 10844, "runType": "first"}""")

        val events = forecasts.forecast(now).items.filter { it.kind == ScheduleKind.EVENT }

        val rerun = events.single { it.event!!.eventId == 844 && it.event.runType == EventRunType.RERUN }
        assertEquals(ForecastState.CONFIRMED, rerun.state)
        assertEquals(kst("2027-01-12T11:00"), rerun.startsAt)
        assertEquals("/images/events/banner/844-0123456789ab.png", rerun.event!!.bannerUrl)
        // Only event 845's forecast is left beside it: no second rerun row and no rerun forecast.
        assertEquals(listOf(845), events.filter { it !== rerun }.map { it.event!!.eventId })
    }

    @Test
    fun `a Korean end the source leaves out comes from the reviewed list`() {
        // Event 854 as the import stores it: no end in either region.
        dsl.execute(
            "insert into game_events (event_id, run_type, jp_starts_at, global_starts_at, name, created_at, " +
                "updated_at) values (854, 'first', $T, $T, null, now(), now())",
            ts("2026-01-20T11:00"),
            ts("2026-05-26T11:00"),
        )

        val item = forecasts.forecast(kst("2026-06-01T12:00")).items.single { it.event?.eventId == 854 }

        assertEquals(Instant.parse("2026-06-09T01:59:00Z"), item.endsAt)
    }

    @Test
    fun `a stored no-end close reads as no end`() {
        // As an import before the no-end rule wrote it.
        dsl.execute(
            "update game_events set global_starts_at = $T, " +
                "global_ends_at = cast('2099-12-31T15:00:00Z' as timestamptz) " +
                "where event_id = 845 and run_type = 'first'",
            ts("2027-01-01T11:00"),
        )

        val item = forecasts.forecast(now).items.single { it.event?.eventId == 845 }

        assertEquals(ForecastGroup.ONGOING, item.group)
        assertNull(item.endsAt)
        // 01-01 + 14 days.
        assertTrue(forecasts.forecast(kst("2027-01-15T11:00")).items.none { it.event?.eventId == 845 })
    }

    @Test
    fun `a stored no-end close of a record or a season reads as no end`() {
        dsl.execute(
            "insert into schedule_observations (region, kind, source_id, starts_at, ends_at, details, observed_at) " +
                "values ('global', 'time_attack', '7', $T, cast('2099-12-31T15:00:00Z' as timestamptz), " +
                "cast(? as jsonb), now())",
            ts("2027-01-05T11:00"),
            """{"timeAttackId": 7, "dungeonType": "escort", "terrain": "indoor", "armorTypes": ["heavy"]}""",
        )
        dsl.execute(
            "insert into bosses (key, external_id, origin, name, supports_total_assault, supports_grand_assault, " +
                "armor_type, created_at, updated_at) " +
                "values ('noend', null, 'manual', '테스트보스', true, false, 'heavy', now(), now())",
        )
        dsl.execute(
            "insert into seasons (region, content, external_id, season_display, boss_key, terrain, starts_at, " +
                "ends_at, origin, created_at, updated_at) " +
                "values ('global', 'total_assault', null, 'T1', 'noend', 'indoor', $T, " +
                "cast('2099-12-31T15:00:00Z' as timestamptz), 'manual', now(), now())",
            ts("2027-01-06T11:00"),
        )
        try {
            val items = forecasts.forecast(now).items

            val drill = items.single { it.kind == ScheduleKind.TIME_ATTACK }
            val season = items.single { it.kind == ScheduleKind.TOTAL_ASSAULT }
            for (item in listOf(drill, season)) {
                assertEquals(ForecastGroup.ONGOING, item.group, item.kind.code)
                assertNull(item.endsAt, item.kind.code)
            }
        } finally {
            dsl.execute("delete from seasons where boss_key = 'noend'")
            dsl.execute("delete from bosses where key = 'noend'")
        }
    }

    /** Design standard 52.3: a 제약해제결전 row has its boss by stem, the one background and the face point. */
    @Test
    fun `a 제약해제결전 row carries its boss picture by stem, the shared background and the file's face point`() {
        raidPicture("multi-floor-raid", "set", "png")
        raidPicture("multi-floor-raid", "lobby-bg", "webp")
        floorRaid(1000101, "chokmah", "2027-01-06T11:00")
        floorRaid(1000102, "set", "2027-01-20T11:00")
        try {
            val rows =
                forecasts
                    .forecast(now)
                    .items
                    .mapNotNull { it.multiFloorRaid }
                    .associateBy { it.multiFloorRaidId }

            val set = rows[1000102]!!
            assertEquals("/images/multi-floor-raids/set-0123456789ab.png", set.portraitUrl)
            assertEquals("/images/multi-floor-raids/lobby-bg-0123456789ab.webp", set.lobbyBgUrl)
            assertEquals(PortraitFace(50, 22, 1.4), set.portraitFace)
            // No picture uploaded: no address, and the face point is the centre's.
            val chokmah = rows[1000101]!!
            assertNull(chokmah.portraitUrl)
            assertEquals("/images/multi-floor-raids/lobby-bg-0123456789ab.webp", chokmah.lobbyBgUrl)
            assertEquals(PortraitFace.CENTER, chokmah.portraitFace)

            dsl.execute(
                "insert into operation_flags (flag, scope, note, set_at) values " +
                    "('assets_taken_down', 'multi-floor-raids/', 'test', now())",
            )
            val down = forecasts.forecast(now).items.firstNotNullOf { it.multiFloorRaid }
            assertNull(down.portraitUrl)
            assertNull(down.lobbyBgUrl)
        } finally {
            dsl.execute("delete from schedule_observations where kind = 'multi_floor_raid' and source_id like '10001%'")
        }
    }

    /** Design standard 52.3 and spec 8: a drill row has its enemy picture and its rule icons. */
    @Test
    fun `a drill row carries its enemy picture and its rules with their icons`() {
        raidPicture("drill-enemy", "escort", "png")
        raidPicture("drill-enemy", "ground", "jpg")
        raidPicture("timeattack-rule", "timeattackgeas_icon_fake_a", "png")
        dsl.execute(
            "insert into time_attack_rules (time_attack_id, rules, created_at, updated_at) values (7, cast(? as jsonb), now(), now())",
            """[{"name": "규칙 하나", "icon": "timeattackgeas_icon_fake_a"}, {"name": "규칙 둘", "icon": "timeattackgeas_icon_fake_b"}]""",
        )
        entry(
            "time_attack",
            """{"timeAttackId": 7, "dungeonType": "escort", "terrain": "indoor", "armorTypes": ["heavy"]}""",
        )

        val drill = forecasts.forecast(now).items.firstNotNullOf { it.timeAttack }

        assertEquals("/images/enemies/drill/escort-0123456789ab.png", drill.artUrl)
        // The one drill background every drill shares (v1.190), stored as the JPEG it is.
        assertEquals("/images/enemies/drill/ground-0123456789ab.jpg", drill.groundUrl)
        assertEquals(
            listOf(
                ForecastDrillRuleResponse(
                    "규칙 하나",
                    "/images/ui/timeattack-rules/timeattackgeas_icon_fake_a-0123456789ab.png",
                ),
                ForecastDrillRuleResponse("규칙 둘", null),
            ),
            drill.rules,
        )

        // Without it the card draws the drill gradient.
        dsl.execute("delete from raid_pictures where name = 'ground'")
        assertNull(
            forecasts
                .forecast(now)
                .items
                .firstNotNullOf { it.timeAttack }
                .groundUrl,
        )
    }

    /** Design standard 52.6: a 전술 대회 entry is a confirmed row with its map, or the stand-ins. */
    @Test
    fun `a tactical challenge row carries its season, terrain and map, or the hidden map`() {
        raidPicture("arena-map", "street_02", "png")
        raidPicture("arena-map", "obscured", "png")
        entry("tactical_challenge", """{"season": 4, "mapKey": "Street_02"}""")

        val row = forecasts.forecast(now).items.single { it.kind == ScheduleKind.TACTICAL_CHALLENGE }
        assertEquals(ForecastState.CONFIRMED, row.state)
        assertEquals(
            ForecastTacticalChallengeResponse(
                4,
                "Street_02",
                Terrain.STREET,
                "/images/ui/arena-maps/street_02-0123456789ab.png",
            ),
            row.tacticalChallenge,
        )

        dsl.execute("delete from schedule_entries")
        entry("tactical_challenge", """{"season": 5, "mapKey": null}""")
        val bare = forecasts.forecast(now).items.single { it.kind == ScheduleKind.TACTICAL_CHALLENGE }
        assertEquals(
            ForecastTacticalChallengeResponse(5, null, null, "/images/ui/arena-maps/obscured-0123456789ab.png"),
            bare.tacticalChallenge,
        )
        // Spec 4.1 "전술 대회 terrain": an entered terrain is sent when there is no map key.
        dsl.execute("delete from schedule_entries")
        entry("tactical_challenge", """{"season": 6, "mapKey": null, "terrain": "outdoor"}""")
        assertEquals(
            Terrain.OUTDOOR,
            forecasts
                .forecast(now)
                .items
                .single { it.kind == ScheduleKind.TACTICAL_CHALLENGE }
                .tacticalChallenge!!
                .terrain,
        )
        dsl.execute("delete from raid_pictures where kind = 'arena-map'")
        assertNull(
            forecasts
                .forecast(now)
                .items
                .single {
                    it.kind == ScheduleKind.TACTICAL_CHALLENGE
                }.tacticalChallenge!!
                .mapUrl,
        )
    }

    /**
     * Plan 2026-12-22-tactical-challenge-jp-forecast 3.2 to 3.4: the predicted next season is a 예상
     * row, the running season ends at its start marked as predicted, and the Japanese season is on
     * no row.
     */
    @Test
    fun `the predicted 전술 대회 season is a 예상 row and the running season ends at its start`() {
        // Korean season 11 without an end; Japanese season 20 shipped with event 845 (Korea 01-29, 예상).
        dsl.execute(
            "insert into schedule_entries (source_url, notice_date, region, kind, starts_at, ends_at, " +
                "after_maintenance, details, created_at) values " +
                "('https://forum.nexon.com/bluearchive/board_view?board=1076&thread=2', date '2026-09-01', 'kr', " +
                "'tactical_challenge', $T, null, true, cast('{\"season\": 11, \"mapKey\": null}' as jsonb), now()), " +
                "('https://bluearchive.jp/news/newsJump/1', date '2026-10-20', 'jp', 'tactical_challenge', $T, null, " +
                "false, cast('{\"season\": 20, \"mapKey\": null, \"anchor\": {\"eventId\": 845}}' as jsonb), now())",
            ts("2026-09-08T11:00"),
            ts("2026-10-20T11:00"),
        )

        val rows = forecasts.forecast(now).items.filter { it.kind == ScheduleKind.TACTICAL_CHALLENGE }
        assertEquals(listOf(11, 12), rows.map { it.tacticalChallenge!!.season })
        val (running, next) = rows
        assertEquals(ForecastState.CONFIRMED, running.state)
        assertEquals(kst("2027-01-29T11:00"), running.endsAt)
        assertEquals(true, running.tacticalChallenge!!.endForecast)
        assertEquals(ForecastState.FORECAST, next.state)
        assertEquals(kst("2027-01-29T11:00"), next.startsAt)
        assertNull(next.endsAt)
        assertEquals(kst("2026-10-20T11:00"), next.jpStartsAt)
        assertEquals(false, next.tacticalChallenge!!.endForecast)
    }

    /** Design standard 43.5 item 2: a boss row shows the My tactics card's pair, never the Insane art. */
    @Test
    fun `a season row carries its boss's lobby picture and the background of its terrain`() {
        boss("pics", banner = true, insane = true)
        boss("bare", banner = false, insane = false)
        // The banner's face point and scale go with it; the Insane art's do not.
        dsl.execute(
            "update bosses set banner_face_x = 30, banner_face_y = 40, banner_scale = 1.2, " +
                "insane_face_x = 70, insane_face_y = 20, insane_scale = 0.8 where key = 'pics'",
        )
        lobbyBackground("pics", "indoor", takenDown = false)
        lobbyBackground("pics", "outdoor", takenDown = false)
        season("pics", "indoor", "2027-01-06T11:00")
        season("bare", "outdoor", "2027-01-20T11:00")
        try {
            val rows = forecasts.forecast(now).items.filter { it.kind == ScheduleKind.TOTAL_ASSAULT }

            val pics = rows.single { it.assault!!.bossKey == "pics" }.assault!!
            assertEquals("/images/bosses/banner/pics-0123456789ab.png", pics.portraitUrl)
            assertEquals("/images/bosses/lobby-bg/pics/indoor-0123456789ab.png", pics.lobbyBgUrl)
            assertEquals(PortraitFace(30, 40, 1.2), pics.portraitFace)
            val bare = rows.single { it.assault!!.bossKey == "bare" }.assault!!
            assertNull(bare.portraitUrl, "no banner: the gradient fallback")
            assertNull(bare.lobbyBgUrl)
            assertEquals(PortraitFace.CENTER, bare.portraitFace)

            // A taken down row or prefix gives null, as everywhere else.
            dsl.execute("update bosses set banner_taken_down = true where key = 'pics'")
            dsl.execute(
                "insert into operation_flags (flag, scope, note, set_at) values " +
                    "('assets_taken_down', 'bosses/lobby-bg/', 'test', now())",
            )
            val down =
                forecasts
                    .forecast(now)
                    .items
                    .first { it.assault?.bossKey == "pics" }
                    .assault!!
            assertNull(down.portraitUrl)
            assertNull(down.lobbyBgUrl)
            assertEquals(PortraitFace.CENTER, down.portraitFace, "no picture: no face point")
        } finally {
            dsl.execute("delete from seasons where boss_key in ('pics', 'bare')")
            dsl.execute("delete from boss_lobby_backgrounds where boss_key = 'pics'")
            dsl.execute("delete from bosses where key in ('pics', 'bare')")
        }
    }

    /** A Total Assault boss is hit by its armor type and, when it has one, its sub armor type. */
    @Test
    fun `a total assault row carries its boss's armor type and sub armor type`() {
        boss("two", banner = false, insane = false)
        boss("one", banner = false, insane = false)
        dsl.execute("update bosses set armor_type = 'special', sub_armor_type = 'light' where key = 'two'")
        season("two", "street", "2027-01-06T11:00")
        season("one", "indoor", "2027-01-20T11:00")
        try {
            val rows = forecasts.forecast(now).items.filter { it.kind == ScheduleKind.TOTAL_ASSAULT }

            assertEquals(
                listOf(ArmorType.SPECIAL, ArmorType.LIGHT),
                rows.single { it.assault!!.bossKey == "two" }.assault!!.armorTypes,
            )
            assertEquals(listOf(ArmorType.HEAVY), rows.single { it.assault!!.bossKey == "one" }.assault!!.armorTypes)
        } finally {
            dsl.execute("delete from seasons where boss_key in ('two', 'one')")
            dsl.execute("delete from bosses where key in ('two', 'one')")
        }
    }

    /** Spec 8 v1.214: each battle row carries its representative high-difficulty attack type. */
    @Test
    fun `battle rows carry the representative high-difficulty attack type, null when unknown`() {
        boss("hit", banner = false, insane = false)
        boss("plain", banner = false, insane = false)
        dsl.execute("update bosses set attack_type = 'normal', attack_type_insane = 'mystic' where key = 'hit'")
        season("hit", "street", "2027-01-06T11:00")
        season("plain", "indoor", "2027-01-20T11:00")
        entry(
            "time_attack",
            """{"timeAttackId": 7, "dungeonType": "escort", "terrain": "indoor", "armorTypes": ["heavy"], """ +
                """"attackType": "normal"}""",
        )
        entry(
            "multi_floor_raid",
            """{"multiFloorRaidId": 1000201, "terrain": "indoor", "armorTypes": ["heavy"], "bossName": null, """ +
                """"attackType": "explosion"}""",
        )
        floorRaid(1000202, "set", "2027-01-20T11:00")
        try {
            val items = forecasts.forecast(now).items
            val assaults = items.mapNotNull { it.assault }.associate { it.bossKey to it.attackType }
            assertEquals(BossAttackType.MYSTIC, assaults["hit"], "the Insane value")
            assertNull(assaults["plain"])
            assertEquals(BossAttackType.NORMAL, items.firstNotNullOf { it.timeAttack }.attackType)
            val raids = items.mapNotNull { it.multiFloorRaid }.associate { it.multiFloorRaidId to it.attackType }
            assertEquals(BossAttackType.EXPLOSION, raids[1000201])
            assertNull(raids[1000202], "a row written before the field has none")
        } finally {
            dsl.execute("delete from seasons where boss_key in ('hit', 'plain')")
            dsl.execute("delete from bosses where key in ('hit', 'plain')")
            dsl.execute("delete from schedule_observations where kind = 'multi_floor_raid' and source_id like '10002%'")
        }
    }

    @Test
    fun `an event ID outside 10001 to 19999 is kept as it is`() {
        entry("event", """{"eventId": 60000, "runType": "first"}""")
        entry("event", """{"eventId": 20000, "runType": "rerun"}""")

        val confirmed = forecasts.forecast(now).items.filter { it.state == ForecastState.CONFIRMED }

        assertEquals(
            listOf(60000 to EventRunType.FIRST, 20000 to EventRunType.RERUN).sortedBy { it.first },
            confirmed.map { it.event!!.eventId!! to it.event.runType }.sortedBy { it.first },
        )
        assertEquals(listOf(null, null), confirmed.map { it.event!!.bannerUrl })
    }

    @Test
    fun `a stored Japan-only time attack is in the drill fallback line`() {
        dsl.execute(
            "insert into jp_only_time_attacks (time_attack_id, details, created_at, updated_at) " +
                "values (7, cast(? as jsonb), now(), now())",
            """{"timeAttackId": 7, "dungeonType": "escort", "terrain": "indoor", "armorTypes": ["heavy"]}""",
        )

        val line = forecasts.forecast(now).items.single { it.kind == ScheduleKind.TIME_ATTACK }

        assertEquals(ForecastState.FORECAST, line.state)
        assertEquals(kst("2027-01-10T00:00"), line.startsBy)
        assertNull(line.startsAt)
        assertNull(line.jpStartsAt)
        assertNull(line.timeAttack)
        assertEquals(listOf(7 to DungeonType.ESCORT), line.timeAttacks.map { it.timeAttackId to it.dungeonType })
    }

    @Test
    fun `a taken down picture or prefix gives null`() {
        dsl.execute("update event_pictures set taken_down = true where kind = 'enter'")
        dsl.execute(
            "insert into operation_flags (flag, scope, note, set_at) values " +
                "('assets_taken_down', 'events/banner/', 'test', now()), " +
                "('assets_taken_down', 'students/collection/', 'test', now())",
        )

        val rerun = forecasts.forecast(now).items.first { it.event != null }

        assertNull(rerun.event!!.bannerUrl)
        assertNull(rerun.event.enterUrl)
        val student = rerun.pickups.single().students[0]
        assertNull(student.collectionUrl)
        assertEquals("/images/students/icon/10001-0123456789ab.webp", student.imageUrl)
    }

    @Test
    fun `the event carries its main picture and title logo, null when missing or taken down`() {
        picture(844, "main", "webp")
        picture(844, "logo")

        val rerun = forecasts.forecast(now).items.first { it.event?.eventId == 844 }
        assertEquals("/images/events/main/844-0123456789ab.webp", rerun.event!!.mainUrl)
        assertEquals("/images/events/logo/844-0123456789ab.png", rerun.event.logoUrl)
        val other = forecasts.forecast(now).items.first { it.event?.eventId == 845 }
        assertNull(other.event!!.mainUrl)
        assertNull(other.event.logoUrl)

        dsl.execute("update event_pictures set taken_down = true where kind = 'main'")
        dsl.execute(
            "insert into operation_flags (flag, scope, note, set_at) values " +
                "('assets_taken_down', 'events/logo/', 'test', now())",
        )
        val down = forecasts.forecast(now).items.first { it.event?.eventId == 844 }
        assertNull(down.event!!.mainUrl)
        assertNull(down.event.logoUrl)
        assertEquals("/images/events/banner/844-0123456789ab.png", down.event.bannerUrl)
    }

    @Test
    fun `the event carries its key art from the notice, null when missing or taken down`() {
        // The kind is key_art, the prefix events/key-art/; the source is the notice's address.
        dsl.execute(
            "insert into event_pictures (event_id, kind, storage_key, source_url, copied_from, created_at, " +
                "updated_at) values (844, 'key_art', 'events/key-art/844-0123456789ab.webp', ?, 'upload', now(), now())",
            "https://forum.nexon.com/bluearchive/board_view?thread=9",
        )
        assertThrows<RuntimeException> {
            dsl.execute(
                "insert into event_pictures (event_id, kind, storage_key, created_at, updated_at) " +
                    "values (845, 'key_art', 'events/key_art/845-0123456789ab.webp', now(), now())",
            )
        }

        val rerun = forecasts.forecast(now).items.first { it.event?.eventId == 844 }
        assertEquals("/images/events/key-art/844-0123456789ab.webp", rerun.event!!.keyArtUrl)
        assertNull(
            forecasts
                .forecast(now)
                .items
                .first { it.event?.eventId == 845 }
                .event!!
                .keyArtUrl,
        )

        dsl.execute(
            "insert into operation_flags (flag, scope, note, set_at) values " +
                "('assets_taken_down', 'events/key-art/', 'test', now())",
        )
        assertNull(
            forecasts
                .forecast(now)
                .items
                .first { it.event?.eventId == 844 }
                .event!!
                .keyArtUrl,
        )
    }

    @Test
    fun `entries of an unknown kind or unreadable details are skipped, and readable ones show`() {
        entry("future_kind", """{}""")
        entry("other", """{"label": 1}""")
        entry("other", """{"label": "출석 이벤트"}""")

        val labels = forecasts.forecast(now).items.mapNotNull { it.label }

        assertEquals(listOf("출석 이벤트"), labels)
    }

    @Test
    fun `anyone may read it`() {
        dsl.execute("truncate table import_runs")

        mockMvc.get("/api/v1/forecast").andExpect {
            status { isOk() }
            jsonPath("$.lastImportAt") { value(null as Any?) }
            jsonPath("$.hiddenKinds") { isArray() }
            jsonPath("$.items") { isArray() }
        }
    }

    private fun event(
        id: Int,
        runType: String,
        jp: String,
        global: String?,
        name: String?,
    ) {
        dsl.execute(
            "insert into game_events (event_id, run_type, jp_starts_at, jp_ends_at, " +
                "global_starts_at, global_ends_at, name, created_at, updated_at) values (?, ?, $T, $T, $T, $T, ?, now(), now())",
            id,
            runType,
            ts(jp),
            ts(jp, 14),
            global?.let { ts(it) },
            global?.let { ts(it, 14) },
            name,
        )
    }

    private fun picture(
        id: Int,
        kind: String,
        extension: String = "png",
    ) {
        dsl.execute(
            "insert into event_pictures (event_id, kind, storage_key, source_url, copied_from, " +
                "created_at, updated_at) values (?, ?, ?, 'upload', 'upload', now(), now())",
            id,
            kind,
            "events/$kind/$id-0123456789ab.$extension",
        )
    }

    private fun student(
        id: Int,
        keys: Boolean,
        kind: String? = null,
    ) {
        dsl.execute(
            "insert into students (id, origin, name, role, attack_type, defense_type, released_jp, released_global, " +
                "image_key, collection_key, recruit_kind, created_at, updated_at) " +
                "values (?, 'schaledb', ?, 'striker', 'explosion', 'light', true, false, ?, ?, ?, now(), now())",
            id,
            "학생$id",
            if (keys) "students/icon/$id-0123456789ab.webp" else null,
            if (keys) "students/collection/$id-0123456789ab.webp" else null,
            kind,
        )
    }

    private fun boss(
        key: String,
        banner: Boolean,
        insane: Boolean,
    ) {
        dsl.execute(
            "insert into bosses (key, external_id, origin, name, supports_total_assault, supports_grand_assault, " +
                "armor_type, banner_key, insane_key, created_at, updated_at) " +
                "values (?, null, 'manual', ?, true, false, 'heavy', ?, ?, now(), now())",
            key,
            "보스$key",
            if (banner) "bosses/banner/$key-0123456789ab.png" else null,
            if (insane) "bosses/banner-insane/$key-0123456789ab.png" else null,
        )
    }

    private fun floorRaid(
        id: Int,
        bossKey: String,
        start: String,
    ) {
        dsl.execute(
            "insert into schedule_observations (region, kind, source_id, starts_at, ends_at, details, observed_at) " +
                "values ('global', 'multi_floor_raid', ?, $T, $T, cast(? as jsonb), now())",
            id.toString(),
            ts(start),
            ts(start, 7),
            """{"multiFloorRaidId": $id, "terrain": "indoor", "armorTypes": ["heavy"], "bossName": null, """ +
                """"bossKey": "$bossKey"}""",
        )
    }

    private fun raidPicture(
        kind: String,
        name: String,
        type: String,
    ) {
        val prefix =
            mapOf(
                "multi-floor-raid" to "multi-floor-raids/",
                "drill-enemy" to "enemies/drill/",
                "timeattack-rule" to "ui/timeattack-rules/",
                "arena-map" to "ui/arena-maps/",
            ).getValue(kind)
        dsl.execute(
            "insert into raid_pictures (kind, name, storage_key, source_url, copied_from, created_at, updated_at) " +
                "values (?, ?, ?, 'upload', 'upload', now(), now())",
            kind,
            name,
            "$prefix$name-0123456789ab.$type",
        )
    }

    private fun lobbyBackground(
        bossKey: String,
        terrain: String,
        takenDown: Boolean,
    ) {
        dsl.execute(
            "insert into boss_lobby_backgrounds (boss_key, terrain, storage_key, taken_down) values (?, ?, ?, ?)",
            bossKey,
            terrain,
            "bosses/lobby-bg/$bossKey/$terrain-0123456789ab.png",
            takenDown,
        )
    }

    private fun season(
        bossKey: String,
        terrain: String,
        start: String,
    ) {
        dsl.execute(
            "insert into seasons (region, content, external_id, season_display, boss_key, terrain, starts_at, " +
                "ends_at, origin, created_at, updated_at) " +
                "values ('global', 'total_assault', null, ?, ?, ?, $T, $T, 'manual', now(), now())",
            "S$bossKey",
            bossKey,
            terrain,
            ts(start),
            ts(start, 7),
        )
    }

    private fun importRun(
        finished: String,
        details: String,
    ) {
        dsl.execute(
            "insert into import_runs (source, triggered_by, status, started_at, finished_at, added_count, " +
                "changed_count, unchanged_count, missing_count, failed_count, details) " +
                "values ('schaledb', 'command', 'succeeded', $T, $T, 0, 0, 0, 0, 0, cast(? as jsonb))",
            ts(finished),
            ts(finished),
            details,
        )
    }

    private fun entry(
        kind: String,
        details: String,
    ) {
        dsl.execute(
            "insert into schedule_entries (source_url, notice_date, region, kind, starts_at, ends_at, " +
                "after_maintenance, details, created_at) values " +
                "('https://forum.nexon.com/bluearchive/board_view?board=1076&thread=1', date '2027-01-05', 'kr', ?, " +
                "$T, $T, false, cast(? as jsonb), now())",
            kind,
            ts("2027-01-12T11:00"),
            ts("2027-01-20T11:00"),
            details,
        )
    }

    /** ISO text for a `$T` placeholder: plain SQL binds a time as text. */
    private fun ts(
        local: String,
        plusDays: Long = 0,
    ): String =
        LocalDateTime
            .parse(local)
            .atOffset(KST)
            .plusDays(plusDays)
            .toString()

    private fun kst(local: String): Instant = LocalDateTime.parse(local).atOffset(KST).toInstant()

    private companion object {
        const val T = "cast(? as timestamptz)"
    }
}
