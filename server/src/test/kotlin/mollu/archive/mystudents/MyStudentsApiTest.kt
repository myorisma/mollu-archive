package mollu.archive.mystudents

import jakarta.servlet.http.Cookie
import mollu.archive.account.Role
import mollu.archive.jooq.tables.references.MEMBER_STUDENTS
import mollu.archive.jooq.tables.references.STUDENTS
import mollu.archive.jooq.tables.references.USERS
import mollu.archive.security.SecurityProblems
import mollu.archive.security.problem
import mollu.archive.security.withCsrf
import mollu.archive.tactic.TacticDbTest
import mollu.archive.tactic.TacticTestData.SPECIAL_20001
import mollu.archive.tactic.TacticTestData.STRIKER_10001
import mollu.archive.tactic.TacticTestData.STRIKER_9001
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.springframework.http.MediaType
import org.springframework.test.web.servlet.delete
import org.springframework.test.web.servlet.get
import org.springframework.test.web.servlet.post
import org.springframework.test.web.servlet.put
import java.time.Duration
import java.time.Instant
import java.time.ZoneOffset
import kotlin.test.assertEquals

/**
 * `/me/students` against the test database (my students plan 2, 4; spec 8): members only, own rows
 * only, the upsert with its three `recruitedOn` cases, the tactic spec checks, the add that leaves
 * owned students alone, and the removal.
 */
class MyStudentsApiTest : TacticDbTest() {
    private lateinit var member: Cookie
    private var memberId = 0L

    @BeforeEach
    fun signIn() {
        memberId = insertMember("my-students-subject")
        member = memberSessionCookie(memberId, Role.MEMBER)
    }

    private fun put(
        body: String,
        session: Cookie = member,
    ) = mockMvc.put("/api/v1/me/students") {
        cookie(session)
        with(mockMvc.withCsrf())
        contentType = MediaType.APPLICATION_JSON
        content = body
    }

    private fun add(
        body: String,
        session: Cookie = member,
    ) = mockMvc.post("/api/v1/me/students/add") {
        cookie(session)
        with(mockMvc.withCsrf())
        contentType = MediaType.APPLICATION_JSON
        content = body
    }

    private fun remove(
        studentId: Int,
        session: Cookie = member,
    ) = mockMvc.delete("/api/v1/me/students/$studentId") {
        cookie(session)
        with(mockMvc.withCsrf())
    }

    private fun recruitedOn(
        studentId: Int,
        owner: Long = memberId,
    ) = dsl.fetchValue(
        MEMBER_STUDENTS.RECRUITED_ON,
        MEMBER_STUDENTS.USER_ID.eq(owner).and(MEMBER_STUDENTS.STUDENT_ID.eq(studentId)),
    )

    @Test
    fun `a visitor gets 401 from every path`() {
        mockMvc.get("/api/v1/me/students").andExpect { problem(401, SecurityProblems.UNAUTHENTICATED) }
        mockMvc
            .put("/api/v1/me/students") {
                with(mockMvc.withCsrf())
                contentType = MediaType.APPLICATION_JSON
                content = """{"students": []}"""
            }.andExpect { problem(401, SecurityProblems.UNAUTHENTICATED) }
        mockMvc
            .delete("/api/v1/me/students/$STRIKER_9001") { with(mockMvc.withCsrf()) }
            .andExpect { problem(401, SecurityProblems.UNAUTHENTICATED) }
    }

    @Test
    fun `the upsert stores every value, lists in student order, and leaves unlisted students`() {
        put(
            """{"students": [
                 {"studentId": $STRIKER_10001, "spec": {"level": 90, "star": 5, "weaponStar": 3, "weaponLevel": 50,
                   "skills": {"ex": 5, "basic": 10, "enhanced": 10, "sub": 10}, "equipmentTiers": [10, 10, 9],
                   "uniqueItemTier": 2, "bondRank": 50, "potential": {"maxHp": 25, "attack": 10, "healing": 0}},
                   "recruitedOn": "2025-03-04"},
                 {"studentId": $STRIKER_9001, "spec": {}}
               ]}""",
        ).andExpect {
            status { isOk() }
            jsonPath("$.students.length()") { value(2) }
            jsonPath("$.students[0].studentId") { value(STRIKER_9001) }
            jsonPath("$.students[0].recruitedOn") { value(null) }
            jsonPath("$.students[1].studentId") { value(STRIKER_10001) }
            jsonPath("$.students[1].recruitedOn") { value("2025-03-04") }
            jsonPath("$.students[1].spec.level") { value(90) }
            jsonPath("$.students[1].spec.skills.sub") { value(10) }
            jsonPath("$.students[1].spec.equipmentTiers[2]") { value(9) }
            jsonPath("$.students[1].spec.potential.healing") { value(0) }
            jsonPath("$.students[1].spec.uniqueItemTier") { value(2) }
        }
        // A second upsert names one student: the other stays as it was.
        put("""{"students": [{"studentId": $STRIKER_9001, "spec": {"level": 1}}]}""").andExpect { status { isOk() } }
        mockMvc.get("/api/v1/me/students") { cookie(member) }.andExpect {
            status { isOk() }
            jsonPath("$.students[0].spec.level") { value(1) }
            jsonPath("$.students[1].spec.bondRank") { value(50) }
            jsonPath("$.students[1].recruitedOn") { value("2025-03-04") }
        }
    }

    @Test
    fun `recruitedOn left out keeps the date, null clears it, and the spec is replaced whole`() {
        put(
            """{"students": [{"studentId": $STRIKER_9001, "spec": {"level": 30, "bondRank": 5},
                "recruitedOn": "2024-01-02"}]}""",
        ).andExpect { status { isOk() } }
        put("""{"students": [{"studentId": $STRIKER_9001, "spec": {"level": 40}}]}""").andExpect {
            status { isOk() }
            jsonPath("$.students[0].recruitedOn") { value("2024-01-02") }
            jsonPath("$.students[0].spec.level") { value(40) }
            jsonPath("$.students[0].spec.bondRank") { doesNotExist() }
        }
        put("""{"students": [{"studentId": $STRIKER_9001, "spec": {"level": 40}, "recruitedOn": null}]}""")
            .andExpect { status { isOk() } }
        assertEquals(null, recruitedOn(STRIKER_9001))
    }

    @Test
    fun `a value outside the tactic ranges is 400 invalidStudentSpec with its field, and nothing is saved`() {
        put(
            """{"students": [{"studentId": $STRIKER_9001, "spec": {}},
                {"studentId": $STRIKER_10001, "spec": {"skills": {"ex": 6}}}]}""",
        ).andExpect {
            problem(400, "invalidStudentSpec")
            jsonPath("$.field") { value("/students/1/spec/skills/ex") }
            jsonPath("$.reason") { value("numberOutOfRange") }
        }
        put("""{"students": [{"studentId": $STRIKER_9001, "spec": {"equipmentTiers": [1, 1, 1, 1]}}]}""").andExpect {
            problem(400, "invalidStudentSpec")
            jsonPath("$.field") { value("/students/0/spec/equipmentTiers") }
        }
        // An empty slot would shift the tiers after it, as they are stored by slot: the body is not read.
        put("""{"students": [{"studentId": $STRIKER_9001, "spec": {"equipmentTiers": [null, 7, 7]}}]}""")
            .andExpect { status { isBadRequest() } }
        mockMvc.get("/api/v1/me/students") { cookie(member) }.andExpect { jsonPath("$.students.length()") { value(0) } }
        // 애용품 only for a student who has one (spec 6.5).
        put("""{"students": [{"studentId": $STRIKER_9001, "spec": {"uniqueItemTier": 1}}]}""").andExpect {
            problem(400, "invalidStudentSpec")
            jsonPath("$.field") { value("/students/0/spec/uniqueItemTier") }
            jsonPath("$.reason") { value("noUniqueItem") }
        }
        assertEquals(0, dsl.fetchCount(MEMBER_STUDENTS))
    }

    @Test
    fun `an unknown student is 400 studentNotFound and a student named twice 400 invalidStudents`() {
        put("""{"students": [{"studentId": 1, "spec": {}}]}""").andExpect {
            problem(400, "studentNotFound")
            jsonPath("$.field") { value("/students/0/studentId") }
        }
        put("""{"students": [{"studentId": $STRIKER_9001, "spec": {}}, {"studentId": $STRIKER_9001, "spec": {}}]}""")
            .andExpect { problem(400, "invalidStudents") }
        add("""{"studentIds": [$STRIKER_9001, 1]}""").andExpect {
            problem(400, "studentNotFound")
            jsonPath("$.field") { value("/studentIds/1") }
        }
        assertEquals(0, dsl.fetchCount(MEMBER_STUDENTS))
    }

    @Test
    fun `a null student or a null ID is 400 invalidStudents without parser text, and nothing is saved`() {
        val valid = """{"studentId": $STRIKER_9001, "spec": {}}"""
        listOf(
            put("""{"students": [$valid, null]}"""),
            put("""{"students": [$valid, {"studentId": null, "spec": {}}]}"""),
            add("""{"studentIds": [$STRIKER_9001, null]}"""),
            add("""{"studentIds": null}"""),
        ).forEach {
            it.andExpect {
                problem(400, "invalidStudents")
                jsonPath("$.detail") { value(MyStudentsError.INVALID_STUDENTS.detail) }
            }
        }
        assertEquals(0, dsl.fetchCount(MEMBER_STUDENTS))
    }

    @Test
    fun `add puts in missing students at the star given or their initial grade, today in KST, and leaves owned ones`() {
        // 15:30 UTC is 00:30 KST the next day.
        clock.freeze()
        clock.offset = Duration.between(clock.now(), Instant.parse("2026-12-19T15:30:00Z"))
        dsl
            .update(STUDENTS)
            .set(STUDENTS.STAR_GRADE, 2.toShort())
            .where(STUDENTS.ID.eq(SPECIAL_20001))
            .execute()
        put("""{"students": [{"studentId": $STRIKER_9001, "spec": {"star": 5}, "recruitedOn": "2024-05-06"}]}""")
            .andExpect { status { isOk() } }

        add("""{"studentIds": [$STRIKER_9001, $SPECIAL_20001]}""").andExpect {
            status { isOk() }
            jsonPath("$.students[0].spec.star") { value(5) }
            jsonPath("$.students[0].recruitedOn") { value("2024-05-06") }
            jsonPath("$.students[1].studentId") { value(SPECIAL_20001) }
            jsonPath("$.students[1].spec.star") { value(2) }
            jsonPath("$.students[1].recruitedOn") { value("2026-12-20") }
        }
        // The NEW add (plan 6): ★3 and the date the screen works out.
        add("""{"studentIds": [$STRIKER_10001], "star": 3, "recruitedOn": "2025-01-02"}""").andExpect {
            status { isOk() }
            jsonPath("$.students[1].studentId") { value(STRIKER_10001) }
            jsonPath("$.students[1].spec.star") { value(3) }
            jsonPath("$.students[1].recruitedOn") { value("2025-01-02") }
        }
        add("""{"studentIds": [$STRIKER_9001], "star": 9}""").andExpect {
            problem(400, "invalidStudentSpec")
            jsonPath("$.field") { value("/star") }
        }
    }

    @Test
    fun `delete removes one own student, and 404 when not owned`() {
        val other = insertMember("other-subject")
        put("""{"students": [{"studentId": $STRIKER_9001, "spec": {}}]}""").andExpect { status { isOk() } }
        put(
            """{"students": [{"studentId": $STRIKER_9001, "spec": {}}]}""",
            memberSessionCookie(other, Role.MEMBER),
        ).andExpect { status { isOk() } }

        remove(STRIKER_9001).andExpect { status { isNoContent() } }
        remove(STRIKER_9001).andExpect { problem(404, "myStudentNotFound") }
        assertEquals(0, dsl.fetchCount(MEMBER_STUDENTS, MEMBER_STUDENTS.USER_ID.eq(memberId)))
        // The other member's row stays, and the list is one's own.
        mockMvc.get("/api/v1/me/students") { cookie(member) }.andExpect { jsonPath("$.students.length()") { value(0) } }
        assertEquals(1, dsl.fetchCount(MEMBER_STUDENTS, MEMBER_STUDENTS.USER_ID.eq(other)))
    }

    private fun removeMany(
        body: String,
        session: Cookie = member,
    ) = mockMvc.post("/api/v1/me/students/remove") {
        cookie(session)
        with(mockMvc.withCsrf())
        contentType = MediaType.APPLICATION_JSON
        content = body
    }

    @Test
    fun `remove takes many own students out, skips a known one not owned, and answers the list`() {
        val other = insertMember("other-subject")
        put(
            """{"students": [{"studentId": $STRIKER_9001, "spec": {"level": 9}},
                {"studentId": $STRIKER_10001, "spec": {}}, {"studentId": $SPECIAL_20001, "spec": {}}]}""",
        ).andExpect { status { isOk() } }
        put(
            """{"students": [{"studentId": $STRIKER_9001, "spec": {}}]}""",
            memberSessionCookie(other, Role.MEMBER),
        ).andExpect { status { isOk() } }

        removeMany("""{"studentIds": [$STRIKER_9001, $SPECIAL_20001]}""").andExpect {
            status { isOk() }
            jsonPath("$.students.length()") { value(1) }
            jsonPath("$.students[0].studentId") { value(STRIKER_10001) }
        }
        // Again: the two are known but no longer owned, so they are skipped.
        removeMany("""{"studentIds": [$STRIKER_9001, $SPECIAL_20001]}""").andExpect {
            status { isOk() }
            jsonPath("$.students.length()") { value(1) }
        }
        assertEquals(1, dsl.fetchCount(MEMBER_STUDENTS, MEMBER_STUDENTS.USER_ID.eq(other)))
    }

    @Test
    fun `remove refuses an unknown student, a student twice and a null, and removes nothing`() {
        put("""{"students": [{"studentId": $STRIKER_9001, "spec": {}}]}""").andExpect { status { isOk() } }
        removeMany("""{"studentIds": [$STRIKER_9001, 1]}""").andExpect {
            problem(400, "studentNotFound")
            jsonPath("$.field") { value("/studentIds/1") }
        }
        removeMany("""{"studentIds": [$STRIKER_9001, $STRIKER_9001]}""").andExpect { problem(400, "invalidStudents") }
        removeMany("""{"studentIds": [$STRIKER_9001, null]}""").andExpect { problem(400, "invalidStudents") }
        removeMany("""{"studentIds": [${(1..501).joinToString()}]}""").andExpect { problem(400, "invalidStudents") }
        assertEquals(1, dsl.fetchCount(MEMBER_STUDENTS, MEMBER_STUDENTS.USER_ID.eq(memberId)))
        mockMvc
            .post("/api/v1/me/students/remove") {
                with(mockMvc.withCsrf())
                contentType = MediaType.APPLICATION_JSON
                content = """{"studentIds": []}"""
            }.andExpect { problem(401, SecurityProblems.UNAUTHENTICATED) }
    }

    @Test
    fun `a member whose writing is suspended still changes their own list`() {
        dsl
            .update(USERS)
            .set(USERS.WRITE_SUSPENDED_AT, clock.now().atOffset(ZoneOffset.UTC))
            .where(USERS.ID.eq(memberId))
            .execute()
        put("""{"students": [{"studentId": $STRIKER_9001, "spec": {}}]}""").andExpect { status { isOk() } }
        add("""{"studentIds": [$STRIKER_10001]}""").andExpect { status { isOk() } }
        remove(STRIKER_9001).andExpect { status { isNoContent() } }
    }
}
