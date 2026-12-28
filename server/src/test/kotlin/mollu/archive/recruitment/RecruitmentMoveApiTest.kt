package mollu.archive.recruitment

import jakarta.servlet.http.Cookie
import mollu.archive.account.Role
import mollu.archive.jooq.tables.references.RECRUITMENT_BANNERS
import mollu.archive.jooq.tables.references.RECRUITMENT_EXCHANGES
import mollu.archive.jooq.tables.references.RECRUITMENT_PERIODS
import mollu.archive.jooq.tables.references.RECRUITMENT_PERIOD_SPLITS
import mollu.archive.jooq.tables.references.RECRUITMENT_RECORDS
import mollu.archive.jooq.tables.references.RECRUITMENT_RECORD_STUDENTS
import mollu.archive.security.problem
import mollu.archive.security.withCsrf
import mollu.archive.tactic.TacticDbTest
import mollu.archive.tactic.TacticTestData.SPECIAL_20001
import mollu.archive.tactic.TacticTestData.SPECIAL_20002
import mollu.archive.tactic.TacticTestData.STRIKER_10001
import mollu.archive.tactic.TacticTestData.STRIKER_9001
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.springframework.http.MediaType
import org.springframework.test.web.servlet.get
import org.springframework.test.web.servlet.put
import java.time.OffsetDateTime
import kotlin.test.assertEquals

/**
 * Moving a saved record to another banner (recruitment record plan 4.4): `GET` and `PUT
 * /me/recruitment/records/{bannerId}?movedFrom={saved banner}`. Made-up banners and students only.
 */
class RecruitmentMoveApiTest : TacticDbTest() {
    private lateinit var member: Cookie
    private var memberId = 0L
    private var oldPeriod = 0L
    private var october = 0L
    private var early = 0L
    private var novemberPeriod = 0L
    private var november = 0L
    private var decemberPeriod = 0L
    private var december = 0L
    private var decemberFes = 0L

    @BeforeEach
    fun banners() {
        dsl.execute("truncate recruitment_periods, game_events, event_pictures restart identity cascade")
        oldPeriod = period("2026-10-27T02:00:00Z", "2026-11-10T02:00:00Z")
        october = banner(oldPeriod, "pickup", "regular", STRIKER_9001)
        early = banner(period("2026-11-11T02:00:00Z", "2026-11-18T02:00:00Z"), "pickup", "regular", STRIKER_9001)
        novemberPeriod = period("2026-11-18T02:00:00Z", "2026-12-02T02:00:00Z")
        november = banner(novemberPeriod, "pickup", "regular", STRIKER_9001)
        decemberPeriod = period("2026-12-02T02:00:00Z", "2026-12-16T02:00:00Z")
        december = banner(decemberPeriod, "pickup", "regular", STRIKER_10001)
        decemberFes = banner(decemberPeriod, "fes", "special", SPECIAL_20001)
        memberId = insertMember("move-subject")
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
        movedFrom: Long? = null,
        session: Cookie = member,
    ) = mockMvc.put("/api/v1/me/recruitment/records/$bannerId") {
        movedFrom?.let { param("movedFrom", it.toString()) }
        cookie(session)
        with(mockMvc.withCsrf())
        contentType = MediaType.APPLICATION_JSON
        content = body
    }

    private fun record(
        bannerId: Long,
        movedFrom: Long? = null,
    ) = mockMvc.get("/api/v1/me/recruitment/records/$bannerId") {
        movedFrom?.let { param("movedFrom", it.toString()) }
        cookie(member)
    }

    /** Every record of the member as (banner, pulls), to see that a refused move changed nothing. */
    private fun rows(user: Long = memberId): Set<Pair<Long, Int>> =
        dsl
            .select(RECRUITMENT_RECORDS.BANNER_ID, RECRUITMENT_RECORDS.GEM_PULLS)
            .from(RECRUITMENT_RECORDS)
            .where(RECRUITMENT_RECORDS.USER_ID.eq(user))
            .fetch { it.value1()!! to it.value2()!! }
            .toSet()

    private fun newFlags(): List<Boolean> =
        dsl
            .select(RECRUITMENT_RECORD_STUDENTS.IS_NEW)
            .from(RECRUITMENT_RECORD_STUDENTS)
            .orderBy(RECRUITMENT_RECORD_STUDENTS.POSITION)
            .fetch { it.value1()!! }

    private fun startStack(bannerId: Long): Int? =
        dsl.fetchValue(RECRUITMENT_RECORDS.START_STACK, RECRUITMENT_RECORDS.BANNER_ID.eq(bannerId))?.toInt()

    @Test
    fun `a move keeps the row, its created time, New and memo, and the new banner's kinds and results follow`() {
        // November's pickup is 9001; the member set ceiling where the rule says half.
        save(
            november,
            """{"gemPulls": 100, "startStack": 0, "endStack": 0, "memo": "메모",
               "students": [{"studentId": $STRIKER_10001}, {"studentId": $STRIKER_9001, "pityTag": "ceiling"}]}""",
        ).andExpect { jsonPath("$.record.students[1].tagSource") { value("manual") } }
        val id = dsl.fetchValue(RECRUITMENT_RECORDS.ID)
        val created = dsl.fetchValue(RECRUITMENT_RECORDS.CREATED_AT)
        val news = newFlags()

        // The form sends no tag after a move; December's pickup is 10001: c = 0 + 100 − 0, 반천장.
        save(
            december,
            """{"gemPulls": 100, "startStack": 0, "endStack": 0, "memo": "메모",
               "students": [{"studentId": $STRIKER_10001}, {"studentId": $STRIKER_9001}]}""",
            movedFrom = november,
        ).andExpect {
            status { isOk() }
            jsonPath("$.banner.id") { value(december) }
            jsonPath("$.record.students[0].kind") { value("pickup") }
            jsonPath("$.record.students[0].pityTag") { value("half") }
            jsonPath("$.record.students[0].tagSource") { value("auto") }
            jsonPath("$.record.students[1].kind") { value("other") }
            jsonPath("$.record.students[1].pityTag") { value(null) }
            jsonPath("$.record.memo") { value("메모") }
        }
        assertEquals(setOf(december to 100), rows())
        assertEquals(id, dsl.fetchValue(RECRUITMENT_RECORDS.ID))
        assertEquals(created, dsl.fetchValue(RECRUITMENT_RECORDS.CREATED_AT))
        assertEquals(news, newFlags())
        record(november).andExpect { jsonPath("$.record") { value(null) } }
    }

    @Test
    fun `the prefill of a move leaves the moved record out`() {
        save(early, """{"gemPulls": 10, "endStack": 7}""")
        save(november, """{"gemPulls": 10, "endStack": 30}""")
        // Without movedFrom December starts from November's end; moving November there, from early's.
        record(december).andExpect { jsonPath("$.prefill.value") { value(30) } }
        record(december, movedFrom = november).andExpect {
            status { isOk() }
            jsonPath("$.prefill.value") { value(7) }
            jsonPath("$.prefill.fromBannerId") { value(early) }
            jsonPath("$.record") { value(null) }
        }
        save(december, """{"gemPulls": 10, "startStack": 7, "endStack": 3}""", movedFrom = november).andExpect {
            jsonPath("$.record.startStack") { value(7) }
            jsonPath("$.record.startStackTyped") { value(false) }
        }
    }

    @Test
    fun `a move onto a recorded banner is 409, from no record 404, and a refused move changes nothing`() {
        save(november, """{"gemPulls": 10, "endStack": 1}""")
        save(december, """{"gemPulls": 20, "endStack": 2}""")
        val before = rows()
        record(december, movedFrom = november).andExpect { problem(409, "bannerRecorded") }
        save(december, """{"gemPulls": 99, "endStack": 9}""", movedFrom = november)
            .andExpect { problem(409, "bannerRecorded") }
        record(decemberFes, movedFrom = early).andExpect { problem(404, "recordNotFound") }
        save(decemberFes, """{"gemPulls": 99}""", movedFrom = early).andExpect { problem(404, "recordNotFound") }
        // A body the save refuses moves nothing either.
        save(decemberFes, """{"gemPulls": 99999}""", movedFrom = november).andExpect { problem(400, "invalidPulls") }
        assertEquals(before, rows())
    }

    @Test
    fun `a move sent again after it landed is 409 bannerRecorded, not 404`() {
        // The answer was lost, or another tab moved it: the record already sits on the new banner.
        save(november, """{"gemPulls": 10, "endStack": 1}""")
        save(december, """{"gemPulls": 10, "endStack": 1}""", movedFrom = november).andExpect { status { isOk() } }
        val before = rows()
        record(december, movedFrom = november).andExpect { problem(409, "bannerRecorded") }
        save(december, """{"gemPulls": 20}""", movedFrom = november).andExpect { problem(409, "bannerRecorded") }
        assertEquals(before, rows())
    }

    @Test
    fun `another member's record cannot be moved or read through movedFrom`() {
        val other = insertMember("move-other")
        val otherSession = memberSessionCookie(other, Role.MEMBER)
        save(november, """{"gemPulls": 10, "endStack": 30}""", session = otherSession)
        record(december, movedFrom = november).andExpect { problem(404, "recordNotFound") }
        save(december, """{"gemPulls": 10}""", movedFrom = november).andExpect { problem(404, "recordNotFound") }
        assertEquals(setOf(november to 10), rows(other))
        assertEquals(emptySet(), rows())
    }

    @Test
    fun `a move drops the 직접 고르기 pin of the old banner`() {
        save(
            november,
            """{"gemPulls": 100, "startStack": 0, "endStack": 0, "ownChoice": true,
               "students": [{"studentId": $STRIKER_9001}]}""",
        ).andExpect { jsonPath("$.record.ownChoice") { value(true) } }
        save(
            december,
            """{"gemPulls": 100, "startStack": 0, "endStack": 0, "students": [{"studentId": $STRIKER_9001}]}""",
            movedFrom = november,
        ).andExpect {
            jsonPath("$.record.ownChoice") { value(false) }
            jsonPath("$.record.manualReason") { value(null) }
            jsonPath("$.record.students[0].kind") { value("other") }
            jsonPath("$.record.students[0].pityTag") { value(null) }
        }
    }

    @Test
    fun `a move recalculates both scopes`() {
        save(november, """{"gemPulls": 10, "endStack": 30}""")
        save(december, """{"gemPulls": 10, "endStack": 5}""")
        assertEquals(30, startStack(december))
        // November goes to the 한정 stack: December's 통상 start is unknown now, the 페스 one the scope's first.
        save(decemberFes, """{"gemPulls": 10, "endStack": 30}""", movedFrom = november).andExpect {
            jsonPath("$.record.startStack") { value(0) }
        }
        assertEquals(null, startStack(december))
        assertEquals(0, startStack(decemberFes))
    }

    @Test
    fun `the old period loses its split, keeps its exchanges, and a move across the rule change goes through`() {
        save(november, """{"gemPulls": 10, "endStack": 1}""")
        mockMvc
            .put("/api/v1/me/recruitment/periods/$novemberPeriod/split") {
                cookie(member)
                with(mockMvc.withCsrf())
                contentType = MediaType.APPLICATION_JSON
                content = """{"gemPulls": 5, "ticketPulls": 5, "freePulls": 0}"""
            }.andExpect { status { isOk() } }
        save(december, """{"gemPulls": 10, "endStack": 1}""", movedFrom = november).andExpect { status { isOk() } }
        assertEquals(0, dsl.fetchCount(RECRUITMENT_PERIOD_SPLITS))

        // An old-rule record with an exchange moves to a banner from 2026-11-10.
        save(october, """{"gemPulls": 200}""")
        mockMvc
            .put("/api/v1/me/recruitment/periods/$oldPeriod/exchanges") {
                cookie(member)
                with(mockMvc.withCsrf())
                contentType = MediaType.APPLICATION_JSON
                content = """{"students": [{"studentId": $STRIKER_9001}]}"""
            }.andExpect { status { isOk() } }
        save(november, """{"pulls": 200, "gemPulls": 0, "endStack": 3}""", movedFrom = october).andExpect {
            status { isOk() }
            jsonPath("$.record.gemPulls") { value(200) }
        }
        assertEquals(1, dsl.fetchCount(RECRUITMENT_EXCHANGES))
        mockMvc.get("/api/v1/me/recruitment") { cookie(member) }.andExpect {
            // December, November, then the old period, listed by its exchange with no record.
            jsonPath("$.periods.length()") { value(3) }
            jsonPath("$.periods[2].id") { value(oldPeriod) }
            jsonPath("$.periods[2].records.length()") { value(0) }
            jsonPath("$.periods[2].pulls") { value(0) }
            jsonPath("$.periods[2].exchanges.students.length()") { value(1) }
        }
    }

    @Test
    fun `the prefill of a move goes by the record's own created time, on GET and PUT`() {
        // Three 통상 banners of one start: the pull order among them is by created time.
        val second = banner(decemberPeriod, "pickup", "regular", STRIKER_9001)
        val third = banner(decemberPeriod, "pickup", "regular", SPECIAL_20002)
        save(november, """{"gemPulls": 10, "endStack": 12}""")
        save(december, """{"gemPulls": 10, "endStack": 30}""")
        save(second, """{"gemPulls": 10, "endStack": 5}""")
        dsl.execute("update recruitment_records set created_at = '2026-12-03T00:00:00Z' where banner_id = $december")
        dsl.execute("update recruitment_records set created_at = '2026-12-04T00:00:00Z' where banner_id = $second")
        // A new record there would follow the later one; the moved one keeps its place before it.
        record(third).andExpect { jsonPath("$.prefill.value") { value(5) } }
        record(third, movedFrom = december).andExpect {
            jsonPath("$.prefill.value") { value(12) }
            jsonPath("$.prefill.fromBannerId") { value(november) }
        }
        save(third, """{"gemPulls": 10, "startStack": 12, "endStack": 3}""", movedFrom = december).andExpect {
            jsonPath("$.record.startStack") { value(12) }
            jsonPath("$.record.startStackTyped") { value(false) }
        }
    }

    @Test
    fun `a moved record does not offer its New students again`() {
        val body = """{"gemPulls": 100, "endStack": 0, "students": [{"studentId": $STRIKER_9001, "isNew": true}]}"""
        save(november, body).andExpect { jsonPath("$.newStudents.offered[0]") { value(STRIKER_9001) } }
        save(december, body, movedFrom = november).andExpect {
            status { isOk() }
            jsonPath("$.newStudents.offered.length()") { value(0) }
        }
        assertEquals(listOf(true), newFlags())
    }

    @Test
    fun `a record moves from the new rule to the old one`() {
        save(december, """{"gemPulls": 100, "startStack": 0, "endStack": 0}""")
        record(october, movedFrom = december).andExpect {
            status { isOk() }
            jsonPath("$.prefill.value") { value(null) }
            jsonPath("$.record") { value(null) }
        }
        save(october, """{"gemPulls": 80, "ticketPulls": 10, "freePulls": 10}""", movedFrom = december).andExpect {
            status { isOk() }
            jsonPath("$.banner.id") { value(october) }
            jsonPath("$.record.startStack") { value(null) }
        }
        assertEquals(setOf(october to 80), rows())
    }
}
