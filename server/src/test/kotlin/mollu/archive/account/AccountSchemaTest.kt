package mollu.archive.account

import mollu.archive.jooq.tables.references.APP_SETTINGS
import mollu.archive.jooq.tables.references.SPRING_SESSION
import mollu.archive.jooq.tables.references.SPRING_SESSION_ATTRIBUTES
import mollu.archive.jooq.tables.references.USERS
import mollu.archive.jooq.tables.references.USER_IDENTITIES
import org.jooq.DSLContext
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.postgresql.util.PSQLException
import org.postgresql.util.ServerErrorMessage
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import java.time.OffsetDateTime
import java.time.ZoneOffset
import java.util.UUID
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertFails

/**
 * The account and session tables of V4 (plan step 5, section 3; section 9, test 4). It goes
 * through the generated jOOQ code, so a migration the generator cannot read fails the build here.
 *
 * The run's schema is shared by every test class, so each test starts from empty account and
 * session tables. app_settings is never truncated: its one row comes from the migration and could
 * not be put back.
 */
@SpringBootTest
class AccountSchemaTest {
    @Autowired
    lateinit var dsl: DSLContext

    private val now: OffsetDateTime = OffsetDateTime.now(ZoneOffset.UTC)

    @BeforeEach
    fun clearAccounts() {
        dsl.execute(
            "truncate users, user_identities, spring_session, spring_session_attributes restart identity cascade",
        )
    }

    @Test
    fun `app_settings is one row and sign-up starts closed`() {
        val rows = dsl.selectFrom(APP_SETTINGS).fetch()
        assertEquals(1, rows.size)
        assertEquals(1.toShort(), rows[0].id)
        assertEquals(false, rows[0].signupOpen)

        assertRejectedBy("app_settings_one_row") { insertSettings(2) }
        assertRejectedBy("app_settings_pkey") { insertSettings(1) }
    }

    @Test
    fun `a provider's subject belongs to one member, and a member has one identity per provider`() {
        val first = insertUser()
        val second = insertUser()
        insertIdentity(first, "google", "subject-1")

        assertRejectedBy("user_identities_provider_subject_key") { insertIdentity(second, "google", "subject-1") }
        assertRejectedBy("user_identities_user_provider_key") { insertIdentity(first, "google", "subject-2") }

        // The same subject at another provider is another identity.
        insertIdentity(second, "discord", "subject-1")
        assertEquals(2, dsl.fetchCount(USER_IDENTITIES))
    }

    @Test
    fun `role and provider are lower-case codes, and the terms version is not negative`() {
        insertUser(role = "member")
        insertUser(role = "admin")
        // MEMBER is what JPA's @Enumerated(STRING) would write (plan section 3).
        listOf("MEMBER", "Admin", "owner", "").forEach { role ->
            assertRejectedBy("users_role_check") { insertUser(role = role) }
        }
        assertRejectedBy("users_terms_version_check") { insertUser(termsVersion = -1) }

        val user = insertUser()
        listOf("GOOGLE", "github").forEach { provider ->
            assertRejectedBy("user_identities_provider_check") { insertIdentity(user, provider, "subject-1") }
        }
    }

    @Test
    fun `display_name holds 30 characters, counted as code points`() {
        // An emoji outside the BMP: two UTF-16 units in Kotlin, one character in PostgreSQL. The
        // display name rule (plan section 6) counts code points too.
        val emoji = "😀"
        insertUser(displayName = emoji.repeat(30))

        val tooLong = serverError { insertUser(displayName = emoji.repeat(31)) }
        assertEquals("22001", tooLong.sqlState) // string_data_right_truncation
    }

    @Test
    fun `deleting a member deletes its identities`() {
        val user = insertUser()
        insertIdentity(user, "google", "subject-1")

        dsl.deleteFrom(USERS).where(USERS.ID.eq(user)).execute()

        assertEquals(0, dsl.fetchCount(USER_IDENTITIES))
    }

    @Test
    fun `deleting a session deletes its attributes, as Spring Session JDBC expects`() {
        val primaryId = UUID.randomUUID().toString()
        val bytes = byteArrayOf(0, 1, 2, -1)
        // Far in the future, so that the expired-session cleanup never takes it first.
        val expiry = System.currentTimeMillis() + 86_400_000L
        dsl
            .insertInto(SPRING_SESSION)
            .set(SPRING_SESSION.PRIMARY_ID, primaryId)
            .set(SPRING_SESSION.SESSION_ID, UUID.randomUUID().toString())
            .set(SPRING_SESSION.CREATION_TIME, expiry - 600_000L)
            .set(SPRING_SESSION.LAST_ACCESS_TIME, expiry - 600_000L)
            .set(SPRING_SESSION.MAX_INACTIVE_INTERVAL, 600)
            .set(SPRING_SESSION.EXPIRY_TIME, expiry)
            .execute()
        dsl
            .insertInto(SPRING_SESSION_ATTRIBUTES)
            .set(SPRING_SESSION_ATTRIBUTES.SESSION_PRIMARY_ID, primaryId)
            .set(SPRING_SESSION_ATTRIBUTES.ATTRIBUTE_NAME, "test")
            .set(SPRING_SESSION_ATTRIBUTES.ATTRIBUTE_BYTES, bytes)
            .execute()
        val stored =
            dsl
                .select(SPRING_SESSION_ATTRIBUTES.ATTRIBUTE_BYTES)
                .from(SPRING_SESSION_ATTRIBUTES)
                .fetchSingle()
                .value1()
        assertContentEquals(bytes, stored)

        dsl.deleteFrom(SPRING_SESSION).where(SPRING_SESSION.PRIMARY_ID.eq(primaryId)).execute()

        assertEquals(0, dsl.fetchCount(SPRING_SESSION_ATTRIBUTES))
    }

    private fun insertUser(
        role: String = "member",
        termsVersion: Int = 1,
        displayName: String = "테스트회원",
    ): Long =
        dsl
            .insertInto(USERS)
            .set(USERS.DISPLAY_NAME, displayName)
            .set(USERS.ROLE, role)
            .set(USERS.CREATED_AT, now)
            .set(USERS.TERMS_VERSION, termsVersion)
            .set(USERS.TERMS_AGREED_AT, now)
            .returningResult(USERS.ID)
            .fetchSingle()
            .value1()!!

    private fun insertIdentity(
        userId: Long,
        provider: String,
        subject: String,
    ) {
        dsl
            .insertInto(USER_IDENTITIES)
            .set(USER_IDENTITIES.USER_ID, userId)
            .set(USER_IDENTITIES.PROVIDER, provider)
            .set(USER_IDENTITIES.SUBJECT, subject)
            .set(USER_IDENTITIES.CREATED_AT, now)
            .execute()
    }

    private fun insertSettings(id: Short) {
        dsl
            .insertInto(APP_SETTINGS)
            .set(APP_SETTINGS.ID, id)
            .set(APP_SETTINGS.SIGNUP_OPEN, true)
            .set(APP_SETTINGS.UPDATED_AT, now)
            .execute()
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
