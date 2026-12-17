package mollu.archive.account

import jakarta.servlet.http.Cookie
import mollu.archive.jooq.tables.references.APP_SETTINGS
import mollu.archive.jooq.tables.references.SPRING_SESSION
import mollu.archive.jooq.tables.references.USERS
import mollu.archive.jooq.tables.references.USER_IDENTITIES
import mollu.archive.security.AuthClock
import mollu.archive.security.AuthProperties
import mollu.archive.security.MemberLogin
import org.jooq.DSLContext
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.BeforeEach
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.boot.test.context.TestConfiguration
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Import
import org.springframework.context.annotation.Primary
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken
import org.springframework.security.core.context.SecurityContextImpl
import org.springframework.security.web.context.HttpSessionSecurityContextRepository.SPRING_SECURITY_CONTEXT_KEY
import org.springframework.session.Session
import org.springframework.session.SessionRepository
import org.springframework.test.web.servlet.MockMvc
import java.time.Duration
import java.time.Instant
import java.time.ZoneOffset
import java.util.Base64

/** The admin's subject in the account tests' settings (provider google). */
const val TEST_ADMIN_SUBJECT = "test-admin-subject"

/**
 * Base of the tests that use the account tables (plan step 5, section 9). They share one context:
 * MockMvc, an admin in the settings ([TEST_ADMIN_SUBJECT]) and a [TestAuthClock].
 *
 * The run's schema is shared by every test class, so each test starts from empty account and
 * session tables and with sign-up closed, and leaves sign-up closed (AccountSchemaTest reads the
 * row as the migration made it). app_settings is never truncated: its one row comes from the
 * migration and could not be put back.
 */
@SpringBootTest(
    properties = [
        "mollu.auth.admin.provider=google",
        "mollu.auth.admin.subject=$TEST_ADMIN_SUBJECT",
    ],
)
@AutoConfigureMockMvc
@Import(TestAuthClockConfiguration::class)
abstract class AccountDbTest {
    @Autowired
    lateinit var mockMvc: MockMvc

    @Autowired
    lateinit var dsl: DSLContext

    @Autowired
    lateinit var clock: TestAuthClock

    @Autowired
    lateinit var authProperties: AuthProperties

    /** The JdbcIndexedSessionRepository. Its session class is package-private, hence the star. */
    @Autowired
    lateinit var sessionRepository: SessionRepository<*>

    @BeforeEach
    fun clearAccounts() {
        dsl.execute(
            "truncate users, user_identities, spring_session, spring_session_attributes restart identity cascade",
        )
        setSignupOpen(false)
        clock.reset()
    }

    @AfterEach
    fun closeSignup() {
        setSignupOpen(false)
        clock.reset()
    }

    fun setSignupOpen(open: Boolean) {
        dsl
            .update(APP_SETTINGS)
            .set(APP_SETTINGS.SIGNUP_OPEN, open)
            .set(APP_SETTINGS.UPDATED_AT, clock.now().atOffset(ZoneOffset.UTC))
            .where(APP_SETTINGS.ID.eq(AppSettings.ID))
            .execute()
    }

    /** A member row and its Google identity, written in SQL. Returns the member's number. */
    fun insertMember(
        subject: String,
        role: String = "member",
        termsVersion: Int = 1,
        displayName: String = "테스트회원",
        at: Instant = clock.now().minus(Duration.ofDays(1)),
    ): Long {
        val time = at.atOffset(ZoneOffset.UTC)
        val id =
            dsl
                .insertInto(USERS)
                .set(USERS.DISPLAY_NAME, displayName)
                .set(USERS.ROLE, role)
                .set(USERS.CREATED_AT, time)
                .set(USERS.TERMS_VERSION, termsVersion)
                .set(USERS.TERMS_AGREED_AT, time)
                .returningResult(USERS.ID)
                .fetchSingle()
                .value1()!!
        dsl
            .insertInto(USER_IDENTITIES)
            .set(USER_IDENTITIES.USER_ID, id)
            .set(USER_IDENTITIES.PROVIDER, "google")
            .set(USER_IDENTITIES.SUBJECT, subject)
            .set(USER_IDENTITIES.CREATED_AT, time)
            .execute()
        return id
    }

    fun sessionRows(): Int = dsl.fetchCount(SPRING_SESSION)

    /**
     * A session that holds a pending login, as the login's success handler leaves it, and the
     * `SESSION` cookie for it. Made with the session repository: MockMvc's own session never
     * reaches the app, because the Spring Session filter looks only at the `SESSION` cookie
     * (plan step 5, section 9, test 6).
     */
    fun pendingSessionCookie(
        reason: PendingReason,
        subject: String,
        expiresAt: Instant = clock.now().plus(authProperties.pendingTimeout),
    ): Cookie =
        saveSession(authProperties.pendingTimeout) {
            setAttribute(PendingIdentities.PROVIDER, Provider.GOOGLE.code)
            setAttribute(PendingIdentities.SUBJECT, subject)
            setAttribute(PendingIdentities.REASON, reason.code)
            setAttribute(PendingIdentities.EXPIRES_AT, expiresAt.toEpochMilli())
        }

    /** A member's session, as [MemberLogin] leaves it, and the `SESSION` cookie for it. */
    fun memberSessionCookie(
        memberId: Long,
        role: Role,
        loginAt: Instant = clock.now(),
    ): Cookie =
        saveSession(authProperties.memberSessionTimeout) {
            val login =
                UsernamePasswordAuthenticationToken.authenticated(
                    memberId.toString(),
                    null,
                    MemberLogin.authorities(role),
                )
            setAttribute(SPRING_SECURITY_CONTEXT_KEY, SecurityContextImpl(login))
            setAttribute(MemberLogin.LOGIN_AT, loginAt.toEpochMilli())
        }

    /** The cookie a browser sends for a session id: Base64, as Spring Session writes it. */
    fun sessionCookie(id: String): Cookie = Cookie(SESSION_COOKIE, Base64.getEncoder().encodeToString(id.toByteArray()))

    /** The session id in a `SESSION` cookie. */
    fun sessionId(cookie: Cookie): String = String(Base64.getDecoder().decode(cookie.value))

    private fun saveSession(
        idle: Duration,
        fill: Session.() -> Unit,
    ): Cookie {
        @Suppress("UNCHECKED_CAST")
        val sessions = sessionRepository as SessionRepository<Session>
        val session = sessions.createSession()
        session.maxInactiveInterval = idle
        session.fill()
        sessions.save(session)
        return sessionCookie(session.id)
    }

    companion object {
        const val SESSION_COOKIE = "SESSION"
    }
}

/** The terms edition the account tests run on: a member agreed to it, and 2 is "raised". */
const val TEST_TERMS_VERSION = 1

/**
 * The [AuthClock] of the account tests: the time can be frozen and moved, the terms version
 * raised. The tests run on their own edition, [TEST_TERMS_VERSION], not the published one in
 * application.yml, so raising that does not rewrite them. [reset] after each test (the base class
 * does).
 */
class TestAuthClock(
    properties: AuthProperties,
) : AuthClock(properties) {
    @Volatile
    private var frozen: Instant? = null

    @Volatile
    var offset: Duration = Duration.ZERO

    @Volatile
    var termsVersionOverride: Int? = null

    override fun now(): Instant = (frozen ?: super.now()).plus(offset)

    override fun termsVersion(): Int = termsVersionOverride ?: TEST_TERMS_VERSION

    /** Stops the time where it is: from now on [now] is that instant plus [offset]. */
    fun freeze(): Instant {
        val at = super.now()
        frozen = at
        return at
    }

    fun reset() {
        frozen = null
        offset = Duration.ZERO
        termsVersionOverride = null
    }
}

@TestConfiguration(proxyBeanMethods = false)
class TestAuthClockConfiguration {
    @Bean
    @Primary
    fun testAuthClock(properties: AuthProperties): TestAuthClock = TestAuthClock(properties)
}
