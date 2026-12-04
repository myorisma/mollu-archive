package mollu.archive.account

import jakarta.servlet.http.Cookie
import mollu.archive.jooq.tables.references.SPRING_SESSION
import mollu.archive.jooq.tables.references.TACTICS
import mollu.archive.jooq.tables.references.TACTIC_BOOKMARKS
import mollu.archive.jooq.tables.references.TACTIC_LIKES
import mollu.archive.jooq.tables.references.TACTIC_PARTIES
import mollu.archive.jooq.tables.references.TACTIC_PARTY_MEMBERS
import mollu.archive.jooq.tables.references.USERS
import mollu.archive.jooq.tables.references.USER_IDENTITIES
import mollu.archive.security.SecurityProblems
import mollu.archive.security.problem
import mollu.archive.security.withCsrf
import mollu.archive.tactic.TacticDbTest
import mollu.archive.tactic.TacticRepository
import mollu.archive.tactic.TacticTestData
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.test.web.servlet.delete
import org.springframework.test.web.servlet.get
import java.time.ZoneOffset
import kotlin.test.assertEquals
import kotlin.test.assertNull

/**
 * Leaving the service, `DELETE /me` (spec 6.6, 8; spec 10 step 13, caution 5): what goes with the
 * member, what stays, the passkey rows the server deletes itself, and the sessions.
 */
class WithdrawalTest : TacticDbTest() {
    @Autowired
    lateinit var tactics: TacticRepository

    @AfterEach
    fun clearPasskeys() {
        dsl.execute("truncate user_entities, user_credentials cascade")
    }

    private fun tactic(authorId: Long): Long = tactics.save(newTactic(authorId)).id!!

    private fun react(
        memberId: Long,
        tacticId: Long,
    ) {
        val at = clock.now().atOffset(ZoneOffset.UTC)
        dsl
            .insertInto(TACTIC_LIKES)
            .set(TACTIC_LIKES.USER_ID, memberId)
            .set(TACTIC_LIKES.TACTIC_ID, tacticId)
            .set(TACTIC_LIKES.CREATED_AT, at)
            .execute()
        dsl
            .insertInto(TACTIC_BOOKMARKS)
            .set(TACTIC_BOOKMARKS.USER_ID, memberId)
            .set(TACTIC_BOOKMARKS.TACTIC_ID, tacticId)
            .set(TACTIC_BOOKMARKS.CREATED_AT, at)
            .execute()
    }

    private fun insertPasskey(
        memberId: Long,
        handle: String,
    ) {
        dsl.execute("insert into user_entities (id, name) values ('$handle', '$memberId')")
        dsl.execute(
            "insert into user_credentials (credential_id, user_entity_user_id, public_key, backup_eligible, " +
                "backup_state, label) values ('cred-$handle', '$handle', '\\x00', false, false, '패스키')",
        )
    }

    private fun passkeyRows(memberId: Long): Int =
        dsl
            .resultQuery(
                "select count(*) from user_credentials c join user_entities e on e.id = c.user_entity_user_id " +
                    "where e.name = ?",
                memberId.toString(),
            ).fetchSingle(0, Int::class.java)!!

    private fun withdraw(session: Cookie) =
        mockMvc.delete("/api/v1/me") {
            cookie(session)
            with(mockMvc.withCsrf())
        }

    @Test
    fun `leaving deletes the member's data and sessions, and keeps what others made`() {
        val leaver = insertMember("leaver-subject")
        val other = insertMember("other-subject")
        dsl
            .insertInto(USER_IDENTITIES)
            .set(USER_IDENTITIES.USER_ID, leaver)
            .set(USER_IDENTITIES.PROVIDER, "discord")
            .set(USER_IDENTITIES.SUBJECT, "leaver-discord")
            .set(USER_IDENTITIES.CREATED_AT, clock.now().atOffset(ZoneOffset.UTC))
            .execute()

        // The leaver's tactic with a party summary, liked and bookmarked by both.
        val own = tactic(leaver)
        dsl
            .insertInto(TACTIC_PARTIES)
            .set(TACTIC_PARTIES.TACTIC_ID, own)
            .set(TACTIC_PARTIES.PARTY_NO, 1)
            .set(TACTIC_PARTIES.COMPOSITION_KEY, "${TacticTestData.STRIKER_9001}")
            .execute()
        dsl
            .insertInto(TACTIC_PARTY_MEMBERS)
            .set(TACTIC_PARTY_MEMBERS.TACTIC_ID, own)
            .set(TACTIC_PARTY_MEMBERS.PARTY_NO, 1)
            .set(TACTIC_PARTY_MEMBERS.SLOT, "striker1")
            .set(TACTIC_PARTY_MEMBERS.STUDENT_ID, TacticTestData.STRIKER_9001)
            .set(TACTIC_PARTY_MEMBERS.ASSIST, false)
            .execute()
        react(leaver, own)
        react(other, own)
        // Another member's tactic, liked by the leaver, and its fork of the leaver's tactic.
        val theirs = tactic(other)
        react(leaver, theirs)
        val fork = tactic(other)
        dsl
            .update(TACTICS)
            .set(TACTICS.FORKED_FROM_ID, own)
            .set(TACTICS.IS_FORK, true)
            .where(TACTICS.ID.eq(fork))
            .execute()
        insertPasskey(leaver, "leaver-handle")
        insertPasskey(other, "other-handle")

        val session = memberSessionCookie(leaver, Role.MEMBER)
        val elsewhere = memberSessionCookie(leaver, Role.MEMBER)
        val otherSession = memberSessionCookie(other, Role.MEMBER)

        withdraw(session).andExpect {
            status { isNoContent() }
            cookie { maxAge(SESSION_COOKIE, 0) }
        }

        // Gone: the member, the logins, the tactic and its summary and reactions, the member's
        // reactions, the passkeys, and every session of the member.
        assertEquals(0, dsl.fetchCount(USERS, USERS.ID.eq(leaver)))
        assertEquals(0, dsl.fetchCount(USER_IDENTITIES, USER_IDENTITIES.USER_ID.eq(leaver)))
        assertEquals(0, dsl.fetchCount(TACTICS, TACTICS.AUTHOR_ID.eq(leaver)))
        assertEquals(0, dsl.fetchCount(TACTIC_PARTIES, TACTIC_PARTIES.TACTIC_ID.eq(own)))
        assertEquals(0, dsl.fetchCount(TACTIC_PARTY_MEMBERS, TACTIC_PARTY_MEMBERS.TACTIC_ID.eq(own)))
        assertEquals(
            0,
            dsl.fetchCount(TACTIC_LIKES, TACTIC_LIKES.TACTIC_ID.eq(own).or(TACTIC_LIKES.USER_ID.eq(leaver))),
        )
        assertEquals(
            0,
            dsl.fetchCount(
                TACTIC_BOOKMARKS,
                TACTIC_BOOKMARKS.TACTIC_ID.eq(own).or(TACTIC_BOOKMARKS.USER_ID.eq(leaver)),
            ),
        )
        assertEquals(0, passkeyRows(leaver))
        assertEquals(0, dsl.fetchCount(dsl.selectFrom("user_entities").where("name = ?", leaver.toString())))
        assertEquals(0, dsl.fetchCount(SPRING_SESSION, SPRING_SESSION.PRINCIPAL_NAME.eq(leaver.toString())))
        mockMvc.get("/api/v1/me") { cookie(session) }.andExpect { problem(401, SecurityProblems.UNAUTHENTICATED) }
        mockMvc.get("/api/v1/me") { cookie(elsewhere) }.andExpect { problem(401, SecurityProblems.UNAUTHENTICATED) }

        // Kept: the other member, their tactics (the fork loses only its source), their passkey
        // and their session.
        assertEquals(1, dsl.fetchCount(USERS, USERS.ID.eq(other)))
        assertEquals(2, dsl.fetchCount(TACTICS, TACTICS.AUTHOR_ID.eq(other)))
        val forkRow = dsl.selectFrom(TACTICS).where(TACTICS.ID.eq(fork)).fetchSingle()
        assertNull(forkRow.forkedFromId)
        assertEquals(true, forkRow.isFork)
        assertEquals(0, dsl.fetchCount(TACTIC_LIKES, TACTIC_LIKES.TACTIC_ID.eq(theirs)))
        assertEquals(1, passkeyRows(other))
        mockMvc.get("/api/v1/me") { cookie(otherSession) }.andExpect { status { isOk() } }
    }

    @Test
    fun `the same login signs up again after leaving`() {
        val leaver = insertMember("again-subject")
        withdraw(memberSessionCookie(leaver, Role.MEMBER)).andExpect { status { isNoContent() } }
        assertEquals(0, dsl.fetchCount(USERS))

        // The identity is free: a new login of it is someone new (here a row again, as sign-up writes).
        val again = insertMember("again-subject")
        mockMvc.get("/api/v1/me") { cookie(memberSessionCookie(again, Role.MEMBER)) }.andExpect { status { isOk() } }
    }

    @Test
    fun `the admin cannot leave, and nothing is deleted`() {
        val admin = insertMember(TEST_ADMIN_SUBJECT, role = "admin")
        insertPasskey(admin, "admin-handle")
        val session = memberSessionCookie(admin, Role.ADMIN)

        withdraw(session).andExpect { problem(403, "adminCannotWithdraw") }
        assertEquals(1, dsl.fetchCount(USERS, USERS.ID.eq(admin)))
        assertEquals(1, passkeyRows(admin))
        mockMvc.get("/api/v1/me") { cookie(session) }.andExpect { status { isOk() } }
    }

    @Test
    fun `leaving needs a member and the CSRF token`() {
        mockMvc
            .delete(
                "/api/v1/me",
            ) { with(mockMvc.withCsrf()) }
            .andExpect { problem(401, SecurityProblems.UNAUTHENTICATED) }
        val member = insertMember("csrf-subject")
        val session = memberSessionCookie(member, Role.MEMBER)
        mockMvc.delete("/api/v1/me") { cookie(session) }.andExpect { problem(403, SecurityProblems.CSRF) }
        assertEquals(1, dsl.fetchCount(USERS, USERS.ID.eq(member)))
    }
}
