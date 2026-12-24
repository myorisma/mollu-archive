package mollu.archive.recruitment

import jakarta.servlet.http.Cookie
import mollu.archive.account.Role
import mollu.archive.jooq.tables.references.RECRUITMENT_BANNERS
import mollu.archive.jooq.tables.references.RECRUITMENT_PERIODS
import mollu.archive.jooq.tables.references.RECRUITMENT_PERIOD_SPLITS
import mollu.archive.jooq.tables.references.RECRUITMENT_RECORDS
import mollu.archive.security.problem
import mollu.archive.security.withCsrf
import mollu.archive.tactic.TacticDbTest
import mollu.archive.tactic.TacticTestData.SPECIAL_20001
import mollu.archive.tactic.TacticTestData.STRIKER_10001
import mollu.archive.tactic.TacticTestData.STRIKER_9001
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.springframework.http.MediaType
import org.springframework.test.web.servlet.ResultActionsDsl
import org.springframework.test.web.servlet.delete
import org.springframework.test.web.servlet.get
import org.springframework.test.web.servlet.put
import java.time.OffsetDateTime
import kotlin.test.assertEquals

/**
 * The automatic 청휘석 from 2026-11-10 11:00 KST (old-rule plan 5.3–5.7) through `GET /me/recruitment`:
 * per period, the mileage tickets carried to the member's next period with a record, the member's
 * override, and the stats summing the period results. Made-up banners and students only.
 */
class RecruitmentGemsApiTest : TacticDbTest() {
    private lateinit var member: Cookie
    private var memberId = 0L
    private var oldPeriod = 0L
    private var oldBanner = 0L

    /** Three periods from the change on, oldest first; each has a pickup and a fes banner. */
    private val periods = mutableListOf<Long>()
    private val pickups = mutableListOf<Long>()
    private val fes = mutableListOf<Long>()

    @BeforeEach
    fun banners() {
        dsl.execute("truncate recruitment_periods, game_events, event_pictures restart identity cascade")
        periods.clear()
        pickups.clear()
        fes.clear()
        oldPeriod = period("2026-10-27T02:00:00Z", "2026-11-10T02:00:00Z")
        oldBanner = banner(oldPeriod, "pickup", "regular", STRIKER_9001)
        for ((start, end) in listOf(
            "2026-11-10T02:00:00Z" to "2026-11-24T02:00:00Z",
            "2026-11-24T02:00:00Z" to "2026-12-08T02:00:00Z",
            "2026-12-08T02:00:00Z" to "2026-12-22T02:00:00Z",
        )) {
            val id = period(start, end)
            periods += id
            pickups += banner(id, "pickup", "regular", STRIKER_10001)
            fes += banner(id, "fes", "special", SPECIAL_20001)
        }
        memberId = insertMember("gems-subject")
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
        type: String,
        scope: String,
        student: Int,
    ): Long {
        val at = OffsetDateTime.parse("2026-10-01T00:00:00Z")
        return dsl
            .insertInto(RECRUITMENT_BANNERS)
            .set(RECRUITMENT_BANNERS.PERIOD_ID, period)
            .set(RECRUITMENT_BANNERS.TYPE, type)
            .set(RECRUITMENT_BANNERS.RERUN, false)
            .set(RECRUITMENT_BANNERS.PICKUP_STUDENT_ID, student)
            .set(RECRUITMENT_BANNERS.STACK_SCOPE, scope)
            .set(RECRUITMENT_BANNERS.SOURCE_URL, "https://example.com/notice/$period/$student")
            .set(RECRUITMENT_BANNERS.CREATED_AT, at)
            .set(RECRUITMENT_BANNERS.UPDATED_AT, at)
            .returningResult(RECRUITMENT_BANNERS.ID)
            .fetchSingle()
            .value1()!!
    }

    private fun save(
        bannerId: Long,
        body: String,
        session: Cookie = member,
    ) = mockMvc.put("/api/v1/me/recruitment/records/$bannerId") {
        cookie(session)
        with(mockMvc.withCsrf())
        contentType = MediaType.APPLICATION_JSON
        content = body
    }

    private fun delete(bannerId: Long) =
        mockMvc.delete("/api/v1/me/recruitment/records/$bannerId") {
            cookie(member)
            with(mockMvc.withCsrf())
        }

    private fun list(session: Cookie = member): ResultActionsDsl =
        mockMvc.get("/api/v1/me/recruitment") { cookie(session) }

    /** The member's override of a period, as R1b-5's write will store it. */
    private fun override(
        periodId: Long,
        gem: Int,
        ticket: Int,
        free: Int,
        user: Long = memberId,
    ) {
        val at = OffsetDateTime.parse("2026-12-01T00:00:00Z")
        val t = RECRUITMENT_PERIOD_SPLITS
        dsl
            .insertInto(t)
            .set(t.USER_ID, user)
            .set(t.PERIOD_ID, periodId)
            .set(t.GEM_PULLS, gem)
            .set(t.TICKET_PULLS, ticket)
            .set(t.FREE_PULLS, free)
            .set(t.CREATED_AT, at)
            .set(t.UPDATED_AT, at)
            .execute()
    }

    /** One 5.6 case: pulls per period (each list one period's banners) and the result per period. */
    private class Case(
        val name: String,
        val pulls: List<List<Int>>,
        /** Per period, oldest first: tickets used, paid pulls, 청휘석. */
        val expected: List<Triple<Int, Int, Int>>,
        val leftTickets: Int = 0,
    )

    @Test
    fun `the seven worked examples of plan 5_6 give the tickets used, paid pulls and 청휘석 per period`() {
        val cases =
            listOf(
                Case("one banner, 200", listOf(listOf(200)), listOf(Triple(4, 160, 19_200))),
                Case("one banner, 380", listOf(listOf(380)), listOf(Triple(8, 300, 36_000))),
                Case("120 + 60", listOf(listOf(120, 60)), listOf(Triple(4, 140, 16_800))),
                Case("120 + 55", listOf(listOf(120, 55)), listOf(Triple(3, 145, 17_400)), leftTickets = 1),
                Case("70 | 30", listOf(listOf(70), listOf(30)), listOf(Triple(0, 70, 8_400), Triple(1, 20, 2_400))),
                Case("70 + 30", listOf(listOf(70, 30)), listOf(Triple(1, 90, 10_800))),
                Case(
                    "70 | 5 | 20",
                    listOf(listOf(70), listOf(5), listOf(20)),
                    listOf(Triple(0, 70, 8_400), Triple(0, 5, 600), Triple(1, 10, 1_200)),
                ),
            )
        cases.forEachIndexed { n, case ->
            val session = memberSessionCookie(insertMember("gems-case-$n"), Role.MEMBER)
            case.pulls.forEachIndexed { i, banners ->
                banners.forEachIndexed { b, pulls ->
                    save(
                        if (b ==
                            0
                        ) {
                            pickups[i]
                        } else {
                            fes[i]
                        },
                        """{"pulls": $pulls}""",
                        session,
                    ).andExpect { status { isOk() } }
                }
            }
            val last = case.pulls.lastIndex
            list(session).andExpect {
                // Newest period first.
                case.expected.forEachIndexed { i, (used, paid, gems) ->
                    val at = "$.periods[${last - i}].gems"
                    jsonPath("$at.ticketsUsed") { value(used) }
                    jsonPath("$at.paidPulls") { value(paid) }
                    jsonPath("$at.gems") { value(gems) }
                    jsonPath("$at.override") { value(null) }
                }
                jsonPath("$.periods[0].gems.leftTickets") { value(case.leftTickets) }
                jsonPath("$.stats.gemsSpent") { value(case.expected.sumOf { it.third }) }
            }
        }
    }

    @Test
    fun `a carried ticket shows as carried out and in, and only the last period shows 남은 티켓`() {
        save(pickups[0], """{"pulls": 70}""").andExpect { status { isOk() } }
        list().andExpect {
            jsonPath("$.periods[0].gems.mileageEarned") { value(1) }
            jsonPath("$.periods[0].gems.carriedOut") { value(0) }
            jsonPath("$.periods[0].gems.leftTickets") { value(1) }
        }
        save(pickups[1], """{"pulls": 30}""").andExpect { status { isOk() } }
        list().andExpect {
            jsonPath("$.periods[1].gems.carriedOut") { value(1) }
            jsonPath("$.periods[1].gems.leftTickets") { value(0) }
            jsonPath("$.periods[0].gems.carriedIn") { value(1) }
            jsonPath("$.periods[0].gems.mileageEarned") { value(0) }
            jsonPath("$.periods[0].gems.leftTickets") { value(0) }
        }
    }

    @Test
    fun `too many other-ticket and free pulls give 0 paid with the warning, never a refusal`() {
        // 80 pulls: the ticket at 70 covers 71–80, and 75 of the rest are other tickets.
        save(pickups[0], """{"pulls": 80, "ticketPulls": 75}""").andExpect {
            status { isOk() }
            jsonPath("$.record.pulls") { value(80) }
            jsonPath("$.record.gemPulls") { value(5) }
            jsonPath("$.record.ticketPulls") { value(75) }
        }
        list().andExpect {
            jsonPath("$.periods[0].gems.otherTicketPulls") { value(75) }
            jsonPath("$.periods[0].gems.paidPulls") { value(0) }
            jsonPath("$.periods[0].gems.gems") { value(0) }
            jsonPath("$.periods[0].gems.paidBelowZero") { value(true) }
        }
    }

    @Test
    fun `a period before the change and one straddling it have no gems block, and keep the typed split`() {
        save(oldBanner, """{"gemPulls": 50, "ticketPulls": 10, "freePulls": 10}""").andExpect {
            status { isOk() }
            jsonPath("$.record.pulls") { value(70) }
        }
        val straddling = period("2026-11-03T02:00:00Z", "2026-11-17T02:00:00Z")
        save(banner(straddling, "pickup", "regular", STRIKER_9001), """{"gemPulls": 20}""").andExpect {
            status { isOk() }
        }
        list().andExpect {
            jsonPath("$.periods.length()") { value(2) }
            jsonPath("$.periods[0].gems") { value(null) }
            jsonPath("$.periods[1].gems") { value(null) }
            jsonPath("$.stats.gemPulls") { value(70) }
            jsonPath("$.stats.ticketPulls") { value(10) }
            jsonPath("$.stats.freePulls") { value(10) }
        }
    }

    @Test
    fun `the stats sum the period results, an override's own split and the typed split before the change`() {
        save(pickups[0], """{"pulls": 200}""").andExpect { status { isOk() } }
        list().andExpect {
            // Not 200 × 120: the four mileage tickets covered 40 pulls.
            jsonPath("$.stats.gemsSpent") { value(19_200) }
            jsonPath("$.stats.gemPulls") { value(160) }
            jsonPath("$.stats.ticketPulls") { value(40) }
            jsonPath("$.stats.mileageTickets") { value(4) }
        }
        save(oldBanner, """{"gemPulls": 50, "ticketPulls": 10, "freePulls": 10}""").andExpect { status { isOk() } }
        save(pickups[1], """{"pulls": 100, "freePulls": 5}""").andExpect { status { isOk() } }
        override(periods[1], 60, 30, 10)
        list().andExpect {
            jsonPath("$.periods[0].gems.paidPulls") { value(60) }
            jsonPath("$.periods[0].gems.gems") { value(7_200) }
            jsonPath("$.periods[0].gems.ticketsUsed") { value(3) }
            jsonPath("$.periods[0].gems.override.gemPulls") { value(60) }
            jsonPath("$.periods[0].gems.override.ticketPulls") { value(30) }
            jsonPath("$.periods[0].gems.override.freePulls") { value(10) }
            jsonPath("$.periods[0].gems.overrideMismatch") { value(false) }
            jsonPath("$.stats.gemPulls") { value(50 + 160 + 60) }
            jsonPath("$.stats.gemsSpent") { value((50 + 160 + 60) * 120) }
            jsonPath("$.stats.ticketPulls") { value(10 + 40 + 30) }
            jsonPath("$.stats.freePulls") { value(10 + 0 + 10) }
        }
    }

    @Test
    fun `an overridden period takes the carried ticket and passes none on, and a record edit only warns`() {
        save(pickups[0], """{"pulls": 70}""").andExpect { status { isOk() } }
        save(pickups[1], """{"pulls": 75}""").andExpect { status { isOk() } }
        save(pickups[2], """{"pulls": 30}""").andExpect { status { isOk() } }
        override(periods[1], 65, 10, 0)
        list().andExpect {
            jsonPath("$.periods[1].gems.carriedIn") { value(1) }
            jsonPath("$.periods[1].gems.carriedOut") { value(0) }
            // Its own n (plan 5.7 P2, from 2026-12-24): 1 carried in + 1 earned at 70 − 1 typed.
            jsonPath("$.periods[1].gems.leftTickets") { value(1) }
            jsonPath("$.periods[1].gems.paidPulls") { value(65) }
            // Neither the carried ticket nor the one at 70 reaches the next period.
            jsonPath("$.periods[0].gems.carriedIn") { value(0) }
            jsonPath("$.periods[0].gems.paidPulls") { value(30) }
        }
        // The edit keeps the override; it no longer adds up to the pulls.
        save(pickups[1], """{"pulls": 80}""").andExpect { status { isOk() } }
        list().andExpect {
            jsonPath("$.periods[1].gems.paidPulls") { value(65) }
            jsonPath("$.periods[1].gems.overrideMismatch") { value(true) }
        }
        // The last period overridden: the ticket earned at 70 and not typed as used is left there.
        override(periods[2], 30, 0, 0)
        save(pickups[2], """{"pulls": 75}""").andExpect { status { isOk() } }
        list().andExpect {
            jsonPath("$.periods[0].gems.leftTickets") { value(1) }
            jsonPath("$.periods[0].gems.paidPulls") { value(30) }
        }
    }

    @Test
    fun `a record edit or delete changes a later period's carry`() {
        save(pickups[0], """{"pulls": 70}""").andExpect { status { isOk() } }
        save(pickups[1], """{"pulls": 30}""").andExpect { status { isOk() } }
        list().andExpect {
            jsonPath("$.periods[0].gems.carriedIn") { value(1) }
            jsonPath("$.periods[0].gems.paidPulls") { value(20) }
        }
        save(pickups[0], """{"pulls": 60}""").andExpect { status { isOk() } }
        list().andExpect {
            jsonPath("$.periods[0].gems.carriedIn") { value(0) }
            jsonPath("$.periods[0].gems.paidPulls") { value(30) }
        }
        save(pickups[0], """{"pulls": 70}""").andExpect { status { isOk() } }
        delete(pickups[0]).andExpect { status { isNoContent() } }
        list().andExpect {
            jsonPath("$.periods.length()") { value(1) }
            jsonPath("$.periods[0].gems.carriedIn") { value(0) }
            jsonPath("$.periods[0].gems.paidPulls") { value(30) }
        }
    }

    @Test
    fun `deleting a period's last record deletes its override, and an earlier delete keeps it`() {
        save(pickups[0], """{"pulls": 100}""").andExpect { status { isOk() } }
        save(fes[0], """{"pulls": 20}""").andExpect { status { isOk() } }
        override(periods[0], 120, 0, 0)
        val other = insertMember("gems-other")
        save(pickups[0], """{"pulls": 10}""", memberSessionCookie(other, Role.MEMBER)).andExpect { status { isOk() } }
        override(periods[0], 10, 0, 0, user = other)
        delete(fes[0]).andExpect { status { isNoContent() } }
        assertEquals(2, dsl.fetchCount(RECRUITMENT_PERIOD_SPLITS))
        delete(pickups[0]).andExpect { status { isNoContent() } }
        assertEquals(
            listOf(other),
            dsl.select(RECRUITMENT_PERIOD_SPLITS.USER_ID).from(RECRUITMENT_PERIOD_SPLITS).fetch { it.value1() },
        )
    }

    @Test
    fun `other-ticket and free pulls above the banner's total are refused, and a total must match before the change`() {
        save(pickups[0], """{"pulls": 10, "ticketPulls": 8, "freePulls": 5}""").andExpect {
            problem(400, "invalidPulls")
        }
        save(pickups[0], """{"pulls": 10, "ticketPulls": 6, "freePulls": 4}""").andExpect {
            status { isOk() }
            jsonPath("$.record.gemPulls") { value(0) }
        }
        // A sent total replaces gemPulls from the change on.
        save(pickups[0], """{"pulls": 12, "gemPulls": 999, "ticketPulls": 2}""").andExpect {
            jsonPath("$.record.gemPulls") { value(10) }
        }
        save(oldBanner, """{"pulls": 61, "gemPulls": 50, "ticketPulls": 10}""").andExpect {
            problem(400, "invalidPulls")
        }
        save(oldBanner, """{"pulls": 60, "gemPulls": 50, "ticketPulls": 10}""").andExpect { status { isOk() } }
        assertEquals(0, dsl.fetchCount(RECRUITMENT_RECORDS, RECRUITMENT_RECORDS.GEM_PULLS.eq(999)))
    }

    @Test
    fun `a banner correction that empties a period drops its overrides, and the moved record is computed there`() {
        val admin = memberSessionCookie(insertMember("gems-admin", role = "admin"), Role.ADMIN)
        // A period with one banner, recorded and overridden.
        val lone = period("2026-12-22T02:00:00Z", "2027-01-05T02:00:00Z")
        val loneBanner = banner(lone, "pickup", "regular", STRIKER_9001)
        save(loneBanner, """{"pulls": 200}""").andExpect { status { isOk() } }
        override(lone, 200, 0, 0)
        // A member who leaves period 0 when its fes banner moves, and the main member who keeps a record there.
        save(pickups[0], """{"pulls": 10}""").andExpect { status { isOk() } }
        save(fes[0], """{"pulls": 10}""").andExpect { status { isOk() } }
        override(periods[0], 20, 0, 0)
        val other = insertMember("gems-mover")
        save(fes[0], """{"pulls": 10}""", memberSessionCookie(other, Role.MEMBER)).andExpect { status { isOk() } }
        override(periods[0], 10, 0, 0, user = other)

        fun move(
            id: Long,
            student: Int,
            type: String,
            start: String,
            end: String,
        ) = mockMvc
            .put("/api/v1/admin/recruitment/banners/$id") {
                cookie(admin)
                with(mockMvc.withCsrf())
                contentType = MediaType.APPLICATION_JSON
                content =
                    """{"startsAt": "$start", "endsAt": "$end", "type": "$type", "pickupStudentIds": [$student],
                       "sourceUrl": "https://example.com/moved/$id"}"""
            }.andExpect { status { isOk() } }

        move(loneBanner, STRIKER_9001, "pickup", "2027-01-05T02:00:00Z", "2027-01-19T02:00:00Z")
        move(fes[0], SPECIAL_20001, "fes", "2027-01-19T02:00:00Z", "2027-02-02T02:00:00Z")
        val t = RECRUITMENT_PERIOD_SPLITS
        assertEquals(
            listOf(memberId to periods[0]),
            dsl.select(t.USER_ID, t.PERIOD_ID).from(t).fetch { it.value1()!! to it.value2()!! },
        )
        list().andExpect {
            // Newest first: the fes banner's new period, then the lone banner's.
            jsonPath("$.periods[1].gems.override") { value(null) }
            jsonPath("$.periods[1].gems.paidPulls") { value(160) }
        }
    }

    @Test
    fun `a recorded banner cannot be corrected across the rule change, an unrecorded one can`() {
        val admin = memberSessionCookie(insertMember("gems-admin-cross", role = "admin"), Role.ADMIN)

        fun correct(
            id: Long,
            student: Int,
            start: String,
            end: String,
        ) = mockMvc.put("/api/v1/admin/recruitment/banners/$id") {
            cookie(admin)
            with(mockMvc.withCsrf())
            contentType = MediaType.APPLICATION_JSON
            content =
                """{"startsAt": "$start", "endsAt": "$end", "type": "pickup", "pickupStudentIds": [$student],
                   "sourceUrl": "https://example.com/cross/$id"}"""
        }
        save(pickups[0], """{"pulls": 200}""").andExpect { status { isOk() } }
        save(oldBanner, """{"gemPulls": 50}""").andExpect { status { isOk() } }
        val before = "2026-10-13T02:00:00Z" to "2026-10-27T02:00:00Z"
        val after = "2027-01-05T02:00:00Z" to "2027-01-19T02:00:00Z"
        correct(pickups[0], STRIKER_10001, before.first, before.second).andExpect {
            problem(400, "recordsAcrossRuleChange")
        }
        correct(oldBanner, STRIKER_9001, after.first, after.second).andExpect {
            problem(400, "recordsAcrossRuleChange")
        }
        // Refused before any write: both stay in their periods.
        assertEquals(periods[0], dsl.fetchValue(RECRUITMENT_BANNERS.PERIOD_ID, RECRUITMENT_BANNERS.ID.eq(pickups[0])))
        assertEquals(oldPeriod, dsl.fetchValue(RECRUITMENT_BANNERS.PERIOD_ID, RECRUITMENT_BANNERS.ID.eq(oldBanner)))
        // Within one side, and an unrecorded banner across it, are corrections as before.
        correct(oldBanner, STRIKER_9001, before.first, before.second).andExpect { status { isOk() } }
        correct(pickups[1], STRIKER_10001, before.first, before.second).andExpect { status { isOk() } }
    }
}
