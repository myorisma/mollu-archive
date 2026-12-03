package mollu.archive.tactic

import mollu.archive.jooq.tables.records.TacticsRecord
import mollu.archive.jooq.tables.references.TACTICS
import mollu.archive.security.SecurityConfig
import mollu.archive.security.SecurityProblems
import mollu.archive.security.problem
import mollu.archive.security.withCsrf
import mollu.archive.tactic.document.Slot
import mollu.archive.tactic.document.TacticDocument
import mollu.archive.tactic.document.TacticJson
import org.jooq.JSON
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.http.MediaType
import org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user
import org.springframework.test.web.servlet.ResultActionsDsl
import org.springframework.test.web.servlet.get
import org.springframework.test.web.servlet.patch
import org.springframework.test.web.servlet.put
import org.springframework.test.web.servlet.request.RequestPostProcessor
import tools.jackson.databind.JsonNode
import tools.jackson.databind.json.JsonMapper
import java.time.Duration
import java.time.ZoneOffset
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

/**
 * Step 11, test 1: `PATCH /tactics/{publicId}/visibility` (plan section 3) through MockMvc, the
 * security filters and the database.
 */
class TacticVisibilityApiTest : TacticDbTest() {
    @Autowired
    lateinit var tactics: TacticRepository

    private val json = JsonMapper.builder().build()

    private var author = 0L
    private var other = 0L

    @BeforeEach
    fun insertMembers() {
        author = insertMember("visibility-author")
        other = insertMember("visibility-other")
    }

    @Test
    fun `published_at is set the first time a tactic is public and kept from then on`() {
        val publicId = savedTactic()
        val before = row(publicId)

        // A link only is no publication.
        change(publicId, "link").andExpect {
            status { isOk() }
            content { contentTypeCompatibleWith(MediaType.APPLICATION_JSON) }
            jsonPath("$.visibility") { value("link") }
        }
        assertNull(row(publicId).publishedAt)
        assertTrue(read(publicId)["publishedAt"].isNull)

        val first = clock.freeze()
        val published = answer(change(publicId, "public"))
        assertEquals("public", published["visibility"].asString())
        assertEquals(first.toString(), published["publishedAt"].asString())
        assertEquals(first, row(publicId).publishedAt!!.toInstant())
        assertEquals(first.toString(), read(publicId)["publishedAt"].asString())

        // Later, every way back and forth, public again included.
        clock.offset = Duration.ofDays(3)
        for (visibility in listOf("public", "private", "link", "public")) {
            val answer = answer(change(publicId, visibility))
            assertEquals(visibility, answer["visibility"].asString())
            assertEquals(first.toString(), answer["publishedAt"].asString(), visibility)
            assertEquals(visibility, row(publicId).visibility)
            assertEquals(first, row(publicId).publishedAt!!.toInstant(), visibility)
        }

        // Nothing else of the row changed: not the revision, not the time of the last save.
        assertEquals(unchanged(before), unchanged(row(publicId)))
        assertEquals(1L, row(publicId).revision)
    }

    @Test
    fun `the editor's revision stays good, and the next save is held to the new visibility`() {
        val publicId = savedTactic()
        change(publicId, "link").andExpect { status { isOk() } }

        save(publicId, 1, TacticSamples.content(document = TacticSamples.document(emptyList()))).andExpect {
            problem(400, "tacticRejected")
            jsonPath("$.errors[0].reason") { value("publishConditionUnmet") }
            jsonPath("$.errors[0].path") { value("/tactic/document/parties") }
        }
        // Revision 1, as read before the change: no 409.
        save(publicId, 1, TacticSamples.content(title = "고친 제목")).andExpect {
            status { isOk() }
            jsonPath("$.revision") { value(2) }
        }
        assertEquals("link", row(publicId).visibility)
    }

    @Test
    fun `sharing needs a title and a party with a student in the saved content`() {
        val empty = tactics.saveAndFlush(newTactic(author)).publicId
        // A title left empty before saves filled it (spec 8): such a row may still be stored.
        val noTitle = savedTactic()
        dsl
            .update(TACTICS)
            .set(TACTICS.TITLE, "   ")
            .where(TACTICS.PUBLIC_ID.eq(noTitle))
            .execute()
        val noStudent = savedTactic(document = TacticSamples.document(listOf(TacticSamples.emptyParty())))

        for (visibility in listOf("link", "public")) {
            refused(empty, visibility, "/tactic/title", "/tactic/document/parties")
            refused(noTitle, visibility, "/tactic/title")
            refused(noStudent, visibility, "/tactic/document/parties")
        }
        // Private is always allowed.
        for (publicId in listOf(empty, noTitle, noStudent)) {
            change(publicId, "private").andExpect {
                status { isOk() }
                jsonPath("$.publishedAt") { value(null) }
            }
        }
    }

    @Test
    fun `the draft is not looked at`() {
        // Saved content fit to share, a draft without anything: allowed.
        val saved = savedTactic()
        draft(saved, 1, """{"tactic":{"title":""}}""")
        change(saved, "public").andExpect { status { isOk() } }
        assertEquals(2L, row(saved).revision)
        assertTrue(row(saved).draft != null)

        // A draft fit to share over empty saved content: refused.
        val empty = tactics.saveAndFlush(newTactic(author)).publicId
        draft(empty, 0, """{"tactic":{"title":"제목","document":{"parties":[{"members":[{"studentId":10001}]}]}}}""")
        refused(empty, "public", "/tactic/title", "/tactic/document/parties")
    }

    @Test
    fun `only the author changes it - others get 404 or 403 as they may read it`() {
        val publicId = savedTactic()
        val admin = user(other.toString()).roles(SecurityConfig.MEMBER, SecurityConfig.ADMIN)

        fun others(
            status: Int,
            code: String,
            who: RequestPostProcessor,
        ) {
            val before = row(publicId).visibility
            change(publicId, "private", who).andExpect { problem(status, code) }
            assertEquals(before, row(publicId).visibility)
        }

        // Private: not found, an admin included.
        others(404, "tacticNotFound", member(other))
        others(404, "tacticNotFound", admin)
        change(publicId, "link").andExpect { status { isOk() } }
        // Readable: forbidden.
        others(403, "notAuthor", member(other))
        others(403, "notAuthor", admin)
        // Hidden: not readable for a member, still readable for an admin.
        hide(publicId)
        others(404, "tacticNotFound", member(other))
        others(403, "notAuthor", admin)
        // The author changes a hidden tactic too (spec 11.4); it stays hidden.
        change(publicId, "public").andExpect { status { isOk() } }
        assertTrue(row(publicId).hiddenAt != null)
        mockMvc.get("/api/v1/tactics/$publicId").andExpect { problem(404, "tacticNotFound") }

        change("AAAAAAAAAAAAAAAAAAAAAA", "link").andExpect { problem(404, "tacticNotFound") }
        change("x", "link").andExpect { problem(404, "tacticNotFound") }
    }

    @Test
    fun `a visitor and a request without the token are refused before the service`() {
        val publicId = savedTactic()
        mockMvc
            .patch("/api/v1/tactics/$publicId/visibility") {
                with(mockMvc.withCsrf())
                contentType = MediaType.APPLICATION_JSON
                content = """{"visibility":"public"}"""
            }.andExpect { problem(401, SecurityProblems.UNAUTHENTICATED) }
        mockMvc
            .patch("/api/v1/tactics/$publicId/visibility") {
                with(member(author))
                contentType = MediaType.APPLICATION_JSON
                content = """{"visibility":"public"}"""
            }.andExpect { problem(403, SecurityProblems.CSRF) }
        assertEquals("private", row(publicId).visibility)
    }

    @Test
    fun `a body the strict mapper refuses is tacticRejected`() {
        val publicId = savedTactic()
        val bodies =
            listOf(
                """{"visibility":"secret"}""" to ("invalidValue" to "/visibility"),
                """{"visibility":"public","revision":1}""" to ("unknownProperty" to "/revision"),
                """{}""" to ("invalidValue" to "/visibility"),
            )
        for ((body, error) in bodies) {
            val response = answer(send(publicId, body, member(author)), status = 400)
            assertEquals("tacticRejected", response["code"].asString(), body)
            assertEquals(error.first, response["errors"][0]["reason"].asString(), body)
            assertEquals(error.second, response["errors"][0]["path"].asString(), body)
        }
        assertEquals("private", row(publicId).visibility)
    }

    @Test
    fun `a visitor reads a shared tactic and loses it when it is private again`() {
        val publicId = savedTactic()
        mockMvc.get("/api/v1/tactics/$publicId").andExpect { problem(404, "tacticNotFound") }
        for (visibility in listOf("link", "public")) {
            change(publicId, visibility).andExpect { status { isOk() } }
            assertEquals(visibility, read(publicId, null)["visibility"].asString())
        }
        change(publicId, "private").andExpect { status { isOk() } }
        mockMvc.get("/api/v1/tactics/$publicId").andExpect { problem(404, "tacticNotFound") }
    }

    @Test
    fun `a stored document that no longer reads back does not stop the change`() {
        val publicId = savedTactic()
        change(publicId, "public").andExpect { status { isOk() } }
        dsl
            .update(TACTICS)
            .set(TACTICS.DOCUMENT, JSON.valueOf("""{"unknown":1}"""))
            .where(TACTICS.PUBLIC_ID.eq(publicId))
            .execute()

        // The author can still take it back: the document is not read.
        change(publicId, "private").andExpect { status { isOk() } }
        assertEquals("private", row(publicId).visibility)
    }

    // ---- helpers ----

    private fun member(id: Long): RequestPostProcessor = user(id.toString()).roles(SecurityConfig.MEMBER)

    private fun row(publicId: String): TacticsRecord =
        dsl.selectFrom(TACTICS).where(TACTICS.PUBLIC_ID.eq(publicId)).fetchSingle()

    /** The row without what a visibility change writes. */
    private fun unchanged(row: TacticsRecord): Map<String, Any?> = row.intoMap() - "visibility" - "published_at"

    /** A private tactic of [author], saved once through the API: revision 1. */
    private fun savedTactic(
        title: String = "제목",
        document: TacticDocument =
            TacticSamples.document(
                listOf(
                    TacticSamples.party(
                        listOf(TacticSamples.member(Slot.STRIKER1, TacticTestData.STRIKER_10001)),
                    ),
                ),
            ),
    ): String {
        val publicId = tactics.saveAndFlush(newTactic(author)).publicId
        save(publicId, 0, TacticSamples.content(title = title, document = document)).andExpect { status { isOk() } }
        // A save time in the past, so that a change of updated_at would show.
        dsl
            .update(TACTICS)
            .set(TACTICS.UPDATED_AT, clock.now().minus(Duration.ofDays(1)).atOffset(ZoneOffset.UTC))
            .where(TACTICS.PUBLIC_ID.eq(publicId))
            .execute()
        return publicId
    }

    private fun save(
        publicId: String,
        revision: Long,
        content: TacticContent,
    ): ResultActionsDsl =
        mockMvc.put("/api/v1/tactics/$publicId") {
            with(member(author))
            with(mockMvc.withCsrf())
            contentType = MediaType.APPLICATION_JSON
            this.content = TacticJson.mapper.writeValueAsString(SaveTacticRequest(revision, content))
        }

    private fun draft(
        publicId: String,
        revision: Long,
        draft: String,
    ) {
        mockMvc
            .put("/api/v1/tactics/$publicId/draft") {
                with(member(author))
                with(mockMvc.withCsrf())
                contentType = MediaType.APPLICATION_JSON
                content = """{"revision":$revision,"draft":$draft}"""
            }.andExpect { status { isOk() } }
    }

    private fun send(
        publicId: String,
        body: String,
        who: RequestPostProcessor,
    ): ResultActionsDsl =
        mockMvc.patch("/api/v1/tactics/$publicId/visibility") {
            with(who)
            with(mockMvc.withCsrf())
            contentType = MediaType.APPLICATION_JSON
            content = body
        }

    private fun change(
        publicId: String,
        visibility: String,
        who: RequestPostProcessor = member(author),
    ): ResultActionsDsl = send(publicId, """{"visibility":"$visibility"}""", who)

    private fun answer(
        result: ResultActionsDsl,
        status: Int = 200,
    ): JsonNode {
        val response = result.andReturn().response
        val body = response.getContentAsString(Charsets.UTF_8)
        assertEquals(status, response.status, body)
        return json.readTree(body)
    }

    private fun refused(
        publicId: String,
        visibility: String,
        vararg paths: String,
    ) {
        val before = row(publicId)
        val body = answer(change(publicId, visibility), status = 400)
        assertEquals("tacticRejected", body["code"].asString())
        assertEquals(
            paths.map { "publishConditionUnmet" to it },
            body["errors"].values().map { it["reason"].asString() to it["path"].asString() },
        )
        assertEquals(before.intoMap(), row(publicId).intoMap())
    }

    private fun read(
        publicId: String,
        who: RequestPostProcessor? = member(author),
    ): JsonNode = answer(mockMvc.get("/api/v1/tactics/$publicId") { who?.let { with(it) } })
}
