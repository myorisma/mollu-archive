package mollu.archive.security

import mollu.archive.account.AccountDbTest
import mollu.archive.account.AppSettingsRepository
import mollu.archive.account.MemberRoles
import mollu.archive.account.Provider
import mollu.archive.account.ProviderLogin
import mollu.archive.account.ProviderLogins
import mollu.archive.account.TEST_ADMIN_SUBJECT
import mollu.archive.account.UserAccountRepository
import mollu.archive.account.UserIdentityRepository
import mollu.archive.jooq.tables.references.SPRING_SESSION
import mollu.archive.jooq.tables.references.SPRING_SESSION_ATTRIBUTES
import org.jooq.impl.DSL
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.extension.ExtendWith
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.boot.test.context.TestConfiguration
import org.springframework.boot.test.system.CapturedOutput
import org.springframework.boot.test.system.OutputCaptureExtension
import org.springframework.boot.test.web.server.LocalServerPort
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Import
import org.springframework.context.annotation.Primary
import org.springframework.security.web.context.HttpSessionSecurityContextRepository.SPRING_SECURITY_CONTEXT_KEY
import org.springframework.session.Session
import org.springframework.session.SessionRepository
import org.springframework.test.context.DynamicPropertyRegistry
import org.springframework.test.context.DynamicPropertySource
import org.springframework.transaction.PlatformTransactionManager
import tools.jackson.databind.JsonNode
import java.time.Instant
import kotlin.test.assertEquals

/** Every fake subject of the login tests starts with this, so the log check finds them all. */
const val FAKE_SUBJECT_PREFIX = "fake-sub-"

/**
 * Base of the Google login tests (plan step 5, section 9, tests 8 and 9): the real server on a
 * free port, the real session tables, and [FakeOidcProvider] in Google's place. All of them share
 * one context: the fake provider is one per JVM, and so are its addresses here.
 *
 * Each test starts from empty account and session tables with sign-up closed (the base class),
 * and ends with two checks: nothing the provider sent on purpose is in any table, and nothing of
 * it, no subject included, is in the log the test made (A4).
 */
@SpringBootTest(
    webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
    properties = [
        "mollu.auth.admin.provider=google",
        "mollu.auth.admin.subject=$TEST_ADMIN_SUBJECT",
        "mollu.auth.google.client-id=$FAKE_CLIENT_ID",
        "mollu.auth.google.client-secret=$FAKE_CLIENT_SECRET",
    ],
)
@Import(SwitchableProviderLoginsConfiguration::class)
@ExtendWith(OutputCaptureExtension::class)
abstract class GoogleLoginTest : AccountDbTest() {
    @LocalServerPort
    var port: Int = 0

    @Autowired
    lateinit var providerLogins: SwitchableProviderLogins

    private val browsers = mutableListOf<TestBrowser>()
    private var logMark = 0

    fun browser(): TestBrowser = TestBrowser("http://localhost:$port").also(browsers::add)

    @BeforeEach
    fun resetProvider(output: CapturedOutput) {
        FakeOidcProvider.reset()
        providerLogins.failing = false
        logMark = output.all.length
    }

    @AfterEach
    fun nothingLeaked(output: CapturedOutput) {
        browsers.forEach(TestBrowser::close)
        browsers.clear()
        providerLogins.failing = false
        assertNoLeaksInTables()
        val log = logOfThisTest(output)
        for (needle in logNeedles()) {
            assertEquals(-1, log.indexOf(needle), "the log has \"$needle\"")
        }
    }

    /**
     * What was written since the test started (and maybe a little before). The captured output is
     * the class's capture followed by the test's, so the test's lines may come twice.
     */
    fun logOfThisTest(output: CapturedOutput): String = output.all.substring(logMark)

    /**
     * No table holds what the provider sent beyond the subject (A4): every text, JSON, array and
     * bytea column of the run's schema. The run's tables are shared, and other classes leave rows
     * that may hold a loopback address of their own (an icon server's URL), so only what appeared
     * since the test started counts. The account and session tables start empty.
     */
    fun assertNoLeaksInTables() {
        assertEquals(emptySet(), tableLeaks() - leaksAtStart, "found in a table")
    }

    private lateinit var leaksAtStart: Set<String>

    @BeforeEach
    fun rememberTableLeaks() {
        leaksAtStart = tableLeaks()
    }

    /**
     * [TABLE_NEEDLES], the fake provider's ID token header and every part of the ID tokens it handed
     * out so far. Not a bare "eyJ" (the start of any base64url JSON): a callback that does not end
     * the login leaves its stored request, whose random state, nonce and code verifier hold "eyJ"
     * now and then, by chance, which made "a callback with another state" fail now and then.
     */
    private fun tableNeedles(): List<String> = TABLE_NEEDLES + idTokenParts()

    /**
     * [LOG_NEEDLES] and the ID tokens' parts, for the same reason: the log names random values too
     * (a tactic's public id), and one of them may start with "eyJ" by chance.
     */
    private fun logNeedles(): List<String> = LOG_NEEDLES + idTokenParts()

    private fun idTokenParts(): List<String> =
        listOf(FakeOidcProvider.idTokenHeaderPart) + FakeOidcProvider.issuedIdTokens.flatMap { it.split('.') }

    /** "table.column: needle" for every needle found. Text by `strpos`, bytea as UTF-8 bytes. */
    private fun tableLeaks(): Set<String> {
        val columns =
            dsl
                .resultQuery(
                    "select table_name, column_name, data_type from information_schema.columns " +
                        "where table_schema = current_schema() and data_type in " +
                        "('character varying', 'character', 'text', 'json', 'jsonb', 'ARRAY', 'bytea')",
                ).fetch()
        val needle = DSL.field(DSL.name("n"), String::class.java)
        return columns
            .flatMap { column ->
                val table = column.get(0, String::class.java)
                val name = column.get(1, String::class.java)
                val contains =
                    if (column.get(2, String::class.java) == "bytea") {
                        DSL.condition("position(convert_to({0}, 'UTF8') in {1}) > 0", needle, DSL.name(name))
                    } else {
                        DSL.condition("strpos(cast({0} as text), {1}) > 0", DSL.name(name), needle)
                    }
                dsl
                    .resultQuery(
                        "select n from unnest(cast({0} as text[])) as n where exists (select 1 from {1} where {2})",
                        DSL.`val`(tableNeedles().toTypedArray()),
                        DSL.name(table),
                        contains,
                    ).fetch(0, String::class.java)
                    .map { "$table.$name: $it" }
            }.toSet()
    }

    /** The session row of [browser]'s cookie: idle limit in seconds and principal name, or null. */
    fun sessionOf(browser: TestBrowser): Pair<Int, String?>? {
        val id = browser.sessionId() ?: return null
        return dsl
            .select(SPRING_SESSION.MAX_INACTIVE_INTERVAL, SPRING_SESSION.PRINCIPAL_NAME)
            .from(SPRING_SESSION)
            .where(SPRING_SESSION.SESSION_ID.eq(id))
            .fetchOne()
            ?.let { it.value1()!! to it.value2() }
    }

    /** The names of the attributes stored for the session of [browser]'s cookie. */
    fun sessionAttributesOf(browser: TestBrowser): Set<String> {
        val id = browser.sessionId() ?: return emptySet()
        return dsl
            .select(SPRING_SESSION_ATTRIBUTES.ATTRIBUTE_NAME)
            .from(SPRING_SESSION_ATTRIBUTES)
            .join(SPRING_SESSION)
            .on(SPRING_SESSION.PRIMARY_ID.eq(SPRING_SESSION_ATTRIBUTES.SESSION_PRIMARY_ID))
            .where(SPRING_SESSION.SESSION_ID.eq(id))
            .fetch(SPRING_SESSION_ATTRIBUTES.ATTRIBUTE_NAME)
            .filterNotNull()
            .toSet()
    }

    /** The session ids the table holds. */
    fun sessionIds(): Set<String?> =
        dsl
            .select(SPRING_SESSION.SESSION_ID)
            .from(SPRING_SESSION)
            .fetchSet(SPRING_SESSION.SESSION_ID)

    /**
     * The copy of session [id] that another request of the same browser loaded now, as every request
     * through the filters does. [saveLate] then ends that request.
     */
    fun loadedByAnotherRequest(id: String): Session = sessions().findById(id) ?: error("no session $id")

    /** The other request ends: Spring Session saves its copy, with the access time it set. */
    fun saveLate(copy: Session) {
        copy.lastAccessedTime = Instant.now()
        sessions().save(copy)
    }

    @Suppress("UNCHECKED_CAST")
    private fun sessions(): SessionRepository<Session> = sessionRepository as SessionRepository<Session>

    /** How many sessions hold a login of any kind. A provider's own login must never be one. */
    fun storedLogins(): Int =
        dsl.fetchCount(
            SPRING_SESSION_ATTRIBUTES,
            SPRING_SESSION_ATTRIBUTES.ATTRIBUTE_NAME.eq(SPRING_SECURITY_CONTEXT_KEY),
        )

    /** The login waiting in the session of [browser], as the sign-up state shows it, or null. */
    fun pendingOf(browser: TestBrowser): JsonNode? =
        browser
            .get("/api/v1/signup")
            .json
            .get("pending")
            ?.takeUnless { it.isNull }

    fun signUp(
        browser: TestBrowser,
        displayName: String = "새 회원",
        termsVersion: Int = 1,
    ): Reply =
        browser.send(
            "POST",
            "/api/v1/signup",
            """{"termsVersion":$termsVersion,"ageConfirmed":true,"displayName":"$displayName"}""",
        )

    companion object {
        /** Sent by the fake provider on purpose (or the framework's types that would carry it). */
        val TABLE_NEEDLES =
            listOf(
                LEAK_EMAIL,
                LEAK_EMAIL_DOMAIN,
                LEAK_NAME,
                FAKE_ACCESS_TOKEN,
                "OidcIdToken",
                "OAuth2AuthenticationToken",
                // The ID tokens themselves are added by tableNeedles().
                // The caller's address, which the framework's login keeps in its details.
                "127.0.0.1",
                "0:0:0:0:0:0:0:1",
            )

        /** The log may not even hold a subject. */
        val LOG_NEEDLES =
            listOf(
                LEAK_EMAIL,
                LEAK_EMAIL_DOMAIN,
                LEAK_NAME,
                FAKE_ACCESS_TOKEN,
                // The ID tokens are added by logNeedles(), not a bare "eyJ".
                FAKE_SUBJECT_PREFIX,
                TEST_ADMIN_SUBJECT,
            )

        @JvmStatic
        @DynamicPropertySource
        fun fakeProvider(registry: DynamicPropertyRegistry) {
            registry.add("mollu.auth.google.authorization-uri") { FakeOidcProvider.baseUrl + "/authorize" }
            registry.add("mollu.auth.google.token-uri") { FakeOidcProvider.baseUrl + "/token" }
            registry.add("mollu.auth.google.jwk-set-uri") { FakeOidcProvider.baseUrl + "/jwks" }
            // Given, to show that the login still never calls it.
            registry.add("mollu.auth.google.user-info-uri") { FakeOidcProvider.baseUrl + "/userinfo" }
        }
    }
}

/** [ProviderLogins] with a switch that makes the member lookup fail (test 9). */
class SwitchableProviderLogins(
    users: UserAccountRepository,
    identities: UserIdentityRepository,
    settings: AppSettingsRepository,
    roles: MemberRoles,
    clock: AuthClock,
    transactionManager: PlatformTransactionManager,
) : ProviderLogins(users, identities, settings, roles, clock, transactionManager) {
    @Volatile
    var failing = false

    override fun decide(
        provider: Provider,
        subject: String,
    ): ProviderLogin {
        if (failing) throw IllegalStateException("The member lookup failed (test switch)")
        return super.decide(provider, subject)
    }
}

@TestConfiguration(proxyBeanMethods = false)
class SwitchableProviderLoginsConfiguration {
    @Bean
    @Primary
    fun switchableProviderLogins(
        users: UserAccountRepository,
        identities: UserIdentityRepository,
        settings: AppSettingsRepository,
        roles: MemberRoles,
        clock: AuthClock,
        transactionManager: PlatformTransactionManager,
    ): SwitchableProviderLogins =
        SwitchableProviderLogins(users, identities, settings, roles, clock, transactionManager)
}
