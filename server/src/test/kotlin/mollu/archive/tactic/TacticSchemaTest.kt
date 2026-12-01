package mollu.archive.tactic

import mollu.archive.jooq.tables.records.TacticsRecord
import mollu.archive.jooq.tables.references.GIMMICKS
import mollu.archive.jooq.tables.references.TACTICS
import mollu.archive.jooq.tables.references.TACTIC_PARTIES
import mollu.archive.jooq.tables.references.TACTIC_PARTY_MEMBERS
import mollu.archive.jooq.tables.references.USERS
import org.jooq.JSON
import org.jooq.impl.QOM.ForeignKeyRule
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.postgresql.util.PSQLException
import org.postgresql.util.ServerErrorMessage
import java.time.OffsetDateTime
import java.time.ZoneOffset
import kotlin.test.assertEquals
import kotlin.test.assertFails
import kotlin.test.assertNull
import kotlin.test.assertTrue

/**
 * The tactic, party summary and gimmick tables of V5 (plan step 6, section 5; section 9, test 4;
 * the delete rules of spec 6.6 in section 8). It goes through the generated jOOQ code, so a
 * migration the generator cannot read fails the build here.
 */
class TacticSchemaTest : TacticDbTest() {
    private val now: OffsetDateTime = OffsetDateTime.of(2026, 2, 1, 0, 0, 0, 0, ZoneOffset.UTC)

    private var author: Long = 0

    @BeforeEach
    fun insertAuthor() {
        author = insertMember("tactic-author")
    }

    @Test
    fun `the generated code types the documents as JSON and knows the self reference`() {
        assertEquals<Class<*>>(JSON::class.java, TACTICS.DOCUMENT.dataType.type)
        assertEquals<Class<*>>(JSON::class.java, TACTICS.DRAFT.dataType.type)
        assertEquals<Class<*>>(String::class.java, TACTICS.CONTENT.dataType.type)

        val forkKey = TACTICS.references.single { it.fields == listOf(TACTICS.FORKED_FROM_ID) }
        assertEquals(TACTICS, forkKey.key.table)
        assertEquals(ForeignKeyRule.SET_NULL, forkKey.deleteRule)
        assertTrue(TACTICS.checks.any { it.name == "tactics_published_check" })
        // V11 (spec v1.25): the server tag is gone with its check.
        assertTrue(TACTICS.fields().none { it.name == "server_tag" })
        assertTrue(TACTICS.checks.none { it.name == "tactics_server_tag_check" })
    }

    @Test
    fun `a tactic with every optional column filled is accepted`() {
        val id =
            insertTactic {
                seasonId = seasons.globalGrandAssault
                visibility = "public"
                publishedAt = now
                videoUrl = "https://example.com/v"
                originalAuthor = "원작자"
                score = 0
                clearTimeMs = 0
                draft = JSON.valueOf("""{"anything":[1,2]}""")
                draftSavedAt = now
                hiddenAt = now
                hiddenReason = "신고"
            }

        assertEquals(1, dsl.fetchCount(TACTICS, TACTICS.ID.eq(id)))
    }

    @Test
    fun `the check constraints reject codes and combinations outside the rules`() {
        assertRejectedBy("tactics_visibility_check") {
            insertTactic {
                visibility = "secret"
                publishedAt = now // or tactics_published_check would reject it first
            }
        }
        assertRejectedBy("tactics_content_check") { insertTactic { content = "joint_drill" } }
        assertRejectedBy("tactics_difficulty_check") { insertTactic { difficulty = "INSANE" } }
        assertRejectedBy("tactics_draft_pair_check") { insertTactic { draft = JSON.valueOf("{}") } }
        assertRejectedBy("tactics_draft_pair_check") { insertTactic { draftSavedAt = now } }
        assertRejectedBy("tactics_draft_object_check") {
            insertTactic {
                draft = JSON.valueOf("[]")
                draftSavedAt = now
            }
        }
        assertRejectedBy("tactics_schema_version_check") { insertTactic { documentSchemaVersion = 2 } }
        assertRejectedBy("tactics_document_object_check") { insertTactic { document = JSON.valueOf("[]") } }
        assertRejectedBy("tactics_hidden_check") { insertTactic { hiddenReason = "신고" } }
        // Only a public tactic needs a publish time (V9; step 11, section 3.3).
        assertRejectedBy("tactics_published_check") { insertTactic { visibility = "public" } }
        insertTactic { visibility = "link" }
        assertRejectedBy("tactics_score_check") { insertTactic { score = -1 } }
        assertRejectedBy("tactics_clear_time_check") { insertTactic { clearTimeMs = -1 } }
        val original = insertTactic()
        assertRejectedBy("tactics_fork_check") { insertTactic { forkedFromId = original } }
    }

    @Test
    fun `a common gimmick has no category`() {
        assertRejectedBy("gimmicks_common_category_check") {
            dsl
                .insertInto(GIMMICKS)
                .set(GIMMICKS.NAME, "공용")
                .set(GIMMICKS.CATEGORY, "stack")
                .set(GIMMICKS.PLAYER_ACTION, false)
                .set(GIMMICKS.DISPLAY_ORDER, 1)
                .set(GIMMICKS.ACTIVE, true)
                .set(GIMMICKS.CREATED_AT, now)
                .set(GIMMICKS.UPDATED_AT, now)
                .execute()
        }
    }

    @Test
    fun `the public id is unique`() {
        insertTactic { publicId = "same-public-id" }

        assertRejectedBy("tactics_public_id_key") { insertTactic { publicId = "same-public-id" } }
    }

    @Test
    fun `deleting a tactic deletes its party summary and members`() {
        val tactic = insertTactic()
        insertParty(
            tactic,
            1,
            "9001-20001",
            TacticTestData.STRIKER_9001 to "striker1",
            TacticTestData.SPECIAL_20001 to "special1",
        )
        insertParty(tactic, 3, "10001", TacticTestData.STRIKER_10001 to "striker1")

        dsl.deleteFrom(TACTICS).where(TACTICS.ID.eq(tactic)).execute()

        assertEquals(0, dsl.fetchCount(TACTIC_PARTIES))
        assertEquals(0, dsl.fetchCount(TACTIC_PARTY_MEMBERS))
    }

    @Test
    fun `deleting the original keeps the fork, clears its original and keeps it marked as a fork`() {
        val original = insertTactic()
        val fork =
            insertTactic {
                forkedFromId = original
                isFork = true
            }

        dsl.deleteFrom(TACTICS).where(TACTICS.ID.eq(original)).execute()

        val row = dsl.selectFrom(TACTICS).where(TACTICS.ID.eq(fork)).fetchSingle()
        assertNull(row.forkedFromId)
        assertEquals(true, row.isFork)
    }

    @Test
    fun `deleting a member deletes its tactics and their summaries`() {
        val tactic = insertTactic()
        insertParty(tactic, 1, "10001", TacticTestData.STRIKER_10001 to "striker1")

        dsl.deleteFrom(USERS).where(USERS.ID.eq(author)).execute()

        assertEquals(0, dsl.fetchCount(TACTICS))
        assertEquals(0, dsl.fetchCount(TACTIC_PARTIES))
        assertEquals(0, dsl.fetchCount(TACTIC_PARTY_MEMBERS))
    }

    @Test
    fun `likes and bookmarks are one per member and tactic, and go with either`() {
        val reader = insertMember("schema-reader")
        val kept = insertTactic()
        for (table in listOf("tactic_likes", "tactic_bookmarks")) {
            val doomed = insertTactic()

            fun mark(
                user: Long,
                tactic: Long,
            ) = dsl.execute("insert into $table (user_id, tactic_id, created_at) values (?, ?, now())", user, tactic)

            fun count(): Int = dsl.fetchValue("select count(*)::int from $table") as Int

            mark(reader, kept)
            mark(reader, doomed)
            mark(author, kept)
            assertEquals("${table}_pkey", serverError { mark(reader, kept) }.constraint)
            dsl.deleteFrom(TACTICS).where(TACTICS.ID.eq(doomed)).execute()
            assertEquals(2, count(), "$table after the tactic went")
        }
        dsl.deleteFrom(USERS).where(USERS.ID.eq(reader)).execute()
        assertEquals(1, dsl.fetchValue("select count(*)::int from tactic_likes"))
        assertEquals(1, dsl.fetchValue("select count(*)::int from tactic_bookmarks"))
    }

    @Test
    fun `a grade is 1 to 9 or nothing`() {
        val tactic = insertTactic()
        insertParty(tactic, 1, "10001", TacticTestData.STRIKER_10001 to "striker1")

        fun grade(value: Int?) =
            dsl.execute("update tactic_party_members set grade = ?::smallint where tactic_id = ?", value, tactic)

        listOf(1, 9, null).forEach { grade(it) }
        listOf(0, 10).forEach { assertRejectedBy("tactic_party_members_grade_check") { grade(it) } }
    }

    private var nextPublicId = 0

    /** A private tactic of [author] for boss alpha, changed by [change]. Returns its number. */
    private fun insertTactic(change: TacticsRecord.() -> Unit = {}): Long {
        val record =
            dsl.newRecord(TACTICS).apply {
                publicId = "public-id-${nextPublicId++}"
                authorId = author
                title = "제목"
                description = ""
                bossKey = TacticTestData.ALPHA
                content = "total_assault"
                terrain = "outdoor"
                armorType = "heavy"
                difficulty = "insane"
                visibility = "private"
                isFork = false
                document = JSON.valueOf("""{"schemaVersion":1}""")
                documentSchemaVersion = 1
                revision = 0
                createdAt = now
                updatedAt = now
            }
        record.change()
        record.insert()
        return record.id!!
    }

    private fun insertParty(
        tactic: Long,
        partyNo: Int,
        compositionKey: String,
        vararg members: Pair<Int, String>,
    ) {
        dsl
            .insertInto(TACTIC_PARTIES)
            .set(TACTIC_PARTIES.TACTIC_ID, tactic)
            .set(TACTIC_PARTIES.PARTY_NO, partyNo)
            .set(TACTIC_PARTIES.COMPOSITION_KEY, compositionKey)
            .execute()
        members.forEach { (student, slot) ->
            dsl
                .insertInto(TACTIC_PARTY_MEMBERS)
                .set(TACTIC_PARTY_MEMBERS.TACTIC_ID, tactic)
                .set(TACTIC_PARTY_MEMBERS.PARTY_NO, partyNo)
                .set(TACTIC_PARTY_MEMBERS.SLOT, slot)
                .set(TACTIC_PARTY_MEMBERS.STUDENT_ID, student)
                .set(TACTIC_PARTY_MEMBERS.ASSIST, false)
                .execute()
        }
    }

    /** Runs [statement], which must fail in PostgreSQL, and returns the server's error. */
    private fun serverError(statement: () -> Unit): ServerErrorMessage {
        val error = assertFails(statement)
        return generateSequence(error) { it.cause }
            .filterIsInstance<PSQLException>()
            .firstNotNullOfOrNull { it.serverErrorMessage }
            ?: throw AssertionError("Not an error from PostgreSQL", error)
    }

    private fun assertRejectedBy(
        constraint: String,
        statement: () -> Unit,
    ) = assertEquals(constraint, serverError(statement).constraint)
}
