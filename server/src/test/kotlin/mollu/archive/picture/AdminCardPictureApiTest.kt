package mollu.archive.picture

import mollu.archive.account.TEST_ADMIN_SUBJECT
import mollu.archive.jooq.tables.references.CARD_PICTURES
import mollu.archive.jooq.tables.references.MODERATION_ACTIONS
import mollu.archive.jooq.tables.references.TACTICS
import mollu.archive.security.SecurityConfig
import mollu.archive.security.withCsrf
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.springframework.http.MediaType
import org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user
import org.springframework.test.web.servlet.ResultActionsDsl
import org.springframework.test.web.servlet.post
import org.springframework.test.web.servlet.request.RequestPostProcessor
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

/**
 * 그림 지우기 (Step 14b; card pictures plan 8, PR 7; spec 6.2 `moderation_actions`, 7, 8; design
 * standard 54): an admin finds a picture by its address whatever the tactic's visibility, sees only
 * its thumbnail, the tactic's public ID and the family's size, and removes it with its family by ID.
 */
class AdminCardPictureApiTest : CardPictureDbTest() {
    private var adminId = 0L
    private var author = 0L
    private lateinit var publicId: String
    private var tacticId = 0L

    @BeforeEach
    fun setUp() {
        dsl.deleteFrom(MODERATION_ACTIONS).execute()
        adminId = insertMember(TEST_ADMIN_SUBJECT, role = "admin")
        author = insertMember("admin-pictures-author")
        // A private tactic: the admin cannot read it, and finds its picture all the same.
        publicId = createTactic(author)
        tacticId = tacticId(publicId)
    }

    private fun admin(): RequestPostProcessor =
        user(adminId.toString()).roles(SecurityConfig.MEMBER, SecurityConfig.ADMIN)

    private fun send(
        path: String,
        content: String,
        who: RequestPostProcessor = admin(),
        csrf: Boolean = true,
    ): ResultActionsDsl =
        mockMvc.post("/api/v1/admin/card-pictures/$path") {
            with(who)
            if (csrf) with(mockMvc.withCsrf())
            contentType = MediaType.APPLICATION_JSON
            this.content = content
        }

    private fun find(url: String) = send("find-by-address", json.writeValueAsString(mapOf("url" to url)))

    private fun remove(pictureId: String) = send("remove", json.writeValueAsString(mapOf("pictureId" to pictureId)))

    private fun found(url: String) = body(find(url).andExpect { status { isOk() } }.andReturn().response)

    private fun problemCode(actions: ResultActionsDsl): String = body(actions.andReturn().response)["code"].asString()

    @Test
    fun `a find by the large or the thumbnail address shows only the picture, the tactic's ID and the family size`() {
        val id = insertPicture(tacticId, author, state = "attached")
        val row = row(id)
        for (url in listOf("/images/${row.storageKey}", "/images/${row.thumbKey}")) {
            val answer = found(url)
            assertEquals(
                setOf("pictureId", "thumbUrl", "url", "tacticPublicId", "familySize"),
                answer.propertyNames().toSet(),
            )
            assertEquals(id, answer["pictureId"].asString())
            assertEquals("/images/${row.thumbKey}", answer["thumbUrl"].asString())
            assertEquals("/images/${row.storageKey}", answer["url"].asString())
            assertEquals(publicId, answer["tacticPublicId"].asString())
            assertEquals(1, answer["familySize"].asInt())
        }
        // An absolute address of the site, as a browser's address bar gives it, is the same.
        assertEquals(id, found("https://mollu.example/images/${row.storageKey}")["pictureId"].asString())
        // The find changes nothing.
        assertEquals("attached", row(id).state)
        assertEquals(0, dsl.fetchCount(MODERATION_ACTIONS))
    }

    @Test
    fun `a picture not attached yet has no tactic ID`() {
        val id = insertPicture(tacticId, author)
        assertTrue(found("/images/${row(id).storageKey}")["tacticPublicId"].isNull)
    }

    @Test
    fun `an address that is no card picture's is notPictureAddress, an unknown or removed one pictureNotFound`() {
        for (url in listOf("", "not a url", "/images/students/icon.webp", "https://elsewhere.example/x.webp")) {
            assertEquals("notPictureAddress", problemCode(find(url).andExpect { status { isBadRequest() } }), url)
        }
        val gone = insertPicture(tacticId, author, state = "removed", removedReason = "deleted")
        for (key in listOf("user/card-pictures/${"0".repeat(32)}.webp", row(gone).storageKey!!)) {
            assertEquals("pictureNotFound", problemCode(find("/images/$key").andExpect { status { isNotFound() } }))
        }
    }

    @Test
    fun `a removal takes the family, by source and by hash, writes the jobs and one log line`() {
        val first = insertPicture(tacticId, author, state = "attached", sha256 = "b".repeat(64))
        val forkTactic = tacticId(createTactic(insertMember("admin-pictures-forker")))
        val copy = insertPicture(forkTactic, null, state = "attached", sourceId = first, sha256 = "b".repeat(64))
        // The same bytes uploaded again by someone: no source link, the same hash.
        val again = insertPicture(forkTactic, null, sha256 = "b".repeat(64))
        val other = insertPicture(tacticId, author, state = "attached", sha256 = "c".repeat(64))

        assertEquals(3, found("/images/${row(copy).thumbKey}")["familySize"].asInt())
        remove(copy).andExpect {
            status { isOk() }
            jsonPath("$.removed") { value(3) }
        }
        for (id in listOf(first, copy, again)) {
            val row = row(id)
            assertEquals("removed", row.state)
            assertEquals("admin", row.removedReason)
            assertFalse(stored(row.storageKey!!), "the local store deletes at once")
        }
        assertEquals("attached", row(other).state)
        assertEquals(setOf(first, copy, again).map { "$it.delete.job" }.toSet(), jobs())

        val log = dsl.selectFrom(MODERATION_ACTIONS).fetchSingle()
        assertEquals(adminId, log.adminId)
        assertEquals("tactic", log.targetKind)
        assertEquals(forkTactic, log.targetId)
        val title = dsl.fetchValue(TACTICS.TITLE, TACTICS.ID.eq(forkTactic))
        assertEquals("${dsl.fetchValue(TACTICS.PUBLIC_ID, TACTICS.ID.eq(forkTactic))} $title", log.targetText)
        assertEquals("removeCardPicture", log.action)
        assertEquals("family 3", log.reason)

        // Removed: a second find and a second removal say not found.
        assertEquals("pictureNotFound", problemCode(find("/images/${row(first).storageKey}")))
        assertEquals("pictureNotFound", problemCode(remove(first).andExpect { status { isNotFound() } }))
    }

    @Test
    fun `a copy that appears while the family is being removed is removed too`() {
        val first = insertPicture(tacticId, author, state = "attached", sha256 = "d".repeat(64))
        val forkTactic = tacticId(createTactic(insertMember("admin-pictures-late-forker")))
        // A fork committed after the first removal statement: here a trigger adds the copy once,
        // right after that statement, so only a later statement of the removal sees it.
        dsl.execute(
            """
            create function add_late_copy() returns trigger language plpgsql as ${'$'}body${'$'}
            begin
              if not exists (select 1 from card_pictures where id = 'p_1a7e1a7e1a7e1a7e') then
                insert into card_pictures (id, tactic_id, storage_key, thumb_key, content_sha256,
                    source_picture_id, width, height, bytes, state, stored_at, created_at, attached_at)
                  values ('p_1a7e1a7e1a7e1a7e', $forkTactic, 'user/card-pictures/1a7e.webp',
                    'user/card-pictures/thumb/1a7e.webp', '${"d".repeat(64)}', '$first', 40, 30, 1000,
                    'attached', now(), now(), now());
              end if;
              return null;
            end ${'$'}body${'$'};
            create trigger late_copy after update on card_pictures
              for each statement execute function add_late_copy();
            """.trimIndent(),
        )
        try {
            remove(first).andExpect {
                status { isOk() }
                jsonPath("$.removed") { value(2) }
            }
        } finally {
            dsl.execute("drop trigger late_copy on card_pictures; drop function add_late_copy();")
        }
        assertEquals("removed", row(first).state)
        val late = row("p_1a7e1a7e1a7e1a7e")
        assertEquals("removed", late.state)
        assertEquals("admin", late.removedReason)
        assertEquals("family 2", dsl.selectFrom(MODERATION_ACTIONS).fetchSingle().reason)
    }

    @Test
    fun `a picture not attached yet is logged with no target`() {
        val id = insertPicture(tacticId, author)
        remove(id).andExpect { status { isOk() } }
        val log = dsl.selectFrom(MODERATION_ACTIONS).fetchSingle()
        assertNull(log.targetKind)
        assertNull(log.targetId)
        assertEquals("(첨부 전 그림)", log.targetText)
        assertEquals("family 1", log.reason)
    }

    @Test
    fun `members, visitors and requests without CSRF are refused`() {
        val id = insertPicture(tacticId, author, state = "attached")
        val url = json.writeValueAsString(mapOf("url" to "/images/${row(id).storageKey}"))
        send("find-by-address", url, who = member(author)).andExpect { status { isForbidden() } }
        mockMvc
            .post("/api/v1/admin/card-pictures/find-by-address") {
                with(mockMvc.withCsrf())
                contentType = MediaType.APPLICATION_JSON
                content = url
            }.andExpect { status { isUnauthorized() } }
        send("remove", json.writeValueAsString(mapOf("pictureId" to id)), csrf = false)
            .andExpect { status { isForbidden() } }
        assertEquals("attached", row(id).state)
        assertEquals(0, dsl.fetchCount(CARD_PICTURES, CARD_PICTURES.STATE.eq("removed")))
    }
}
