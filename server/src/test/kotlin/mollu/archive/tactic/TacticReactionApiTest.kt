package mollu.archive.tactic

import mollu.archive.jooq.tables.references.TACTICS
import mollu.archive.jooq.tables.references.TACTIC_LIKES
import mollu.archive.jooq.tables.references.USERS
import mollu.archive.security.SecurityConfig
import mollu.archive.security.SecurityProblems
import mollu.archive.security.problem
import mollu.archive.security.withCsrf
import mollu.archive.tactic.document.Slot
import mollu.archive.tactic.document.TacticJson
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.http.HttpMethod
import org.springframework.http.MediaType
import org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user
import org.springframework.test.web.servlet.ResultActionsDsl
import org.springframework.test.web.servlet.delete
import org.springframework.test.web.servlet.get
import org.springframework.test.web.servlet.put
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders.request
import org.springframework.test.web.servlet.request.RequestPostProcessor
import org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath
import org.springframework.test.web.servlet.result.MockMvcResultMatchers.status
import tools.jackson.databind.JsonNode
import tools.jackson.databind.json.JsonMapper
import tools.jackson.databind.node.ObjectNode
import java.time.Duration
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

/**
 * Step 11, test 5: likes and the list's liked filter (plan section 6.3; spec 8; bookmarks were merged
 * into likes, spec 14 item 74), through MockMvc, the security filters and the database.
 */
class TacticReactionApiTest : TacticDbTest() {
    @Autowired
    lateinit var tactics: TacticRepository

    private val json = JsonMapper.builder().build()

    private var author = 0L
    private var other = 0L
    private var third = 0L
    private var admin = 0L

    @BeforeEach
    fun insertMembers() {
        author = insertMember("reaction-author")
        other = insertMember("reaction-other")
        third = insertMember("reaction-third")
        admin = insertMember("reaction-admin", role = "admin")
    }

    // ---- likes ----

    @Test
    fun `a like twice is one like, an unlike twice none, and the read counts them`() {
        val publicId = savedTactic(Visibility.PUBLIC)
        val before =
            dsl
                .selectFrom(TACTICS)
                .where(TACTICS.PUBLIC_ID.eq(publicId))
                .fetchSingle()
                .intoMap()

        repeat(2) { assertEquals(like(1), answer(send(HttpMethod.PUT, publicId, "like", member(other)))) }
        assertEquals(like(2), answer(send(HttpMethod.PUT, publicId, "like", member(third))))
        assertEquals(2, likes(publicId))

        val read = read(publicId, member(other))
        assertEquals(2, read["likeCount"].asInt())
        assertTrue(read["liked"].asBoolean())
        // Nobody's like for a visitor or for a member who did not like it.
        for (who in listOf(null, member(author))) {
            val seen = read(publicId, who)
            assertEquals(2, seen["likeCount"].asInt())
            assertFalse(seen["liked"].asBoolean())
        }

        repeat(2) {
            assertEquals(like(1, liked = false), answer(send(HttpMethod.DELETE, publicId, "like", member(other))))
        }
        assertEquals(1, likes(publicId))
        assertFalse(read(publicId, member(other))["liked"].asBoolean())
        // A like is no change of the tactic: not the revision, not the time of the last save.
        assertEquals(
            before,
            dsl
                .selectFrom(TACTICS)
                .where(TACTICS.PUBLIC_ID.eq(publicId))
                .fetchSingle()
                .intoMap(),
        )
    }

    @Test
    fun `a like twice keeps its first time, and the read shows it to its member only`() {
        val publicId = savedTactic(Visibility.LINK)
        val first = clock.freeze()
        assertEquals(like(1), answer(send(HttpMethod.PUT, publicId, "like", member(other))))
        clock.offset = Duration.ofHours(1)
        assertEquals(like(1), answer(send(HttpMethod.PUT, publicId, "like", member(other))))
        val rows = dsl.selectFrom(TACTIC_LIKES).fetch()
        assertEquals(listOf(other), rows.map { it.userId })
        assertEquals(first, rows.single().createdAt!!.toInstant())

        assertTrue(read(publicId, member(other))["liked"].asBoolean())
        assertFalse(read(publicId, member(third))["liked"].asBoolean())
        assertFalse(read(publicId, null)["liked"].asBoolean())
        // Bookmarks were merged into likes (spec 14 item 74): the read carries no bookmark.
        assertFalse(read(publicId, member(other)).has("bookmarked"))
    }

    @Test
    fun `the author may like their own tactic, private too`() {
        val publicId = savedTactic(Visibility.PRIVATE)
        assertEquals(like(1), answer(send(HttpMethod.PUT, publicId, "like", member(author))))
        assertTrue(read(publicId, member(author))["liked"].asBoolean())
    }

    @Test
    fun `a tactic the member may not read is not found for a like, and nothing is written`() {
        val adminLogin = user(admin.toString()).roles(SecurityConfig.MEMBER, SecurityConfig.ADMIN)
        val private = savedTactic(Visibility.PRIVATE)
        val hidden = savedTactic(Visibility.PUBLIC)
        hide(hidden)

        for ((publicId, who) in listOf(
            private to member(other),
            // An admin does not read another member's private tactic either.
            private to adminLogin,
            hidden to member(other),
            "AAAAAAAAAAAAAAAAAAAAAA" to member(other),
            "x" to member(other),
        )) {
            for (method in listOf(HttpMethod.PUT, HttpMethod.DELETE)) {
                send(method, publicId, "like", who).andExpect { problem(404, "tacticNotFound") }
            }
        }
        assertEquals(0, dsl.fetchCount(TACTIC_LIKES))

        // A hidden shared tactic is still readable for an admin, and so for their likes.
        assertEquals(like(1), answer(send(HttpMethod.PUT, hidden, "like", adminLogin)))
    }

    @Test
    fun `a visitor and a request without the token are refused before the service`() {
        val publicId = savedTactic(Visibility.PUBLIC)
        for (method in listOf(HttpMethod.PUT, HttpMethod.DELETE)) {
            val path = "/api/v1/tactics/$publicId/like"
            mockMvc
                .perform(request(method, path).with(mockMvc.withCsrf()))
                .andExpect(status().isUnauthorized)
            mockMvc
                .perform(request(method, path).with(member(other)))
                .andExpect(jsonPath("$.code").value(SecurityProblems.CSRF))
        }
        assertEquals(0, dsl.fetchCount(TACTIC_LIKES))
    }

    @Test
    fun `the bookmark paths are gone with bookmarks`() {
        val publicId = savedTactic(Visibility.PUBLIC)
        // Closed like any path without a rule (spec 8, 2026-12-05).
        for (method in listOf(HttpMethod.PUT, HttpMethod.DELETE)) {
            send(method, publicId, "bookmark", member(other)).andExpect { problem(403, SecurityProblems.FORBIDDEN) }
        }
        assertEquals(0, dsl.fetchCount(TACTIC_LIKES))
    }

    @Test
    fun `likes go with their tactic and with their member`() {
        val kept = savedTactic(Visibility.PUBLIC)
        val deleted = savedTactic(Visibility.PUBLIC)
        for (publicId in listOf(kept, deleted)) {
            for (who in listOf(other, third)) {
                send(HttpMethod.PUT, publicId, "like", member(who)).andExpect { status { isOk() } }
            }
        }
        val deletedId = dsl.fetchValue(TACTICS.ID, TACTICS.PUBLIC_ID.eq(deleted))!!

        // The author deletes a tactic (spec 6.6): its likes go with it.
        mockMvc
            .delete("/api/v1/tactics/$deleted") {
                with(member(author))
                with(mockMvc.withCsrf())
            }.andExpect { status { isNoContent() } }
        assertEquals(0, dsl.fetchCount(TACTIC_LIKES, TACTIC_LIKES.TACTIC_ID.eq(deletedId)))
        assertEquals(2, likes(kept))

        // A member leaves (the withdrawal of step 13 deletes the row): theirs go, the others stay.
        dsl.deleteFrom(USERS).where(USERS.ID.eq(other)).execute()
        assertEquals(listOf(third), dsl.selectFrom(TACTIC_LIKES).fetch().map { it.userId })
        assertEquals(1, read(kept, null)["likeCount"].asInt())
    }

    // ---- the liked filter of the list ----

    @Test
    fun `the liked filter is the member's likes, newest public first, ten a page`() {
        clock.freeze()
        // Twelve public tactics, published one minute apart, liked in the opposite order.
        val made =
            (1..12).map { i ->
                clock.offset = Duration.ofMinutes(i.toLong())
                savedTactic(Visibility.PUBLIC)
            }
        made.reversed().forEachIndexed { i, publicId ->
            clock.offset = Duration.ofHours(1).plusMinutes(i.toLong())
            send(HttpMethod.PUT, publicId, "like", member(other)).andExpect { status { isOk() } }
        }
        // Another member's like is not ours, and a public tactic nobody liked is not either.
        val othersOnly = savedTactic(Visibility.PUBLIC)
        send(HttpMethod.PUT, othersOnly, "like", member(third)).andExpect { status { isOk() } }

        // The list's sort, not the like time (spec 14 items 70, 74).
        val first = liked(member(other))
        assertEquals(made.reversed().take(10), ids(first))
        assertEquals(1, first["page"].asInt())
        assertEquals(2, first["totalPages"].asInt())
        assertEquals(12, first["totalCount"].asInt())
        val second = liked(member(other), "2")
        assertEquals(made.reversed().drop(10), ids(second))
        assertEquals(emptyList(), ids(liked(member(other), "3")))
        // `false` is the public list.
        assertEquals(13, answer(mockMvc.get("/api/v1/tactics?liked=false"))["totalCount"].asInt())
        // `bookmarked` is no filter any more: a parameter the list does not know is left alone.
        assertEquals(
            13,
            answer(mockMvc.get("/api/v1/tactics?bookmarked=true") { with(member(other)) })["totalCount"].asInt(),
        )
    }

    @Test
    fun `the other filters and the likes sort still apply under the liked filter`() {
        val more = savedTactic(Visibility.PUBLIC)
        val fewer = savedTactic(Visibility.PUBLIC)
        for (publicId in listOf(more, fewer)) {
            send(HttpMethod.PUT, publicId, "like", member(other)).andExpect { status { isOk() } }
        }
        send(HttpMethod.PUT, more, "like", member(third)).andExpect { status { isOk() } }

        val byLikes =
            answer(
                mockMvc.get("/api/v1/tactics") {
                    with(member(other))
                    param("liked", "true")
                    param("sort", "likes")
                },
            )
        assertEquals(listOf(more, fewer), ids(byLikes))
        val noneOfThem =
            answer(
                mockMvc.get("/api/v1/tactics") {
                    with(member(other))
                    param("liked", "true")
                    param("exclude", TacticTestData.STRIKER_10001.toString())
                },
            )
        assertEquals(0, noneOfThem["totalCount"].asInt())
    }

    @Test
    fun `a like of a tactic the member may no longer read leaves the list, and comes back with it`() {
        val adminLogin = user(admin.toString()).roles(SecurityConfig.MEMBER, SecurityConfig.ADMIN)
        val link = savedTactic(Visibility.LINK)
        val turnedPrivate = savedTactic(Visibility.PUBLIC)
        val hidden = savedTactic(Visibility.PUBLIC)
        for (who in listOf(other, admin)) {
            for (publicId in listOf(link, turnedPrivate, hidden)) {
                send(HttpMethod.PUT, publicId, "like", member(who)).andExpect { status { isOk() } }
            }
        }
        val own = savedTactic(Visibility.PRIVATE, by = other)
        send(HttpMethod.PUT, own, "like", member(other)).andExpect { status { isOk() } }
        assertEquals(setOf(link, turnedPrivate, hidden, own), ids(liked(member(other))).toSet())

        setVisibility(turnedPrivate, Visibility.PRIVATE)
        hide(hidden)
        val page = liked(member(other))
        // The member's own private tactic stays: they read it.
        assertEquals(setOf(link, own), ids(page).toSet())
        assertEquals(2, page["totalCount"].asInt())
        // An admin still reads a hidden shared tactic, not a private one.
        assertEquals(setOf(link, hidden), ids(liked(adminLogin)).toSet())

        // The rows stay, so a tactic readable again is back.
        setVisibility(turnedPrivate, Visibility.LINK)
        assertEquals(setOf(link, own, turnedPrivate), ids(liked(member(other))).toSet())
    }

    @Test
    fun `a liked item is the public list's item, and one never public comes last`() {
        val public = savedTactic(Visibility.PUBLIC)
        val link = savedTactic(Visibility.LINK)
        for (publicId in listOf(link, public)) {
            send(HttpMethod.PUT, publicId, "like", member(other)).andExpect { status { isOk() } }
        }

        val page = liked(member(other))
        // Made after the public one, yet last: it has no publish time.
        assertEquals(listOf(public, link), ids(page))
        val items = page["items"].values().associateBy { it["publicId"].asString() }
        val listed = list()["items"].values().single()
        // The same item, but the member's own like shows: the visitor's list has it false.
        val likedPublic = items.getValue(public)
        assertEquals(listed.deepCopy().also { (it as ObjectNode).put("liked", true) }, likedPublic)
        assertFalse(listed["liked"].asBoolean())
        assertEquals(1, likedPublic["likeCount"].asInt())

        val linkItem = items.getValue(link)
        assertTrue(linkItem.has("publishedAt") && linkItem["publishedAt"].isNull)
        assertEquals(listed.propertyNames().toSet(), linkItem.propertyNames().toSet())
        assertEquals(1, linkItem["likeCount"].asInt())
        // Under the liked filter every item is the member's like.
        assertTrue(linkItem["liked"].asBoolean())
    }

    @Test
    fun `the liked filter is a member's, takes the page as the list does, and only true or false`() {
        for (page in listOf("0", "-1", "abc", "1e2", " 1", "99999999999")) {
            mockMvc
                .get("/api/v1/tactics") {
                    with(member(other))
                    param("liked", "true")
                    param("page", page)
                }.andExpect { problem(400, "invalidPage") }
        }
        for (value in listOf("", "yes", "1", "TRUE")) {
            mockMvc
                .get("/api/v1/tactics") {
                    with(member(other))
                    param("liked", value)
                }.andExpect { problem(400, "invalidFilter") }
        }
        mockMvc
            .get("/api/v1/tactics") {
                with(member(other))
                param("liked", "true", "true")
            }.andExpect { problem(400, "invalidFilter") }
        assertEquals(0, liked(member(other))["totalCount"].asInt())
        assertEquals(0, liked(member(other))["totalPages"].asInt())
        // A visitor: the 401 of a member path, and no list.
        mockMvc.get("/api/v1/tactics?liked=true").andExpect { problem(401, SecurityProblems.UNAUTHENTICATED) }
        // The old path is gone: closed like any unlisted API path.
        mockMvc
            .get("/api/v1/me/bookmarks") { with(member(other)) }
            .andExpect { problem(403, SecurityProblems.FORBIDDEN) }
    }

    // ---- helpers ----

    private fun member(id: Long): RequestPostProcessor = user(id.toString()).roles(SecurityConfig.MEMBER)

    private fun like(
        count: Int,
        liked: Boolean = true,
    ): JsonNode = json.readTree("""{"liked":$liked,"likeCount":$count}""")

    private fun likes(publicId: String): Int =
        dsl.fetchCount(
            TACTIC_LIKES,
            TACTIC_LIKES.TACTIC_ID.eq(dsl.fetchValue(TACTICS.ID, TACTICS.PUBLIC_ID.eq(publicId))),
        )

    /** A tactic of [by] with a title and a student, saved through the API, then set to [visibility]. */
    private fun savedTactic(
        visibility: Visibility,
        by: Long = author,
    ): String {
        val publicId = tactics.saveAndFlush(newTactic(by)).publicId
        val content =
            TacticSamples.content(
                document =
                    TacticSamples.document(
                        listOf(
                            TacticSamples.party(
                                listOf(TacticSamples.member(Slot.STRIKER1, TacticTestData.STRIKER_10001)),
                            ),
                        ),
                    ),
            )
        mockMvc
            .put("/api/v1/tactics/$publicId") {
                with(member(by))
                with(mockMvc.withCsrf())
                contentType = MediaType.APPLICATION_JSON
                this.content = TacticJson.mapper.writeValueAsString(SaveTacticRequest(0, content))
            }.andExpect { status { isOk() } }
        if (visibility != Visibility.PRIVATE) setVisibility(publicId, visibility)
        return publicId
    }

    private fun send(
        method: HttpMethod,
        publicId: String,
        reaction: String,
        who: RequestPostProcessor,
    ): ResultActionsDsl =
        when (method) {
            HttpMethod.PUT -> {
                mockMvc.put("/api/v1/tactics/$publicId/$reaction") {
                    with(who)
                    with(mockMvc.withCsrf())
                }
            }

            HttpMethod.DELETE -> {
                mockMvc.delete("/api/v1/tactics/$publicId/$reaction") {
                    with(who)
                    with(mockMvc.withCsrf())
                }
            }

            else -> {
                error("No reaction is sent with $method")
            }
        }

    private fun answer(result: ResultActionsDsl): JsonNode {
        val response = result.andReturn().response
        val body = response.getContentAsString(Charsets.UTF_8)
        assertEquals(200, response.status, body)
        return json.readTree(body)
    }

    private fun read(
        publicId: String,
        who: RequestPostProcessor?,
    ): JsonNode = answer(mockMvc.get("/api/v1/tactics/$publicId") { who?.let { with(it) } })

    private fun liked(
        who: RequestPostProcessor,
        page: String? = null,
    ): JsonNode =
        answer(
            mockMvc.get("/api/v1/tactics") {
                with(who)
                param("liked", "true")
                page?.let { param("page", it) }
            },
        )

    private fun list(): JsonNode = answer(mockMvc.get("/api/v1/tactics"))

    private fun ids(page: JsonNode): List<String> = page["items"].values().map { it["publicId"].asString() }
}
