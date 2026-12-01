package mollu.archive.tactic

import mollu.archive.jooq.tables.references.TACTICS
import mollu.archive.security.SecurityConfig
import mollu.archive.security.SecurityProblems
import mollu.archive.security.problem
import org.jooq.JSON
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user
import org.springframework.test.web.servlet.get
import org.springframework.test.web.servlet.request.RequestPostProcessor
import tools.jackson.databind.JsonNode
import tools.jackson.databind.json.JsonMapper
import java.time.Instant
import java.time.OffsetDateTime
import java.time.ZoneOffset
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

/**
 * Test 1 (plan step 8, section 7): `GET /me/tactics`, through MockMvc, the security filters and
 * the database. Only the member's own tactics, most recently changed first, ten a page.
 */
class MyTacticApiTest : TacticDbTest() {
    @Autowired
    lateinit var tactics: TacticRepository

    private val json = JsonMapper.builder().build()

    private var author = 0L
    private var other = 0L

    @BeforeEach
    fun insertMembers() {
        author = insertMember("my-tactics-author")
        other = insertMember("my-tactics-other")
    }

    @Test
    fun `a member gets only their own tactics, most recently changed first, ten a page`() {
        // 23 of the author's, each changed a minute after the one before; two of another member's
        // in between, which must not show.
        val base = OffsetDateTime.of(2026, 3, 1, 0, 0, 0, 0, ZoneOffset.UTC)
        val mine =
            (0 until 23).map { i ->
                val publicId = insert(author, title = "택틱$i")
                setUpdatedAt(publicId, base.plusMinutes(i.toLong()))
                publicId
            }
        repeat(2) { i -> setUpdatedAt(insert(other, title = "남의 택틱$i"), base.plusMinutes(10L + i)) }
        val newestFirst = mine.reversed()

        val first = page(null)
        assertEquals(1, first["page"].intValue())
        assertEquals(3, first["totalPages"].intValue())
        assertEquals(23, first["totalCount"].intValue())
        assertEquals(newestFirst.take(10), ids(first))
        assertEquals(first, page("1"))
        assertEquals(newestFirst.subList(10, 20), ids(page("2")))

        val last = page("3")
        assertEquals(newestFirst.takeLast(3), ids(last))
        assertEquals(3, last["page"].intValue())

        // Past the last page: no items, the same counts.
        val past = page("4")
        assertEquals(emptyList(), ids(past))
        assertEquals(4, past["page"].intValue())
        assertEquals(3, past["totalPages"].intValue())
        assertEquals(23, past["totalCount"].intValue())
        assertEquals(emptyList(), ids(page("2147483647")))
    }

    @Test
    fun `the same time is ordered by the newer row first`() {
        val at = OffsetDateTime.of(2026, 3, 1, 0, 0, 0, 0, ZoneOffset.UTC)
        val older = insert(author)
        val newer = insert(author)
        setUpdatedAt(older, at)
        setUpdatedAt(newer, at)
        assertEquals(listOf(newer, older), ids(page(null)))
    }

    @Test
    fun `an item has the list's fields, the hidden mark and the draft mark, and no document`() {
        val publicId = insert(author, title = "보이는 제목")
        val updatedAt = OffsetDateTime.of(2026, 3, 2, 1, 2, 3, 456_000, ZoneOffset.UTC)
        setUpdatedAt(publicId, updatedAt)
        setVisibility(publicId, Visibility.LINK)
        hide(publicId)
        dsl
            .update(TACTICS)
            .set(TACTICS.DRAFT, JSON.valueOf("""{"half":true}"""))
            .set(TACTICS.DRAFT_SAVED_AT, updatedAt)
            .where(TACTICS.PUBLIC_ID.eq(publicId))
            .execute()

        val item = page(null)["items"][0]
        assertEquals(
            setOf(
                "publicId",
                "title",
                "boss",
                "content",
                "difficulty",
                "terrain",
                "armorType",
                "visibility",
                "hidden",
                "hasDraft",
                "updatedAt",
            ),
            item.properties().map { it.key }.toSet(),
        )
        assertEquals(publicId, item["publicId"].stringValue())
        assertEquals("보이는 제목", item["title"].stringValue())
        assertEquals(json.readTree("""{"key":"alpha","name":"보스 alpha"}"""), item["boss"])
        assertEquals("total_assault", item["content"].stringValue())
        assertEquals("insane", item["difficulty"].stringValue())
        assertEquals("link", item["visibility"].stringValue())
        assertTrue(item["hidden"].booleanValue())
        assertTrue(item["hasDraft"].booleanValue())
        assertEquals(updatedAt.toInstant(), Instant.parse(item["updatedAt"].stringValue()))

        val plain = insert(author)
        val plainItem = page(null)["items"].values().single { it["publicId"].stringValue() == plain }
        assertFalse(plainItem["hidden"].booleanValue())
        assertFalse(plainItem["hasDraft"].booleanValue())
        assertEquals("private", plainItem["visibility"].stringValue())
    }

    @Test
    fun `a stored document that no longer reads does not stop the list`() {
        val publicId = insert(author)
        // A document the strict mapper refuses (an unknown property).
        dsl
            .update(TACTICS)
            .set(TACTICS.DOCUMENT, JSON.valueOf("""{"schemaVersion":1,"parties":[],"extra":1}"""))
            .where(TACTICS.PUBLIC_ID.eq(publicId))
            .execute()
        assertEquals(listOf(publicId), ids(page(null)))
    }

    @Test
    fun `a member without tactics gets no pages`() {
        insert(other)
        val empty = page(null)
        assertEquals(emptyList(), ids(empty))
        assertEquals(1, empty["page"].intValue())
        assertEquals(0, empty["totalPages"].intValue())
        assertEquals(0, empty["totalCount"].intValue())
    }

    @Test
    fun `a page that is not a whole number of at least 1 is 400 invalidPage`() {
        for (bad in listOf("0", "-1", "abc", "1.5", "", " 1", "+1", "1e2", "99999999999")) {
            mockMvc
                .get("/api/v1/me/tactics") {
                    with(member(author))
                    param("page", bad)
                }.andExpect {
                    problem(400, "invalidPage")
                    jsonPath("$.detail") { value("The page is not a whole number of at least 1.") }
                }
        }
    }

    @Test
    fun `a visitor gets 401`() {
        mockMvc.get("/api/v1/me/tactics").andExpect { problem(401, SecurityProblems.UNAUTHENTICATED) }
    }

    // ---- helpers ----

    private fun member(id: Long): RequestPostProcessor = user(id.toString()).roles(SecurityConfig.MEMBER)

    private fun insert(
        authorId: Long,
        title: String = "",
    ): String {
        val tactic = newTactic(authorId)
        tactic.title = title
        return tactics.saveAndFlush(tactic).publicId
    }

    private fun setUpdatedAt(
        publicId: String,
        at: OffsetDateTime,
    ) {
        dsl
            .update(TACTICS)
            .set(TACTICS.UPDATED_AT, at)
            .where(TACTICS.PUBLIC_ID.eq(publicId))
            .execute()
    }

    private fun page(page: String?): JsonNode =
        json.readTree(
            mockMvc
                .get("/api/v1/me/tactics") {
                    with(member(author))
                    page?.let { param("page", it) }
                }.andExpect { status { isOk() } }
                .andReturn()
                .response
                .getContentAsString(Charsets.UTF_8),
        )

    private fun ids(page: JsonNode): List<String> = page["items"].values().map { it["publicId"].stringValue() }
}
