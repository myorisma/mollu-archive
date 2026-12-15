package mollu.archive.account

import mollu.archive.jooq.tables.references.STUDENTS
import mollu.archive.jooq.tables.references.USERS
import mollu.archive.security.SecurityConfig
import mollu.archive.security.problem
import mollu.archive.security.withCsrf
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.springframework.http.MediaType
import org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user
import org.springframework.test.web.servlet.ResultActionsDsl
import org.springframework.test.web.servlet.get
import org.springframework.test.web.servlet.patch
import org.springframework.test.web.servlet.request.RequestPostProcessor
import tools.jackson.databind.JsonNode
import tools.jackson.databind.json.JsonMapper
import java.time.ZoneOffset
import kotlin.test.assertEquals
import kotlin.test.assertNull

/**
 * The 명함's fields through `PATCH` and `GET /me` (spec 6.2, 8): left-out fields stay, the codes'
 * and the own line's rules, the 당번 학생, and the card line. Made-up codes and lines only.
 */
class NamecardApiTest : AccountDbTest() {
    private val json = JsonMapper.builder().build()

    private fun member(id: Long): RequestPostProcessor = user(id.toString()).roles(SecurityConfig.MEMBER)

    @BeforeEach
    @AfterEach
    fun clearStudents() {
        dsl.execute("truncate users restart identity cascade")
        dsl.execute("delete from operation_flags where note = 'namecard test'")
        dsl.deleteFrom(STUDENTS).where(STUDENTS.ID.between(STUDENT, STUDENT + 9)).execute()
    }

    private fun insertStudent(
        id: Int,
        officialLine: String?,
        collectionKey: String? = null,
    ) {
        val at = clock.now().atOffset(ZoneOffset.UTC)
        dsl
            .insertInto(STUDENTS)
            .set(STUDENTS.ID, id)
            .set(STUDENTS.ORIGIN, "manual")
            .set(STUDENTS.NAME, "학생$id")
            .set(STUDENTS.ROLE, "striker")
            .set(STUDENTS.ATTACK_TYPE, "explosion")
            .set(STUDENTS.DEFENSE_TYPE, "light")
            .set(STUDENTS.RELEASED_JP, true)
            .set(STUDENTS.RELEASED_GLOBAL, true)
            .set(STUDENTS.OFFICIAL_LINE, officialLine)
            .set(STUDENTS.COLLECTION_KEY, collectionKey)
            .set(STUDENTS.CREATED_AT, at)
            .set(STUDENTS.UPDATED_AT, at)
            .execute()
    }

    private fun patch(
        id: Long,
        body: String,
    ): ResultActionsDsl =
        mockMvc.patch("/api/v1/me") {
            with(member(id))
            with(mockMvc.withCsrf())
            contentType = MediaType.APPLICATION_JSON
            content = body
        }

    private fun me(id: Long): JsonNode =
        json.readTree(
            mockMvc
                .get("/api/v1/me") { with(member(id)) }
                .andExpect { status { isOk() } }
                .andReturn()
                .response
                .getContentAsString(Charsets.UTF_8),
        )

    @Test
    fun `a new member has the defaults and no empty field`() {
        val id = insertMember("card-new")
        val card = me(id)
        assertEquals(
            setOf(
                "displayName",
                "role",
                "joinedAt",
                "identities",
                "namecardBackground",
                "namecardLineMode",
                "writeSuspended",
            ),
            card.propertyNames().toSet(),
        )
        assertEquals("sky", card["namecardBackground"].asString())
        assertEquals("official", card["namecardLineMode"].asString())
    }

    @Test
    fun `the fields sent change, the ones left out stay, and the codes are stored as the game shows them`() {
        val id = insertMember("card-fields", displayName = "이름")
        patch(
            id,
            """{"friendCode":" abcd efgh ","memberCode":"a1b2 c3d4 e5f6 g","namecardBackground":"night",""" +
                """"namecardLineMode":"custom","namecardLine":"  지어낸 내 대사  "}""",
        ).andExpect {
            status { isOk() }
            jsonPath("$.displayName") { value("이름") }
            jsonPath("$.friendCode") { value("ABCDEFGH") }
            jsonPath("$.memberCode") { value("A1B2C3D4E5F6G") }
            jsonPath("$.namecardBackground") { value("night") }
            jsonPath("$.namecardLineMode") { value("custom") }
            jsonPath("$.namecardLine") { value("지어낸 내 대사") }
            jsonPath("$.cardLine") { value("지어낸 내 대사") }
        }
        // Only the name: the rest stays.
        patch(id, """{"displayName":"새 이름"}""").andExpect { status { isOk() } }
        val card = me(id)
        assertEquals("새 이름", card["displayName"].asString())
        assertEquals("ABCDEFGH", card["friendCode"].asString())
        assertEquals("night", card["namecardBackground"].asString())

        // An empty code or line clears it; the mode stays.
        patch(id, """{"friendCode":"","memberCode":"  ","namecardLine":""}""").andExpect { status { isOk() } }
        val cleared = me(id)
        assertEquals(
            setOf(false),
            setOf("friendCode", "memberCode", "namecardLine", "cardLine").map(cleared::has).toSet(),
        )
        assertEquals("custom", cleared["namecardLineMode"].asString())
    }

    @Test
    fun `a field that breaks its rule is 400 with its code, and nothing of the request is kept`() {
        val id = insertMember("card-rules", displayName = "이름")
        val refused =
            listOf(
                """{"friendCode":"ABCDE"}""" to AccountError.INVALID_FRIEND_CODE,
                // Exactly eight letters (spec 6.2): seven and nine are refused.
                """{"friendCode":"ABCDEFG"}""" to AccountError.INVALID_FRIEND_CODE,
                """{"friendCode":"ABCDEFGHI"}""" to AccountError.INVALID_FRIEND_CODE,
                """{"friendCode":"ABCDEFGHIJKLM"}""" to AccountError.INVALID_FRIEND_CODE,
                """{"friendCode":"ABCD1234"}""" to AccountError.INVALID_FRIEND_CODE,
                """{"memberCode":"A1B2C3D4E"}""" to AccountError.INVALID_MEMBER_CODE,
                // Exactly thirteen: twelve and fourteen are refused.
                """{"memberCode":"A1B2C3D4E5F6"}""" to AccountError.INVALID_MEMBER_CODE,
                """{"memberCode":"A1B2C3D4E5F6GH"}""" to AccountError.INVALID_MEMBER_CODE,
                """{"memberCode":"A1B2-C3D4-E5F6"}""" to AccountError.INVALID_MEMBER_CODE,
                """{"memberCode":"가1B2C3D4E5F6"}""" to AccountError.INVALID_MEMBER_CODE,
                json.writeValueAsString(mapOf("namecardLine" to "가".repeat(41))) to AccountError.INVALID_NAMECARD_LINE,
                """{"namecardLine":"두\n줄"}""" to AccountError.INVALID_NAMECARD_LINE,
                json.writeValueAsString(mapOf("namecardLine" to "대사" + Char(0x200B))) to
                    AccountError.INVALID_NAMECARD_LINE,
                """{"dutyStudentId":$STUDENT}""" to AccountError.STUDENT_NOT_FOUND,
                // The name is checked as well; the valid code before it is not kept either.
                """{"friendCode":"ABCDEFGH","displayName":"관리자"}""" to AccountError.INVALID_DISPLAY_NAME,
            )
        refused.forEach { (body, error) -> patch(id, body).andExpect { problem(400, error.code) } }
        // An unknown background or mode is a body that cannot be read.
        patch(id, """{"namecardBackground":"gold"}""").andExpect { status { isBadRequest() } }
        patch(id, """{"namecardLineMode":"loud"}""").andExpect { status { isBadRequest() } }

        val row = dsl.selectFrom(USERS).fetchSingle()
        assertEquals("이름", row.displayName)
        assertNull(row.friendCode)
        assertNull(row.memberCode)
        assertNull(row.namecardLine)
        assertEquals("sky", row.namecardBackground)

        // 40 characters fit, counted in code points.
        patch(id, json.writeValueAsString(mapOf("namecardLine" to "가".repeat(40)))).andExpect { status { isOk() } }
    }

    @Test
    fun `the 당번 학생 is set, kept when left out, cleared by null, and gone with the student`() {
        val id = insertMember("card-duty")
        insertStudent(STUDENT, officialLine = null)

        patch(id, """{"dutyStudentId":$STUDENT}""").andExpect { jsonPath("$.dutyStudentId") { value(STUDENT) } }
        patch(id, """{"namecardBackground":"student"}""").andExpect {
            jsonPath("$.dutyStudentId") { value(STUDENT) }
        }
        patch(id, """{"dutyStudentId":null}""").andExpect { jsonPath("$.dutyStudentId") { doesNotExist() } }

        patch(id, """{"dutyStudentId":$STUDENT}""").andExpect { status { isOk() } }
        dsl.deleteFrom(STUDENTS).where(STUDENTS.ID.eq(STUDENT)).execute()
        val card = me(id)
        assertEquals(false, card.has("dutyStudentId"))
        assertEquals("student", card["namecardBackground"].asString(), "the screen draws sky then")
    }

    @Test
    fun `the card line is the recruit line, else the member's own, and none when hidden`() {
        val id = insertMember("card-line")
        val official = "지어낸 모집 대사.\n두 줄."
        insertStudent(STUDENT, officialLine = official)
        insertStudent(STUDENT + 1, officialLine = null)

        // No 당번, no own line: no line at all.
        assertEquals(false, me(id).has("cardLine"))

        patch(id, """{"dutyStudentId":$STUDENT,"namecardLine":"내 대사"}""").andExpect {
            jsonPath("$.officialLine") { value(official) }
            jsonPath("$.cardLine") { value(official) }
        }
        patch(id, """{"namecardLineMode":"custom"}""").andExpect {
            jsonPath("$.officialLine") { value(official) }
            jsonPath("$.cardLine") { value("내 대사") }
        }
        patch(id, """{"namecardLineMode":"hidden"}""").andExpect {
            jsonPath("$.namecardLine") { value("내 대사") }
            jsonPath("$.cardLine") { doesNotExist() }
        }
        // A 당번 without a recruit line (a Japan-only student, or the lines taken down): the own line.
        patch(id, """{"namecardLineMode":"official","dutyStudentId":${STUDENT + 1}}""").andExpect {
            jsonPath("$.officialLine") { doesNotExist() }
            jsonPath("$.cardLine") { value("내 대사") }
        }
    }

    @Test
    fun `the 당번's upper-body picture is there until it is taken down`() {
        val id = insertMember("duty-picture")
        val key = "students/collection/$STUDENT-0123456789ab.webp"
        insertStudent(STUDENT, officialLine = null, collectionKey = key)
        insertStudent(STUDENT + 1, officialLine = null)

        assertEquals(false, me(id).has("dutyCollectionUrl"))
        patch(id, """{"dutyStudentId":$STUDENT}""").andExpect {
            jsonPath("$.dutyCollectionUrl") { value("/images/$key") }
        }
        patch(id, """{"dutyStudentId":${STUDENT + 1}}""").andExpect {
            jsonPath("$.dutyCollectionUrl") { doesNotExist() }
        }
        patch(id, """{"dutyStudentId":$STUDENT}""")
        dsl.execute(
            "insert into operation_flags (flag, scope, note, set_at) " +
                "values ('assets_taken_down', 'students/collection/', 'namecard test', now())",
        )
        assertEquals(false, me(id).has("dutyCollectionUrl"))
    }

    companion object {
        /** Made-up student IDs, outside the game's. */
        const val STUDENT = 98001
    }
}
