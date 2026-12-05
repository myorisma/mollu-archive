package mollu.archive.tactic

import mollu.archive.jooq.tables.references.TACTICS
import mollu.archive.security.Viewer
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import tools.jackson.databind.json.JsonMapper
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNotNull
import kotlin.test.assertNull

/**
 * [TacticService.discardDraft] on its own (spec 8 `DELETE /tactics/{publicId}/draft`, 2026-12-06):
 * the draft and its time go together and the revision rises by one; with no draft nothing is
 * written; an old revision is a conflict either way; only the author discards. TacticApiTest
 * covers the same through HTTP and the security filters.
 */
class TacticDraftDiscardServiceTest : TacticDbTest() {
    @Autowired
    lateinit var service: TacticService

    @Autowired
    lateinit var tactics: TacticRepository

    private val json = JsonMapper.builder().build()

    @Test
    fun `the author's discard empties the draft and its time and raises the revision`() {
        val author = insertMember("discard-author")
        val tactic = tactics.saveAndFlush(newTactic(author))
        val drafted = service.saveDraft(tactic.publicId, viewer(author), draftBody(0))
        assertEquals(1L, drafted.revision)

        val discarded = service.discardDraft(tactic.publicId, viewer(author), 1)

        assertEquals(2L, discarded.revision)
        val row = dsl.fetchOne(TACTICS, TACTICS.ID.eq(tactic.id))
        assertNotNull(row)
        assertNull(row.draft)
        assertNull(row.draftSavedAt)
        assertEquals(2L, row.revision)
    }

    @Test
    fun `a discard with no draft writes nothing and answers the current revision`() {
        val author = insertMember("discard-empty")
        val tactic = tactics.saveAndFlush(newTactic(author))

        assertEquals(0L, service.discardDraft(tactic.publicId, viewer(author), 0).revision)
        assertEquals(0L, service.discardDraft(tactic.publicId, viewer(author), 0).revision)
        assertEquals(0L, dsl.fetchValue(TACTICS.REVISION, TACTICS.ID.eq(tactic.id)))
    }

    @Test
    fun `an old revision is a conflict with the current one, with a draft and without`() {
        val author = insertMember("discard-stale")
        val tactic = tactics.saveAndFlush(newTactic(author))

        // No draft: the revision is still compared.
        val noDraft = assertFailsWith<TacticException> { service.discardDraft(tactic.publicId, viewer(author), 1) }
        assertEquals(TacticProblemCode.REVISION_CONFLICT, noDraft.code)
        assertEquals(0L, noDraft.currentRevision)

        service.saveDraft(tactic.publicId, viewer(author), draftBody(0))
        val withDraft = assertFailsWith<TacticException> { service.discardDraft(tactic.publicId, viewer(author), 0) }
        assertEquals(TacticProblemCode.REVISION_CONFLICT, withDraft.code)
        assertEquals(1L, withDraft.currentRevision)
        assertNotNull(dsl.fetchValue(TACTICS.DRAFT_SAVED_AT, TACTICS.ID.eq(tactic.id)))
    }

    @Test
    fun `another member gets 404 for a private tactic and 403 for a shared one, a missing tactic 404`() {
        val author = insertMember("discard-owner")
        val other = insertMember("discard-other")
        val tactic = tactics.saveAndFlush(newTactic(author))
        service.saveDraft(tactic.publicId, viewer(author), draftBody(0))

        fun refusal() =
            assertFailsWith<TacticException> { service.discardDraft(tactic.publicId, viewer(other), 1) }.code

        assertEquals(TacticProblemCode.TACTIC_NOT_FOUND, refusal())
        setVisibility(tactic.publicId, Visibility.PUBLIC)
        assertEquals(TacticProblemCode.NOT_AUTHOR, refusal())
        assertEquals(
            TacticProblemCode.TACTIC_NOT_FOUND,
            assertFailsWith<TacticException> {
                service.discardDraft("AAAAAAAAAAAAAAAAAAAAAA", viewer(author), 0)
            }.code,
        )
        assertEquals(1L, dsl.fetchValue(TACTICS.REVISION, TACTICS.ID.eq(tactic.id)))
        assertNotNull(dsl.fetchValue(TACTICS.DRAFT, TACTICS.ID.eq(tactic.id)))
    }

    private fun viewer(memberId: Long) = Viewer(memberId, isAdmin = false)

    private fun draftBody(revision: Long) = SaveDraftRequest(revision, json.readTree("""{"title":"덜 쓴 제목"}"""))
}
