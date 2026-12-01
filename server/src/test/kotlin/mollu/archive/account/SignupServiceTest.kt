package mollu.archive.account

import com.zaxxer.hikari.HikariDataSource
import mollu.archive.jooq.tables.references.USERS
import mollu.archive.jooq.tables.references.USER_IDENTITIES
import mollu.archive.security.AuthProperties
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.extension.ExtendWith
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.SpringApplication
import org.springframework.boot.context.event.ApplicationReadyEvent
import org.springframework.boot.test.system.CapturedOutput
import org.springframework.boot.test.system.OutputCaptureExtension
import org.springframework.context.ConfigurableApplicationContext
import org.springframework.mock.web.MockHttpServletRequest
import org.springframework.transaction.PlatformTransactionManager
import java.time.Duration
import javax.sql.DataSource
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNull
import kotlin.test.assertTrue

/**
 * Sign-up, agreeing again and the roles, against the database (plan step 5, section 9, test 7).
 * Stored codes are read back in SQL: JPA must write `member`, `admin` and `google`, not the enum
 * constant names.
 */
@ExtendWith(OutputCaptureExtension::class)
class SignupServiceTest : AccountDbTest() {
    @Autowired
    lateinit var signups: SignupService

    @Autowired
    lateinit var roles: MemberRoles

    @Autowired
    lateinit var users: UserAccountRepository

    @Autowired
    lateinit var identities: UserIdentityRepository

    @Autowired
    lateinit var settings: AppSettingsRepository

    @Autowired
    lateinit var pendings: PendingIdentities

    @Autowired
    lateinit var transactionManager: PlatformTransactionManager

    @Autowired
    lateinit var dataSource: DataSource

    @Autowired
    lateinit var context: ConfigurableApplicationContext

    private fun pending(
        subject: String,
        reason: PendingReason = PendingReason.SIGNUP,
    ) = PendingIdentity(Provider.GOOGLE, subject, reason)

    private fun signUp(
        subject: String,
        displayName: String? = "새 회원",
        ageConfirmed: Boolean? = true,
        termsVersion: Int = 1,
        service: SignupService = signups,
    ): UserAccount = service.complete(pending(subject), termsVersion, ageConfirmed, displayName)

    private fun reconsent(
        subject: String,
        termsVersion: Int,
        service: SignupService = signups,
    ): UserAccount = service.complete(pending(subject, PendingReason.RECONSENT), termsVersion, null, null)

    private fun assertRefused(
        error: AccountError,
        call: () -> Unit,
    ) = assertEquals(error, assertFailsWith<AccountException> { call() }.error)

    /** Roles as stored, by subject. */
    private fun storedRoles(): Map<String, String> =
        dsl
            .select(USER_IDENTITIES.SUBJECT, USERS.ROLE)
            .from(USERS)
            .join(USER_IDENTITIES)
            .on(USER_IDENTITIES.USER_ID.eq(USERS.ID))
            .fetch()
            .associate { it.value1()!! to it.value2()!! }

    /** The admin settings without an admin (an admin taken out of the settings). */
    private fun withoutAdmin(): MemberRoles =
        MemberRoles(users, identities, authProperties.copy(admin = AuthProperties.Admin()), transactionManager)

    private fun signupsWith(
        roles: MemberRoles = this.roles,
        identities: UserIdentityRepository = this.identities,
    ) = SignupService(users, identities, settings, roles, clock, transactionManager)

    @Test
    fun `sign-up makes the member and its identity together, with lowercase codes`() {
        setSignupOpen(true)
        val now = clock.freeze()

        val user = signUp("subject-a", displayName = " 새 회원 ")

        val row = dsl.selectFrom(USERS).fetchSingle()
        assertEquals(user.id, row.id)
        assertEquals("새 회원", row.displayName)
        assertEquals("member", row.role)
        assertEquals(1, row.termsVersion)
        assertEquals(now, row.createdAt!!.toInstant())
        assertEquals(now, row.termsAgreedAt!!.toInstant())
        assertNull(row.writeSuspendedAt)
        val identity = dsl.selectFrom(USER_IDENTITIES).fetchSingle()
        assertEquals(user.id, identity.userId)
        assertEquals("google", identity.provider)
        assertEquals("subject-a", identity.subject)
        assertEquals(now, identity.createdAt!!.toInstant())
    }

    @Test
    fun `closed sign-up turns away everyone but the admin`() {
        assertRefused(AccountError.SIGNUP_CLOSED) { signUp("someone") }
        assertEquals(0, dsl.fetchCount(USERS))

        val admin = signUp(TEST_ADMIN_SUBJECT)
        assertEquals(Role.ADMIN, admin.role)
        assertEquals(mapOf(TEST_ADMIN_SUBJECT to "admin"), storedRoles())

        // Open, anyone else is a member.
        setSignupOpen(true)
        signUp("someone")
        assertEquals(mapOf(TEST_ADMIN_SUBJECT to "admin", "someone" to "member"), storedRoles())
    }

    @Test
    fun `sign-up needs the current terms version, the age confirmation and a valid name`() {
        setSignupOpen(true)
        assertRefused(AccountError.TERMS_VERSION_CHANGED) { signUp("x", termsVersion = 2) }
        clock.termsVersionOverride = 2
        assertRefused(AccountError.TERMS_VERSION_CHANGED) { signUp("x", termsVersion = 1) }
        clock.termsVersionOverride = null

        assertRefused(AccountError.AGE_NOT_CONFIRMED) { signUp("x", ageConfirmed = null) }
        assertRefused(AccountError.AGE_NOT_CONFIRMED) { signUp("x", ageConfirmed = false) }
        assertRefused(AccountError.INVALID_DISPLAY_NAME) { signUp("x", displayName = null) }
        assertRefused(AccountError.INVALID_DISPLAY_NAME) { signUp("x", displayName = " ") }
        assertRefused(AccountError.INVALID_DISPLAY_NAME) { signUp("x", displayName = "Admin") }
        assertEquals(0, dsl.fetchCount(USERS))
    }

    @Test
    fun `a login that belongs to a member already cannot sign up again`() {
        setSignupOpen(true)
        insertMember("taken-subject")

        assertRefused(AccountError.ALREADY_REGISTERED) { signUp("taken-subject") }
        assertEquals(1, dsl.fetchCount(USERS))
    }

    @Test
    fun `in a race of two sign-ups the unique constraint decides, and no log shows the subject`(
        output: CapturedOutput,
    ) {
        setSignupOpen(true)
        val subject = "race-subject-7c41e9"
        insertMember(subject)
        // As if the other sign-up committed right after this one looked: the check finds nothing.
        val lookedTooEarly =
            object : UserIdentityRepository by identities {
                override fun existsByProviderAndSubject(
                    provider: Provider,
                    subject: String,
                ): Boolean = false
            }

        assertRefused(
            AccountError.ALREADY_REGISTERED,
        ) { signUp(subject, service = signupsWith(identities = lookedTooEarly)) }

        // The member row of the failed sign-up was rolled back with it.
        assertEquals(1, dsl.fetchCount(USERS))
        // PostgreSQL's error was logged (Hibernate does), with the constraint's name and without the
        // row's values. "(provider, subject)=" begins the values in the server's detail, in English
        // and in Korean alike.
        assertTrue("user_identities_provider_subject_key" in output.all, "expected Hibernate's log of the violation")
        assertTrue(subject !in output.all, "the subject is in the log")
        assertTrue("(provider, subject)=" !in output.all, "the row's values are in the log")
        assertEquals("false", (dataSource as HikariDataSource).dataSourceProperties.getProperty("logServerErrorDetail"))
    }

    @Test
    fun `agreeing to new terms changes the terms columns only`() {
        val joined = clock.now().minus(Duration.ofDays(30))
        val id = insertMember("old-subject", displayName = "옛 회원", at = joined)
        clock.termsVersionOverride = 2
        val now = clock.freeze()

        val user = reconsent("old-subject", 2)

        assertEquals(id, user.id)
        val row = dsl.selectFrom(USERS).fetchSingle()
        assertEquals(2, row.termsVersion)
        assertEquals(now, row.termsAgreedAt!!.toInstant())
        assertEquals("옛 회원", row.displayName)
        assertEquals("member", row.role)
        assertEquals(joined, row.createdAt!!.toInstant())
        assertEquals(1, dsl.fetchCount(USER_IDENTITIES))
    }

    @Test
    fun `agreeing to new terms needs the current version and a member`() {
        insertMember("old-subject")
        clock.termsVersionOverride = 2
        assertRefused(AccountError.TERMS_VERSION_CHANGED) { reconsent("old-subject", 1) }
        assertRefused(AccountError.NO_PENDING_IDENTITY) { reconsent("nobody", 2) }
        assertEquals(1, dsl.selectFrom(USERS).fetchSingle().termsVersion)
    }

    @Test
    fun `the role follows the admin settings at every reconsent`() {
        // Stored as a member, but the identity is the admin's: the login makes it admin.
        insertMember(TEST_ADMIN_SUBJECT, role = "member")
        insertMember("other-subject", role = "admin")
        clock.termsVersionOverride = 2

        assertEquals(Role.ADMIN, reconsent(TEST_ADMIN_SUBJECT, 2).role)
        assertEquals(Role.MEMBER, reconsent("other-subject", 2).role)
        assertEquals(mapOf(TEST_ADMIN_SUBJECT to "admin", "other-subject" to "member"), storedRoles())

        // Taken out of the settings, the admin is a member at the next login.
        clock.termsVersionOverride = 3
        val withoutAdmin = signupsWith(roles = withoutAdmin())
        assertEquals(Role.MEMBER, reconsent(TEST_ADMIN_SUBJECT, 3, withoutAdmin).role)
        assertEquals("member", storedRoles()[TEST_ADMIN_SUBJECT])
    }

    @Test
    fun `the start-up update sets every member's role from the settings`() {
        insertMember(TEST_ADMIN_SUBJECT, role = "member")
        insertMember("former-admin", role = "admin")
        insertMember("member-subject", role = "member")

        assertEquals(2, roles.reconcileAll())
        assertEquals(
            mapOf(TEST_ADMIN_SUBJECT to "admin", "former-admin" to "member", "member-subject" to "member"),
            storedRoles(),
        )
        assertEquals(0, roles.reconcileAll())

        // No admin in the settings: everyone is a member.
        assertEquals(1, withoutAdmin().reconcileAll())
        assertEquals(setOf("member"), storedRoles().values.toSet())
    }

    @Test
    fun `the web app runs the update when it has started`(output: CapturedOutput) {
        insertMember(TEST_ADMIN_SUBJECT, role = "member")
        insertMember("former-admin", role = "admin")
        insertMember("member-subject", role = "member")

        // The event Boot sends once the app is up, through the context's own listeners: the
        // listener is what is tested, not the update it calls.
        val logMark = output.all.length
        context.publishEvent(ApplicationReadyEvent(SpringApplication(), emptyArray(), context, Duration.ZERO))

        assertEquals(
            mapOf(TEST_ADMIN_SUBJECT to "admin", "former-admin" to "member", "member-subject" to "member"),
            storedRoles(),
        )
        val log = output.all.substring(logMark)
        assertTrue(log.lines().any { it.endsWith("Member roles set from the admin settings: 2 changed") }, log)
    }

    @Test
    fun `a pending login ends 30 minutes after it was made`() {
        val request = MockHttpServletRequest()
        val made = clock.freeze()
        val identity = pending("waiting-subject")

        pendings.put(request, identity)

        val session = request.getSession(false)!!
        assertEquals(Duration.ofMinutes(30).toSeconds().toInt(), session.maxInactiveInterval)
        assertEquals(
            made.plus(Duration.ofMinutes(30)).toEpochMilli(),
            session.getAttribute(PendingIdentities.EXPIRES_AT),
        )
        clock.offset = Duration.ofMinutes(30).minusSeconds(1)
        assertEquals(identity, pendings.get(request))

        clock.offset = Duration.ofMinutes(30)
        assertNull(pendings.get(request))
        // Read after it expired, it is deleted from the session, not just hidden.
        assertEquals(emptyList(), session.attributeNames.toList())
        clock.offset = Duration.ZERO
        assertNull(pendings.get(request))
    }
}
