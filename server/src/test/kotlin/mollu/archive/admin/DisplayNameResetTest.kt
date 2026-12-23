package mollu.archive.admin

import mollu.archive.account.TEST_ADMIN_SUBJECT
import mollu.archive.jooq.tables.references.MODERATION_ACTIONS
import mollu.archive.jooq.tables.references.USERS
import mollu.archive.picture.CardPictureDbTest
import mollu.archive.security.SecurityConfig
import mollu.archive.security.withCsrf
import mollu.archive.tactic.Visibility
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNotNull
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.springframework.http.MediaType
import org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user
import org.springframework.test.web.servlet.ResultActionsDsl
import org.springframework.test.web.servlet.delete
import org.springframework.test.web.servlet.get
import org.springframework.test.web.servlet.patch
import org.springframework.test.web.servlet.post
import org.springframework.test.web.servlet.request.RequestPostProcessor
import tools.jackson.databind.JsonNode

/**
 * 닉네임 초기화 (spec 8 `POST /admin/users/{id}/reset-display-name`, `DELETE /me/display-name-reset`;
 * 11.4 "Display name reset"): the admin sets a member's name to "블평" and four digits with a
 * reason, logged as `resetDisplayName`; `GET /me` carries `displayNameReset` until the member
 * renames or closes the notice.
 */
class DisplayNameResetTest : CardPictureDbTest() {
    private var adminId = 0L
    private var member = 0L

    @BeforeEach
    fun setUp() {
        dsl.deleteFrom(MODERATION_ACTIONS).execute()
        adminId = insertMember(TEST_ADMIN_SUBJECT, role = "admin")
        member = insertMember("renamed-member", displayName = "나쁜이름")
    }

    private fun admin(): RequestPostProcessor =
        user(adminId.toString()).roles(SecurityConfig.MEMBER, SecurityConfig.ADMIN)

    private fun reset(
        id: Long = member,
        reason: String? = "부적절한 닉네임",
        who: RequestPostProcessor = admin(),
    ): ResultActionsDsl =
        mockMvc.post("/api/v1/admin/users/$id/reset-display-name") {
            with(who)
            with(mockMvc.withCsrf())
            contentType = MediaType.APPLICATION_JSON
            content = if (reason == null) "{}" else json.writeValueAsString(mapOf("reason" to reason))
        }

    private fun me(): JsonNode =
        body(
            mockMvc
                .get("/api/v1/me") { with(member(member)) }
                .andExpect { status { isOk() } }
                .andReturn()
                .response,
        )

    private fun close(): ResultActionsDsl =
        mockMvc.delete("/api/v1/me/display-name-reset") {
            with(member(member))
            with(mockMvc.withCsrf())
        }

    private fun storedName(): String = dsl.fetchValue(USERS.DISPLAY_NAME, USERS.ID.eq(member))!!

    private fun code(actions: ResultActionsDsl): String? = body(actions.andReturn().response).get("code")?.asString()

    @Test
    fun `the admin resets a member's name to 블평 and four digits, logged with the old name`() {
        val answer = body(reset().andExpect { status { isOk() } }.andReturn().response)

        val name = storedName()
        assertTrue(Regex("블평[0-9]{4}").matches(name), name)
        assertEquals(name, answer.get("displayName").asString())
        assertEquals(member, answer.get("id").asLong())
        val rows =
            dsl
                .select(
                    MODERATION_ACTIONS.ADMIN_ID,
                    MODERATION_ACTIONS.TARGET_KIND,
                    MODERATION_ACTIONS.TARGET_ID,
                    MODERATION_ACTIONS.TARGET_TEXT,
                    MODERATION_ACTIONS.ACTION,
                    MODERATION_ACTIONS.REASON,
                ).from(MODERATION_ACTIONS)
                .fetch()
                .map { it.intoList() }
        assertEquals(
            listOf(listOf(adminId, "member", member, "나쁜이름", "resetDisplayName", "부적절한 닉네임")),
            rows,
        )
    }

    @Test
    fun `the member's me carries the reset with its reason until the notice is closed`() {
        reset(reason = "  욕설이 들어간 닉네임  ").andExpect { status { isOk() } }

        val notice = me().get("displayNameReset")
        assertNotNull(notice)
        assertEquals("욕설이 들어간 닉네임", notice.get("reason").asString())
        assertNotNull(notice.get("at"))

        close().andExpect { status { isNoContent() } }
        assertNull(me().get("displayNameReset"))
        assertNull(dsl.fetchValue(USERS.DISPLAY_NAME_RESET_AT, USERS.ID.eq(member)))
        // Closing again, with nothing set, is the same answer.
        close().andExpect { status { isNoContent() } }
    }

    @Test
    fun `a rename clears the notice`() {
        reset().andExpect { status { isOk() } }

        mockMvc
            .patch("/api/v1/me") {
                with(member(member))
                with(mockMvc.withCsrf())
                contentType = MediaType.APPLICATION_JSON
                content = """{"displayName":"새이름"}"""
            }.andExpect { status { isOk() } }

        assertEquals("새이름", storedName())
        assertNull(me().get("displayNameReset"))
    }

    @Test
    fun `a change of the 명함 without a name keeps the notice`() {
        reset().andExpect { status { isOk() } }
        val name = storedName()

        mockMvc
            .patch("/api/v1/me") {
                with(member(member))
                with(mockMvc.withCsrf())
                contentType = MediaType.APPLICATION_JSON
                content = """{"dutyStudentId":null}"""
            }.andExpect { status { isOk() } }

        assertEquals(name, storedName())
        assertNotNull(me().get("displayNameReset"))
    }

    @Test
    fun `a member whose writing is suspended may still close the notice`() {
        reset().andExpect { status { isOk() } }
        mockMvc
            .post("/api/v1/admin/users/$member/suspend") {
                with(admin())
                with(mockMvc.withCsrf())
                contentType = MediaType.APPLICATION_JSON
                content = """{"reason":"되풀이"}"""
            }.andExpect { status { isOk() } }

        close().andExpect { status { isNoContent() } }
        assertNull(me().get("displayNameReset"))
    }

    @Test
    fun `the admin's own name, a missing member, an empty reason and a member's press are refused`() {
        assertEquals("adminNotSuspendable", code(reset(adminId).andExpect { status { isBadRequest() } }))
        assertEquals("memberNotFound", code(reset(member + 1000).andExpect { status { isNotFound() } }))
        assertEquals("invalidReason", code(reset(reason = " ").andExpect { status { isBadRequest() } }))
        assertEquals("invalidReason", code(reset(reason = null).andExpect { status { isBadRequest() } }))
        reset(who = member(member)).andExpect { status { isForbidden() } }

        assertEquals("나쁜이름", storedName())
        assertNull(me().get("displayNameReset"))
        assertEquals(0, dsl.fetchCount(MODERATION_ACTIONS))
    }

    @Test
    fun `the read tells the admin, and only the admin, whether the author is an admin`() {
        val byMember = createTactic(member)
        val byAdmin = createTactic(insertMember("second-admin", role = "admin", displayName = "다른운영"))
        for (id in listOf(byMember, byAdmin)) setVisibility(id, Visibility.PUBLIC)

        mockMvc.get("/api/v1/tactics/$byMember") { with(admin()) }.andExpect {
            jsonPath("$.author.admin") { value(false) }
        }
        mockMvc.get("/api/v1/tactics/$byAdmin") { with(admin()) }.andExpect {
            jsonPath("$.author.admin") { value(true) }
        }
        mockMvc.get("/api/v1/tactics/$byAdmin") { with(member(member)) }.andExpect {
            jsonPath("$.author.admin") { doesNotExist() }
        }
    }
}
