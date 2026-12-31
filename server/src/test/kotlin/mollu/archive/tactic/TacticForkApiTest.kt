package mollu.archive.tactic

import mollu.archive.jooq.tables.records.TacticsRecord
import mollu.archive.jooq.tables.references.TACTICS
import mollu.archive.jooq.tables.references.TACTIC_LIKES
import mollu.archive.jooq.tables.references.TACTIC_PARTIES
import mollu.archive.jooq.tables.references.TACTIC_PARTY_MEMBERS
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
import org.springframework.test.web.servlet.delete
import org.springframework.test.web.servlet.get
import org.springframework.test.web.servlet.post
import org.springframework.test.web.servlet.put
import org.springframework.test.web.servlet.request.RequestPostProcessor
import tools.jackson.databind.JsonNode
import tools.jackson.databind.json.JsonMapper
import java.time.Duration
import java.time.ZoneOffset
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

/**
 * Step 11, test 6: `POST /tactics/{publicId}/fork` and the read's link to the original (plan
 * sections 6.1 and 6.2), through MockMvc, the security filters and the database.
 */
class TacticForkApiTest : TacticDbTest() {
    @Autowired
    lateinit var tactics: TacticRepository

    private val json = JsonMapper.builder().build()

    private var author = 0L
    private var other = 0L
    private var admin = 0L

    @BeforeEach
    fun insertMembers() {
        author = insertMember("fork-author")
        other = insertMember("fork-other")
        admin = insertMember("fork-admin", role = "admin")
    }

    // ---- what is copied ----

    @Test
    fun `a fork copies the content and the boss conditions, not the score, the time, the draft or the reactions`() {
        val source = savedTactic(full = true)
        setVisibility(source, Visibility.PUBLIC)
        draft(source, revision = 1, """{"tactic":{"title":"초안"}}""")
        react(source, listOf(author, other))
        val before = row(source)

        val at = clock.freeze().plus(Duration.ofHours(1))
        clock.offset = Duration.ofHours(1)
        val response = fork(source, member(other)).andReturn().response
        assertEquals(201, response.status, response.getContentAsString(Charsets.UTF_8))
        val answer = json.readTree(response.getContentAsString(Charsets.UTF_8))
        val forkId = answer["publicId"].asString()
        assertEquals("/api/v1/tactics/$forkId", response.getHeader("Location"))
        assertEquals(0, answer["revision"].asInt())
        assertNotEquals(source, forkId)
        assertTrue(TacticService.isPublicId(forkId), forkId)

        val fork = row(forkId)
        val copied =
            listOf(
                TACTICS.TITLE,
                TACTICS.DESCRIPTION,
                TACTICS.BOSS_KEY,
                TACTICS.CONTENT,
                TACTICS.TERRAIN,
                TACTICS.ARMOR_TYPE,
                TACTICS.DIFFICULTY,
                TACTICS.SEASON_ID,
                TACTICS.VIDEO_URL,
                TACTICS.DOCUMENT_SCHEMA_VERSION,
            )
        for (column in copied) {
            assertEquals(before.get(column), fork.get(column), column.name)
            assertTrue(fork.get(column) != null, "${column.name} is set in the sample, so the copy shows")
        }
        assertEquals(document(before), document(fork))
        // Not copied, and a new tactic's own values.
        assertNull(fork.score)
        assertNull(fork.clearTime)
        assertNull(fork.draft)
        assertNull(fork.draftSavedAt)
        assertNull(fork.hiddenAt)
        assertNull(fork.publishedAt)
        assertEquals("private", fork.visibility)
        assertEquals(true, fork.isFork)
        assertEquals(before.id, fork.forkedFromId)
        assertEquals(other, fork.authorId)
        assertEquals(0L, fork.revision)
        assertEquals(at, fork.createdAt!!.toInstant())
        assertEquals(at, fork.updatedAt!!.toInstant())
        assertEquals(0, dsl.fetchCount(TACTIC_LIKES, TACTIC_LIKES.TACTIC_ID.eq(fork.id)))
        // The party summary, as a save of the same document writes it.
        assertEquals(summary(before.id!!), summary(fork.id!!))
        assertTrue(summary(fork.id!!).isNotEmpty())

        // The source is as it was, its reactions included.
        assertEquals(before.intoMap(), row(source).intoMap())
        assertEquals(2, dsl.fetchCount(TACTIC_LIKES, TACTIC_LIKES.TACTIC_ID.eq(before.id)))

        // The fork reads as the new member's private fork, with its original.
        val read = read(forkId, member(other))
        assertTrue(read["mine"].asBoolean())
        assertTrue(read["isFork"].asBoolean())
        assertEquals("private", read["visibility"].asString())
        assertEquals(0, read["likeCount"].asInt())
        assertFalse(read["liked"].asBoolean())
        assertFalse(read.has("bookmarked"))
        assertEquals(
            json.readTree("""{"available":true,"publicId":"$source","title":"제목"}"""),
            read["forkedFrom"],
        )
        assertTrue(read["tactic"]["score"].isNull)
        // Nothing is added to the copy: no 원작자 field and the description as it was (spec 11.1).
        assertFalse(read["tactic"].has("originalAuthor"))
        assertEquals("설명", read["tactic"]["description"].asString())
        // The editor opens it: revision 0, no draft.
        mockMvc.get("/api/v1/tactics/$forkId/edit") { with(member(other)) }.andExpect {
            status { isOk() }
            jsonPath("$.revision") { value(0) }
            jsonPath("$.draft") { value(null) }
        }
    }

    @Test
    fun `an old document that the validator refuses today is forked as stored`() {
        // A star of 99 was saved before step 9's ranges: the validator refuses it now.
        val stored =
            TacticSamples.document(
                listOf(
                    TacticSamples.party(
                        listOf(
                            TacticSamples.member(
                                Slot.STRIKER1,
                                TacticTestData.STRIKER_10001,
                                spec = TacticSamples.spec(star = 99),
                            ),
                        ),
                    ),
                ),
            )
        val source = savedTactic()
        dsl
            .update(TACTICS)
            .set(TACTICS.DOCUMENT, JSON.valueOf(TacticJson.mapper.writeValueAsString(stored)))
            .where(TACTICS.PUBLIC_ID.eq(source))
            .execute()
        setVisibility(source, Visibility.LINK)

        val forkId = forked(source, member(other))
        assertEquals(document(row(source)), document(row(forkId)))
        // The summary's rule leaves an out-of-range grade empty, as for the source.
        val members =
            dsl
                .selectFrom(TACTIC_PARTY_MEMBERS)
                .where(TACTIC_PARTY_MEMBERS.TACTIC_ID.eq(row(forkId).id))
                .fetch()
        assertEquals(listOf(TacticTestData.STRIKER_10001), members.map { it.studentId })
        assertEquals(listOf<Short?>(null), members.map { it.grade })

        // The fork's next save checks it.
        mockMvc
            .put("/api/v1/tactics/$forkId") {
                with(member(other))
                with(mockMvc.withCsrf())
                contentType = MediaType.APPLICATION_JSON
                content =
                    TacticJson.mapper.writeValueAsString(
                        SaveTacticRequest(0, TacticSamples.content(document = stored)),
                    )
            }.andExpect { problem(400, "tacticRejected") }
    }

    @Test
    fun `a document stored without 시작 체력 is forked as stored (Q17)`() {
        val stored = TacticSamples.document(listOf(TacticSamples.party(startHp = null)))
        val source = savedTactic()
        dsl
            .update(TACTICS)
            .set(TACTICS.DOCUMENT, JSON.valueOf(TacticJson.mapper.writeValueAsString(stored)))
            .where(TACTICS.PUBLIC_ID.eq(source))
            .execute()
        setVisibility(source, Visibility.LINK)

        val forkId = forked(source, member(other))
        assertEquals(document(row(source)), document(row(forkId)))
        assertFalse(document(row(forkId)).toString().contains("startHp"))
    }

    /** Spec 6.3 "Clear time per party", "Duplicate": like the cover's clear time, not copied. */
    @Test
    fun `a fork leaves out every party's clear time`() {
        val withTime = TacticSamples.party().copy(clearTime = "1:39.966")
        val stored = TacticSamples.document(listOf(withTime, TacticSamples.emptyParty().copy(clearTime = "02:41.500")))
        val source = savedTactic()
        dsl
            .update(TACTICS)
            .set(TACTICS.DOCUMENT, JSON.valueOf(TacticJson.mapper.writeValueAsString(stored)))
            .where(TACTICS.PUBLIC_ID.eq(source))
            .execute()
        setVisibility(source, Visibility.LINK)

        val forkId = forked(source, member(other))
        val expected = stored.copy(parties = stored.parties.map { it.copy(clearTime = null) })
        assertEquals(json.readTree(TacticJson.mapper.writeValueAsString(expected)), document(row(forkId)))
        assertTrue(document(row(source)).toString().contains("1:39.966"), "the source keeps its times")
    }

    @Test
    fun `the fork of a fork has the fork as its original`() {
        val source = savedTactic()
        setVisibility(source, Visibility.PUBLIC)
        val first = forked(source, member(other))
        setVisibility(first, Visibility.PUBLIC)
        val second = forked(first, member(author))
        assertEquals(row(first).id, row(second).forkedFromId)
        assertEquals(first, read(second, member(author))["forkedFrom"]["publicId"].asString())
    }

    // ---- who may fork ----

    @Test
    fun `a member forks what they may read and is not hidden - 404 when unreadable, 403 when hidden`() {
        val adminLogin = user(admin.toString()).roles(SecurityConfig.MEMBER, SecurityConfig.ADMIN)
        val source = savedTactic()

        // Private: only its author reads it, and forks it.
        refused(source, member(other), 404, "tacticNotFound")
        refused(source, adminLogin, 404, "tacticNotFound")
        forked(source, member(author))

        for (visibility in listOf(Visibility.LINK, Visibility.PUBLIC)) {
            setVisibility(source, visibility)
            forked(source, member(other))
            forked(source, adminLogin)
        }

        // Hidden: the author and an admin still read it, but may not fork it; anyone else does not
        // see it at all.
        hide(source)
        refused(source, member(author), 403, "tacticHidden")
        refused(source, adminLogin, 403, "tacticHidden")
        refused(source, member(other), 404, "tacticNotFound")

        refused("AAAAAAAAAAAAAAAAAAAAAA", member(other), 404, "tacticNotFound")
        refused("x", member(other), 404, "tacticNotFound")
    }

    @Test
    fun `a visitor and a request without the token are refused before the service`() {
        val source = savedTactic()
        setVisibility(source, Visibility.PUBLIC)
        val count = dsl.fetchCount(TACTICS)
        mockMvc
            .post("/api/v1/tactics/$source/fork") { with(mockMvc.withCsrf()) }
            .andExpect { problem(401, SecurityProblems.UNAUTHENTICATED) }
        mockMvc
            .post("/api/v1/tactics/$source/fork") { with(member(other)) }
            .andExpect { problem(403, SecurityProblems.CSRF) }
        assertEquals(count, dsl.fetchCount(TACTICS))
    }

    // ---- the link to the original ----

    @Test
    fun `the original's ID shows when it is public and not hidden, or to its author, and to nobody else`() {
        val adminLogin = user(admin.toString()).roles(SecurityConfig.MEMBER, SecurityConfig.ADMIN)
        val source = savedTactic()
        setVisibility(source, Visibility.PUBLIC)
        val fork = forked(source, member(other))
        // Shared by link, so that every viewer below reads the fork itself.
        setVisibility(fork, Visibility.LINK)
        val viewers =
            listOf(
                "visitor" to null,
                "fork's author" to member(other),
                "original's author" to member(author),
                "admin" to adminLogin,
            )

        fun assertShown(
            case: String,
            shown: Set<String>,
        ) {
            for ((name, who) in viewers) {
                val body = readText(fork, who)
                val forkedFrom = json.readTree(body)["forkedFrom"]
                if (name in shown) {
                    assertEquals(
                        json.readTree("""{"available":true,"publicId":"$source","title":"제목"}"""),
                        forkedFrom,
                        "$case, $name",
                    )
                } else {
                    assertEquals(json.readTree("""{"available":false}"""), forkedFrom, "$case, $name")
                    // Nowhere else in the answer either.
                    assertFalse(source in body, "$case, $name")
                }
            }
        }

        val everyone = viewers.map { it.first }.toSet()
        assertShown("public", everyone)
        setVisibility(source, Visibility.LINK)
        assertShown("link", setOf("original's author"))
        setVisibility(source, Visibility.PRIVATE)
        assertShown("private", setOf("original's author"))
        setVisibility(source, Visibility.PUBLIC)
        hide(source)
        assertShown("public and hidden", setOf("original's author"))

        // Deleted: the database empties forked_from_id; the fork stays a fork.
        mockMvc
            .delete("/api/v1/tactics/$source") {
                with(member(author))
                with(mockMvc.withCsrf())
            }.andExpect { status { isNoContent() } }
        assertNull(row(fork).forkedFromId)
        assertTrue(row(fork).isFork!!)
        assertShown("deleted", emptySet())
    }

    @Test
    fun `a tactic that is no fork has no original`() {
        val source = savedTactic()
        assertTrue(read(source, member(author)).let { it.has("forkedFrom") && it["forkedFrom"].isNull })
    }

    // ---- helpers ----

    private fun member(id: Long): RequestPostProcessor = user(id.toString()).roles(SecurityConfig.MEMBER)

    private fun row(publicId: String): TacticsRecord =
        dsl.selectFrom(TACTICS).where(TACTICS.PUBLIC_ID.eq(publicId)).fetchSingle()

    /** The stored document as a tree: jsonb keeps no key order, so the text may differ. */
    private fun document(row: TacticsRecord): JsonNode = json.readTree(row.document!!.data())

    /** The party summary of a tactic without its id: party, composition, and the members. */
    private fun summary(tacticId: Long): List<List<Any?>> {
        val parties =
            dsl
                .selectFrom(TACTIC_PARTIES)
                .where(TACTIC_PARTIES.TACTIC_ID.eq(tacticId))
                .orderBy(TACTIC_PARTIES.PARTY_NO)
                .fetch()
                .map { listOf(it.partyNo, it.compositionKey) }
        val members =
            dsl
                .selectFrom(TACTIC_PARTY_MEMBERS)
                .where(TACTIC_PARTY_MEMBERS.TACTIC_ID.eq(tacticId))
                .orderBy(TACTIC_PARTY_MEMBERS.PARTY_NO, TACTIC_PARTY_MEMBERS.SLOT)
                .fetch()
                .map { listOf(it.partyNo, it.slot, it.studentId, it.assist, it.grade) }
        return parties + members
    }

    /**
     * A private tactic of [author], saved once through the API: revision 1. With [full] every
     * column a fork copies or leaves is set, so a missing copy shows.
     */
    private fun savedTactic(
        full: Boolean = false,
        document: TacticDocument =
            TacticSamples.document(
                listOf(
                    TacticSamples.party(
                        listOf(
                            TacticSamples.member(
                                Slot.STRIKER1,
                                TacticTestData.STRIKER_10001,
                                spec = TacticSamples.spec(star = 5, weaponStar = 2),
                            ),
                            TacticSamples.member(Slot.SPECIAL1, TacticTestData.SPECIAL_20001, assist = true),
                        ),
                    ),
                ),
            ),
    ): String {
        val publicId = tactics.saveAndFlush(newTactic(author)).publicId
        val content =
            if (full) {
                TacticSamples.content(
                    description = "설명",
                    seasonId = seasons.jpTotalAssault,
                    videoUrl = "https://www.youtube.com/watch?v=abcdefghijk",
                    score = "4006+",
                    clearTime = "03:00.000",
                    document = document,
                )
            } else {
                TacticSamples.content(document = document)
            }
        mockMvc
            .put("/api/v1/tactics/$publicId") {
                with(member(author))
                with(mockMvc.withCsrf())
                contentType = MediaType.APPLICATION_JSON
                this.content = TacticJson.mapper.writeValueAsString(SaveTacticRequest(0, content))
            }.andExpect { status { isOk() } }
        // Times in the past, so that a copy of them would show.
        dsl
            .update(TACTICS)
            .set(TACTICS.CREATED_AT, clock.now().minus(Duration.ofDays(2)).atOffset(ZoneOffset.UTC))
            .set(TACTICS.UPDATED_AT, clock.now().minus(Duration.ofDays(1)).atOffset(ZoneOffset.UTC))
            .where(TACTICS.PUBLIC_ID.eq(publicId))
            .execute()
        return publicId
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

    /** Likes of [members], in SQL. */
    private fun react(
        publicId: String,
        members: List<Long>,
    ) {
        val id = row(publicId).id
        val at = clock.now().atOffset(ZoneOffset.UTC)
        for (memberId in members) {
            dsl
                .insertInto(TACTIC_LIKES)
                .set(TACTIC_LIKES.USER_ID, memberId)
                .set(TACTIC_LIKES.TACTIC_ID, id)
                .set(TACTIC_LIKES.CREATED_AT, at)
                .execute()
        }
    }

    private fun fork(
        publicId: String,
        who: RequestPostProcessor,
    ): ResultActionsDsl =
        mockMvc.post("/api/v1/tactics/$publicId/fork") {
            with(who)
            with(mockMvc.withCsrf())
        }

    /** Forks [publicId] as [who] and gives the fork's public ID. */
    private fun forked(
        publicId: String,
        who: RequestPostProcessor,
    ): String {
        val response = fork(publicId, who).andReturn().response
        val body = response.getContentAsString(Charsets.UTF_8)
        assertEquals(201, response.status, body)
        return json.readTree(body)["publicId"].asString()
    }

    /** Refused with [status] and [code], and no tactic was made. */
    private fun refused(
        publicId: String,
        who: RequestPostProcessor,
        status: Int,
        code: String,
    ) {
        val count = dsl.fetchCount(TACTICS)
        fork(publicId, who).andExpect { problem(status, code) }
        assertEquals(count, dsl.fetchCount(TACTICS))
    }

    private fun readText(
        publicId: String,
        who: RequestPostProcessor?,
    ): String {
        val response = mockMvc.get("/api/v1/tactics/$publicId") { who?.let { with(it) } }.andReturn().response
        val body = response.getContentAsString(Charsets.UTF_8)
        assertEquals(200, response.status, body)
        return body
    }

    private fun read(
        publicId: String,
        who: RequestPostProcessor?,
    ): JsonNode = json.readTree(readText(publicId, who))
}
