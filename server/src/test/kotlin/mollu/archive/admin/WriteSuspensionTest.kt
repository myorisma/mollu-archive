package mollu.archive.admin

import mollu.archive.account.TEST_ADMIN_SUBJECT
import mollu.archive.jooq.tables.references.MODERATION_ACTIONS
import mollu.archive.jooq.tables.references.TACTICS
import mollu.archive.jooq.tables.references.USERS
import mollu.archive.picture.CardPictureDbTest
import mollu.archive.security.SecurityConfig
import mollu.archive.security.withCsrf
import mollu.archive.tactic.TacticApiTest
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNotEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.springframework.http.HttpMethod
import org.springframework.http.MediaType
import org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user
import org.springframework.test.web.servlet.ResultActionsDsl
import org.springframework.test.web.servlet.get
import org.springframework.test.web.servlet.post
import org.springframework.test.web.servlet.put
import org.springframework.test.web.servlet.request
import org.springframework.test.web.servlet.request.RequestPostProcessor
import tools.jackson.databind.JsonNode
import java.time.Duration

/**
 * 쓰기 정지 (spec 3, 7 `/admin/users/{id}/suspend`, `/unsuspend`, 11.4; gates plan section 5) and
 * changing the settings (`PUT /admin/settings`). Scope from the user (2026-12-15, answer "1"): a
 * suspended member cannot create, save, keep a draft of, share or fork a tactic, upload a picture,
 * like, or change the display name and 명함; deleting an own tactic, discarding a draft,
 * unliking, passkey labels, withdrawal and sign-out stay open.
 */
class WriteSuspensionTest : CardPictureDbTest() {
    private var adminId = 0L
    private var author = 0L
    private lateinit var publicId: String

    @BeforeEach
    fun setUp() {
        dsl.deleteFrom(MODERATION_ACTIONS).execute()
        adminId = insertMember(TEST_ADMIN_SUBJECT, role = "admin")
        author = insertMember("suspended-author", displayName = "정지될회원")
        publicId = createTactic(author)
    }

    private fun admin(): RequestPostProcessor =
        user(adminId.toString()).roles(SecurityConfig.MEMBER, SecurityConfig.ADMIN)

    private fun adminPost(
        path: String,
        reason: String? = "같은 글을 거듭 올림",
        who: RequestPostProcessor = admin(),
    ): ResultActionsDsl =
        mockMvc.post("/api/v1/admin/users/$path") {
            with(who)
            with(mockMvc.withCsrf())
            contentType = MediaType.APPLICATION_JSON
            content = if (reason == null) "{}" else json.writeValueAsString(mapOf("reason" to reason))
        }

    private fun suspend(id: Long = author) = adminPost("$id/suspend").andExpect { status { isOk() } }

    private fun write(
        method: HttpMethod,
        path: String,
        content: String = "{}",
    ): ResultActionsDsl =
        mockMvc.request(method, path) {
            with(member(author))
            with(mockMvc.withCsrf())
            contentType = MediaType.APPLICATION_JSON
            this.content = content
        }

    /** The problem's `code`, or null for an answer that is no JSON. */
    private fun code(actions: ResultActionsDsl): String? {
        val response = actions.andReturn().response
        return if (response.contentType?.contains("json") == true) body(response).get("code")?.asString() else null
    }

    /** The member's own `writeSuspension` on `GET /me`, or null when it is left out. */
    private fun suspension(): JsonNode? =
        body(
            mockMvc
                .get("/api/v1/me") { with(member(author)) }
                .andExpect { status { isOk() } }
                .andReturn()
                .response,
        ).get("writeSuspension")

    private fun actions() =
        dsl
            .select(
                MODERATION_ACTIONS.ADMIN_ID,
                MODERATION_ACTIONS.TARGET_KIND,
                MODERATION_ACTIONS.TARGET_ID,
                MODERATION_ACTIONS.TARGET_TEXT,
                MODERATION_ACTIONS.ACTION,
                MODERATION_ACTIONS.REASON,
            ).from(MODERATION_ACTIONS)
            .orderBy(MODERATION_ACTIONS.ID)
            .fetch()
            .map { it.intoList() }

    @Test
    fun `a suspended member's writes are refused with writeSuspended and change nothing`() {
        suspend()
        val tactics = dsl.fetchCount(TACTICS)
        val refused =
            listOf(
                HttpMethod.POST to "/api/v1/tactics",
                HttpMethod.PUT to "/api/v1/tactics/$publicId",
                HttpMethod.PUT to "/api/v1/tactics/$publicId/draft",
                HttpMethod.PATCH to "/api/v1/tactics/$publicId/visibility",
                HttpMethod.POST to "/api/v1/tactics/$publicId/fork",
                HttpMethod.PUT to "/api/v1/tactics/$publicId/like",
                HttpMethod.POST to "/api/v1/tactics/$publicId/pictures",
                HttpMethod.PATCH to "/api/v1/me",
                HttpMethod.PUT to "/api/v1/me/game-profiles/kr",
                HttpMethod.PUT to "/api/v1/me/profile-public",
            )
        for ((method, path) in refused) {
            val actions = write(method, path, TacticApiTest.CREATE_BODY).andExpect { status { isForbidden() } }
            assertEquals("writeSuspended", code(actions), "$method $path")
        }
        assertEquals(tactics, dsl.fetchCount(TACTICS))
        assertEquals("정지될회원", dsl.fetchValue(USERS.DISPLAY_NAME, USERS.ID.eq(author)))
    }

    @Test
    fun `a suspended member still deletes, discards, unlikes, names passkeys, signs out and leaves`() {
        val other = createTactic(author)
        suspend()
        val allowed =
            listOf(
                HttpMethod.DELETE to "/api/v1/tactics/$publicId/draft?revision=${revision(publicId)}",
                HttpMethod.DELETE to "/api/v1/tactics/$other",
                HttpMethod.DELETE to "/api/v1/tactics/$publicId/like",
                HttpMethod.PATCH to "/api/v1/me/passkeys/AAAA",
                HttpMethod.POST to "/logout",
                HttpMethod.DELETE to "/api/v1/me/game-profiles/kr/friendCode",
                HttpMethod.DELETE to "/api/v1/me/profile-public",
                HttpMethod.DELETE to "/api/v1/me",
            )
        for ((method, path) in allowed) {
            val actions = write(method, path, """{"label":"집 PC"}""")
            assertNotEquals("writeSuspended", code(actions), "$method $path")
            assertNotEquals(403, actions.andReturn().response.status, "$method $path")
        }
        assertNull(dsl.fetchValue(TACTICS.ID, TACTICS.PUBLIC_ID.eq(other)))
        assertEquals(0, dsl.fetchCount(USERS, USERS.ID.eq(author)))
    }

    @Test
    fun `the admin suspends and unsuspends, each logged, and the member sees it on me`() {
        assertNull(suspension())
        clock.freeze()
        val suspended = body(suspend().andReturn().response)
        assertEquals(setOf("id", "displayName", "suspendedAt", "reason"), suspended.propertyNames().toSet())
        assertEquals("같은 글을 거듭 올림", suspended["reason"].asString())
        assertEquals(author, suspended["id"].asLong())
        assertEquals("정지될회원", suspended["displayName"].asString())
        // The member sees since when and why (legal G2b): the reason of the latest suspension.
        val seen = suspension()!!
        assertEquals(setOf("since", "reason"), seen.propertyNames().toSet())
        assertEquals(suspended["suspendedAt"].asString(), seen["since"].asString())
        assertEquals("같은 글을 거듭 올림", seen["reason"].asString())

        // Listed for the settings screen, newest first.
        val later = insertMember("suspended-later", displayName = "나중회원")
        clock.offset = Duration.ofMinutes(1)
        suspend(later)
        val list =
            body(
                mockMvc
                    .get("/api/v1/admin/users/suspended") { with(admin()) }
                    .andExpect { status { isOk() } }
                    .andReturn()
                    .response,
            )
        assertEquals(listOf(later, author), (0 until list.size()).map { list[it]["id"].asLong() })

        // Again: nothing changes and nothing more is logged.
        val again = body(suspend().andReturn().response)
        assertEquals(suspended["suspendedAt"].asString(), again["suspendedAt"].asString())

        adminPost("$author/unsuspend", "소명 확인").andExpect { status { isNoContent() } }
        assertNull(suspension())
        write(HttpMethod.POST, "/api/v1/tactics", TacticApiTest.CREATE_BODY).andExpect { status { isCreated() } }
        assertEquals(
            listOf(
                listOf(adminId, "member", author, "정지될회원", "suspendWriting", "같은 글을 거듭 올림"),
                listOf(adminId, "member", later, "나중회원", "suspendWriting", "같은 글을 거듭 올림"),
                listOf(adminId, "member", author, "정지될회원", "unsuspendWriting", "소명 확인"),
            ),
            actions(),
        )
    }

    @Test
    fun `suspending needs a reason, a member and the admin, and never an admin`() {
        assertEquals("invalidReason", code(adminPost("$author/suspend", "  ").andExpect { status { isBadRequest() } }))
        assertEquals("invalidReason", code(adminPost("$author/suspend", null).andExpect { status { isBadRequest() } }))
        assertEquals(
            "invalidReason",
            code(adminPost("$author/suspend", "가".repeat(501)).andExpect { status { isBadRequest() } }),
        )
        assertEquals("memberNotFound", code(adminPost("999999/suspend").andExpect { status { isNotFound() } }))
        assertEquals("memberNotFound", code(adminPost("999999/unsuspend").andExpect { status { isNotFound() } }))
        assertEquals(
            "adminNotSuspendable",
            code(adminPost("$adminId/suspend").andExpect { status { isBadRequest() } }),
        )
        adminPost("$author/suspend", who = member(author)).andExpect { status { isForbidden() } }
        assertNull(suspension())
        assertTrue(actions().isEmpty())
    }

    @Test
    fun `the admin opens and closes sign-up, each change logged`() {
        fun put(
            open: Boolean,
            who: RequestPostProcessor = admin(),
        ) = mockMvc.put("/api/v1/admin/settings") {
            with(who)
            with(mockMvc.withCsrf())
            contentType = MediaType.APPLICATION_JSON
            content = """{"signupOpen":$open}"""
        }

        put(true, member(author)).andExpect { status { isForbidden() } }
        for (body in listOf("{}", """{"signupOpen":null}""")) {
            val refused =
                mockMvc
                    .put("/api/v1/admin/settings") {
                        with(admin())
                        with(mockMvc.withCsrf())
                        contentType = MediaType.APPLICATION_JSON
                        content = body
                    }.andExpect { status { isBadRequest() } }
            assertEquals("invalidSettings", code(refused), body)
        }
        put(true).andExpect {
            status { isOk() }
            content { json("""{"signupOpen":true}""") }
        }
        put(true).andExpect { status { isOk() } }
        put(false).andExpect { content { json("""{"signupOpen":false}""") } }
        assertEquals(
            listOf(
                listOf(adminId, null, null, "가입", "setSignupOpen", "open"),
                listOf(adminId, null, null, "가입", "setSignupOpen", "closed"),
            ),
            actions(),
        )
    }
}
