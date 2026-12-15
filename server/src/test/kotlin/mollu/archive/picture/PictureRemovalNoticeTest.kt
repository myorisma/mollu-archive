package mollu.archive.picture

import mollu.archive.account.TEST_ADMIN_SUBJECT
import mollu.archive.jooq.tables.references.TACTICS
import mollu.archive.security.SecurityConfig
import mollu.archive.security.withCsrf
import mollu.archive.tactic.TacticSamples
import mollu.archive.tactic.Visibility
import mollu.archive.tactic.document.TacticDocument
import mollu.archive.tactic.document.TacticJson
import org.jooq.JSON
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.springframework.http.MediaType
import org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user
import org.springframework.test.web.servlet.get
import org.springframework.test.web.servlet.post
import org.springframework.test.web.servlet.request.RequestPostProcessor
import tools.jackson.databind.JsonNode
import java.time.Duration
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

/**
 * The author is told about a removed card picture (spec 11.4 "The author is told", 6.2
 * `card_pictures.removed_note`; design standard 60): for 30 days after an admin removal, the read
 * and edit answers carry `pictureRemovals` for the author and admins, one item per removal, from the
 * rows the saved document still points at, copies included; 내 택틱 carries the count.
 */
class PictureRemovalNoticeTest : CardPictureDbTest() {
    private var adminId = 0L
    private var author = 0L
    private var forker = 0L
    private var reader = 0L
    private lateinit var publicId: String
    private lateinit var forkId: String

    @BeforeEach
    fun setUp() {
        adminId = insertMember(TEST_ADMIN_SUBJECT, role = "admin")
        author = insertMember("removal-author")
        forker = insertMember("removal-forker")
        reader = insertMember("removal-reader")
        publicId = createTactic(author)
        forkId = createTactic(forker)
        setVisibility(publicId, Visibility.PUBLIC)
    }

    private fun admin(): RequestPostProcessor =
        user(adminId.toString()).roles(SecurityConfig.MEMBER, SecurityConfig.ADMIN)

    private fun withPictures(vararg ids: String): TacticDocument =
        TacticSamples.document(
            listOf(TacticSamples.party(steps = ids.mapIndexed { i, id -> TacticSamples.card("s$i", picture = id) })),
        )

    private fun point(
        publicId: String,
        vararg ids: String,
    ) {
        dsl
            .update(TACTICS)
            .set(TACTICS.DOCUMENT, JSON.valueOf(TacticJson.mapper.writeValueAsString(withPictures(*ids))))
            .where(TACTICS.PUBLIC_ID.eq(publicId))
            .execute()
    }

    private fun removeByAddress(
        pictureId: String,
        reason: String? = null,
    ) {
        mockMvc
            .post("/api/v1/admin/card-pictures/remove") {
                with(admin())
                with(mockMvc.withCsrf())
                contentType = MediaType.APPLICATION_JSON
                content =
                    json.writeValueAsString(
                        mapOf("pictureId" to pictureId, "reason" to reason).filterValues {
                            it !=
                                null
                        },
                    )
            }.andExpect { status { isOk() } }
    }

    private fun read(
        publicId: String,
        who: RequestPostProcessor,
    ): JsonNode =
        body(
            mockMvc
                .get("/api/v1/tactics/$publicId") {
                    with(who)
                }.andExpect { status { isOk() } }
                .andReturn()
                .response,
        )

    private fun removals(node: JsonNode): List<Triple<Int, String, List<String>>> {
        val list = node["pictureRemovals"]
        return (0 until list.size()).map { i ->
            val item = list[i]
            val ids = item["pictureIds"]
            Triple(item["count"].asInt(), item["reason"].asString(), (0 until ids.size()).map { ids[it].asString() })
        }
    }

    @Test
    fun `the author and the copy's author see the removal with its reason, nobody else does`() {
        val first = insertPicture(tacticId(publicId), author, state = "attached", sha256 = "b".repeat(64))
        val copy =
            insertPicture(tacticId(forkId), forker, state = "attached", sourceId = first, sha256 = "b".repeat(64))
        val kept = insertPicture(tacticId(publicId), author, state = "attached", sha256 = "c".repeat(64))
        point(publicId, first, kept)
        point(forkId, copy)

        removeByAddress(first, "초상권 침해")

        val mine = read(publicId, member(author))
        assertEquals(listOf(Triple(1, "초상권 침해", listOf(first))), removals(mine))
        assertTrue(mine["pictureRemovals"][0]["removedAt"].isString)
        assertEquals(listOf(Triple(1, "초상권 침해", listOf(copy))), removals(read(forkId, member(forker))))
        assertEquals(listOf(Triple(1, "초상권 침해", listOf(first))), removals(read(publicId, admin())))
        assertNull(read(publicId, member(reader))["pictureRemovals"], "not for another reader")

        val edit =
            body(
                mockMvc
                    .get("/api/v1/tactics/$publicId/edit") {
                        with(member(author))
                    }.andExpect { status { isOk() } }
                    .andReturn()
                    .response,
            )
        assertEquals(listOf(Triple(1, "초상권 침해", listOf(first))), removals(edit))

        val item = body(mockMvc.get("/api/v1/me/tactics") { with(member(author)) }.andReturn().response)["items"][0]
        assertEquals(1, item["removedPictures"].asInt())
    }

    @Test
    fun `each removal is its own item, newest first, with the default reason by address`() {
        val a = insertPicture(tacticId(publicId), author, state = "attached", sha256 = "b".repeat(64))
        val b = insertPicture(tacticId(publicId), author, state = "attached", sha256 = "c".repeat(64))
        val c = insertPicture(tacticId(publicId), author, state = "attached", sha256 = "c".repeat(64))
        point(publicId, a, b, c)

        removeByAddress(a, "스팸")
        clock.offset = Duration.ofMinutes(1)
        removeByAddress(b)

        val got = removals(read(publicId, member(author)))
        assertEquals(2, got.size)
        assertEquals(2 to "운영자가 지웠습니다", got[0].first to got[0].second)
        assertEquals(setOf(b, c), got[0].third.toSet())
        assertEquals(Triple(1, "스팸", listOf(a)), got[1])
    }

    @Test
    fun `the notice goes once the document leaves the picture, or after 30 days`() {
        val a = insertPicture(tacticId(publicId), author, state = "attached", sha256 = "b".repeat(64))
        val b = insertPicture(tacticId(publicId), author, state = "attached", sha256 = "c".repeat(64))
        point(publicId, a, b)
        removeByAddress(a, "이유 하나")
        removeByAddress(b, "이유 둘")

        point(publicId, b)
        assertEquals(listOf(Triple(1, "이유 둘", listOf(b))), removals(read(publicId, member(author))))

        clock.offset = Duration.ofDays(30).plusMinutes(1)
        assertEquals(emptyList(), removals(read(publicId, member(author))))
        val item = body(mockMvc.get("/api/v1/me/tactics") { with(member(author)) }.andReturn().response)["items"][0]
        // 0 when none, never left out (spec 8 GET /me/tactics, v1.200).
        assertEquals(0, item["removedPictures"].asInt())
    }
}
