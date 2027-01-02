package mollu.archive.event

import mollu.archive.basedata.Region
import mollu.archive.schedule.EventRunType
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
import kotlin.test.assertNull

/** `GET /api/v1/events` and `GET /api/v1/events/{eventId}` against the test database (spec 8, S-events). */
@SpringBootTest
@AutoConfigureMockMvc
class EventApiTest {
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
            "truncate table game_events, event_pictures, event_currencies, operation_flags, students, raid_pictures " +
                "restart identity cascade",
        )
        event(901, "first", "2026-01-01T11:00", "2026-04-01T11:00", "테스트 이벤트")
        // A rerun only Japan has had: Korea still reads the first run's lists.
        event(901, "rerun", "2026-09-01T11:00", null, null)
        // Opens in Japan after now: not on the list.
        event(902, "first", "2090-06-01T11:00", null, null)
        event(903, "first", "2026-11-01T11:00", null, null)
        // A rerun started in Korea: the rerun lists.
        event(904, "first", "2025-06-01T11:00", "2025-09-01T11:00", null)
        event(904, "rerun", "2026-06-01T11:00", "2026-10-01T11:00", null)
        // A Korean rerun only scheduled: the first run's lists, and the list sorts by the started one.
        event(905, "first", "2025-01-01T11:00", "2025-04-01T11:00", null)
        event(905, "rerun", "2026-05-01T11:00", "2090-01-01T11:00", null)
        // An older Korean start but a newer Japan start than 901; 906 and 907 tie on both.
        event(906, "first", "2026-10-01T11:00", "2026-03-01T11:00", null)
        event(907, "first", "2026-10-01T11:00", "2026-03-01T11:00", null)
        picture(901, "banner")
        student(10001, releasedGlobal = true)
        student(10002, releasedGlobal = false)
        student(10003, releasedGlobal = true)
        currency(80001, 901, "가짜 재화 하나")
        bonus(80001, "first", "global", 10001, 1500)
        bonus(80001, "first", "jp", 10001, 1500)
        bonus(80001, "rerun", "jp", 10003, 800)
        bonus(80001, "rerun", "jp", 10001, 1200)
        currency(80002, 901, null)
        bonus(80002, "first", "jp", 10001, 1000)
        bonus(80002, "first", "jp", 10002, 2000)
        currency(80003, 903, "가짜 재화 둘")
        bonus(80003, "first", "global", 10002, 500)
        bonus(80003, "first", "jp", 10003, 900)
        currency(80004, 904, null)
        bonus(80004, "first", "global", 10001, 500)
        bonus(80004, "rerun", "jp", 10003, 900)
        bonus(80004, "rerun", "jp", 10001, 900)
        bonus(80004, "rerun", "jp", 10002, 1000)
        // Only a student not out in Korea: still sent, empty, in its place.
        currency(80006, 904, null)
        bonus(80006, "first", "jp", 10002, 2000)
        currency(80005, 905, null)
        bonus(80005, "first", "jp", 10003, 700)
        bonus(80005, "rerun", "jp", 10001, 1200)
    }

    @Test
    fun `the list holds the events opened on some server, newest started Korean start first, with every run`() {
        val list = events.list(now).events

        // 903 has no Korean start yet; 902 has not opened anywhere; 905's Korean rerun has not started.
        assertEquals(listOf(903, 904, 901, 907, 906, 905), list.map { it.eventId })
        val event = list[2]
        assertEquals("테스트 이벤트", event.name)
        assertEquals(
            listOf(
                EventRunResponse(
                    EventRunType.FIRST,
                    EventPeriodResponse(kst("2026-04-01T11:00"), kst("2026-04-15T11:00")),
                    EventPeriodResponse(kst("2026-01-01T11:00"), kst("2026-01-15T11:00")),
                ),
                EventRunResponse(
                    EventRunType.RERUN,
                    null,
                    EventPeriodResponse(kst("2026-09-01T11:00"), kst("2026-09-15T11:00")),
                ),
            ),
            event.runs,
        )
        assertEquals("/images/events/banner/901-0123456789ab.png", event.bannerUrl)
        assertNull(event.enterUrl)
        assertNull(event.keyArtUrl)
        assertNull(event.keyArtFocusY)
        assertNull(list[0].name)
    }

    @Test
    fun `a run end the source leaves out comes from the reviewed list`() {
        // Event 854 as the import stores it: no Korean end; Japan with SchaleDB's far-off close, as an
        // older import wrote it, which counts as empty too.
        dsl.execute(
            "insert into game_events (event_id, run_type, jp_starts_at, jp_ends_at, global_starts_at, name, " +
                "created_at, updated_at) values (854, 'first', $T, $NO_END, $T, null, now(), now())",
            ts("2026-01-20T11:00"),
            ts("2026-05-26T11:00"),
        )
        // A far-off close on a run the list does not have: no end.
        dsl.execute(
            "insert into game_events (event_id, run_type, jp_starts_at, global_starts_at, global_ends_at, name, " +
                "created_at, updated_at) values (908, 'first', $T, $T, $NO_END, null, now(), now())",
            ts("2026-01-01T11:00"),
            ts("2026-02-01T11:00"),
        )

        val byId = events.list(now).events.associateBy { it.eventId }
        val run = byId.getValue(854).runs.single()

        assertEquals(Instant.parse("2026-06-09T01:59:00Z"), run.global!!.endsAt)
        assertEquals(Instant.parse("2026-01-29T01:59:00Z"), run.jp!!.endsAt)
        assertEquals(run, events.detail(854, now).runs.single())
        val farOff = byId.getValue(908).runs.single()
        assertNull(farOff.global!!.endsAt)
        // A source end, when there is one, is kept.
        val sourced = byId.getValue(901).runs[0]
        assertEquals(kst("2026-04-15T11:00"), sourced.global!!.endsAt)
    }

    @Test
    fun `key art comes with its pinned focus, else the foot`() {
        event(811, "first", "2025-06-01T11:00", "2025-09-01T11:00", null)
        picture(811, "key_art")
        picture(903, "key_art")

        val byId = events.list(now).events.associateBy { it.eventId }

        assertEquals(15, byId.getValue(811).keyArtFocusY)
        assertEquals(100, byId.getValue(903).keyArtFocusY)
        assertNull(byId.getValue(901).keyArtFocusY)
    }

    @Test
    fun `a rerun only in Japan keeps the first run's lists, Global first, else Jp of students out in Korea`() {
        assertEquals(
            listOf(
                EventCurrencyResponse(
                    80001,
                    "가짜 재화 하나",
                    1,
                    Region.GLOBAL,
                    EventRunType.FIRST,
                    listOf(EventBonusStudentResponse(10001, 1500)),
                    "/images/items/currency/80001.webp",
                ),
                // No Global list: EventBonus Jp, without 10002, who is not out in Korea.
                EventCurrencyResponse(
                    80002,
                    null,
                    2,
                    Region.JP,
                    EventRunType.FIRST,
                    listOf(EventBonusStudentResponse(10001, 1000)),
                    "/images/items/currency/80002.webp",
                ),
            ),
            events.detail(901, now).currencies,
        )
        // The Global list as it is, a student not out in Korea included; no picture before a Korean run (11.1).
        assertEquals(
            listOf(
                EventCurrencyResponse(
                    80003,
                    "가짜 재화 둘",
                    1,
                    Region.GLOBAL,
                    EventRunType.FIRST,
                    listOf(EventBonusStudentResponse(10002, 500)),
                    null,
                ),
            ),
            events.detail(903, now).currencies,
        )
    }

    @Test
    fun `with no run started in Korea the Jp list keeps the students not out in Korea`() {
        currency(80007, 903, null)
        bonus(80007, "first", "jp", 10003, 900)
        bonus(80007, "first", "jp", 10002, 2000)
        assertEquals(
            EventCurrencyResponse(
                80007,
                null,
                2,
                Region.JP,
                EventRunType.FIRST,
                listOf(EventBonusStudentResponse(10002, 2000), EventBonusStudentResponse(10003, 900)),
                null,
            ),
            events.detail(903, now).currencies[1],
        )
        // A rerun with no run of the event started in Korea: unfiltered too.
        event(908, "first", "2025-10-01T11:00", null, null)
        event(908, "rerun", "2026-10-01T11:00", null, null)
        currency(80008, 908, null)
        bonus(80008, "first", "jp", 10002, 1000)
        val rerunOnly = events.detail(908, now).currencies[0]
        assertEquals(listOf(EventBonusStudentResponse(10002, 1000)), rerunOnly.students)
        // 901 has started in Korea: its Jp list still drops 10002 (the test above).
        val kept = events.detail(901, now).currencies[1]
        assertEquals(listOf(EventBonusStudentResponse(10001, 1000)), kept.students)
    }

    @Test
    fun `a rerun started in Korea reads the rerun lists, and a scheduled one does not`() {
        assertEquals(
            listOf(
                // Rerun Jp without 10002; the same bonus goes by the lower student ID.
                EventCurrencyResponse(
                    80004,
                    null,
                    1,
                    Region.JP,
                    EventRunType.RERUN,
                    listOf(EventBonusStudentResponse(10001, 900), EventBonusStudentResponse(10003, 900)),
                    "/images/items/currency/80004.webp",
                ),
                // No rerun list, and nobody left after the filter: sent empty, its order kept.
                EventCurrencyResponse(
                    80006,
                    null,
                    2,
                    Region.JP,
                    EventRunType.FIRST,
                    emptyList(),
                    "/images/items/currency/80006.webp",
                ),
            ),
            events.detail(904, now).currencies,
        )
        assertEquals(
            listOf(
                EventCurrencyResponse(
                    80005,
                    null,
                    1,
                    Region.JP,
                    EventRunType.FIRST,
                    listOf(EventBonusStudentResponse(10003, 700)),
                    "/images/items/currency/80005.webp",
                ),
            ),
            events.detail(905, now).currencies,
        )
    }

    @Test
    fun `the currency pictures go with their prefix taken down`() {
        dsl.execute(
            "insert into operation_flags (flag, scope, note, set_at) " +
                "values ('assets_taken_down', 'items/currency/', 'test', now())",
        )

        assertEquals(listOf(null, null), events.detail(901, now).currencies.map { it.pictureUrl })
    }

    @Test
    fun `treasures list each size with a recorded picture, by width then height, and no other event's`() {
        treasure("901-3x2-board")
        treasure("901-3x2-icon")
        treasure("901-1x1-icon")
        treasure("901-2x2-board", key = null)
        treasure("901-2x1-board", takenDown = true)
        treasure("9010-4x4-board")
        treasure("903-1x2-board")

        assertEquals(
            listOf(
                EventTreasureResponse(1, 1, null, "/images/events/treasure/901-1x1-icon-0123456789ab.webp"),
                EventTreasureResponse(
                    3,
                    2,
                    "/images/events/treasure/901-3x2-board-0123456789ab.webp",
                    "/images/events/treasure/901-3x2-icon-0123456789ab.webp",
                ),
            ),
            events.detail(901, now).treasures,
        )
        assertEquals(emptyList(), events.detail(904, now).treasures)
        mockMvc.get("/api/v1/events/901").andExpect {
            status { isOk() }
            jsonPath("$.treasures[1].width") { value(3) }
            jsonPath("$.treasures[1].height") { value(2) }
            jsonPath("$.treasures.length()") { value(2) }
        }
    }

    @Test
    fun `treasure addresses go with their prefix taken down`() {
        treasure("901-3x2-board")
        dsl.execute(
            "insert into operation_flags (flag, scope, note, set_at) " +
                "values ('assets_taken_down', 'events/treasure/', 'test', now())",
        )

        assertEquals(listOf(EventTreasureResponse(3, 2, null, null)), events.detail(901, now).treasures)
    }

    @Test
    fun `anyone may read both, and an unknown or unopened event is 404 eventNotFound`() {
        mockMvc.get("/api/v1/events").andExpect {
            status { isOk() }
            jsonPath("$.events[2].runs[0].runType") { value("first") }
        }
        mockMvc.get("/api/v1/events/901").andExpect {
            status { isOk() }
            jsonPath("$.eventId") { value(901) }
            jsonPath("$.currencies[0].region") { value("global") }
            jsonPath("$.currencies[0].list") { value("first") }
            jsonPath("$.currencies[0].students[0].bonusBp") { value(1500) }
        }
        for (id in listOf(902, 999)) {
            mockMvc.get("/api/v1/events/$id").andExpect {
                status { isNotFound() }
                jsonPath("$.code") { value("eventNotFound") }
            }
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
    ) {
        dsl.execute(
            "insert into event_pictures (event_id, kind, storage_key, source_url, copied_from, " +
                "created_at, updated_at) values (?, ?, ?, 'upload', 'upload', now(), now())",
            id,
            kind,
            "events/${kind.replace('_', '-')}/$id-0123456789ab.png",
        )
    }

    private fun treasure(
        name: String,
        key: String? = "events/treasure/$name-0123456789ab.webp",
        takenDown: Boolean = false,
    ) {
        dsl.execute(
            "insert into raid_pictures (kind, name, storage_key, source_url, copied_from, taken_down, " +
                "created_at, updated_at) values ('treasure', ?, ?, 'upload', 'upload', ?, now(), now())",
            name,
            key,
            takenDown,
        )
    }

    private fun student(
        id: Int,
        releasedGlobal: Boolean,
    ) {
        dsl.execute(
            "insert into students (id, origin, name, role, attack_type, defense_type, released_jp, released_global, " +
                "created_at, updated_at) values (?, 'schaledb', ?, 'striker', 'explosion', 'light', true, ?, now(), now())",
            id,
            "학생$id",
            releasedGlobal,
        )
    }

    private fun currency(
        itemId: Int,
        eventId: Int,
        name: String?,
    ) {
        dsl.execute(
            "insert into event_currencies (item_id, event_id, name, updated_at) values (?, ?, ?, now())",
            itemId,
            eventId,
            name,
        )
    }

    private fun bonus(
        itemId: Int,
        list: String,
        region: String,
        studentId: Int,
        bonusBp: Int,
    ) {
        dsl.execute(
            "insert into event_bonus_students (item_id, list, region, student_id, bonus_bp) values (?, ?, ?, ?, ?)",
            itemId,
            list,
            region,
            studentId,
            bonusBp,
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

        /** SchaleDB's "no end" close as an older import stored it. */
        const val NO_END = "cast('2099-12-31T15:00:00Z' as timestamptz)"
    }
}
