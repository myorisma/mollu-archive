package mollu.archive.tactic

import mollu.archive.jooq.tables.references.TACTICS
import mollu.archive.security.FAKE_SUBJECT_PREFIX
import mollu.archive.security.GoogleLoginTest
import mollu.archive.security.TestBrowser
import org.jooq.JSON
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.springframework.boot.test.system.CapturedOutput
import java.time.ZoneOffset
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

/**
 * A stored document or draft that no longer reads back, through the real server (Tomcat), not
 * MockMvc: Tomcat is what logs a 500 with its exception and the whole cause chain.
 * The single read, the edit read (JPA), the fork and the public
 * list each meet a document with marker texts in a memo, an unknown property's name and its
 * value; the edit read also meets a draft past the parser's nesting limit. Nothing of them may be
 * anywhere in the captured output, and the log says which tactic (where known), the kind of the
 * error and the masked path.
 */
class TacticStoredJsonLogTest : GoogleLoginTest() {
    private lateinit var browser: TestBrowser

    @BeforeEach
    fun prepare() {
        // The tactic tables as TacticDbTest leaves them: the run's schema is shared.
        dsl.execute(
            "truncate tactics, tactic_parties, tactic_party_members, gimmicks, season_armor_types, seasons, " +
                "boss_terrains, bosses, students restart identity cascade",
        )
        TacticTestData.insert(dsl)
        setSignupOpen(true)
        browser = browser()
        browser.logInWithGoogle("${FAKE_SUBJECT_PREFIX}stored-json-log")
        signUp(browser).let { assertEquals(200, it.status, it.toString()) }
    }

    @Test
    fun `the single read of an unreadable document is a 500 whose log has no content`(output: CapturedOutput) {
        val publicId = brokenTactic()

        val reply = browser.get("/api/v1/tactics/$publicId")

        assertEquals(500, reply.status, reply.toString())
        assertNoMarkers(output, reply.body)
        assertLogged(output, "Unreadable document of tactic $publicId: UnrecognizedPropertyException at $PATH")
    }

    @Test
    fun `the edit read of an unreadable document is a 500 whose log has no content`(output: CapturedOutput) {
        val publicId = brokenTactic()

        val reply = browser.get("/api/v1/tactics/$publicId/edit")

        assertEquals(500, reply.status, reply.toString())
        assertNoMarkers(output, reply.body)
        assertLogged(
            output,
            "Unreadable stored TacticDocument of tactic $publicId: UnrecognizedPropertyException at $PATH",
        )
    }

    @Test
    fun `the save and the draft save of an unreadable document are 500s that name the tactic`(output: CapturedOutput) {
        val publicId = brokenTactic()

        val save = browser.send("PUT", "/api/v1/tactics/$publicId", SAVE_BODY)
        val draft = browser.send("PUT", "/api/v1/tactics/$publicId/draft", """{"revision":0,"draft":{}}""")

        assertEquals(500, save.status, save.toString())
        assertEquals(500, draft.status, draft.toString())
        assertNoMarkers(output, save.body + draft.body)
        val line = "Unreadable stored TacticDocument of tactic $publicId: UnrecognizedPropertyException at $PATH"
        assertEquals(2, output.all.lines().count { line in it && "Servlet.service()" in it }, "two ERROR lines")
    }

    @Test
    fun `a failure whose Jackson message quotes a value leaves the value out`(output: CapturedOutput) {
        // Jackson's message for a wrong code quotes it; the unknown property's message above does not.
        val publicId = brokenTactic(SLOT_DOCUMENT)

        val reply = browser.get("/api/v1/tactics/$publicId")

        assertEquals(500, reply.status, reply.toString())
        assertNoMarkers(output, reply.body)
        assertLogged(
            output,
            "Unreadable document of tactic $publicId: InvalidFormatException at parties[0].members[0].slot",
        )
    }

    @Test
    fun `the edit read of an unreadable draft is a 500 whose log has no content`(output: CapturedOutput) {
        val publicId = create()
        // Deeper than the parser's limit: a draft the API took never is (its body has the limit).
        val deep = "[".repeat(40) + "\"$DRAFT_VALUE_MARKER\"" + "]".repeat(40)
        dsl
            .update(TACTICS)
            .set(TACTICS.DRAFT, JSON.valueOf("""{"$DRAFT_KEY_MARKER":$deep}"""))
            .set(TACTICS.DRAFT_SAVED_AT, clock.now().atOffset(ZoneOffset.UTC))
            .where(TACTICS.PUBLIC_ID.eq(publicId))
            .execute()

        val reply = browser.get("/api/v1/tactics/$publicId/edit")

        assertEquals(500, reply.status, reply.toString())
        assertNoMarkers(output, reply.body)
        assertLogged(output, "Unreadable stored JsonNode of tactic $publicId: StreamConstraintsException at (root)")
    }

    @Test
    fun `the fork of an unreadable document is a 500 whose log has no content, and makes nothing`(
        output: CapturedOutput,
    ) {
        // The member forks their own public tactic: readable and not hidden, so the document is read.
        val publicId = brokenTactic()
        val tactics = dsl.fetchCount(TACTICS)

        val reply = browser.send("POST", "/api/v1/tactics/$publicId/fork")

        assertEquals(500, reply.status, reply.toString())
        assertEquals(tactics, dsl.fetchCount(TACTICS), "the fork's insert comes after the read")
        assertNoMarkers(output, reply.body)
        assertLogged(output, "Unreadable document of tactic $publicId: UnrecognizedPropertyException at $PATH")
    }

    @Test
    fun `the list keeps its page and logs the unreadable document without its content`(output: CapturedOutput) {
        val publicId = brokenTactic()

        val reply = browser.get("/api/v1/tactics")

        assertEquals(200, reply.status, reply.toString())
        assertEquals(listOf(publicId), reply.json["items"].values().map { it["publicId"].asString() })
        assertNoMarkers(output, reply.body)
        assertLogged(
            output,
            "Unreadable document of tactic $publicId: UnrecognizedPropertyException at $PATH; " +
                "its card preview is left empty",
        )
    }

    // ---- helpers ----

    private fun create(): String {
        val reply = browser.send("POST", "/api/v1/tactics", CREATE_BODY)
        assertEquals(201, reply.status, reply.toString())
        return reply.json["publicId"].asString()
    }

    /**
     * A public tactic storing [document]; the default fails at its second step, a card with an unknown
     * item. Its public id starts with "eyJ", as a random one now and then does: the log names it, and
     * that is no leak.
     */
    private fun brokenTactic(document: String = BROKEN_DOCUMENT): String {
        val publicId = EYJ_PUBLIC_ID
        dsl
            .update(TACTICS)
            .set(TACTICS.PUBLIC_ID, publicId)
            .where(TACTICS.PUBLIC_ID.eq(create()))
            .execute()
        val now = clock.now().atOffset(ZoneOffset.UTC)
        dsl
            .update(TACTICS)
            .set(TACTICS.DOCUMENT, JSON.valueOf(document))
            .set(TACTICS.VISIBILITY, Visibility.PUBLIC.code)
            .set(TACTICS.PUBLISHED_AT, now)
            .where(TACTICS.PUBLIC_ID.eq(publicId))
            .execute()
        return publicId
    }

    /** Neither the log (all of it, with Tomcat's cause chains) nor the answer quotes the document. */
    private fun assertNoMarkers(
        output: CapturedOutput,
        body: String,
    ) {
        for (marker in MARKERS) {
            assertFalse(marker in output.all, "the log has \"$marker\"")
            assertFalse(marker in body, "the answer has \"$marker\"")
        }
    }

    private fun assertLogged(
        output: CapturedOutput,
        text: String,
    ) {
        assertTrue(output.all.lines().any { text in it }, "no log line with \"$text\"")
    }

    private companion object {
        const val CREATE_BODY =
            """{"bossKey":"alpha","content":"total_assault","terrain":"outdoor","armorType":"heavy","difficulty":"insane"}"""

        /** 22 base64url characters, as a random public id, that start like base64url JSON. */
        const val EYJ_PUBLIC_ID = "eyJicm9rZW4tc3RvcmVkLQ"

        const val MEMO_MARKER = "memo-marker-text"
        const val NAME_MARKER = "leakMarkerName"
        const val VALUE_MARKER = "leak-marker-text"
        const val DRAFT_KEY_MARKER = "draftMarkerKey"
        const val DRAFT_VALUE_MARKER = "draft-marker-text"
        const val SLOT_MARKER = "slot-marker-value"
        val MARKERS = listOf(MEMO_MARKER, NAME_MARKER, VALUE_MARKER, DRAFT_KEY_MARKER, DRAFT_VALUE_MARKER, SLOT_MARKER)

        /** Fails at the first member's slot, a code nobody wrote; the steps read (jsonb puts them first). */
        val SLOT_DOCUMENT =
            """
            {"schemaVersion":2,"parties":[{"members":[{"slot":"$SLOT_MARKER","studentId":10001,"assist":false}],
             "startSkills":[],"steps":[{"kind":"card","id":"s1","timing":{"type":"none"},"blocks":[],
             "memo":"$MEMO_MARKER"}]}]}
            """.trimIndent()

        /** A valid save of an empty document: the stored one fails when the row is loaded, first. */
        const val SAVE_BODY =
            """{"revision":0,"tactic":{"title":"","description":"","bossKey":"alpha","content":"total_assault",""" +
                """"terrain":"outdoor","armorType":"heavy","difficulty":"insane","document":{"schemaVersion":2,""" +
                """"parties":[]}}}"""

        /** Where [BROKEN_DOCUMENT] fails: the unknown name is masked. */
        const val PATH = "parties[0].steps[1].*"

        val BROKEN_DOCUMENT =
            """
            {"schemaVersion":2,"parties":[{"members":[{"slot":"striker1","studentId":10001,"assist":false}],
             "startSkills":[],"steps":[
              {"kind":"divider","id":"s1","label":"시작"},
              {"kind":"card","id":"s2","timing":{"type":"none"},"blocks":[],"memo":"$MEMO_MARKER",
               "$NAME_MARKER":"$VALUE_MARKER"}]}]}
            """.trimIndent()
    }
}
