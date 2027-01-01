package mollu.archive.event

import mollu.archive.basedata.Terrain
import mollu.archive.basedata.schaledb.EventStageArmor
import mollu.archive.basedata.schaledb.EventStageKind
import mollu.archive.schedule.EventRunType
import mollu.archive.schedule.ForecastState
import mollu.archive.schedule.KST
import mollu.archive.schedule.PickupRunType
import org.jooq.DSLContext
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.get
import java.time.Instant
import java.time.LocalDateTime
import kotlin.test.assertEquals

/** `GET /api/v1/events/{eventId}` `pickups` and `stages` (spec 7, 8, 11.1), made-up data only. */
@SpringBootTest
@AutoConfigureMockMvc
class EventPageApiTest {
    @Autowired
    lateinit var dsl: DSLContext

    @Autowired
    lateinit var events: EventService

    @Autowired
    lateinit var mockMvc: MockMvc

    private val now = kst("2027-01-10T12:00")

    @BeforeEach
    fun data() {
        dsl.execute(
            "truncate table game_events, event_pictures, event_currencies, event_stages, operation_flags, " +
                "students, recruitment_banners, recruitment_periods, schedule_entries, schedule_observations, " +
                "forecast_baselines, import_runs restart identity cascade",
        )
        event(844, "first", "2026-08-01T11:00", "2026-11-10T11:00")
        // Only in Japan: its pickups come from the 미래시's forecast row.
        event(844, "rerun", "2026-10-01T11:00", null)
        event(846, "first", "2026-06-01T11:00", "2026-09-01T11:00")
        for (id in listOf(10001, 10002, 10003, 10004, 10009)) student(id)
        // The rerun's Japan pickup starts with it, so the 미래시 draws it in the rerun's row. 10009 has
        // no Korean banner and no stored date.
        dsl.execute(
            "insert into schedule_observations (region, kind, source_id, starts_at, ends_at, details, observed_at) " +
                "values ('jp', 'pickup', '10003-10004-10009', $T, $T, cast(? as jsonb), $T)",
            ts("2026-10-01T11:00"),
            ts("2026-10-15T11:00"),
            """{"studentIds": [10003, 10004, 10009], "runType": "first"}""",
            ts("2026-10-01T12:00"),
        )
        dsl.execute(
            "insert into import_runs (source, triggered_by, status, started_at, finished_at, added_count, " +
                "changed_count, unchanged_count, missing_count, failed_count, details) " +
                "values ('schaledb', 'command', 'succeeded', $T, $T, 0, 0, 0, 0, 0, cast('{}' as jsonb))",
            ts("2027-01-10T06:10"),
            ts("2027-01-10T06:10"),
        )
        period()
        banner("pickup", 844, 10001)
        // A 리콜렉트 is not the event's, nor a banner of another event.
        banner("recollect", 844, 10003)
        banner("pickup", 846, 10004)
        // The bound entry of the same notice and start adds 10002 (10001 shows once); an unbound one adds nothing.
        entry(N1, "event", """{"eventId": 844, "runType": "first"}""")
        entry(N1, "pickup", """{"studentIds": [10002, 10001], "runType": "first", "eventBound": true}""")
        entry(N1, "pickup", """{"studentIds": [10004], "runType": "first", "eventBound": false}""")
        entry(N2, "pickup", """{"studentIds": [10003], "runType": "first", "eventBound": true}""")
        stage(9010102, 844, "quest", 2, "가짜 퀘스트 둘", "{heavy,light}", 360, 3)
        stage(9010101, 844, "quest", 1, "가짜 퀘스트 하나", "{light}", 75, null)
        stage(9010201, 844, "challenge", 1, "가짜 챌린지", "{special}", null, null)
        stage(9020101, 846, "quest", 1, "다른 이벤트", "{light}", 75, null)
        // An Ex stage, two field stages, a Normal armour, no armour, and an armour name with no code
        // (the stage is served with its known armour only).
        dsl.execute(
            "insert into event_stages (stage_id, event_id, kind, number, stage_label, area, level, terrain, " +
                "armor_types, other_armor, star_condition, updated_at) values " +
                // The Ex stage has a ★ time; a field stage shows none even with one.
                "(9010304, 844, 'challenge', null, 'EX', null, 23, 'outdoor', '{light}', '{}', '{90,1}', now()), " +
                "(9017302, 844, 'challenge', null, null, 3, 23, 'outdoor', '{light}', '{}', null, now()), " +
                "(9017301, 844, 'challenge', null, null, 3, 23, 'outdoor', '{light}', '{}', '{60,1}', now()), " +
                "(9010205, 844, 'challenge', 5, null, null, 23, 'outdoor', '{normal,light}', '{}', null, now()), " +
                "(9010206, 844, 'challenge', 6, null, null, 23, 'outdoor', '{}', '{}', null, now()), " +
                "(9010207, 844, 'challenge', 7, null, null, 23, 'outdoor', '{light}', '{Paper}', null, now())",
        )
    }

    @Test
    fun `pickups come from the event's banners and bound entries, and a run not in Korea from the 미래시`() {
        assertEquals(
            listOf(
                EventPickupResponse(EventRunType.FIRST, ForecastState.CONFIRMED, firsts(10001, 10002)),
                // The forecast keeps the 미래시's own run of each student: firsts in a rerun. 10003 and
                // 10004 were out in Korea (their 2026-11-10 banners) before the forecast start, so
                // they are not New; 10009, with no releasedOn, is.
                EventPickupResponse(
                    EventRunType.RERUN,
                    ForecastState.FORECAST,
                    listOf(
                        EventPickupStudentResponse(10003, PickupRunType.FIRST, isNew = false),
                        EventPickupStudentResponse(10004, PickupRunType.FIRST, isNew = false),
                        EventPickupStudentResponse(10009, PickupRunType.FIRST, isNew = true),
                    ),
                ),
            ),
            events.detail(844, now).pickups,
        )
        assertEquals(
            listOf(EventPickupResponse(EventRunType.FIRST, ForecastState.CONFIRMED, firsts(10004))),
            events.detail(846, now).pickups,
        )
    }

    @Test
    fun `each pickup student has its own run, and one released before its banner is not new`() {
        for (id in 10005..10008) student(id)
        dsl.execute(
            "insert into student_kr_release_dates (student_id, released_on, source_url) " +
                "values (10006, date '2021-11-09', 'https://example.test/release/10006'), " +
                "(10008, date '2021-11-09', 'https://example.test/release/10008')",
        )
        // A first run (the 860 shape): a debut, a 복각 student, one in a rerun banner and a first
        // entry (first wins), one released before in a first banner and a rerun entry (first, not new),
        // and a launch-day student in its first banner (first, not new).
        event(860, "first", "2026-06-01T11:00", "2026-11-10T11:00")
        // Periods 2 (not started), 3 and 4 (later than period 1).
        for ((start, end) in listOf(
            "2027-02-01" to "2027-02-15",
            "2026-12-01" to "2026-12-15",
            "2026-12-20" to "2027-01-03",
        )) {
            dsl.execute(
                "insert into recruitment_periods (starts_at, ends_at) values ($T, $T)",
                ts("${start}T11:00"),
                ts("${end}T11:00"),
            )
        }
        // The debut's earliest first banner counts, read neither first nor last: a later one before
        // it and another after it keep it New.
        banner("pickup", 860, 10001, period = 3)
        banner("pickup", 860, 10001)
        banner("pickup", 860, 10002, rerun = true)
        banner("pickup", 860, 10005, rerun = true)
        banner("pickup", 860, 10006)
        banner("pickup", 860, 10008)
        // No releasedOn (no stored date, its only banner not started yet): the step does nothing.
        banner("pickup", 860, 10007, period = 2)
        banner("pickup", 860, 10001, period = 4)
        entry(N3, "event", """{"eventId": 860, "runType": "first"}""")
        entry(N3, "pickup", """{"studentIds": [10005], "runType": "first", "eventBound": true}""")
        entry(N3, "pickup", """{"studentIds": [10006], "runType": "rerun", "eventBound": true}""")
        // A rerun run (the 848 shape) with a debut.
        event(848, "first", "2025-01-01T11:00", "2025-06-01T11:00")
        event(848, "rerun", "2026-06-01T11:00", "2026-11-10T11:00")
        banner("pickup", 10848, 10003)
        assertEquals(
            listOf(
                EventPickupResponse(
                    EventRunType.FIRST,
                    ForecastState.CONFIRMED,
                    listOf(
                        EventPickupStudentResponse(10001, PickupRunType.FIRST, isNew = true),
                        EventPickupStudentResponse(10002, PickupRunType.RERUN, isNew = false),
                        EventPickupStudentResponse(10005, PickupRunType.FIRST, isNew = true),
                        EventPickupStudentResponse(10006, PickupRunType.FIRST, isNew = false),
                        EventPickupStudentResponse(10008, PickupRunType.FIRST, isNew = false),
                        EventPickupStudentResponse(10007, PickupRunType.FIRST, isNew = true),
                    ),
                ),
            ),
            events.detail(860, now).pickups,
        )
        assertEquals(
            listOf(EventPickupResponse(EventRunType.RERUN, ForecastState.CONFIRMED, firsts(10003))),
            events.detail(848, now).pickups,
        )
    }

    @Test
    fun `a banner that starts before the event's first Korean day is not in its pickups`() {
        for (id in listOf(10005, 10006, 10007, 10008)) student(id)
        // The 701 shape: notices name the event for older Korean runs that the base data lacks.
        event(701, "first", "2024-01-01T11:00", "2024-06-11T12:30")
        // The 854 shape: a run with no Korean end, its later banners still the event's.
        dsl.execute(
            "insert into game_events (event_id, run_type, jp_starts_at, jp_ends_at, global_starts_at, " +
                "global_ends_at, name, created_at, updated_at) values (854, 'first', $T, $T, $T, null, null, now(), now())",
            ts("2026-01-01T11:00"),
            ts("2026-01-01T11:00", 14),
            ts("2026-05-26T11:00"),
        )
        // No Korean run: every banner stays.
        event(870, "first", "2026-01-01T11:00", null)
        // Periods 2 to 6.
        for (start in listOf("2022-06-28", "2023-05-16", "2024-06-11", "2026-05-26", "2026-06-23")) {
            dsl.execute(
                "insert into recruitment_periods (starts_at, ends_at) values ($T, $T)",
                ts("${start}T11:00"),
                ts("${start}T11:00", 7),
            )
        }
        // Two years before the run: one student only there, one (10006) also in the run's rerun banner.
        banner("pickup", 701, 10005, period = 2)
        banner("pickup", 701, 10006, period = 3)
        // The run's start day, an hour and a half before the run opens: the event's.
        banner("pickup", 701, 10007, period = 4)
        banner("pickup", 701, 10006, rerun = true, period = 4)
        banner("pickup", 854, 10001, period = 5)
        banner("pickup", 854, 10002, period = 6)
        banner("pickup", 870, 10008, period = 2)
        assertEquals(
            listOf(
                EventPickupResponse(
                    EventRunType.FIRST,
                    ForecastState.CONFIRMED,
                    listOf(
                        EventPickupStudentResponse(10007, PickupRunType.FIRST, isNew = true),
                        EventPickupStudentResponse(10006, PickupRunType.RERUN, isNew = false),
                    ),
                ),
            ),
            events.detail(701, now).pickups,
        )
        assertEquals(
            listOf(EventPickupResponse(EventRunType.FIRST, ForecastState.CONFIRMED, firsts(10001, 10002))),
            events.detail(854, now).pickups,
        )
        assertEquals(
            listOf(EventPickupResponse(EventRunType.FIRST, ForecastState.CONFIRMED, firsts(10008))),
            events.detail(870, now).pickups,
        )
    }

    /** Event story rework plan 9: the older Korean runs of 701 from the checked list. */
    @Test
    fun `701's older runs each take the banners that start in them, never the event's pickups`() {
        for (id in listOf(10005, 10006, 10007)) student(id)
        // A Korean start before the older runs: their banners still stay out of the pickups.
        event(701, "first", "2021-12-01T11:00", "2022-01-04T11:00")
        // Periods 2 to 5: in the first, second and fourth older run, and one after them.
        for (start in listOf("2022-06-28", "2023-01-03", "2023-05-16", "2024-06-11")) {
            dsl.execute(
                "insert into recruitment_periods (starts_at, ends_at) values ($T, $T)",
                ts("${start}T11:00"),
                ts("${start}T11:00", 14),
            )
        }
        // Ends a week after the first run: still that run's, as it starts in it.
        banner("pickup", 701, 10005, period = 2)
        // A 복각 student, and one out before in a first banner (first, not New).
        banner("pickup", 701, 10006, rerun = true, period = 3)
        banner("pickup", 701, 10005, period = 3)
        banner("pickup", 701, 10007, period = 4)
        banner("pickup", 701, 10007, rerun = true, period = 5)
        // Starts exactly as the first run ends: not that run's, so it stays in the pickups.
        dsl.execute(
            "insert into recruitment_periods (starts_at, ends_at) values ($T, $T)",
            ts("2022-07-05T12:00"),
            ts("2022-07-05T12:00", 14),
        )
        banner("pickup", 701, 10006, rerun = true, period = 6)
        val detail = events.detail(701, now)
        assertEquals(
            listOf(
                EventOlderRunResponse(kst("2022-06-21T04:00"), kst("2022-07-05T12:00"), firsts(10005)),
                EventOlderRunResponse(
                    kst("2022-12-27T11:00"),
                    kst("2023-01-10T10:59"),
                    listOf(
                        EventPickupStudentResponse(10006, PickupRunType.RERUN, isNew = false),
                        EventPickupStudentResponse(10005, PickupRunType.FIRST, isNew = false),
                    ),
                ),
                // A run of the list with no banner here: its dates, no students.
                EventOlderRunResponse(kst("2023-02-14T11:00"), kst("2023-02-28T10:59"), emptyList()),
                EventOlderRunResponse(kst("2023-05-16T11:00"), kst("2023-05-30T10:59"), firsts(10007)),
            ),
            detail.olderRuns,
        )
        assertEquals(
            listOf(
                EventPickupResponse(
                    EventRunType.FIRST,
                    ForecastState.CONFIRMED,
                    listOf(
                        EventPickupStudentResponse(10007, PickupRunType.RERUN, isNew = false),
                        EventPickupStudentResponse(10006, PickupRunType.RERUN, isNew = false),
                    ),
                ),
            ),
            detail.pickups,
        )
        assertEquals(emptyList(), events.detail(844, now).olderRuns)
        mockMvc.get("/api/v1/events/701").andExpect {
            jsonPath("$.olderRuns.length()") { value(4) }
            jsonPath("$.olderRuns[0].startsAt") { exists() }
            jsonPath("$.olderRuns[0].endsAt") { exists() }
            jsonPath("$.olderRuns[1].students[0].id") { value(10006) }
            jsonPath("$.olderRuns[1].students[0].runType") { value("rerun") }
            jsonPath("$.olderRuns[1].students[0].isNew") { value(false) }
        }
        mockMvc.get("/api/v1/events/844").andExpect { jsonPath("$.olderRuns.length()") { value(0) } }
    }

    @Test
    fun `stages are 퀘스트 then 챌린지 by number, and the event_stages flag hides the names at once`() {
        val stages =
            listOf(
                stageResponse(9010101, EventStageKind.QUEST, 1, "가짜 퀘스트 하나", listOf(EventStageArmor.LIGHT), 75, null),
                stageResponse(
                    9010102,
                    EventStageKind.QUEST,
                    2,
                    "가짜 퀘스트 둘",
                    listOf(EventStageArmor.HEAVY, EventStageArmor.LIGHT),
                    360,
                    3,
                ),
                stageResponse(
                    9010201,
                    EventStageKind.CHALLENGE,
                    1,
                    "가짜 챌린지",
                    listOf(EventStageArmor.SPECIAL),
                    null,
                    null,
                    starSeconds = 120,
                ),
                stageResponse(
                    9010205,
                    EventStageKind.CHALLENGE,
                    5,
                    null,
                    listOf(EventStageArmor.NORMAL, EventStageArmor.LIGHT),
                ),
                stageResponse(9010206, EventStageKind.CHALLENGE, 6, null, emptyList()),
                stageResponse(9010207, EventStageKind.CHALLENGE, 7, null, listOf(EventStageArmor.LIGHT)),
                // Ex after the numbers, with no gap: the highest Stage (7) + 1; then the field
                // stages, numbered by stage ID order.
                stageResponse(
                    9010304,
                    EventStageKind.CHALLENGE,
                    8,
                    null,
                    listOf(EventStageArmor.LIGHT),
                    mark = EventStageMark.EX,
                    starSeconds = 90,
                ),
                stageResponse(
                    9017301,
                    EventStageKind.CHALLENGE,
                    1,
                    null,
                    listOf(EventStageArmor.LIGHT),
                    mark = EventStageMark.FIELD,
                ),
                stageResponse(
                    9017302,
                    EventStageKind.CHALLENGE,
                    2,
                    null,
                    listOf(EventStageArmor.LIGHT),
                    mark = EventStageMark.FIELD,
                ),
            )
        assertEquals(stages, events.detail(844, now).stages)

        dsl.execute(
            "insert into operation_flags (flag, scope, note, set_at) values ('game_text_hidden', 'event_stages', 'test', now())",
        )
        assertEquals(stages.map { it.copy(name = null) }, events.detail(844, now).stages)
    }

    @Test
    fun `the response names the stage and pickup fields as spec 8 does`() {
        mockMvc.get("/api/v1/events/844").andExpect {
            status { isOk() }
            jsonPath("$.pickups[1].runType") { value("rerun") }
            jsonPath("$.pickups[1].state") { value("forecast") }
            jsonPath("$.pickups[0].students[1].id") { value(10002) }
            jsonPath("$.pickups[0].students[1].runType") { value("first") }
            jsonPath("$.pickups[0].students[1].isNew") { value(true) }
            jsonPath("$.stages[0].kind") { value("quest") }
            jsonPath("$.stages[0].terrain") { value("outdoor") }
            jsonPath("$.stages[1].armorTypes[0]") { value("heavy") }
            jsonPath("$.stages[1].seconds") { value(360) }
            jsonPath("$.stages[1].turns") { value(3) }
            jsonPath("$.stages[2].kind") { value("challenge") }
            jsonPath("$.stages[2].seconds") { doesNotExist() }
            jsonPath("$.stages[2].starSeconds") { value(120) }
            jsonPath("$.stages[0].starSeconds") { doesNotExist() }
            jsonPath("$.stages[0].mark") { doesNotExist() }
            jsonPath("$.stages[3].armorTypes[0]") { value("normal") }
            jsonPath("$.stages[5].armorTypes[0]") { value("light") }
            jsonPath("$.stages[6].mark") { value("ex") }
            jsonPath("$.stages[6].number") { value(8) }
            jsonPath("$.stages[7].mark") { value("field") }
            jsonPath("$.stages[7].number") { value(1) }
            jsonPath("$.stages[6].starSeconds") { value(90) }
            jsonPath("$.stages[7].starSeconds") { doesNotExist() }
        }
        mockMvc.get("/api/v1/events/846").andExpect {
            jsonPath("$.stages.length()") { value(1) }
        }
    }

    /** Links plan 5: the event names its main story chapter once that chapter is entered. */
    @Test
    fun `an event lists its linked main story chapter once it is entered`() {
        event(854, "first", "2026-04-01T11:00", "2026-05-26T11:00")
        assertEquals(emptyList(), events.detail(854, now).mainStoryChapters)
        assertEquals(emptyList(), events.detail(844, now).mainStoryChapters)

        dsl.execute(
            "insert into schedule_entries (source_url, notice_date, region, kind, starts_at, ends_at, " +
                "after_maintenance, details, created_at) values " +
                "('https://forum.nexon.com/bluearchive/board_view?thread=9', " +
                "cast('2026-03-01' as date), 'kr', 'main_story', $T, null, false, cast(? as jsonb), now())",
            ts("2026-03-02T11:00"),
            """{"part": 1, "volume": "Ex. 데카그라마톤 편", "chapter": 3}""",
        )
        mockMvc.get("/api/v1/events/854").andExpect {
            jsonPath("$.mainStoryChapters.length()") { value(1) }
            jsonPath("$.mainStoryChapters[0].part") { value(1) }
            jsonPath("$.mainStoryChapters[0].volume") { value("Ex. 데카그라마톤 편") }
            jsonPath("$.mainStoryChapters[0].chapter") { value(3) }
        }
    }

    private fun event(
        id: Int,
        runType: String,
        jp: String,
        global: String?,
    ) {
        dsl.execute(
            "insert into game_events (event_id, run_type, jp_starts_at, jp_ends_at, " +
                "global_starts_at, global_ends_at, name, created_at, updated_at) values (?, ?, $T, $T, $T, $T, null, now(), now())",
            id,
            runType,
            ts(jp),
            ts(jp, 14),
            global?.let { ts(it) },
            global?.let { ts(it, 14) },
        )
    }

    private fun student(id: Int) {
        dsl.execute(
            "insert into students (id, origin, name, role, attack_type, defense_type, released_jp, released_global, " +
                "created_at, updated_at) values (?, 'schaledb', ?, 'striker', 'explosion', 'light', true, true, now(), now())",
            id,
            "학생$id",
        )
    }

    private fun period() {
        dsl.execute(
            "insert into recruitment_periods (starts_at, ends_at) values ($T, $T)",
            ts("2026-11-10T11:00"),
            ts("2026-11-10T11:00", 14),
        )
    }

    private fun banner(
        type: String,
        eventId: Int,
        studentId: Int,
        rerun: Boolean = false,
        period: Int = 1,
    ) {
        dsl.execute(
            "insert into recruitment_banners (period_id, type, rerun, event_id, pickup_student_id, stack_scope, " +
                "source_url, created_at, updated_at) values (?, ?, ?, ?, ?, 'regular', ?, now(), now())",
            period,
            type,
            rerun,
            eventId,
            studentId,
            "https://example.test/banner/$type/$eventId/$studentId/$period",
        )
    }

    private fun entry(
        sourceUrl: String,
        kind: String,
        details: String,
    ) {
        dsl.execute(
            "insert into schedule_entries (source_url, notice_date, region, kind, starts_at, ends_at, " +
                "after_maintenance, details, created_at) values (?, date '2026-11-05', 'kr', ?, $T, $T, false, " +
                "cast(? as jsonb), now())",
            sourceUrl,
            kind,
            ts("2026-11-10T11:00"),
            ts("2026-11-10T11:00", 14),
            details,
        )
    }

    /** The response of a [stage] row: level 23, outdoor. */
    private fun stageResponse(
        stageId: Int,
        kind: EventStageKind,
        number: Int,
        name: String?,
        armor: List<EventStageArmor>,
        seconds: Int? = null,
        turns: Int? = null,
        mark: EventStageMark? = null,
        starSeconds: Int? = null,
    ) = EventStageResponse(
        stageId,
        kind,
        mark,
        number,
        name,
        23,
        Terrain.OUTDOOR,
        armor,
        seconds,
        turns,
        starSeconds,
        // No Versions stored: the first run only.
        listOf(EventRunType.FIRST),
        rerun = null,
    )

    private fun stage(
        id: Int,
        eventId: Int,
        kind: String,
        number: Int,
        name: String,
        armor: String,
        seconds: Int?,
        turns: Int?,
    ) {
        dsl.execute(
            "insert into event_stages (stage_id, event_id, kind, number, name, level, terrain, armor_types, " +
                "star_condition, challenge_seconds, challenge_turns, other_armor, updated_at) " +
                "values (?, ?, ?, ?, ?, 23, 'outdoor', cast(? as varchar(16)[]), '{120,1}', ?, ?, '{}', now())",
            id,
            eventId,
            kind,
            number,
            name,
            armor,
            seconds,
            turns,
        )
    }

    private fun ts(
        local: String,
        plusDays: Long = 0,
    ): String =
        LocalDateTime
            .parse(local)
            .atOffset(KST)
            .plusDays(plusDays)
            .toString()

    private fun firsts(vararg ids: Int) = ids.map { EventPickupStudentResponse(it, PickupRunType.FIRST, isNew = true) }

    private fun kst(local: String): Instant = LocalDateTime.parse(local).atOffset(KST).toInstant()

    private companion object {
        const val T = "cast(? as timestamptz)"
        const val N1 = "https://forum.nexon.com/bluearchive/board_view?board=1076&thread=1"
        const val N2 = "https://forum.nexon.com/bluearchive/board_view?board=1076&thread=2"
        const val N3 = "https://forum.nexon.com/bluearchive/board_view?board=1076&thread=3"
    }
}
