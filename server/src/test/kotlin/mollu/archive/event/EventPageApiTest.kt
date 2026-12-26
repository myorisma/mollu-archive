package mollu.archive.event

import mollu.archive.basedata.Terrain
import mollu.archive.basedata.schaledb.EventStageArmor
import mollu.archive.basedata.schaledb.EventStageKind
import mollu.archive.schedule.EventRunType
import mollu.archive.schedule.ForecastState
import mollu.archive.schedule.KST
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
        for (id in 10001..10004) student(id)
        // The rerun's Japan pickup starts with it, so the 미래시 draws it in the rerun's row.
        dsl.execute(
            "insert into schedule_observations (region, kind, source_id, starts_at, ends_at, details, observed_at) " +
                "values ('jp', 'pickup', '10003-10004', $T, $T, cast(? as jsonb), $T)",
            ts("2026-10-01T11:00"),
            ts("2026-10-15T11:00"),
            """{"studentIds": [10003, 10004], "runType": "first"}""",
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
                EventPickupResponse(EventRunType.FIRST, ForecastState.CONFIRMED, listOf(10001, 10002)),
                EventPickupResponse(EventRunType.RERUN, ForecastState.FORECAST, listOf(10003, 10004)),
            ),
            events.detail(844, now).pickups,
        )
        assertEquals(
            listOf(EventPickupResponse(EventRunType.FIRST, ForecastState.CONFIRMED, listOf(10004))),
            events.detail(846, now).pickups,
        )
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
            jsonPath("$.pickups[0].studentIds[1]") { value(10002) }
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
    ) {
        dsl.execute(
            "insert into recruitment_banners (period_id, type, rerun, event_id, pickup_student_id, stack_scope, " +
                "source_url, created_at, updated_at) values (1, ?, false, ?, ?, 'regular', ?, now(), now())",
            type,
            eventId,
            studentId,
            "https://example.test/banner/$type/$eventId/$studentId",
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

    private fun kst(local: String): Instant = LocalDateTime.parse(local).atOffset(KST).toInstant()

    private companion object {
        const val T = "cast(? as timestamptz)"
        const val N1 = "https://forum.nexon.com/bluearchive/board_view?board=1076&thread=1"
        const val N2 = "https://forum.nexon.com/bluearchive/board_view?board=1076&thread=2"
    }
}
