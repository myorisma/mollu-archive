package mollu.archive.recruitment

import jakarta.servlet.http.Cookie
import mollu.archive.account.Role
import mollu.archive.jooq.tables.references.GAME_EVENTS
import mollu.archive.jooq.tables.references.MEMBER_STUDENTS
import mollu.archive.jooq.tables.references.RECRUITMENT_BANNERS
import mollu.archive.jooq.tables.references.RECRUITMENT_PERIODS
import mollu.archive.jooq.tables.references.RECRUITMENT_RECORDS
import mollu.archive.jooq.tables.references.RECRUITMENT_RECORD_STUDENTS
import mollu.archive.jooq.tables.references.STUDENTS
import mollu.archive.jooq.tables.references.USERS
import mollu.archive.security.SecurityProblems
import mollu.archive.security.problem
import mollu.archive.security.withCsrf
import mollu.archive.tactic.TacticDbTest
import mollu.archive.tactic.TacticTestData
import mollu.archive.tactic.TacticTestData.FORM_DEALER
import mollu.archive.tactic.TacticTestData.FORM_TANKER
import mollu.archive.tactic.TacticTestData.SPECIAL_20001
import mollu.archive.tactic.TacticTestData.STRIKER_10001
import mollu.archive.tactic.TacticTestData.STRIKER_9001
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.springframework.http.MediaType
import org.springframework.test.web.servlet.delete
import org.springframework.test.web.servlet.get
import org.springframework.test.web.servlet.put
import tools.jackson.databind.json.JsonMapper
import java.time.OffsetDateTime
import kotlin.test.assertEquals

/**
 * `/me/recruitment` against the test database (recruitment record plan 7; spec 8): members only,
 * own records only, create or replace, the prefill chain, the setting, and the picker. Made-up
 * banners and students only.
 */
class RecruitmentApiTest : TacticDbTest() {
    private lateinit var member: Cookie
    private var memberId = 0L
    private var november = 0L
    private var december = 0L
    private var decemberFes = 0L

    @BeforeEach
    fun banners() {
        dsl.execute(
            "truncate recruitment_periods, game_events, event_pictures, detail_pictures, operation_flags " +
                "restart identity cascade",
        )
        dsl.execute(
            "insert into game_events (event_id, run_type, global_starts_at, global_ends_at, name, created_at, " +
                "updated_at) values (844, 'first', now(), now() + interval '1 day', '시험 이벤트', now(), now())",
        )
        // One key art serves every run: the rerun run 10844 shows event 844's.
        dsl.execute(
            "insert into event_pictures (event_id, kind, storage_key, source_url, copied_from, created_at, " +
                "updated_at) values (844, 'key_art', 'events/key-art/844-0123456789ab.webp', 'upload', 'upload', " +
                "now(), now())",
        )
        // The event's in-game banner, the next picture in the chain (old-rule plan 4.2).
        dsl.execute(
            "insert into event_pictures (event_id, kind, storage_key, created_at, updated_at) " +
                "values (844, 'banner', 'events/banner/844-0123456789ab.png', now(), now())",
        )
        val novemberPeriod = period("2026-11-18T02:00:00Z", "2026-12-02T02:00:00Z")
        val decemberPeriod = period("2026-12-02T02:00:00Z", "2026-12-16T02:00:00Z")
        november = banner(novemberPeriod, "pickup", "regular", STRIKER_9001)
        december = banner(decemberPeriod, "pickup", "regular", STRIKER_10001, eventId = 10844)
        decemberFes = banner(decemberPeriod, "fes", "special", SPECIAL_20001)
        // Not started yet: never listed, never recorded.
        banner(period("2099-01-01T02:00:00Z", "2099-01-15T02:00:00Z"), "pickup", "regular", STRIKER_9001)
        memberId = insertMember("recruit-subject")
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
        eventId: Int? = null,
        source: String = "https://example.com/notice/$period",
    ): Long {
        val at = OffsetDateTime.parse("2026-11-01T00:00:00Z")
        return dsl
            .insertInto(RECRUITMENT_BANNERS)
            .set(RECRUITMENT_BANNERS.PERIOD_ID, period)
            .set(RECRUITMENT_BANNERS.TYPE, type)
            .set(RECRUITMENT_BANNERS.RERUN, eventId != null)
            .set(RECRUITMENT_BANNERS.EVENT_ID, eventId)
            .set(RECRUITMENT_BANNERS.PICKUP_STUDENT_ID, student)
            .set(RECRUITMENT_BANNERS.STACK_SCOPE, scope)
            .set(RECRUITMENT_BANNERS.SOURCE_URL, source)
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

    @Test
    fun `a visitor gets 401 from every recruitment path`() {
        for (path in listOf("", "/banners", "/records/$november")) {
            mockMvc.get("/api/v1/me/recruitment$path").andExpect { problem(401, SecurityProblems.UNAUTHENTICATED) }
        }
    }

    @Test
    fun `a record is saved with its derived result, and the next banner prefills from its end stack`() {
        // The scope's first banner since the rule: it starts from 0.
        mockMvc.get("/api/v1/me/recruitment/records/$november") { cookie(member) }.andExpect {
            status { isOk() }
            jsonPath("$.prefill.value") { value(0) }
            jsonPath("$.record") { value(null) }
            jsonPath("$.banner.pickups[0].name") { value("학생$STRIKER_9001") }
        }
        save(
            november,
            """{"gemPulls": 100, "endStack": 0,
               "students": [{"studentId": $STRIKER_10001}, {"studentId": $STRIKER_9001}], "memo": "메모"}""",
        ).andExpect {
            status { isOk() }
            jsonPath("$.record.startStack") { value(0) }
            jsonPath("$.record.startStackTyped") { value(false) }
            // c = 0 + 100 − 0 = 100: the pickup came at 100, 반천장.
            jsonPath("$.record.students[0].kind") { value("other") }
            jsonPath("$.record.students[1].kind") { value("pickup") }
            jsonPath("$.record.students[1].pityTag") { value("half") }
            jsonPath("$.record.pityMode") { value("auto") }
            jsonPath("$.record.halfFailures") { value(0) }
            jsonPath("$.record.memo") { value("메모") }
        }
        // The next banner of the scope prefills from it; another value counts as typed.
        save(december, """{"gemPulls": 10, "endStack": 10}""").andExpect {
            jsonPath("$.prefill.value") { value(0) }
            jsonPath("$.prefill.fromBannerId") { value(november) }
            jsonPath("$.record.startStack") { value(0) }
            jsonPath("$.record.startStackTyped") { value(false) }
            jsonPath("$.banner.event.id") { value(10844) }
            jsonPath("$.banner.event.name") { value("시험 이벤트") }
            jsonPath("$.banner.event.keyArtUrl") { value("/images/events/key-art/844-0123456789ab.webp") }
            jsonPath("$.banner.event.bannerUrl") { value("/images/events/banner/844-0123456789ab.png") }
        }
        // Replacing the November record moves the untyped December start along.
        save(
            november,
            """{"gemPulls": 105, "endStack": 5, "students": [{"studentId": $STRIKER_9001}]}""",
        ).andExpect {
            jsonPath("$.record.students[0].pityTag") { value("half") }
            jsonPath("$.record.memo") { value(null) }
        }
        assertEquals(
            5,
            dsl.fetchValue(RECRUITMENT_RECORDS.START_STACK, RECRUITMENT_RECORDS.BANNER_ID.eq(december))?.toInt(),
        )
        assertEquals(1, dsl.fetchCount(RECRUITMENT_RECORDS, RECRUITMENT_RECORDS.BANNER_ID.eq(november)))
        assertEquals(
            "half",
            dsl.fetchValue(RECRUITMENT_RECORD_STUDENTS.PITY_TAG, RECRUITMENT_RECORD_STUDENTS.PICKUP.isTrue),
        )

        mockMvc.get("/api/v1/me/recruitment") { cookie(member) }.andExpect {
            status { isOk() }
            jsonPath("$.pityAuto") { value(true) }
            jsonPath("$.stacks.regular.bannerId") { value(december) }
            jsonPath("$.stacks.regular.endStack") { value(10) }
            jsonPath("$.stacks.special") { value(null) }
            jsonPath("$.periods.length()") { value(2) }
            jsonPath("$.periods[0].records[0].banner.id") { value(december) }
            jsonPath("$.periods[0].records[0].warnings[0].code") { value("endStackNoPickup") }
            jsonPath("$.periods[1].pulls") { value(105) }
            jsonPath("$.periods[1].mileageTickets") { value(1) }
            jsonPath("$.stats.records") { value(2) }
            jsonPath("$.stats.general.pulls") { value(115) }
            jsonPath("$.stats.general.pickups") { value(1) }
            // The mileage ticket at 70 covered November's pulls 71–80 (old-rule plan 5.3).
            jsonPath("$.stats.gemsSpent") { value(105 * 120) }
            jsonPath("$.stats.halfSuccesses") { value(1) }
        }

        // Deleting the November record leaves December's start unknown (an earlier banner exists).
        mockMvc
            .delete("/api/v1/me/recruitment/records/$november") {
                cookie(member)
                with(mockMvc.withCsrf())
            }.andExpect { status { isNoContent() } }
        assertEquals(null, dsl.fetchValue(RECRUITMENT_RECORDS.START_STACK, RECRUITMENT_RECORDS.BANNER_ID.eq(december)))
        mockMvc
            .delete("/api/v1/me/recruitment/records/$november") {
                cookie(member)
                with(mockMvc.withCsrf())
            }.andExpect { problem(404, "recordNotFound") }
    }

    private fun own(vararg studentIds: Int) =
        mockMvc
            .put("/api/v1/me/students") {
                cookie(member)
                with(mockMvc.withCsrf())
                contentType = MediaType.APPLICATION_JSON
                content = """{"students": [${studentIds.joinToString { """{"studentId": $it, "spec": {}}""" }}]}"""
            }.andExpect { status { isOk() } }

    private fun newFlags(bannerId: Long): List<Boolean> =
        Regex("\"isNew\":(true|false)")
            .findAll(
                mockMvc
                    .get("/api/v1/me/recruitment/records/$bannerId") { cookie(member) }
                    .andReturn()
                    .response.contentAsString,
            ).map { it.groupValues[1].toBoolean() }
            .toList()

    /**
     * NEW (my students plan 6): fixed when a student first enters a record, from 내 학생 at that
     * save; carried by student ID through re-saves, an earlier record's change and the 천장 setting;
     * a later 내 학생 change never clears it.
     */
    @Test
    fun `NEW is set at the save a student enters the record and carried through every rewrite`() {
        own(STRIKER_10001)
        // November is not recorded yet, so December's start is unknown and its pickup has no tag.
        save(
            december,
            """{"gemPulls": 100, "endStack": 0,
               "students": [{"studentId": $STRIKER_10001}, {"studentId": $STRIKER_9001}]}""",
        ).andExpect {
            status { isOk() }
            jsonPath("$.record.students[0].pityTag") { value(null) }
            jsonPath("$.record.students[0].isNew") { value(false) }
            jsonPath("$.record.students[1].isNew") { value(true) }
        }
        own(STRIKER_9001)

        // An earlier record's change: December starts from 0 now and its rows are written again.
        save(november, """{"gemPulls": 10, "endStack": 0}""").andExpect { status { isOk() } }
        mockMvc.get("/api/v1/me/recruitment/records/$december") { cookie(member) }.andExpect {
            jsonPath("$.record.students[0].pityTag") { value("half") }
        }
        assertEquals(listOf(false, true), newFlags(december))

        // The 천장 setting, off and on.
        for (on in listOf(false, true)) {
            mockMvc
                .put("/api/v1/me/recruitment/settings") {
                    cookie(member)
                    with(mockMvc.withCsrf())
                    contentType = MediaType.APPLICATION_JSON
                    content = """{"pityAuto": $on}"""
                }.andExpect { status { isOk() } }
            assertEquals(listOf(false, true), newFlags(december))
        }

        // A re-save: the students already in keep theirs; one new to the record is checked now.
        save(
            december,
            """{"gemPulls": 100, "endStack": 0, "students": [{"studentId": $STRIKER_10001},
               {"studentId": $STRIKER_9001}, {"studentId": $SPECIAL_20001}]}""",
        ).andExpect { status { isOk() } }
        assertEquals(listOf(false, true, true), newFlags(december))
        assertEquals(
            listOf(false, true, true),
            dsl
                .select(RECRUITMENT_RECORD_STUDENTS.IS_NEW)
                .from(RECRUITMENT_RECORD_STUDENTS)
                .join(RECRUITMENT_RECORDS)
                .on(RECRUITMENT_RECORDS.ID.eq(RECRUITMENT_RECORD_STUDENTS.RECORD_ID))
                .where(RECRUITMENT_RECORDS.BANNER_ID.eq(december))
                .orderBy(RECRUITMENT_RECORD_STUDENTS.POSITION)
                .fetch { it.value1()!! },
        )
    }

    @Test
    fun `the setting off makes every record manual, with the computed tags carried over`() {
        save(
            november,
            """{"gemPulls": 100, "endStack": 0, "students": [{"studentId": $STRIKER_9001}]}""",
        )
        mockMvc
            .put("/api/v1/me/recruitment/settings") {
                cookie(member)
                with(mockMvc.withCsrf())
                contentType = MediaType.APPLICATION_JSON
                content = """{"pityAuto": false}"""
            }.andExpect { jsonPath("$.pityAuto") { value(false) } }
        assertEquals("manual", dsl.fetchValue(RECRUITMENT_RECORDS.PITY_MODE))
        mockMvc.get("/api/v1/me/recruitment/records/$november") { cookie(member) }.andExpect {
            jsonPath("$.record.manualReason") { value("settingOff") }
            jsonPath("$.record.students[0].pityTag") { value("half") }
            jsonPath("$.record.students[0].tagSource") { value("auto") }
        }
        // A tag of the member's own stays manual even with the setting back on.
        save(
            november,
            """{"gemPulls": 100, "endStack": 0,
               "students": [{"studentId": $STRIKER_9001, "pityTag": "natural"}]}""",
        )
        mockMvc.put("/api/v1/me/recruitment/settings") {
            cookie(member)
            with(mockMvc.withCsrf())
            contentType = MediaType.APPLICATION_JSON
            content = """{"pityAuto": true}"""
        }
        mockMvc.get("/api/v1/me/recruitment/records/$november") { cookie(member) }.andExpect {
            jsonPath("$.record.manualReason") { value("ownChoice") }
            jsonPath("$.record.students[0].pityTag") { value("natural") }
            jsonPath("$.record.students[0].tagSource") { value("manual") }
        }
    }

    @Test
    fun `values outside the limits are refused with a code, and nothing is saved`() {
        val cases =
            mapOf(
                """{"gemPulls": 10000}""" to "invalidPulls",
                """{"freePulls": -1}""" to "invalidPulls",
                """{"gemPulls": 1, "star3Count": 2}""" to "invalidStar3Count",
                """{"gemPulls": 1, "endStack": 200}""" to "invalidStack",
                """{"gemPulls": 1, "students": [{"studentId": 1}]}""" to "studentNotFound",
                """{"gemPulls": 1, "students": [{"studentId": $STRIKER_10001, "pityTag": "half"}]}""" to
                    "invalidStudents",
                """{"gemPulls": 1, "students": [{"studentId": $STRIKER_9001}, {"studentId": $STRIKER_9001}]}""" to
                    "invalidStudents",
                """{"gemPulls": 1, "studentsUnnamed": true, "star3Count": 0, "manualHalfFailures": 100}""" to
                    "invalidHalfFailures",
                // A named record counts its own 반천장 실패 (design standard 94.3).
                """{"gemPulls": 1, "manualHalfFailures": 0}""" to "invalidHalfFailures",
                """{"gemPulls": 1, "memo": "${"가".repeat(501)}"}""" to "invalidMemo",
            )
        for ((body, code) in cases) save(november, body).andExpect { problem(400, code) }
        save(november, """{"students": [{"studentId": $STRIKER_9001, "pityTag": "maybe"}]}""").andExpect {
            status { isBadRequest() }
        }
        save(0, "{}").andExpect { problem(404, "bannerNotFound") }
        val notStarted =
            dsl.fetchValue(
                RECRUITMENT_BANNERS.ID,
                RECRUITMENT_BANNERS.ID.notIn(november, december, decemberFes),
            )!!
        save(notStarted, "{}").andExpect { problem(404, "bannerNotFound") }
        assertEquals(0, dsl.fetchCount(RECRUITMENT_RECORDS))
    }

    @Test
    fun `only ★3 students are recorded, and a grade not imported yet passes`() {
        dsl.execute("update students set star_grade = 2 where id = $STRIKER_10001")
        val body = { id: Int ->
            """{"gemPulls": 10, "endStack": 10, "students": [{"studentId": $id}]}"""
        }
        save(november, body(STRIKER_10001)).andExpect { problem(400, "notStar3") }
        save(november, body(SPECIAL_20001)).andExpect { status { isOk() } }
    }

    /**
     * A student with two 폼 is one student here: the 폼 a started banner names. A save of the other
     * 폼 keeps that one, and a record saved before with the other 폼 reads as it, a pickup in the
     * 천장 rule and the stats.
     */
    @Test
    fun `the other 폼 of a banner's pickup is the same student, saved and old records alike`() {
        TacticTestData.insertForms(dsl)
        // The banner names the higher ID, so the rule is not "the lower ID".
        val forms = banner(period("2026-11-11T02:00:00Z", "2026-11-18T02:00:00Z"), "fes", "special", FORM_DEALER)
        val body = { id: Int ->
            """{"gemPulls": 100, "endStack": 0, "students": [{"studentId": $id}]}"""
        }
        save(forms, body(FORM_TANKER)).andExpect {
            status { isOk() }
            jsonPath("$.record.students[0].studentId") { value(FORM_DEALER) }
            jsonPath("$.record.students[0].kind") { value("pickup") }
            jsonPath("$.record.students[0].pityTag") { value("half") }
        }
        assertEquals(
            FORM_DEALER,
            dsl.fetchValue(RECRUITMENT_RECORD_STUDENTS.STUDENT_ID, RECRUITMENT_RECORD_STUDENTS.PICKUP.isTrue),
        )

        // A row an earlier version stored as the other 폼, no pickup.
        dsl
            .update(RECRUITMENT_RECORD_STUDENTS)
            .set(RECRUITMENT_RECORD_STUDENTS.STUDENT_ID, FORM_TANKER)
            .set(RECRUITMENT_RECORD_STUDENTS.PICKUP, false)
            .set(RECRUITMENT_RECORD_STUDENTS.PITY_TAG, null as String?)
            .execute()
        mockMvc.get("/api/v1/me/recruitment") { cookie(member) }.andExpect {
            status { isOk() }
            jsonPath("$.periods[0].records[0].students[0].studentId") { value(FORM_DEALER) }
            jsonPath("$.periods[0].records[0].students[0].kind") { value("pickup") }
            jsonPath("$.periods[0].records[0].students[0].pityTag") { value("half") }
            jsonPath("$.stats.fes.pickups") { value(1) }
            jsonPath("$.stats.halfSuccesses") { value(1) }
        }
        mockMvc.get("/api/v1/me/recruitment/records/$forms") { cookie(member) }.andExpect {
            jsonPath("$.record.students[0].studentId") { value(FORM_DEALER) }
            jsonPath("$.record.students[0].kind") { value("pickup") }
        }
    }

    /**
     * Started banners name both 폼: each banner's pickup still counts on it, whichever 폼 is kept, and
     * a record holding both 폼 has two entries of one student.
     */
    @Test
    fun `when banners name both 폼, each banner's own pickup still counts, and both 폼 in one record are one student`() {
        TacticTestData.insertForms(dsl)
        val dealer = banner(period("2026-11-11T02:00:00Z", "2026-11-18T02:00:00Z"), "fes", "special", FORM_DEALER)
        val tanker = banner(period("2026-11-04T02:00:00Z", "2026-11-11T02:00:00Z"), "pickup", "none", FORM_TANKER)
        val both = """{"studentId": $FORM_DEALER}, {"studentId": $FORM_TANKER}"""
        save(dealer, """{"gemPulls": 100, "endStack": 0, "students": [$both]}""").andExpect {
            status { isOk() }
            jsonPath("$.record.students.length()") { value(2) }
            jsonPath("$.record.students[0].kind") { value("pickup") }
            jsonPath("$.record.students[1].kind") { value("pickup") }
        }
        val kept =
            dsl.fetchValue(
                RECRUITMENT_RECORD_STUDENTS.STUDENT_ID,
                RECRUITMENT_RECORD_STUDENTS.POSITION.eq(0.toShort()),
            )!!
        mockMvc.get("/api/v1/me/recruitment/records/$dealer") { cookie(member) }.andExpect {
            jsonPath("$.banner.pickups[0].id") { value(FORM_DEALER) }
            jsonPath("$.record.students[0].studentId") { value(kept) }
            jsonPath("$.record.students[1].studentId") { value(kept) }
        }
        save(tanker, """{"gemPulls": 10, "students": [{"studentId": $FORM_DEALER}]}""").andExpect {
            status { isOk() }
            jsonPath("$.banner.pickups[0].id") { value(FORM_TANKER) }
            jsonPath("$.record.students[0].studentId") { value(kept) }
            jsonPath("$.record.students[0].kind") { value("pickup") }
        }
        mockMvc.get("/api/v1/me/recruitment") { cookie(member) }.andExpect {
            jsonPath("$.stats.fes.pickups") { value(2) }
            jsonPath("$.stats.general.pickups") { value(1) }
        }
    }

    /** A banner shows the 폼 it names, with that 폼's own name and picture, not the kept one. */
    @Test
    fun `banners naming both 폼 each show their own 폼's name and picture`() {
        TacticTestData.insertForms(dsl)
        for ((id, name) in listOf(FORM_TANKER to "폼학생(방패)", FORM_DEALER to "폼학생(총)")) {
            dsl
                .update(STUDENTS)
                .set(STUDENTS.NAME, name)
                .set(STUDENTS.COLLECTION_KEY, "students/collection/$id-0123456789ab.webp")
                .where(STUDENTS.ID.eq(id))
                .execute()
        }
        val dealer = banner(period("2026-11-11T02:00:00Z", "2026-11-18T02:00:00Z"), "fes", "special", FORM_DEALER)
        val tanker = banner(period("2026-11-04T02:00:00Z", "2026-11-11T02:00:00Z"), "pickup", "none", FORM_TANKER)
        val shown = listOf(Triple(dealer, FORM_DEALER, "폼학생(총)"), Triple(tanker, FORM_TANKER, "폼학생(방패)"))
        for ((bannerId, id, name) in shown) {
            mockMvc.get("/api/v1/me/recruitment/records/$bannerId") { cookie(member) }.andExpect {
                jsonPath("$.banner.pickups[0].id") { value(id) }
                jsonPath("$.banner.pickups[0].name") { value(name) }
                jsonPath("$.banner.pickups[0].collectionUrl") {
                    value("/images/students/collection/$id-0123456789ab.webp")
                }
            }
        }
        mockMvc
            .get("/api/v1/me/recruitment/banners") {
                cookie(member)
                param("q", "방패")
            }.andExpect {
                jsonPath("$.periods.length()") { value(1) }
                jsonPath("$.periods[0].banners[0].pickups[0].id") { value(FORM_TANKER) }
            }
    }

    @Test
    fun `a member sees only their own records`() {
        save(november, """{"gemPulls": 10, "endStack": 10}""")
        val other = memberSessionCookie(insertMember("other-subject"), Role.MEMBER)
        mockMvc.get("/api/v1/me/recruitment") { cookie(other) }.andExpect {
            jsonPath("$.periods.length()") { value(0) }
            jsonPath("$.stats.records") { value(0) }
        }
        mockMvc.get("/api/v1/me/recruitment/records/$november") { cookie(other) }.andExpect {
            jsonPath("$.record") { value(null) }
        }
    }

    @Test
    fun `the picker lists started banners by period, finds by student or event, and marks recorded ones`() {
        save(november, """{"gemPulls": 10, "endStack": 10}""")
        mockMvc.get("/api/v1/me/recruitment/banners") { cookie(member) }.andExpect {
            status { isOk() }
            jsonPath("$.periods.length()") { value(2) }
            jsonPath("$.periods[0].banners.length()") { value(2) }
            jsonPath("$.periods[1].banners[0].id") { value(november) }
            jsonPath("$.periods[1].banners[0].recorded") { value(true) }
            jsonPath("$.periods[0].banners[0].recorded") { value(false) }
            jsonPath("$.hasMore") { value(false) }
        }
        mockMvc
            .get("/api/v1/me/recruitment/banners") {
                cookie(member)
                param("q", "시험 이벤트")
            }.andExpect {
                jsonPath("$.periods.length()") { value(1) }
                jsonPath("$.periods[0].banners[0].id") { value(december) }
            }
        mockMvc
            .get("/api/v1/me/recruitment/banners") {
                cookie(member)
                param("q", "학생$SPECIAL_20001")
                param("type", "fes")
            }.andExpect {
                jsonPath("$.periods[0].banners.length()") { value(1) }
                jsonPath("$.periods[0].banners[0].id") { value(decemberFes) }
            }
        mockMvc.get("/api/v1/me/recruitment/banners?type=gacha") { cookie(member) }.andExpect {
            problem(400, "invalidFilter")
        }
    }

    private fun record(bannerId: Long) = mockMvc.get("/api/v1/me/recruitment/records/$bannerId") { cookie(member) }

    @Test
    fun `a banner shows its notice's pickup picture until the row or the prefix is taken down`() {
        val pickup =
            banner(
                period("2026-10-01T02:00:00Z", "2026-10-15T02:00:00Z"),
                "pickup",
                "regular",
                STRIKER_9001,
                source = "https://forum.example.com/board_view?board=1&thread=1000001",
            )
        // Another notice's picture of the same student, and this notice's of another student: not this banner's.
        for (code in listOf("1000001-$STRIKER_9001", "1000002-$STRIKER_9001", "1000001-$STRIKER_10001")) {
            dsl.execute(
                "insert into detail_pictures (kind, code, storage_key, source_url, copied_from, created_at, " +
                    "updated_at) values ('pickup', '$code', 'recruitment/pickup/$code-0123456789ab.png', 'upload', " +
                    "'upload', now(), now())",
            )
        }
        val url = "/images/recruitment/pickup/1000001-$STRIKER_9001-0123456789ab.png"
        record(pickup).andExpect { jsonPath("$.banner.pickupPictureUrl") { value(url) } }
        mockMvc.get("/api/v1/me/recruitment/banners") { cookie(member) }.andExpect {
            jsonPath("$.periods[2].banners[0].pickupPictureUrl") { value(url) }
        }
        // A source address with no thread number has no picture.
        record(november).andExpect { jsonPath("$.banner.pickupPictureUrl") { value(null) } }

        dsl.execute(
            "insert into operation_flags (flag, scope, note, set_at) " +
                "values ('assets_taken_down', 'recruitment/pickup/', 'test', now())",
        )
        record(pickup).andExpect { jsonPath("$.banner.pickupPictureUrl") { value(null) } }
        dsl.execute("truncate operation_flags")
        dsl.execute("update detail_pictures set taken_down = true where code = '1000001-$STRIKER_9001'")
        record(pickup).andExpect { jsonPath("$.banner.pickupPictureUrl") { value(null) } }
    }

    @Test
    fun `sending back the computed tag keeps the record auto`() {
        // c = 100: the rule's tag is half. The form sends it back unchanged.
        save(
            november,
            """{"gemPulls": 100, "endStack": 0,
               "students": [{"studentId": $STRIKER_9001, "pityTag": "half"}]}""",
        ).andExpect {
            status { isOk() }
            jsonPath("$.record.pityMode") { value("auto") }
            jsonPath("$.record.manualReason") { value(null) }
            jsonPath("$.record.students[0].tagSource") { value("auto") }
        }
        assertEquals(null, dsl.fetchValue(RECRUITMENT_RECORDS.MANUAL_HALF_FAILURES))
    }

    @Test
    fun `a manual record with named students counts its 반천장 실패 from its own tags`() {
        // c = 200 from 0: the rule says 천장 with one failure. The member says 반천장: no failure.
        save(
            november,
            """{"gemPulls": 250, "endStack": 50,
               "students": [{"studentId": $STRIKER_9001, "pityTag": "half"}]}""",
        ).andExpect {
            jsonPath("$.record.manualReason") { value("ownChoice") }
            jsonPath("$.record.halfFailures") { value(0) }
            jsonPath("$.record.derivedHalfFailures") { value(1) }
        }
        // c = 50: the rule says 그냥 나옴. The member says 천장: one failure, and none other ★3 to fail it.
        save(
            november,
            """{"gemPulls": 50, "endStack": 0,
               "students": [{"studentId": $STRIKER_9001, "pityTag": "ceiling"}]}""",
        ).andExpect {
            jsonPath("$.record.halfFailures") { value(1) }
            jsonPath("$.record.derivedHalfFailures") { value(0) }
            jsonPath("$.record.warnings[0].code") { value("halfFailureWithoutOther") }
            jsonPath("$.record.warnings[0].value") { value(1) }
        }
        // With the students unnamed the count is still typed.
        save(november, """{"gemPulls": 10, "studentsUnnamed": true, "star3Count": 1, "manualHalfFailures": 1}""")
            .andExpect {
                status { isOk() }
                jsonPath("$.record.halfFailures") { value(1) }
            }
    }

    // The "saved" vectors, which the form's own test (web recruitmentLive.test.ts) checks too: the tags
    // the form sends for a manual record with named students give the count its line shows (94.3).
    @Test
    fun `a manual record with named students counts what the form counts, from the tags it sends`() {
        setting(false).andExpect { status { isOk() } }
        val text =
            checkNotNull(javaClass.getResource("/recruitment/pity-vectors.json")) {
                "The test vectors are missing."
            }.readText()
        val cases =
            JsonMapper
                .builder()
                .build()
                .readTree(text)["saved"]
                .values()
        for (case in cases) {
            val students =
                case["sent"].values().joinToString(",") { tag ->
                    val sent = if (tag.isNull) "null" else "\"${tag.stringValue()}\""
                    """{"studentId": $STRIKER_9001, "pityTag": $sent}"""
                }
            val body =
                """{"gemPulls": ${case["n"].intValue()}, "startStack": ${case["s"].intValue()},
                   "endStack": ${case["e"].intValue()}, "students": [$students]}"""
            save(november, body).andExpect {
                status { isOk() }
                jsonPath("$.record.manualReason") { value("settingOff") }
                jsonPath("$.record.halfFailures") { value(case["expect"].intValue()) }
            }
        }
    }

    // A pin, then the first copy out and a copy in: the form shows the first copy's 반천장 and the rule's
    // 그냥 나옴 on the new one, and sends both. The saved count is the count of those tags, as the form's
    // line, not of the pin's frozen tags by place (review r2 n1).
    @Test
    fun `a pinned record re-saved with the tags the form shows counts those tags`() {
        fun body(
            first: String,
            second: String,
        ) = """{"gemPulls": 40, "startStack": 10, "endStack": 0, "ownChoice": true,
               "students": [{"studentId": $STRIKER_9001, "pityTag": "$first"},
                            {"studentId": $STRIKER_9001, "pityTag": "$second"}]}"""
        save(november, body("ceiling", "half")).andExpect {
            status { isOk() }
            jsonPath("$.record.manualReason") { value("ownChoice") }
            jsonPath("$.record.halfFailures") {
                value(RecruitmentPity.countedHalfFailures(10, 40, 0, listOf(PityTag.CEILING, PityTag.HALF)))
            }
        }
        save(november, body("half", "natural")).andExpect {
            status { isOk() }
            jsonPath("$.record.students[0].pityTag") { value("half") }
            jsonPath("$.record.students[1].pityTag") { value("natural") }
            jsonPath("$.record.halfFailures") {
                value(RecruitmentPity.countedHalfFailures(10, 40, 0, listOf(PityTag.HALF, PityTag.NATURAL)))
            }
        }
    }

    @Test
    fun `a record holds at most 100 students, a memo no NUL, and a far page is empty`() {
        val many = (1..101).joinToString(",") { """{"studentId": $STRIKER_9001}""" }
        save(november, """{"gemPulls": 9999, "students": [$many]}""").andExpect {
            problem(400, "invalidStudents")
        }
        save(november, """{"gemPulls": 1, "memo": "a\u0000b"}""").andExpect { problem(400, "invalidMemo") }
        assertEquals(0, dsl.fetchCount(RECRUITMENT_RECORDS))
        mockMvc
            .get("/api/v1/me/recruitment/banners") {
                cookie(member)
                param("page", Int.MAX_VALUE.toString())
            }.andExpect {
                status { isOk() }
                jsonPath("$.periods.length()") { value(0) }
            }
    }

    @Test
    fun `a replace keeps the creation time, and a suspended member still writes their own record and setting`() {
        save(november, """{"gemPulls": 10, "endStack": 10}""")
        val created = dsl.fetchValue(RECRUITMENT_RECORDS.CREATED_AT)
        dsl
            .update(USERS)
            .set(USERS.WRITE_SUSPENDED_AT, OffsetDateTime.now())
            .where(USERS.ID.eq(memberId))
            .execute()
        save(november, """{"gemPulls": 20, "endStack": 20}""").andExpect { status { isOk() } }
        assertEquals(created, dsl.fetchValue(RECRUITMENT_RECORDS.CREATED_AT))
        record(november).andExpect { jsonPath("$.record.gemPulls") { value(20) } }
        setting(false).andExpect { status { isOk() } }
        assertEquals(false, dsl.fetchValue(USERS.RECRUITMENT_PITY_AUTO, USERS.ID.eq(memberId)))
    }

    private fun setting(auto: Boolean) =
        mockMvc.put("/api/v1/me/recruitment/settings") {
            cookie(member)
            with(mockMvc.withCsrf())
            contentType = MediaType.APPLICATION_JSON
            content = """{"pityAuto": $auto}"""
        }

    @Test
    fun `직접 고르기 keeps the record manual with the rule's values until the setting is turned back on`() {
        val pinned = """{"gemPulls": 100, "endStack": 0, "students": [{"studentId": $STRIKER_9001}]"""
        save(november, "$pinned, \"ownChoice\": true}").andExpect {
            jsonPath("$.record.ownChoice") { value(true) }
            jsonPath("$.record.manualReason") { value("ownChoice") }
            jsonPath("$.record.students[0].pityTag") { value("half") }
        }
        // A save of another record recalculates this one; a re-save without the flag keeps it.
        save(december, """{"gemPulls": 10, "endStack": 10}""")
        save(november, "$pinned}")
        record(november).andExpect { jsonPath("$.record.manualReason") { value("ownChoice") } }
        // Turning the setting on again (only a change from off) clears it.
        setting(true)
        record(november).andExpect { jsonPath("$.record.ownChoice") { value(true) } }
        setting(false)
        setting(true)
        record(november).andExpect {
            jsonPath("$.record.ownChoice") { value(false) }
            jsonPath("$.record.pityMode") { value("auto") }
        }
        assertEquals("auto", dsl.fetchValue(RECRUITMENT_RECORDS.PITY_MODE, RECRUITMENT_RECORDS.BANNER_ID.eq(november)))
    }

    @Test
    fun `a 직접 고르기 pin keeps its tags when an earlier record changes, until the setting is turned back on`() {
        val october = banner(period("2026-11-11T02:00:00Z", "2026-11-18T02:00:00Z"), "pickup", "regular", STRIKER_10001)
        save(october, """{"gemPulls": 10, "endStack": 0}""")
        // c = 100 from the prefill 0: the rule says half, and the member pins it.
        save(
            november,
            """{"gemPulls": 100, "endStack": 0, "ownChoice": true,
               "students": [{"studentId": $STRIKER_9001, "pityTag": "half"}]}""",
        ).andExpect { jsonPath("$.record.students[0].pityTag") { value("half") } }
        // The earlier record now ends at 30, so the rule would say natural (c = 130).
        save(october, """{"gemPulls": 10, "endStack": 30}""")
        record(november).andExpect {
            jsonPath("$.record.startStack") { value(30) }
            jsonPath("$.record.students[0].pityTag") { value("half") }
            jsonPath("$.record.students[0].tagSource") { value("auto") }
            // Counted from the pinned 반천장 (design standard 94.3).
            jsonPath("$.record.halfFailures") { value(0) }
        }
        setting(false)
        setting(true)
        // The tag the member left is recomputed, and the record is the rule's again.
        record(november).andExpect {
            jsonPath("$.record.ownChoice") { value(false) }
            jsonPath("$.record.students[0].pityTag") { value("natural") }
            jsonPath("$.record.halfFailures") { value(1) }
            jsonPath("$.record.derivedHalfFailures") { value(1) }
            jsonPath("$.record.manualReason") { value(null) }
        }
    }

    @Test
    fun `re-saving a pinned record keeps its snapshot unless its own rule inputs change`() {
        val october = banner(period("2026-11-11T02:00:00Z", "2026-11-18T02:00:00Z"), "pickup", "regular", STRIKER_10001)
        save(october, """{"gemPulls": 10, "endStack": 0}""")
        val pinned = """"gemPulls": 100, "endStack": 0, "ownChoice": true"""
        // c = 100 from the prefill 0: the rule says half, and the member pins it.
        save(november, """{$pinned, "students": [{"studentId": $STRIKER_9001, "pityTag": "half"}]}""")
        // The earlier record now ends at 30: the rule would say natural, the pin keeps half.
        save(october, """{"gemPulls": 10, "endStack": 30}""")
        // Only the memo changes, the form echoing the pinned tag, then sending none: neither moves it.
        for (tag in listOf(""", "pityTag": "half"""", "")) {
            save(november, """{$pinned, "memo": "메모", "students": [{"studentId": $STRIKER_9001$tag}]}""")
            record(november).andExpect {
                jsonPath("$.record.students[0].pityTag") { value("half") }
                jsonPath("$.record.students[0].tagSource") { value("auto") }
            }
        }
        // The member never changed the tag, so turning the setting back on recomputes it.
        setting(false)
        setting(true)
        record(november).andExpect {
            jsonPath("$.record.pityMode") { value("auto") }
            jsonPath("$.record.students[0].pityTag") { value("natural") }
        }
        // Pinned again (c = 130: natural), then its own pulls change: the snapshot is retaken (c = 100: half).
        save(november, """{$pinned, "students": [{"studentId": $STRIKER_9001}]}""")
            .andExpect { jsonPath("$.record.students[0].pityTag") { value("natural") } }
        save(
            november,
            """{"gemPulls": 70, "endStack": 0, "ownChoice": true,
               "students": [{"studentId": $STRIKER_9001}]}""",
        ).andExpect {
            jsonPath("$.record.students[0].pityTag") { value("half") }
            jsonPath("$.record.students[0].tagSource") { value("auto") }
        }
    }

    @Test
    fun `a pinned tag the member changed stays theirs on a re-save, even when the rule now agrees`() {
        val october = banner(period("2026-11-11T02:00:00Z", "2026-11-18T02:00:00Z"), "pickup", "regular", STRIKER_10001)
        save(october, """{"gemPulls": 10, "endStack": 0}""")
        // c = 100: the rule says half; the member pins ceiling of their own.
        val pinned =
            """{"gemPulls": 100, "endStack": 0, "ownChoice": true, "memo": "메모",
               "students": [{"studentId": $STRIKER_9001, "pityTag": "ceiling"}]}"""
        save(november, pinned)
        // The earlier record now ends at 100, so the rule says ceiling too (c = 200).
        save(october, """{"gemPulls": 10, "endStack": 100}""")
        // A re-save echoing the member's tag keeps it the member's.
        save(november, pinned).andExpect {
            jsonPath("$.record.students[0].pityTag") { value("ceiling") }
            jsonPath("$.record.students[0].tagSource") { value("manual") }
        }
    }

    @Test
    fun `an own tag the rule comes to agree with stays the member's on a re-save`() {
        val october = banner(period("2026-11-11T02:00:00Z", "2026-11-18T02:00:00Z"), "pickup", "regular", STRIKER_10001)
        save(october, """{"gemPulls": 10, "endStack": 0}""")
        // c = 100: the rule says half; the member sets ceiling (no pin).
        val own =
            """{"gemPulls": 100, "endStack": 0, "memo": "메모",
               "students": [{"studentId": $STRIKER_9001, "pityTag": "ceiling"}]}"""
        save(november, own)
        // The earlier record now ends at 100, so the rule says ceiling too (c = 200).
        save(october, """{"gemPulls": 10, "endStack": 100}""")
        save(november, own).andExpect { jsonPath("$.record.students[0].tagSource") { value("manual") } }
        // The rule moves back: the member's ceiling stays.
        save(october, """{"gemPulls": 10, "endStack": 0}""")
        record(november).andExpect {
            jsonPath("$.record.students[0].pityTag") { value("ceiling") }
            jsonPath("$.record.students[0].tagSource") { value("manual") }
        }
    }

    private fun setting(body: String) =
        mockMvc.put("/api/v1/me/recruitment/settings") {
            cookie(member)
            with(mockMvc.withCsrf())
            contentType = MediaType.APPLICATION_JSON
            content = body
        }

    private fun ownedIds(): List<Int> =
        dsl
            .select(MEMBER_STUDENTS.STUDENT_ID)
            .from(MEMBER_STUDENTS)
            .where(MEMBER_STUDENTS.USER_ID.eq(memberId))
            .orderBy(MEMBER_STUDENTS.STUDENT_ID)
            .fetch { it.value1()!! }

    /** Old-rule plan 6.1: the ★3 count is the students named, typed only with 학생은 적지 않기. */
    @Test
    fun `the ★3 count is the copies named, and typed only with the students unnamed`() {
        save(
            november,
            """{"gemPulls": 10, "endStack": 8, "students": [{"studentId": $STRIKER_9001}, {"studentId": $STRIKER_9001}]}""",
        ).andExpect {
            status { isOk() }
            jsonPath("$.record.star3Count") { value(2) }
        }
        // A count sent beside the students is a stale client: refused, nothing saved.
        save(november, """{"gemPulls": 10, "star3Count": 1, "students": [{"studentId": $STRIKER_9001}]}""")
            .andExpect { problem(400, "invalidStar3Count") }
        // Unnamed: the count is required, at most the pulls, and no student is kept.
        save(november, """{"gemPulls": 10, "studentsUnnamed": true}""").andExpect { problem(400, "invalidStar3Count") }
        save(november, """{"gemPulls": 10, "studentsUnnamed": true, "star3Count": 11}""")
            .andExpect { problem(400, "invalidStar3Count") }
        save(
            november,
            """{"gemPulls": 10, "studentsUnnamed": true, "star3Count": 3, "students": [{"studentId": $STRIKER_9001}]}""",
        ).andExpect {
            status { isOk() }
            jsonPath("$.record.star3Count") { value(3) }
            jsonPath("$.record.studentsUnnamed") { value(true) }
            jsonPath("$.record.students.length()") { value(0) }
            jsonPath("$.newStudents.offered.length()") { value(0) }
        }
    }

    /** Old-rule plan 7.3: the member sets or clears New; one per student per record. */
    @Test
    fun `New is the member's mark when sent, once per student, and an owned student keeps it`() {
        own(STRIKER_9001)
        save(
            december,
            """{"gemPulls": 100, "endStack": 0, "students": [{"studentId": $STRIKER_9001, "isNew": true},
               {"studentId": $STRIKER_10001, "isNew": false}, {"studentId": $STRIKER_9001}]}""",
        ).andExpect { status { isOk() } }
        assertEquals(listOf(true, false, false), newFlags(december))
        // Left out on a re-save: kept as stored.
        save(
            december,
            """{"gemPulls": 100, "endStack": 0, "students": [{"studentId": $STRIKER_9001},
               {"studentId": $STRIKER_10001}, {"studentId": $STRIKER_9001}]}""",
        ).andExpect { status { isOk() } }
        assertEquals(listOf(true, false, false), newFlags(december))
        // Down to one copy keeps it; the last copy gone and back takes the automatic rule again.
        save(december, """{"gemPulls": 100, "endStack": 0, "students": [{"studentId": $STRIKER_9001}]}""")
        assertEquals(listOf(true), newFlags(december))
        save(december, """{"gemPulls": 100, "endStack": 0}""")
        save(december, """{"gemPulls": 100, "endStack": 0, "students": [{"studentId": $STRIKER_9001}]}""")
        assertEquals(listOf(false), newFlags(december))
    }

    /** Old-rule plan 7.3: a save offers its New students not in 내 학생, once per record. */
    @Test
    fun `a save offers the New students not owned once, and a declined one is not offered on edit`() {
        own(STRIKER_10001)
        mockMvc.get("/api/v1/me/recruitment") { cookie(member) }.andExpect {
            jsonPath("$.addNewStudents") { value("ask") }
        }
        val body =
            """{"gemPulls": 100, "endStack": 0, "students": [{"studentId": $STRIKER_9001},
               {"studentId": $STRIKER_10001, "isNew": true}, {"studentId": $SPECIAL_20001, "isNew": false}]}"""
        save(december, body).andExpect {
            status { isOk() }
            jsonPath("$.newStudents.offered.length()") { value(1) }
            jsonPath("$.newStudents.offered[0]") { value(STRIKER_9001) }
            jsonPath("$.newStudents.added.length()") { value(0) }
        }
        assertEquals(listOf(STRIKER_10001), ownedIds())
        // Skipped (nothing added): the next save asks nothing.
        save(december, body).andExpect { jsonPath("$.newStudents.offered.length()") { value(0) } }
        mockMvc.get("/api/v1/me/recruitment/records/$december") { cookie(member) }.andExpect {
            jsonPath("$.newStudents") { value(null) }
        }
        // A student newly set New is offered on that edit.
        save(
            december,
            """{"gemPulls": 100, "endStack": 0, "students": [{"studentId": $STRIKER_9001},
               {"studentId": $STRIKER_10001}, {"studentId": $SPECIAL_20001, "isNew": true}]}""",
        ).andExpect {
            jsonPath("$.newStudents.offered.length()") { value(1) }
            jsonPath("$.newStudents.offered[0]") { value(SPECIAL_20001) }
        }
    }

    /** Old-rule plan 7.3: 바로 추가 adds at the save, ★3 on the banner's Korean start; ask comes back. */
    @Test
    fun `with auto a save adds the New students, the setting returns to ask, and a deleted record keeps them`() {
        setting("""{"addNewStudents": "auto"}""").andExpect {
            status { isOk() }
            jsonPath("$.addNewStudents") { value("auto") }
            jsonPath("$.pityAuto") { value(true) }
        }
        save(november, """{"gemPulls": 100, "endStack": 0, "students": [{"studentId": $STRIKER_9001}]}""")
            .andExpect {
                status { isOk() }
                jsonPath("$.newStudents.offered.length()") { value(1) }
                jsonPath("$.newStudents.offered[0]") { value(STRIKER_9001) }
                jsonPath("$.newStudents.added[0].studentId") { value(STRIKER_9001) }
                jsonPath("$.newStudents.added[0].spec.star") { value(3) }
                jsonPath("$.newStudents.added[0].recruitedOn") { value("2026-11-18") }
            }
        assertEquals(listOf(STRIKER_9001), ownedIds())
        setting("""{"addNewStudents": "ask"}""").andExpect { jsonPath("$.addNewStudents") { value("ask") } }
        mockMvc.get("/api/v1/me/recruitment") { cookie(member) }.andExpect {
            jsonPath("$.addNewStudents") { value("ask") }
            jsonPath("$.pityAuto") { value(true) }
        }
        mockMvc
            .delete("/api/v1/me/recruitment/records/$november") {
                cookie(member)
                with(mockMvc.withCsrf())
            }.andExpect { status { isNoContent() } }
        assertEquals(listOf(STRIKER_9001), ownedIds())
    }
}
