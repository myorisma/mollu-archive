package mollu.archive.web

import mollu.archive.event.EventService
import mollu.archive.tactic.TacticDbTest
import mollu.archive.tactic.TacticRepository
import mollu.archive.tactic.TacticTestData
import mollu.archive.tactic.Visibility
import org.hamcrest.Matchers.containsString
import org.jooq.SQLDialect
import org.jooq.impl.DSL
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.test.web.servlet.get
import kotlin.test.assertEquals

/**
 * The screen addresses' statuses (plan 2026-12-31-search-opening, section 2), with the switch
 * closed as in the test settings: every answer keeps `noindex` (NoIndexFilterTest has the switch).
 * The data is made up: TacticTestData's students and bosses, and events written here.
 */
class ScreenPagesTest : TacticDbTest() {
    @Autowired
    lateinit var tactics: TacticRepository

    @Autowired
    lateinit var pages: ScreenPages

    @Autowired
    lateinit var events: EventService

    @BeforeEach
    fun events() {
        dsl.execute("truncate table game_events restart identity cascade")
        event(951, "2026-01-01T02:00:00Z", "테스트 이벤트")
        // Opened, but with no name yet: the screen titles it by its number.
        event(952, "2026-01-01T02:00:00Z", null)
        event(954, "2026-01-01T02:00:00Z", " ")
        // Not opened on any server yet: not on the list either.
        event(953, "2090-01-01T02:00:00Z", "먼 이벤트")
    }

    private fun event(
        id: Int,
        jpStartsAt: String,
        name: String?,
    ) {
        dsl.execute(
            "insert into game_events (event_id, run_type, jp_starts_at, jp_ends_at, name, created_at, updated_at) " +
                "values (?, 'first', ?::timestamptz, ?::timestamptz + interval '14 days', ?, now(), now())",
            id,
            jpStartsAt,
            jpStartsAt,
            name,
        )
    }

    private fun status(
        path: String,
        expected: Int,
    ) {
        mockMvc.get(path).andExpect {
            status { isEqualTo(expected) }
            // A 404 still sends the screen, which says what it says now.
            content { string(containsString("test index")) }
            header { string("X-Robots-Tag", "noindex, nofollow") }
        }
    }

    @Test
    fun `every fixed address of the table is the screen`() {
        val fixed =
            listOf(
                "/future",
                "/me",
                "/me/tactics",
                "/me/students",
                "/me/recruitment",
                "/me/recruitment/new",
                "/me/recruitment/7",
                "/me/raids",
                "/guides/recruitment",
                "/terms",
                "/privacy",
                "/inquiry",
                "/references",
                "/news",
                "/raids",
                "/bosses",
                "/stats",
                "/stories/events",
                "/stories/events/treasure",
                "/coupons",
                "/students",
                "/tactics",
                "/tactics/new",
                "/tactics/abc/edit",
                "/tactics/abc/preview",
                "/tactics/abc/popup",
                "/admin/base-data",
                "/admin/schedule",
                "/admin/card-pictures",
                "/admin/gimmicks",
                "/admin/gimmick-proposals",
                "/admin/inquiries",
                "/admin/reports",
                "/admin/settings",
                "/stories/main",
            )
        for (path in fixed) status(path, 200)
        // The home is the welcome page, which MockMvc does not follow into index.html.
        mockMvc.get("/").andExpect {
            status { isOk() }
            header { string("X-Robots-Tag", "noindex, nofollow") }
        }
    }

    @Test
    fun `an address not in the table is 404`() {
        for (path in listOf("/nothing", "/ME", "/Tactics", "/me/nothing", "/admin/nothing", "/admin", "/login")) {
            status(path, 404)
        }
    }

    @Test
    fun `a closing slash is the same page`() {
        status("/students/", 200)
        status("/students/${TacticTestData.STRIKER_9001}/", 200)
        status("/students/x/", 404)
    }

    @Test
    fun `a student is there or 404, by the id as the api writes it`() {
        status("/students/${TacticTestData.STRIKER_9001}", 200)
        for (id in listOf("0${TacticTestData.STRIKER_9001}", "9999", "-1", "abc", "1234567890")) {
            status("/students/$id", 404)
        }
    }

    @Test
    fun `a boss is there or 404, with its case kept`() {
        status("/raids/${TacticTestData.ALPHA}", 200)
        status("/raids/${TacticTestData.ALPHA.uppercase()}", 404)
        status("/raids/nothing", 404)
    }

    @Test
    fun `a 제약해제결전 boss and a drill kind are there or 404, with their case kept`() {
        dsl.execute(
            "insert into multi_floor_raids (raid_id, boss_key, name, armor_type, terrain) " +
                "values (990001, 'screen-floor', '가짜 층 보스', 'heavy', 'indoor')",
        )
        try {
            status("/raids/floor/screen-floor", 200)
            status("/raids/floor/SCREEN-FLOOR", 404)
            status("/raids/floor/nothing", 404)
        } finally {
            dsl.execute("delete from multi_floor_raids where raid_id = 990001")
        }
        status("/raids/drill/shooting", 200)
        status("/raids/drill/SHOOTING", 404)
        status("/raids/drill/nothing", 404)
    }

    @Test
    fun `an opened event is there or 404, its treasure page too`() {
        status("/stories/events/951", 200)
        status("/stories/events/952", 200)
        status("/stories/events/951/treasure", 200)
        status("/stories/events/952/treasure", 200)
        status("/stories/events/954", 200)
        for (id in listOf("953", "955", "0951", "abc")) {
            status("/stories/events/$id", 404)
            status("/stories/events/$id/treasure", 404)
        }
    }

    @Test
    fun `a tactic a guest may read is there, any other is 404`() {
        val author = insertMember("screen-author")
        val public = tactics.save(newTactic(author)).publicId
        setVisibility(public, Visibility.PUBLIC)
        val link = tactics.save(newTactic(author)).publicId
        setVisibility(link, Visibility.LINK)
        val private = tactics.save(newTactic(author)).publicId
        val hidden = tactics.save(newTactic(author)).publicId
        setVisibility(hidden, Visibility.PUBLIC)
        hide(hidden)

        status("/tactics/$public", 200)
        status("/tactics/$link", 200)
        // Private, hidden or deleted: the status does not tell that it exists.
        status("/tactics/$private", 404)
        status("/tactics/$hidden", 404)
        status("/tactics/never-saved", 404)
    }

    @Test
    fun `open and closed are told apart, as the switch will read them`() {
        val author = insertMember("screen-author")
        val public = tactics.save(newTactic(author)).publicId
        setVisibility(public, Visibility.PUBLIC)
        val link = tactics.save(newTactic(author)).publicId
        setVisibility(link, Visibility.LINK)
        val answers =
            mapOf(
                "/tactics/$public" to ScreenAnswer.OPEN,
                "/tactics/$link" to ScreenAnswer.CLOSED,
                "/stories/events/951" to ScreenAnswer.OPEN,
                "/stories/events/952" to ScreenAnswer.CLOSED,
                "/stories/events/954" to ScreenAnswer.CLOSED,
                "/stories/events/951/treasure" to ScreenAnswer.CLOSED,
                "/students/${TacticTestData.STRIKER_9001}" to ScreenAnswer.OPEN,
                "/raids/${TacticTestData.ALPHA}" to ScreenAnswer.OPEN,
                "/" to ScreenAnswer.OPEN,
                "/stories/main" to ScreenAnswer.OPEN,
                "/me" to ScreenAnswer.CLOSED,
                "/admin/settings" to ScreenAnswer.CLOSED,
                "/admin" to ScreenAnswer.UNKNOWN,
                "/tactics/new" to ScreenAnswer.CLOSED,
            )
        for ((path, expected) in answers) assertEquals(expected, pages.answer(path), path)
    }

    @Test
    fun `a lookup that fails is a closed page`() {
        // No connection: every query throws, as with the database down.
        val down = ScreenPages(DSL.using(SQLDialect.POSTGRES), events)
        assertEquals(ScreenAnswer.CLOSED, down.answer("/students/${TacticTestData.STRIKER_9001}"))
        assertEquals(ScreenAnswer.CLOSED, down.answer("/tactics/any"))
        assertEquals(ScreenAnswer.OPEN, down.answer("/students"))
    }

    @Test
    fun `an address that is not a screen keeps its own answer`() {
        mockMvc.get("/api/v1/health").andExpect {
            status { isOk() }
            header { string("X-Robots-Tag", "noindex, nofollow") }
        }
        mockMvc.get("/favicon.ico").andExpect { status { isNotFound() } }
    }
}
