package mollu.archive.recruitment

import jakarta.servlet.http.Cookie
import mollu.archive.account.Role
import mollu.archive.jooq.tables.references.RECRUITMENT_BANNERS
import mollu.archive.jooq.tables.references.RECRUITMENT_PERIODS
import mollu.archive.jooq.tables.references.RECRUITMENT_PERIOD_SPLITS
import mollu.archive.security.SecurityProblems
import mollu.archive.security.problem
import mollu.archive.security.withCsrf
import mollu.archive.tactic.TacticDbTest
import mollu.archive.tactic.TacticTestData.STRIKER_10001
import mollu.archive.tactic.TacticTestData.STRIKER_9001
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.springframework.http.MediaType
import org.springframework.test.web.servlet.delete
import org.springframework.test.web.servlet.get
import org.springframework.test.web.servlet.put
import java.time.OffsetDateTime
import kotlin.test.assertEquals

/**
 * The member's own split of a period (직접 고치기, design standard 78.2; old-rule plan 5.5, 5.7):
 * `PUT` and `DELETE /me/recruitment/periods/{periodId}/split`. Made-up banners and students only.
 */
class RecruitmentSplitApiTest : TacticDbTest() {
    private lateinit var member: Cookie
    private var memberId = 0L
    private var oldPeriod = 0L
    private var oldBanner = 0L
    private var first = 0L
    private var firstBanner = 0L
    private var second = 0L
    private var secondBanner = 0L

    @BeforeEach
    fun banners() {
        dsl.execute("truncate recruitment_periods, game_events, event_pictures restart identity cascade")
        oldPeriod = period("2026-10-27T02:00:00Z", "2026-11-10T02:00:00Z")
        oldBanner = banner(oldPeriod, STRIKER_9001)
        first = period("2026-11-10T02:00:00Z", "2026-11-24T02:00:00Z")
        firstBanner = banner(first, STRIKER_10001)
        second = period("2026-11-24T02:00:00Z", "2026-12-08T02:00:00Z")
        secondBanner = banner(second, STRIKER_10001)
        memberId = insertMember("split-subject")
        member = memberSessionCookie(memberId, Role.MEMBER)
    }

    private fun period(
        start: String,
        end: String,
    ): Long =
        dsl
            .insertInto(RECRUITMENT_PERIODS)
            .set(RECRUITMENT_PERIODS.STARTS_AT, OffsetDateTime.parse(start))
            .set(RECRUITMENT_PERIODS.ENDS_AT, OffsetDateTime.parse(end))
            .returningResult(RECRUITMENT_PERIODS.ID)
            .fetchSingle()
            .value1()!!

    private fun banner(
        period: Long,
        student: Int,
    ): Long {
        val at = OffsetDateTime.parse("2026-10-01T00:00:00Z")
        return dsl
            .insertInto(RECRUITMENT_BANNERS)
            .set(RECRUITMENT_BANNERS.PERIOD_ID, period)
            .set(RECRUITMENT_BANNERS.TYPE, "pickup")
            .set(RECRUITMENT_BANNERS.RERUN, false)
            .set(RECRUITMENT_BANNERS.PICKUP_STUDENT_ID, student)
            .set(RECRUITMENT_BANNERS.STACK_SCOPE, "regular")
            .set(RECRUITMENT_BANNERS.SOURCE_URL, "https://example.com/notice/$period/$student")
            .set(RECRUITMENT_BANNERS.CREATED_AT, at)
            .set(RECRUITMENT_BANNERS.UPDATED_AT, at)
            .returningResult(RECRUITMENT_BANNERS.ID)
            .fetchSingle()
            .value1()!!
    }

    private fun record(
        bannerId: Long,
        body: String,
        session: Cookie = member,
    ) = mockMvc
        .put("/api/v1/me/recruitment/records/$bannerId") {
            cookie(session)
            with(mockMvc.withCsrf())
            contentType = MediaType.APPLICATION_JSON
            content = body
        }.andExpect { status { isOk() } }

    private fun split(
        periodId: Long,
        body: String,
        session: Cookie = member,
    ) = mockMvc.put("/api/v1/me/recruitment/periods/$periodId/split") {
        cookie(session)
        with(mockMvc.withCsrf())
        contentType = MediaType.APPLICATION_JSON
        content = body
    }

    private fun clear(
        periodId: Long,
        session: Cookie = member,
    ) = mockMvc.delete("/api/v1/me/recruitment/periods/$periodId/split") {
        cookie(session)
        with(mockMvc.withCsrf())
    }

    private fun stored(user: Long = memberId): List<Triple<Int, Int, Int>> {
        val t = RECRUITMENT_PERIOD_SPLITS
        return dsl
            .select(t.GEM_PULLS, t.TICKET_PULLS, t.FREE_PULLS)
            .from(t)
            .where(t.USER_ID.eq(user))
            .fetch { Triple(it.value1()!!, it.value2()!!, it.value3()!!) }
    }

    @Test
    fun `a visitor gets 401 and a write without the token 403`() {
        for (method in listOf("put", "delete")) {
            val url = "/api/v1/me/recruitment/periods/$first/split"
            val visitor =
                if (method == "put") {
                    mockMvc.put(url) {
                        with(mockMvc.withCsrf())
                        contentType = MediaType.APPLICATION_JSON
                        content = """{"gemPulls": 1, "ticketPulls": 0, "freePulls": 0}"""
                    }
                } else {
                    mockMvc.delete(url) { with(mockMvc.withCsrf()) }
                }
            visitor.andExpect { problem(401, SecurityProblems.UNAUTHENTICATED) }
            val noToken =
                if (method == "put") {
                    mockMvc.put(url) {
                        cookie(member)
                        contentType = MediaType.APPLICATION_JSON
                        content = """{"gemPulls": 1, "ticketPulls": 0, "freePulls": 0}"""
                    }
                } else {
                    mockMvc.delete(url) { cookie(member) }
                }
            noToken.andExpect { problem(403, SecurityProblems.CSRF) }
        }
    }

    @Test
    fun `a saved split replaces the computed one in the answer, and saving again replaces it`() {
        record(firstBanner, """{"pulls": 100}""")
        split(first, """{"gemPulls": 60, "ticketPulls": 30, "freePulls": 10}""").andExpect {
            status { isOk() }
            // The whole list, as GET answers it: a split changes the later periods and the stats.
            jsonPath("$.periods[0].gems.override.gemPulls") { value(60) }
            jsonPath("$.periods[0].gems.override.ticketPulls") { value(30) }
            jsonPath("$.periods[0].gems.override.freePulls") { value(10) }
            jsonPath("$.periods[0].gems.gems") { value(7_200) }
            jsonPath("$.periods[0].gems.overrideMismatch") { value(false) }
            jsonPath("$.stats.gemPulls") { value(60) }
        }
        split(first, """{"gemPulls": 90, "ticketPulls": 0, "freePulls": 0}""").andExpect {
            status { isOk() }
            jsonPath("$.periods[0].gems.override.gemPulls") { value(90) }
            jsonPath("$.periods[0].gems.overrideMismatch") { value(true) }
        }
        assertEquals(listOf(Triple(90, 0, 0)), stored())
    }

    @Test
    fun `a split that does not add up is saved with the warning, never refused`() {
        record(firstBanner, """{"pulls": 100}""")
        split(first, """{"gemPulls": 0, "ticketPulls": 0, "freePulls": 0}""").andExpect {
            status { isOk() }
            jsonPath("$.periods[0].gems.override.gemPulls") { value(0) }
            jsonPath("$.periods[0].gems.overrideMismatch") { value(true) }
        }
        split(first, """{"gemPulls": 99999, "ticketPulls": 99999, "freePulls": 99999}""").andExpect {
            status { isOk() }
        }
    }

    @Test
    fun `a count below 0, above 99999 or missing is refused, and nothing is saved`() {
        record(firstBanner, """{"pulls": 100}""")
        split(first, """{"gemPulls": -1, "ticketPulls": 0, "freePulls": 0}""").andExpect {
            problem(400, "invalidSplit")
        }
        split(first, """{"gemPulls": 0, "ticketPulls": 100000, "freePulls": 0}""").andExpect {
            problem(400, "invalidSplit")
        }
        split(first, """{"gemPulls": 0, "ticketPulls": 0}""").andExpect { status { isBadRequest() } }
        assertEquals(emptyList(), stored())
    }

    @Test
    fun `a period before the change, one without the member's record, or an unknown one has no split`() {
        record(oldBanner, """{"gemPulls": 50}""")
        split(oldPeriod, """{"gemPulls": 50, "ticketPulls": 0, "freePulls": 0}""").andExpect {
            problem(400, "noSplit")
        }
        split(second, """{"gemPulls": 10, "ticketPulls": 0, "freePulls": 0}""").andExpect {
            problem(400, "noSplit")
        }
        split(999_999, """{"gemPulls": 10, "ticketPulls": 0, "freePulls": 0}""").andExpect {
            problem(404, "periodNotFound")
        }
        val later = period("2099-01-01T02:00:00Z", "2099-01-15T02:00:00Z")
        split(later, """{"gemPulls": 10, "ticketPulls": 0, "freePulls": 0}""").andExpect {
            problem(404, "periodNotFound")
        }
        assertEquals(emptyList(), stored())
    }

    @Test
    fun `clearing returns the period to the computed split, and clearing again is no error`() {
        record(firstBanner, """{"pulls": 100}""")
        split(first, """{"gemPulls": 60, "ticketPulls": 30, "freePulls": 10}""").andExpect { status { isOk() } }
        clear(first).andExpect {
            status { isOk() }
            jsonPath("$.periods[0].gems.override") { value(null) }
            // 100 pulls: tickets at 70 cover 71–80, so 90 paid.
            jsonPath("$.periods[0].gems.paidPulls") { value(90) }
        }
        clear(first).andExpect { status { isOk() } }
        assertEquals(emptyList(), stored())
    }

    @Test
    fun `a member writes and clears only their own split`() {
        record(firstBanner, """{"pulls": 100}""")
        val other = insertMember("split-other")
        val otherSession = memberSessionCookie(other, Role.MEMBER)
        record(firstBanner, """{"pulls": 20}""", otherSession)
        split(first, """{"gemPulls": 60, "ticketPulls": 30, "freePulls": 10}""").andExpect { status { isOk() } }
        split(first, """{"gemPulls": 20, "ticketPulls": 0, "freePulls": 0}""", otherSession).andExpect {
            status { isOk() }
            jsonPath("$.periods[0].pulls") { value(20) }
        }
        clear(first, otherSession).andExpect { status { isOk() } }
        assertEquals(listOf(Triple(60, 30, 10)), stored())
        assertEquals(emptyList(), stored(other))
        mockMvc.get("/api/v1/me/recruitment") { cookie(otherSession) }.andExpect {
            jsonPath("$.periods[0].gems.override") { value(null) }
        }
    }

    @Test
    fun `a typed period shows its own tickets left wherever it sits, and passes none on`() {
        // 70 earns a ticket at 70 that is not used here; the split's 0 ticket pulls leave it.
        record(firstBanner, """{"pulls": 75}""")
        record(secondBanner, """{"pulls": 30}""")
        split(first, """{"gemPulls": 75, "ticketPulls": 0, "freePulls": 0}""").andExpect {
            status { isOk() }
            // Newest first: [1] is the typed period, not the member's last one.
            jsonPath("$.periods[1].gems.leftTickets") { value(1) }
            jsonPath("$.periods[1].gems.carriedOut") { value(0) }
            jsonPath("$.periods[0].gems.carriedIn") { value(0) }
        }
        // Typed ticket pulls count in tens, rounded down: 19 uses one ticket.
        split(first, """{"gemPulls": 56, "ticketPulls": 19, "freePulls": 0}""").andExpect {
            jsonPath("$.periods[1].gems.leftTickets") { value(0) }
        }
    }
}
