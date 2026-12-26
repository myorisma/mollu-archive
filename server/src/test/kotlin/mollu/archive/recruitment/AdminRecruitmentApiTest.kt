package mollu.archive.recruitment

import jakarta.servlet.http.Cookie
import mollu.archive.account.Role
import mollu.archive.jooq.tables.references.RECRUITMENT_BANNERS
import mollu.archive.jooq.tables.references.RECRUITMENT_EXCHANGES
import mollu.archive.jooq.tables.references.RECRUITMENT_EXCHANGE_CHECKS
import mollu.archive.jooq.tables.references.RECRUITMENT_PERIODS
import mollu.archive.jooq.tables.references.RECRUITMENT_RECORDS
import mollu.archive.jooq.tables.references.RECRUITMENT_RECORD_STUDENTS
import mollu.archive.security.problem
import mollu.archive.security.withCsrf
import mollu.archive.tactic.TacticDbTest
import mollu.archive.tactic.TacticTestData.SPECIAL_20001
import mollu.archive.tactic.TacticTestData.STRIKER_10001
import mollu.archive.tactic.TacticTestData.STRIKER_9001
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.springframework.http.MediaType
import org.springframework.test.web.servlet.get
import org.springframework.test.web.servlet.post
import org.springframework.test.web.servlet.put
import java.time.OffsetDateTime
import kotlin.test.assertEquals

/**
 * `/admin/recruitment/banners` (recruitment record plan 7, 4.2): admins only; add shares a period and
 * takes the type's scope; a correction recalculates the members' stored records. Made-up banners only.
 */
class AdminRecruitmentApiTest : TacticDbTest() {
    private lateinit var admin: Cookie
    private lateinit var member: Cookie

    @BeforeEach
    fun sessions() {
        dsl.execute("truncate recruitment_periods restart identity cascade")
        admin = memberSessionCookie(insertMember("recruit-admin", role = "admin"), Role.ADMIN)
        member = memberSessionCookie(insertMember("recruit-member"), Role.MEMBER)
    }

    private fun body(
        students: String,
        type: String = "pickup",
        start: String = "2026-11-18T11:00+09:00",
        end: String = "2026-12-02T10:59+09:00",
        source: String = "https://example.com/notice/1",
        extra: String = "",
    ) = """{"startsAt": "$start", "endsAt": "$end", "type": "$type", "pickupStudentIds": [$students],
           "sourceUrl": "$source"$extra}"""

    private fun add(
        json: String,
        session: Cookie = admin,
    ) = mockMvc.post("/api/v1/admin/recruitment/banners") {
        cookie(session)
        with(mockMvc.withCsrf())
        contentType = MediaType.APPLICATION_JSON
        content = json
    }

    private fun correct(
        id: Long,
        json: String,
    ) = mockMvc.put("/api/v1/admin/recruitment/banners/$id") {
        cookie(admin)
        with(mockMvc.withCsrf())
        contentType = MediaType.APPLICATION_JSON
        content = json
    }

    private fun idOf(json: String): Long =
        Regex("\"id\":(\\d+)")
            .find(
                add(json)
                    .andExpect { status { isCreated() } }
                    .andReturn()
                    .response.contentAsString,
            )!!
            .groupValues[1]
            .toLong()

    private fun saveRecord(
        bannerId: Long,
        json: String,
    ) = mockMvc
        .put("/api/v1/me/recruitment/records/$bannerId") {
            cookie(member)
            with(mockMvc.withCsrf())
            contentType = MediaType.APPLICATION_JSON
            content = json
        }.andExpect { status { isOk() } }

    @Test
    fun `only the admin reaches the banner API`() {
        mockMvc.get("/api/v1/admin/recruitment/banners") { cookie(member) }.andExpect { status { isForbidden() } }
        add(body("$STRIKER_9001"), member).andExpect { status { isForbidden() } }
        mockMvc.get("/api/v1/admin/recruitment/banners") { cookie(admin) }.andExpect {
            status { isOk() }
            jsonPath("$.banners.length()") { value(0) }
        }
    }

    @Test
    fun `an added banner shares the period of the same times and takes its type's scope`() {
        add(body("$STRIKER_9001")).andExpect {
            status { isCreated() }
            jsonPath("$.stackScope") { value("regular") }
            jsonPath("$.startsAt") { value("2026-11-18T02:00:00Z") }
        }
        // A launch-era tab: the ★3 first, a ★2 second.
        dsl.execute("update students set star_grade = 2 where id = $SPECIAL_20001")
        add(body("$STRIKER_10001, $SPECIAL_20001", type = "fes")).andExpect {
            jsonPath("$.stackScope") { value("special") }
            jsonPath("$.pickupStudentIds.length()") { value(2) }
        }
        assertEquals(1, dsl.fetchCount(RECRUITMENT_PERIODS))
        mockMvc.get("/api/v1/admin/recruitment/banners") { cookie(admin) }.andExpect {
            jsonPath("$.banners.length()") { value(2) }
        }

        add(body("$STRIKER_9001")).andExpect { problem(409, "bannerExists") }
        val refused =
            mapOf(
                body("$STRIKER_9001", start = "2026-12-02T10:59+09:00", source = "https://example.com/2") to
                    "invalidBanner",
                body("", source = "https://example.com/2") to "invalidBanner",
                body("$STRIKER_9001, $STRIKER_9001", source = "https://example.com/2") to "invalidBanner",
                body("$STRIKER_9001", source = "http://example.com/2") to "invalidBanner",
                body("$STRIKER_9001", source = "https://example.com/2", extra = ", \"eventId\": 0") to "invalidBanner",
                body("1", source = "https://example.com/2") to "studentNotFound",
                body("$SPECIAL_20001", source = "https://example.com/2") to "notStar3",
                // A period over 60 days is a mistake (an event with no end): refused.
                body("$STRIKER_9001", end = "2027-01-18T10:59+09:00", source = "https://example.com/2") to
                    "invalidBanner",
            )
        for ((json, code) in refused) add(json).andExpect { problem(400, code) }
        assertEquals(2, dsl.fetchCount(RECRUITMENT_BANNERS))
    }

    @Test
    fun `a 리콜렉트 banner gets its own period, and a type change moves it to the pool of its new type`() {
        idOf(body("$STRIKER_9001"))
        val recollect = idOf(body("$STRIKER_10001", type = "recollect", source = "https://example.com/notice/2"))

        fun periodOf(id: Long) = dsl.fetchValue(RECRUITMENT_BANNERS.PERIOD_ID, RECRUITMENT_BANNERS.ID.eq(id))!!

        fun poolOf(id: Long) = dsl.fetchValue(RECRUITMENT_PERIODS.POOL, RECRUITMENT_PERIODS.ID.eq(periodOf(id)))
        assertEquals(2, dsl.fetchCount(RECRUITMENT_PERIODS))
        assertEquals("recollect", poolOf(recollect))

        correct(recollect, body("$STRIKER_10001", source = "https://example.com/notice/2"))
            .andExpect { status { isOk() } }
        assertEquals("main", poolOf(recollect))
        assertEquals(1, dsl.fetchCount(RECRUITMENT_PERIODS))

        correct(recollect, body("$STRIKER_10001", type = "encore", source = "https://example.com/notice/2"))
            .andExpect { status { isOk() } }
        assertEquals("encore", poolOf(recollect))
        assertEquals(2, dsl.fetchCount(RECRUITMENT_PERIODS))
    }

    @Test
    fun `a correction recalculates the stored records of the members it can move`() {
        val earlier = idOf(body("$STRIKER_9001"))
        val later =
            idOf(
                body(
                    "$STRIKER_10001",
                    start = "2026-12-02T11:00+09:00",
                    end = "2026-12-16T10:59+09:00",
                    source = "https://example.com/notice/2",
                ),
            )
        // An earlier banner of the scope exists, so the later one has no start stack: manual.
        saveRecord(later, """{"gemPulls": 10, "endStack": 10}""")
        assertEquals(null, dsl.fetchValue(RECRUITMENT_RECORDS.START_STACK))
        assertEquals("manual", dsl.fetchValue(RECRUITMENT_RECORDS.PITY_MODE))

        // The earlier banner moves to the other scope and other times: the later one is now its
        // scope's first, so it starts from 0, and the earlier period, now empty, goes.
        correct(
            earlier,
            body("$STRIKER_9001", start = "2026-11-25T11:00+09:00", extra = ", \"stackScope\": \"special\""),
        ).andExpect {
            status { isOk() }
            jsonPath("$.stackScope") { value("special") }
        }
        assertEquals(0.toShort(), dsl.fetchValue(RECRUITMENT_RECORDS.START_STACK))
        assertEquals("auto", dsl.fetchValue(RECRUITMENT_RECORDS.PITY_MODE))
        assertEquals(2, dsl.fetchCount(RECRUITMENT_PERIODS))

        // A correction without a scope keeps the banner's own.
        correct(earlier, body("$STRIKER_9001")).andExpect { jsonPath("$.stackScope") { value("special") } }
        correct(0, body("$STRIKER_9001")).andExpect { problem(404, "bannerNotFound") }
    }

    @Test
    fun `a corrected pickup student rewrites the stored pickup flags`() {
        // Before the stack rule: no tags, so only the flag tells the change.
        val old = idOf(body("$STRIKER_9001", start = "2026-10-01T11:00+09:00", end = "2026-10-15T10:59+09:00"))
        saveRecord(old, """{"gemPulls": 10, "students": [{"studentId": $STRIKER_10001}]}""")
        assertEquals(false, dsl.fetchValue(RECRUITMENT_RECORD_STUDENTS.PICKUP))

        correct(old, body("$STRIKER_10001", start = "2026-10-01T11:00+09:00", end = "2026-10-15T10:59+09:00"))
            .andExpect { status { isOk() } }
        assertEquals(true, dsl.fetchValue(RECRUITMENT_RECORD_STUDENTS.PICKUP))
    }

    /**
     * A correction that moves an old period's only banner to other dates empties the period (old-rule
     * plan 3.4): the members' exchanges and check marks go with the banner to its new period, after any
     * already there, never deleted. New dates from the rule change on, where no exchange exists, are refused.
     */
    @Test
    fun `moving an old period's only banner moves the members' exchanges and check marks with it`() {
        val memberId = insertMember("recruit-exchanger")
        val oldTimes = arrayOf("2026-10-01T11:00+09:00", "2026-10-15T10:59+09:00")
        val newTimes = arrayOf("2026-10-15T11:00+09:00", "2026-10-29T10:59+09:00")
        val moved = idOf(body("$STRIKER_9001", start = oldTimes[0], end = oldTimes[1]))
        // The new dates already hold a banner, and the member an exchange there.
        val there =
            idOf(
                body("$STRIKER_10001", start = newTimes[0], end = newTimes[1], source = "https://example.com/notice/2"),
            )
        val exchange = { bannerId: Long, student: Int ->
            val period = dsl.fetchValue(RECRUITMENT_BANNERS.PERIOD_ID, RECRUITMENT_BANNERS.ID.eq(bannerId))!!
            // Stored as left after the member's records went (no record, so no pulls for the cap).
            dsl
                .insertInto(RECRUITMENT_EXCHANGES)
                .set(RECRUITMENT_EXCHANGES.USER_ID, memberId)
                .set(RECRUITMENT_EXCHANGES.PERIOD_ID, period)
                .set(RECRUITMENT_EXCHANGES.POSITION, 0.toShort())
                .set(RECRUITMENT_EXCHANGES.STUDENT_ID, student)
                .set(RECRUITMENT_EXCHANGES.IS_NEW, student == STRIKER_9001)
                .set(RECRUITMENT_EXCHANGES.ADD_OFFERED, student == STRIKER_9001)
                .set(RECRUITMENT_EXCHANGES.CREATED_AT, OffsetDateTime.parse("2026-10-02T00:00:00Z"))
                .execute()
            period
        }
        val oldPeriod = exchange(moved, STRIKER_9001)
        val newPeriod = exchange(there, STRIKER_10001)
        dsl
            .insertInto(RECRUITMENT_EXCHANGE_CHECKS)
            .set(RECRUITMENT_EXCHANGE_CHECKS.USER_ID, memberId)
            .set(RECRUITMENT_EXCHANGE_CHECKS.PERIOD_ID, oldPeriod)
            .execute()

        // To the rule change: refused, and nothing moves.
        correct(moved, body("$STRIKER_9001", start = "2026-11-10T11:00+09:00", end = "2026-11-24T10:59+09:00"))
            .andExpect { problem(409, "periodHasExchanges") }
        assertEquals(oldPeriod, dsl.fetchValue(RECRUITMENT_BANNERS.PERIOD_ID, RECRUITMENT_BANNERS.ID.eq(moved)))
        assertEquals(2, dsl.fetchCount(RECRUITMENT_EXCHANGES))

        correct(moved, body("$STRIKER_9001", start = newTimes[0], end = newTimes[1])).andExpect { status { isOk() } }
        // New and offered go with the moved row.
        assertEquals(
            listOf(Triple(STRIKER_10001, false, false), Triple(STRIKER_9001, true, true)),
            dsl
                .select(
                    RECRUITMENT_EXCHANGES.STUDENT_ID,
                    RECRUITMENT_EXCHANGES.IS_NEW,
                    RECRUITMENT_EXCHANGES.ADD_OFFERED,
                )
                .from(RECRUITMENT_EXCHANGES)
                .where(RECRUITMENT_EXCHANGES.PERIOD_ID.eq(newPeriod))
                .orderBy(RECRUITMENT_EXCHANGES.POSITION)
                .fetch { Triple(it.value1()!!, it.value2()!!, it.value3()!!) },
        )
        assertEquals(newPeriod, dsl.fetchValue(RECRUITMENT_EXCHANGE_CHECKS.PERIOD_ID))
        assertEquals(0, dsl.fetchCount(RECRUITMENT_PERIODS, RECRUITMENT_PERIODS.ID.eq(oldPeriod)))
    }

    @Test
    fun `a banner correction keeps each student's NEW`() {
        val old = idOf(body("$STRIKER_9001", start = "2026-10-01T11:00+09:00", end = "2026-10-15T10:59+09:00"))
        saveRecord(old, """{"gemPulls": 10, "students": [{"studentId": $STRIKER_10001}]}""")
        assertEquals(true, dsl.fetchValue(RECRUITMENT_RECORD_STUDENTS.IS_NEW))

        // The member owns the student now; the rewrite of the correction carries NEW, never derives it.
        mockMvc
            .put("/api/v1/me/students") {
                cookie(member)
                with(mockMvc.withCsrf())
                contentType = MediaType.APPLICATION_JSON
                content = """{"students": [{"studentId": $STRIKER_10001, "spec": {}}]}"""
            }.andExpect { status { isOk() } }
        correct(old, body("$STRIKER_10001", start = "2026-10-01T11:00+09:00", end = "2026-10-15T10:59+09:00"))
            .andExpect { status { isOk() } }
        assertEquals(true, dsl.fetchValue(RECRUITMENT_RECORD_STUDENTS.PICKUP))
        assertEquals(true, dsl.fetchValue(RECRUITMENT_RECORD_STUDENTS.IS_NEW))
    }

    @Test
    fun `a wrong pickup correction and its revert keep a pinned tag and a member's own tag`() {
        val other = memberSessionCookie(insertMember("recruit-other"), Role.MEMBER)
        val earlier = idOf(body("$STRIKER_9001"))
        val times = arrayOf("2026-12-02T11:00+09:00", "2026-12-16T10:59+09:00")
        val later =
            idOf(body("$STRIKER_10001", start = times[0], end = times[1], source = "https://example.com/notice/2"))
        saveRecord(earlier, """{"gemPulls": 10, "endStack": 0}""")
        // c = 100 from the prefill 0: the rule says half, and the member pins it.
        saveRecord(
            later,
            """{"gemPulls": 100, "endStack": 0, "ownChoice": true,
               "students": [{"studentId": $STRIKER_10001}]}""",
        )
        // The other member sets ceiling of their own.
        for (json in listOf(
            """{"gemPulls": 10, "endStack": 0}""",
            """{"gemPulls": 100, "endStack": 0, "students": [{"studentId": $STRIKER_10001, "pityTag": "ceiling"}]}""",
        )) {
            mockMvc
                .put("/api/v1/me/recruitment/records/${if (json.contains("students")) later else earlier}") {
                    cookie(other)
                    with(mockMvc.withCsrf())
                    contentType = MediaType.APPLICATION_JSON
                    content = json
                }.andExpect { status { isOk() } }
        }
        // The earlier record now ends at 30: the rule would say natural; the pin keeps half.
        saveRecord(earlier, """{"gemPulls": 10, "endStack": 30}""")

        // A wrong pickup, then back.
        correct(later, body("$STRIKER_9001", start = times[0], end = times[1], source = "https://example.com/notice/2"))
        correct(
            later,
            body("$STRIKER_10001", start = times[0], end = times[1], source = "https://example.com/notice/2"),
        )

        mockMvc.get("/api/v1/me/recruitment/records/$later") { cookie(member) }.andExpect {
            jsonPath("$.record.students[0].pityTag") { value("half") }
            jsonPath("$.record.students[0].tagSource") { value("auto") }
        }
        mockMvc.get("/api/v1/me/recruitment/records/$later") { cookie(other) }.andExpect {
            jsonPath("$.record.students[0].pityTag") { value("ceiling") }
            jsonPath("$.record.students[0].tagSource") { value("manual") }
        }
    }

    @Test
    fun `a second pickup that is not ★3 does not turn the 천장 calculation off`() {
        dsl.execute("update students set star_grade = 2 where id = $SPECIAL_20001")
        val banner = idOf(body("$STRIKER_10001, $SPECIAL_20001"))
        saveRecord(
            banner,
            """{"gemPulls": 100, "endStack": 0, "students": [{"studentId": $STRIKER_10001}]}""",
        ).andExpect {
            jsonPath("$.record.pityMode") { value("auto") }
            jsonPath("$.record.students[0].pityTag") { value("half") }
            jsonPath("$.banner.pickups.length()") { value(2) }
        }
    }
}
