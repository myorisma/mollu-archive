package mollu.archive.recruitment

import jakarta.servlet.http.Cookie
import mollu.archive.account.Role
import mollu.archive.jooq.tables.references.RECRUITMENT_BANNERS
import mollu.archive.jooq.tables.references.RECRUITMENT_EXCHANGES
import mollu.archive.jooq.tables.references.RECRUITMENT_EXCHANGE_CHECKS
import mollu.archive.jooq.tables.references.RECRUITMENT_PERIODS
import mollu.archive.security.SecurityProblems
import mollu.archive.security.problem
import mollu.archive.security.withCsrf
import mollu.archive.tactic.TacticDbTest
import mollu.archive.tactic.TacticTestData
import mollu.archive.tactic.TacticTestData.FORM_DEALER
import mollu.archive.tactic.TacticTestData.FORM_TANKER
import mollu.archive.tactic.TacticTestData.SPECIAL_20001
import mollu.archive.tactic.TacticTestData.SPECIAL_20002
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
 * The old rule before 2026-11-10 11:00 KST (old-rule plan 3): 1 모집 포인트 per pull, one pool per
 * period over the banners open together, 200 points per exchange of one pickup student of the
 * period, at most floor(points / 200). Made-up banners and students only.
 */
class RecruitmentExchangeApiTest : TacticDbTest() {
    private lateinit var member: Cookie
    private var memberId = 0L
    private var oldPeriod = 0L
    private var oldPickup = 0L
    private var oldFes = 0L
    private var newPeriod = 0L
    private var newBanner = 0L

    @BeforeEach
    fun banners() {
        dsl.execute("truncate recruitment_periods, game_events, event_pictures restart identity cascade")
        // Two banners open together: one pool of points.
        oldPeriod = period("2026-10-27T02:00:00Z", "2026-11-10T02:00:00Z")
        oldPickup = banner(oldPeriod, "pickup", "regular", STRIKER_9001)
        oldFes = banner(oldPeriod, "fes", "special", SPECIAL_20001)
        newPeriod = period("2026-11-10T02:00:00Z", "2026-11-24T02:00:00Z")
        newBanner = banner(newPeriod, "pickup", "regular", STRIKER_10001)
        memberId = insertMember("exchange-subject")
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
        notice: String = "https://example.com/notice/$period/$student",
    ): Long {
        val at = OffsetDateTime.parse("2026-10-01T00:00:00Z")
        return dsl
            .insertInto(RECRUITMENT_BANNERS)
            .set(RECRUITMENT_BANNERS.PERIOD_ID, period)
            .set(RECRUITMENT_BANNERS.TYPE, type)
            .set(RECRUITMENT_BANNERS.RERUN, false)
            .set(RECRUITMENT_BANNERS.PICKUP_STUDENT_ID, student)
            .set(RECRUITMENT_BANNERS.STACK_SCOPE, scope)
            .set(RECRUITMENT_BANNERS.SOURCE_URL, notice)
            .set(RECRUITMENT_BANNERS.CREATED_AT, at)
            .set(RECRUITMENT_BANNERS.UPDATED_AT, at)
            .returningResult(RECRUITMENT_BANNERS.ID)
            .fetchSingle()
            .value1()!!
    }

    private fun eventOf(
        bannerId: Long,
        eventId: Int,
    ) = dsl
        .update(RECRUITMENT_BANNERS)
        .set(RECRUITMENT_BANNERS.EVENT_ID, eventId)
        .where(RECRUITMENT_BANNERS.ID.eq(bannerId))
        .execute()

    private fun save(
        bannerId: Long,
        body: String,
    ) = mockMvc.put("/api/v1/me/recruitment/records/$bannerId") {
        cookie(member)
        with(mockMvc.withCsrf())
        contentType = MediaType.APPLICATION_JSON
        content = body
    }

    private fun exchange(
        periodId: Long,
        vararg students: Int,
    ) = exchangeBody(periodId, """{"students": [${students.joinToString { """{"studentId": $it}""" }}]}""")

    private fun exchangeBody(
        periodId: Long,
        body: String,
    ) = mockMvc.put("/api/v1/me/recruitment/periods/$periodId/exchanges") {
        cookie(member)
        with(mockMvc.withCsrf())
        contentType = MediaType.APPLICATION_JSON
        content = body
    }

    private fun own(vararg studentIds: Int) =
        mockMvc
            .put("/api/v1/me/students") {
                cookie(member)
                with(mockMvc.withCsrf())
                contentType = MediaType.APPLICATION_JSON
                content = """{"students": [${studentIds.joinToString { """{"studentId": $it, "spec": {}}""" }}]}"""
            }.andExpect { status { isOk() } }

    private fun pulls(n: Int) = """{"gemPulls": $n}"""

    @Test
    fun `a visitor gets 401 and a write without the token 403`() {
        mockMvc
            .put("/api/v1/me/recruitment/periods/$oldPeriod/exchanges") {
                with(mockMvc.withCsrf())
                contentType = MediaType.APPLICATION_JSON
                content = """{"students": []}"""
            }.andExpect { problem(401, SecurityProblems.UNAUTHENTICATED) }
        mockMvc
            .put("/api/v1/me/recruitment/periods/$oldPeriod/exchanges") {
                cookie(member)
                contentType = MediaType.APPLICATION_JSON
                content = """{"students": []}"""
            }.andExpect { problem(403, SecurityProblems.CSRF) }
    }

    /** Offered once per student and period: a New moved from the exchange to a pulled copy is not asked again. */
    @Test
    fun `a New offered on the exchange is not offered again when it moves to the record's pulled copy`() {
        save(oldPickup, pulls(200)).andExpect { status { isOk() } }
        exchange(oldPeriod, STRIKER_9001).andExpect {
            status { isOk() }
            jsonPath("$.newStudents.offered[0]") { value(STRIKER_9001) }
        }
        save(
            oldPickup,
            """{"gemPulls": 200, "students": [{"studentId": $STRIKER_9001, "isNew": true}],
                "exchanges": [{"studentId": $STRIKER_9001, "isNew": false}]}""",
        ).andExpect {
            status { isOk() }
            jsonPath("$.record.students[0].isNew") { value(true) }
            jsonPath("$.newStudents.offered.length()") { value(0) }
        }
    }

    @Test
    fun `a pulled New offered on the record is not offered again when one save moves it to an exchange`() {
        save(
            oldPickup,
            """{"gemPulls": 200, "students": [{"studentId": $STRIKER_9001, "isNew": true}]}""",
        ).andExpect {
            status { isOk() }
            jsonPath("$.newStudents.offered[0]") { value(STRIKER_9001) }
        }
        save(
            oldPickup,
            """{"gemPulls": 200, "students": [], "exchanges": [{"studentId": $STRIKER_9001, "isNew": true}]}""",
        ).andExpect {
            status { isOk() }
            jsonPath("$.newStudents.offered.length()") { value(0) }
        }
    }

    /** An old-rule banner naming the 폼 that is not kept (another started banner names the kept one). */
    @Test
    fun `the list gives an old-rule period whose banner names the unkept 폼, with its pickup's rim`() {
        TacticTestData.insertForms(dsl)
        banner(newPeriod, "pickup", "regular", FORM_TANKER)
        val dealer = banner(oldPeriod, "special_pickup", "special", FORM_DEALER)
        save(dealer, pulls(10)).andExpect { status { isOk() } }
        mockMvc.get("/api/v1/me/recruitment") { cookie(member) }.andExpect {
            status { isOk() }
            jsonPath("$.periods[?(@.id == $oldPeriod)].exchanges.pickups[2].id") { value(FORM_DEALER) }
            jsonPath("$.periods[?(@.id == $oldPeriod)].exchanges.pickups[2].bannerType") { value("special_pickup") }
        }
    }

    /** Design standard 94.1, spec 8 (2026-12-28): the form saves the period's exchanges with its record. */
    @Test
    fun `a record save carries the period's exchanges with its own pulls, and a save without them keeps them`() {
        save(oldFes, pulls(150)).andExpect { status { isOk() } }
        // 150 saved + 250 here: 400 points, two exchanges, in one request.
        save(
            oldPickup,
            """{"gemPulls": 250, "exchanges": [{"studentId": $SPECIAL_20001}, {"studentId": $STRIKER_9001, "isNew": false}]}""",
        ).andExpect {
            status { isOk() }
            jsonPath("$.record.pulls") { value(250) }
        }
        mockMvc.get("/api/v1/me/recruitment") { cookie(member) }.andExpect {
            jsonPath("$.periods[0].exchanges.points") { value(400) }
            jsonPath("$.periods[0].exchanges.students.length()") { value(2) }
            jsonPath("$.periods[0].exchanges.students[0].id") { value(SPECIAL_20001) }
            jsonPath("$.periods[0].exchanges.students[0].isNew") { value(true) }
            jsonPath("$.periods[0].exchanges.students[1].isNew") { value(false) }
        }
        // Left out: the exchanges stay as they are.
        save(oldPickup, pulls(260)).andExpect { status { isOk() } }
        assertEquals(2, dsl.fetchCount(RECRUITMENT_EXCHANGES))
        // An empty list clears them.
        save(oldPickup, """{"gemPulls": 260, "exchanges": []}""").andExpect { status { isOk() } }
        assertEquals(0, dsl.fetchCount(RECRUITMENT_EXCHANGES))
    }

    @Test
    fun `a record save whose exchanges pass the cap is refused whole - neither the record nor the list changes`() {
        save(oldPickup, pulls(200)).andExpect { status { isOk() } }
        exchange(oldPeriod, STRIKER_9001).andExpect { status { isOk() } }
        // 399 pulls allow one; two are refused, and the 399 is not saved either.
        save(
            oldPickup,
            """{"gemPulls": 399, "exchanges": [{"studentId": $STRIKER_9001}, {"studentId": $SPECIAL_20001}]}""",
        ).andExpect { problem(400, "tooManyExchanges") }
        mockMvc.get("/api/v1/me/recruitment/records/$oldPickup") { cookie(member) }.andExpect {
            jsonPath("$.record.pulls") { value(200) }
        }
        assertEquals(1, dsl.fetchCount(RECRUITMENT_EXCHANGES))
        // A student who is no pickup of the period: refused whole too.
        save(oldPickup, """{"gemPulls": 400, "exchanges": [{"studentId": $STRIKER_10001}]}""")
            .andExpect { problem(400, "invalidExchange") }
        mockMvc.get("/api/v1/me/recruitment/records/$oldPickup") { cookie(member) }.andExpect {
            jsonPath("$.record.pulls") { value(200) }
        }
    }

    @Test
    fun `a record save of a period from 2026-11-10 with exchanges gets noExchange and saves nothing`() {
        save(newBanner, """{"gemPulls": 200, "endStack": 10, "exchanges": [{"studentId": $STRIKER_10001}]}""")
            .andExpect { problem(400, "noExchange") }
        mockMvc.get("/api/v1/me/recruitment/records/$newBanner") { cookie(member) }.andExpect {
            jsonPath("$.record") { value(null) }
        }
        // Left out, the same save goes through.
        save(newBanner, """{"gemPulls": 200, "endStack": 10}""").andExpect { status { isOk() } }
    }

    @Test
    fun `the banners of a period share one pool - 400 points allow two exchanges, a third is refused`() {
        save(oldPickup, pulls(250)).andExpect { status { isOk() } }
        save(oldFes, pulls(150)).andExpect { status { isOk() } }
        // Either banner's pickup, the same one twice too.
        exchange(oldPeriod, SPECIAL_20001, STRIKER_9001).andExpect {
            status { isOk() }
            jsonPath("$.points") { value(400) }
            jsonPath("$.students.length()") { value(2) }
            jsonPath("$.students[0].id") { value(SPECIAL_20001) }
            jsonPath("$.students[1].id") { value(STRIKER_9001) }
            jsonPath("$.pointsLeft") { value(0) }
            jsonPath("$.canExchange") { value(false) }
            jsonPath("$.warnings.length()") { value(0) }
        }
        // The cap (plan 12.1): a third at 400 is beyond floor(400 / 200), refused and nothing changes.
        exchange(oldPeriod, SPECIAL_20001, STRIKER_9001, STRIKER_9001).andExpect { problem(400, "tooManyExchanges") }
        assertEquals(2, dsl.fetchCount(RECRUITMENT_EXCHANGES))
    }

    /** Design standard 78.1 (2026-12-28): the rim is the kind of the lowest banner ID with that pickup. */
    @Test
    fun `each exchange carries the kind of its period's first banner with that pickup`() {
        banner(oldPeriod, "special_pickup", "special", STRIKER_9001, "https://example.com/notice/rerun")
        save(oldPickup, pulls(400)).andExpect { status { isOk() } }
        exchange(oldPeriod, SPECIAL_20001, STRIKER_9001).andExpect {
            jsonPath("$.students[0].bannerType") { value("fes") }
            jsonPath("$.students[1].bannerType") { value("pickup") }
        }
        mockMvc.get("/api/v1/me/recruitment") { cookie(member) }.andExpect {
            jsonPath("$.periods[0].exchanges.students[0].bannerType") { value("fes") }
        }
    }

    /** Design standard 85.3b: the card goes under the event of the lowest-ID banner with that pickup and an event. */
    @Test
    fun `each exchange carries the event of its period's first banner with that pickup and an event`() {
        eventOf(oldFes, 902)
        save(oldPickup, pulls(400)).andExpect { status { isOk() } }
        // STRIKER_9001's only banner has no event: null.
        exchange(oldPeriod, SPECIAL_20001, STRIKER_9001).andExpect {
            jsonPath("$.students[0].eventId") { value(902) }
            jsonPath("$.students[1].eventId") { value(null) }
        }
        // A later banner of the period with that pickup and an event: its event, though not the lowest ID.
        val rerun = banner(oldPeriod, "special_pickup", "special", STRIKER_9001, "https://example.com/notice/rerun")
        eventOf(rerun, 903)
        mockMvc.get("/api/v1/me/recruitment") { cookie(member) }.andExpect {
            jsonPath("$.periods[0].exchanges.students[0].eventId") { value(902) }
            jsonPath("$.periods[0].exchanges.students[1].eventId") { value(903) }
        }
    }

    @Test
    fun `399 points allow one exchange, and the leftover counts toward the next`() {
        save(oldPickup, """{"gemPulls": 300, "ticketPulls": 90, "freePulls": 9}""").andExpect { status { isOk() } }
        exchange(oldPeriod, STRIKER_9001).andExpect {
            status { isOk() }
            jsonPath("$.points") { value(399) }
            // The leftover, 399 − 200: it turned into 기동석 조각 at the period's end.
            jsonPath("$.pointsLeft") { value(199) }
            jsonPath("$.canExchange") { value(false) }
            jsonPath("$.warnings.length()") { value(0) }
        }
        exchange(oldPeriod, STRIKER_9001, STRIKER_9001).andExpect { problem(400, "tooManyExchanges") }
    }

    @Test
    fun `199 points allow no exchange, and 200 exactly allows one`() {
        save(oldPickup, pulls(199)).andExpect { status { isOk() } }
        exchange(oldPeriod, STRIKER_9001).andExpect { problem(400, "tooManyExchanges") }
        assertEquals(0, dsl.fetchCount(RECRUITMENT_EXCHANGES))
        save(oldPickup, pulls(200)).andExpect { status { isOk() } }
        exchange(oldPeriod, STRIKER_9001).andExpect { status { isOk() } }
    }

    /** Plan 12.1: exchanges left over the cap after a record change stay, can be removed, none added. */
    @Test
    fun `exchanges over the cap after a record change stay, can be removed or re-saved, and none can be added`() {
        save(oldPickup, pulls(400)).andExpect { status { isOk() } }
        exchange(oldPeriod, STRIKER_9001, SPECIAL_20001).andExpect { status { isOk() } }
        save(oldPickup, pulls(200)).andExpect { status { isOk() } }
        mockMvc.get("/api/v1/me/recruitment") { cookie(member) }.andExpect {
            jsonPath("$.periods[0].exchanges.students.length()") { value(2) }
            jsonPath("$.periods[0].exchanges.canExchange") { value(false) }
        }
        // As long as the stored ones: a New change goes through; one more does not.
        exchange(oldPeriod, STRIKER_9001, SPECIAL_20001).andExpect { status { isOk() } }
        exchange(oldPeriod, STRIKER_9001, SPECIAL_20001, STRIKER_9001).andExpect { problem(400, "tooManyExchanges") }
        exchange(oldPeriod, STRIKER_9001).andExpect { status { isOk() } }
        exchange(oldPeriod, STRIKER_9001, SPECIAL_20001).andExpect { problem(400, "tooManyExchanges") }
        assertEquals(1, dsl.fetchCount(RECRUITMENT_EXCHANGES))
    }

    @Test
    fun `a hidden exchange does not let a save go one over the cap`() {
        save(oldPickup, pulls(400)).andExpect { status { isOk() } }
        exchange(oldPeriod, STRIKER_9001, SPECIAL_20001).andExpect { status { isOk() } }
        save(oldPickup, pulls(200)).andExpect { status { isOk() } }
        // The fes pickup corrected: two stored, one shown, cap 1.
        dsl
            .update(RECRUITMENT_BANNERS)
            .set(RECRUITMENT_BANNERS.PICKUP_STUDENT_ID, SPECIAL_20002)
            .where(RECRUITMENT_BANNERS.ID.eq(oldFes))
            .execute()
        exchange(oldPeriod, STRIKER_9001, STRIKER_9001).andExpect { problem(400, "tooManyExchanges") }
        exchange(oldPeriod, STRIKER_9001).andExpect { status { isOk() } }
    }

    @Test
    fun `the old body with studentIds alone gets a 400 and the exchanges stay`() {
        save(oldPickup, pulls(200)).andExpect { status { isOk() } }
        exchange(oldPeriod, STRIKER_9001).andExpect { status { isOk() } }
        exchangeBody(oldPeriod, """{"studentIds": []}""").andExpect { status { isBadRequest() } }
        assertEquals(1, dsl.fetchCount(RECRUITMENT_EXCHANGES))
    }

    /** Plan 12.1: New on an exchanged student, as on a recruited one (7.3), once per student and period. */
    @Test
    fun `an exchange is New when not owned, once per student, and the member's mark is kept`() {
        own(SPECIAL_20001)
        save(oldPickup, pulls(600)).andExpect { status { isOk() } }
        exchange(oldPeriod, STRIKER_9001, SPECIAL_20001, STRIKER_9001).andExpect {
            status { isOk() }
            jsonPath("$.students[0].isNew") { value(true) }
            jsonPath("$.students[1].isNew") { value(false) }
            jsonPath("$.students[2].isNew") { value(false) }
            jsonPath("$.newStudents.offered.length()") { value(1) }
            jsonPath("$.newStudents.offered[0]") { value(STRIKER_9001) }
            jsonPath("$.newStudents.added.length()") { value(0) }
        }
        // Saved again, still New and not owned: not offered a second time.
        exchange(oldPeriod, STRIKER_9001, SPECIAL_20001, STRIKER_9001).andExpect {
            jsonPath("$.students[0].isNew") { value(true) }
            jsonPath("$.newStudents.offered.length()") { value(0) }
        }
        // Turned off, it stays off when nothing is sent.
        exchangeBody(
            oldPeriod,
            """{"students": [{"studentId": $STRIKER_9001, "isNew": false}, {"studentId": $SPECIAL_20001}]}""",
        ).andExpect {
            jsonPath("$.students[0].isNew") { value(false) }
            jsonPath("$.newStudents.offered.length()") { value(0) }
        }
        exchange(oldPeriod, STRIKER_9001, SPECIAL_20001, STRIKER_9001).andExpect {
            jsonPath("$.students[0].isNew") { value(false) }
        }
        // Set on an owned student: kept, not offered.
        exchangeBody(oldPeriod, """{"students": [{"studentId": $SPECIAL_20001, "isNew": true}]}""").andExpect {
            jsonPath("$.students[0].isNew") { value(true) }
            jsonPath("$.newStudents.offered.length()") { value(0) }
        }
        mockMvc.get("/api/v1/me/recruitment") { cookie(member) }.andExpect {
            jsonPath("$.periods[0].exchanges.students[0].isNew") { value(true) }
            jsonPath("$.periods[0].exchanges.newStudents") { value(null) }
        }
    }

    @Test
    fun `New is once per student and period across a record and an exchange`() {
        save(oldPickup, """{"gemPulls": 400, "students": [{"studentId": $STRIKER_9001}]}""")
            .andExpect { jsonPath("$.record.students[0].isNew") { value(true) } }
        exchange(oldPeriod, STRIKER_9001, SPECIAL_20001).andExpect {
            jsonPath("$.students[0].isNew") { value(false) }
            jsonPath("$.students[1].isNew") { value(true) }
        }
        // The other way round: a record's student the exchange marks gets no New by itself.
        save(oldFes, """{"gemPulls": 10, "students": [{"studentId": $SPECIAL_20001}]}""")
            .andExpect { jsonPath("$.record.students[0].isNew") { value(false) } }
    }

    @Test
    fun `with auto an exchange save adds the New student on the period's Korean start`() {
        mockMvc
            .put("/api/v1/me/recruitment/settings") {
                cookie(member)
                with(mockMvc.withCsrf())
                contentType = MediaType.APPLICATION_JSON
                content = """{"addNewStudents": "auto"}"""
            }.andExpect { status { isOk() } }
        save(oldPickup, pulls(200)).andExpect { status { isOk() } }
        exchange(oldPeriod, STRIKER_9001).andExpect {
            jsonPath("$.newStudents.offered[0]") { value(STRIKER_9001) }
            jsonPath("$.newStudents.added[0].studentId") { value(STRIKER_9001) }
            jsonPath("$.newStudents.added[0].spec.star") { value(3) }
            jsonPath("$.newStudents.added[0].recruitedOn") { value("2026-10-27") }
        }
    }

    @Test
    fun `an exchange saved before the migration shows with no New`() {
        save(oldPickup, pulls(200)).andExpect { status { isOk() } }
        insertExchange(STRIKER_9001)
        mockMvc.get("/api/v1/me/recruitment") { cookie(member) }.andExpect {
            jsonPath("$.periods[0].exchanges.students[0].isNew") { value(false) }
        }
    }

    /** A row as stored before V80: the new columns take their defaults. */
    private fun insertExchange(student: Int) {
        dsl
            .insertInto(
                RECRUITMENT_EXCHANGES,
                RECRUITMENT_EXCHANGES.USER_ID,
                RECRUITMENT_EXCHANGES.PERIOD_ID,
                RECRUITMENT_EXCHANGES.POSITION,
                RECRUITMENT_EXCHANGES.STUDENT_ID,
                RECRUITMENT_EXCHANGES.CREATED_AT,
            ).values(memberId, oldPeriod, 0.toShort(), student, OffsetDateTime.parse("2026-10-30T00:00:00Z"))
            .execute()
    }

    @Test
    fun `before any exchange the period offers one at 200 points, and an empty list clears them`() {
        save(oldPickup, pulls(200)).andExpect { status { isOk() } }
        mockMvc.get("/api/v1/me/recruitment") { cookie(member) }.andExpect {
            jsonPath("$.periods[0].exchanges.canExchange") { value(true) }
            jsonPath("$.periods[0].exchanges.pointsLeft") { value(200) }
        }
        exchange(oldPeriod, STRIKER_9001).andExpect { status { isOk() } }
        exchange(oldPeriod).andExpect {
            status { isOk() }
            jsonPath("$.students.length()") { value(0) }
            jsonPath("$.canExchange") { value(true) }
        }
        assertEquals(0, dsl.fetchCount(RECRUITMENT_EXCHANGES))
    }

    @Test
    fun `an exchange of a student who is no pickup of the period is refused, and nothing is saved`() {
        save(oldPickup, pulls(400)).andExpect { status { isOk() } }
        exchange(oldPeriod, STRIKER_9001).andExpect { status { isOk() } }
        // Another period's pickup is not this period's.
        exchange(oldPeriod, STRIKER_10001).andExpect { problem(400, "invalidExchange") }
        exchange(oldPeriod, STRIKER_9001, SPECIAL_20002).andExpect { problem(400, "invalidExchange") }
        assertEquals(1, dsl.fetchCount(RECRUITMENT_EXCHANGES))
    }

    @Test
    fun `a period from 2026-11-10 11 00 has no exchange, and the one ending at that minute has`() {
        save(newBanner, """{"gemPulls": 200, "endStack": 10}""").andExpect { status { isOk() } }
        exchange(newPeriod, STRIKER_10001).andExpect { problem(400, "noExchange") }
        exchange(999_999).andExpect { problem(404, "periodNotFound") }
        save(oldPickup, pulls(10)).andExpect { status { isOk() } }
        mockMvc.get("/api/v1/me/recruitment") { cookie(member) }.andExpect {
            // Newest first: the new-rule period, then the old one ending at 02:00Z exactly.
            jsonPath("$.periods[0].id") { value(newPeriod) }
            jsonPath("$.periods[0].exchanges") { value(null) }
            jsonPath("$.periods[1].id") { value(oldPeriod) }
            jsonPath("$.periods[1].exchanges.points") { value(10) }
            jsonPath("$.periods[1].mileageTickets") { value(null) }
        }
    }

    @Test
    fun `an old record has no stack, its pulled pickups are 그냥 나옴, and a sent tag is dropped`() {
        save(
            oldPickup,
            """{"gemPulls": 300, "startStack": 40, "endStack": 7,
               "ownChoice": true,
               "students": [{"studentId": $STRIKER_9001, "pityTag": "ceiling"}, {"studentId": $STRIKER_9001}]}""",
        ).andExpect {
            status { isOk() }
            jsonPath("$.record.startStack") { value(null) }
            jsonPath("$.record.endStack") { value(null) }
            jsonPath("$.record.pityMode") { value("auto") }
            jsonPath("$.record.manualReason") { value(null) }
            jsonPath("$.record.ownChoice") { value(false) }
            jsonPath("$.record.halfFailures") { value(0) }
            jsonPath("$.record.derivedHalfFailures") { value(null) }
            jsonPath("$.record.students[0].pityTag") { value("natural") }
            jsonPath("$.record.students[0].tagSource") { value("auto") }
            jsonPath("$.record.students[1].pityTag") { value("natural") }
            jsonPath("$.record.warnings.length()") { value(0) }
        }
    }

    @Test
    fun `the stats count an exchange as 천장, by its banner's type, and leave it out of the ★3 figures`() {
        save(oldPickup, """{"gemPulls": 400, "students": [{"studentId": $STRIKER_9001}]}""")
            .andExpect { status { isOk() } }
        exchange(oldPeriod, SPECIAL_20001, STRIKER_9001).andExpect { status { isOk() } }
        mockMvc.get("/api/v1/me/recruitment") { cookie(member) }.andExpect {
            jsonPath("$.stats.ceilings") { value(2) }
            jsonPath("$.stats.halfSuccesses") { value(0) }
            jsonPath("$.stats.halfFailures") { value(0) }
            jsonPath("$.stats.general.star3") { value(1) }
            jsonPath("$.stats.general.pickups") { value(1) }
            jsonPath("$.stats.general.exchanges") { value(1) }
            jsonPath("$.stats.fes.star3") { value(0) }
            jsonPath("$.stats.fes.exchanges") { value(1) }
        }
    }

    @Test
    fun `an exchange of the other 폼 is kept as the 폼 the banner names`() {
        TacticTestData.insertForms(dsl)
        val forms = banner(oldPeriod, "pickup", "regular", FORM_DEALER)
        save(forms, pulls(200)).andExpect { status { isOk() } }
        exchange(oldPeriod, FORM_TANKER).andExpect {
            status { isOk() }
            jsonPath("$.students[0].id") { value(FORM_DEALER) }
        }
        assertEquals(FORM_DEALER, dsl.fetchValue(RECRUITMENT_EXCHANGES.STUDENT_ID))
    }

    @Test
    fun `a period with exchanges and no record stays listed, and a saved exchange clears the check mark`() {
        dsl
            .insertInto(RECRUITMENT_EXCHANGE_CHECKS)
            .set(RECRUITMENT_EXCHANGE_CHECKS.USER_ID, memberId)
            .set(RECRUITMENT_EXCHANGE_CHECKS.PERIOD_ID, oldPeriod)
            .execute()
        // Left from a record since deleted: a save of the same list goes through.
        insertExchange(STRIKER_9001)
        exchange(oldPeriod, STRIKER_9001).andExpect { status { isOk() } }
        mockMvc.get("/api/v1/me/recruitment") { cookie(member) }.andExpect {
            jsonPath("$.periods.length()") { value(1) }
            jsonPath("$.periods[0].records.length()") { value(0) }
            jsonPath("$.periods[0].exchanges.points") { value(0) }
            jsonPath("$.periods[0].exchanges.checkNeeded") { value(false) }
            jsonPath("$.stats.ceilings") { value(1) }
        }
        assertEquals(0, dsl.fetchCount(RECRUITMENT_EXCHANGE_CHECKS))
    }

    @Test
    fun `the check mark stays when the last record goes, and an empty list saved clears it`() {
        dsl
            .insertInto(RECRUITMENT_EXCHANGE_CHECKS)
            .set(RECRUITMENT_EXCHANGE_CHECKS.USER_ID, memberId)
            .set(RECRUITMENT_EXCHANGE_CHECKS.PERIOD_ID, oldPeriod)
            .execute()
        save(oldPickup, pulls(200)).andExpect { status { isOk() } }
        mockMvc.get("/api/v1/me/recruitment") { cookie(member) }.andExpect {
            jsonPath("$.periods[0].exchanges.checkNeeded") { value(true) }
        }
        mockMvc
            .delete("/api/v1/me/recruitment/records/$oldPickup") {
                cookie(member)
                with(mockMvc.withCsrf())
            }.andExpect { status { isNoContent() } }
        assertEquals(1, dsl.fetchCount(RECRUITMENT_EXCHANGE_CHECKS))
        exchange(oldPeriod).andExpect {
            status { isOk() }
            jsonPath("$.checkNeeded") { value(false) }
        }
        assertEquals(0, dsl.fetchCount(RECRUITMENT_EXCHANGE_CHECKS))
    }

    @Test
    fun `the stats leave out exchanges the screen hides after a banner correction`() {
        save(oldPickup, pulls(400)).andExpect { status { isOk() } }
        exchange(oldPeriod, STRIKER_9001, SPECIAL_20001).andExpect { status { isOk() } }
        // The fes banner's pickup corrected to another student: that exchange is no pickup of the period.
        dsl
            .update(RECRUITMENT_BANNERS)
            .set(RECRUITMENT_BANNERS.PICKUP_STUDENT_ID, SPECIAL_20002)
            .where(RECRUITMENT_BANNERS.ID.eq(oldFes))
            .execute()
        mockMvc.get("/api/v1/me/recruitment") { cookie(member) }.andExpect {
            jsonPath("$.stats.ceilings") { value(1) }
            jsonPath("$.stats.general.exchanges") { value(1) }
            jsonPath("$.stats.fes.exchanges") { value(0) }
        }
        // The period's end corrected past the change: no exchange block, none counted.
        dsl
            .update(RECRUITMENT_PERIODS)
            .set(RECRUITMENT_PERIODS.ENDS_AT, OffsetDateTime.parse("2026-11-10T02:00:01Z"))
            .where(RECRUITMENT_PERIODS.ID.eq(oldPeriod))
            .execute()
        mockMvc.get("/api/v1/me/recruitment") { cookie(member) }.andExpect {
            jsonPath("$.periods[0].exchanges") { value(null) }
            jsonPath("$.stats.ceilings") { value(0) }
            jsonPath("$.stats.general.exchanges") { value(0) }
        }
    }

    @Test
    fun `an exchange no longer a pickup is hidden, counts nowhere, and a save of the shown list drops it`() {
        save(oldPickup, pulls(400)).andExpect { status { isOk() } }
        exchange(oldPeriod, STRIKER_9001, SPECIAL_20001).andExpect { status { isOk() } }
        // The fes banner's pickup corrected to another student: that exchange is no pickup any more.
        dsl
            .update(RECRUITMENT_BANNERS)
            .set(RECRUITMENT_BANNERS.PICKUP_STUDENT_ID, SPECIAL_20002)
            .where(RECRUITMENT_BANNERS.ID.eq(oldFes))
            .execute()
        mockMvc.get("/api/v1/me/recruitment") { cookie(member) }.andExpect {
            jsonPath("$.periods[0].exchanges.students.length()") { value(1) }
            jsonPath("$.periods[0].exchanges.students[0].id") { value(STRIKER_9001) }
            jsonPath("$.periods[0].exchanges.pointsLeft") { value(200) }
            jsonPath("$.periods[0].exchanges.canExchange") { value(true) }
            // The choices of the add picker: the period's pickups as its banners name them.
            jsonPath("$.periods[0].exchanges.pickups.length()") { value(2) }
            jsonPath("$.periods[0].exchanges.pickups[0].id") { value(STRIKER_9001) }
            jsonPath("$.periods[0].exchanges.pickups[1].id") { value(SPECIAL_20002) }
            // Each with the rim its exchange gets: the kind of its banner (78.1, 94.1).
            jsonPath("$.periods[0].exchanges.pickups[0].bannerType") { value("pickup") }
            jsonPath("$.periods[0].exchanges.pickups[1].bannerType") { value("fes") }
        }
        // The member saves the list they see plus one; the hidden one is not sent and goes (plan 5.7).
        exchange(oldPeriod, STRIKER_9001, SPECIAL_20002).andExpect {
            status { isOk() }
            jsonPath("$.students.length()") { value(2) }
            jsonPath("$.canExchange") { value(false) }
            jsonPath("$.pickups.length()") { value(2) }
        }
        assertEquals(2, dsl.fetchCount(RECRUITMENT_EXCHANGES, RECRUITMENT_EXCHANGES.PERIOD_ID.eq(oldPeriod)))
    }

    @Test
    fun `a member sees only their own exchanges`() {
        save(oldPickup, pulls(200)).andExpect { status { isOk() } }
        exchange(oldPeriod, STRIKER_9001).andExpect { status { isOk() } }
        val other = memberSessionCookie(insertMember("other-exchange"), Role.MEMBER)
        mockMvc.get("/api/v1/me/recruitment") { cookie(other) }.andExpect {
            jsonPath("$.periods.length()") { value(0) }
            jsonPath("$.stats.ceilings") { value(0) }
        }
    }
}
