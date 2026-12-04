package mollu.archive.security

import mollu.archive.account.TEST_ADMIN_SUBJECT
import mollu.archive.jooq.tables.references.USERS
import mollu.archive.jooq.tables.references.USER_IDENTITIES
import mollu.archive.security.GoogleLoginFlowTest.Companion.MEMBER_LOGIN_ATTRIBUTES
import org.junit.jupiter.api.Test
import org.springframework.boot.test.system.CapturedOutput
import java.time.Duration
import java.time.ZoneOffset
import kotlin.test.assertEquals
import kotlin.test.assertNotEquals
import kotlin.test.assertTrue

/**
 * Linking and unlinking a social account from 내 정보 (spec 3.2, 8; spec 10 step 13, cautions 2
 * and 3): the whole round trip of starting a link, going to the provider and coming back to
 * attach, through the real server, the session tables and the two fake providers.
 */
class AccountLinkTest : BothProvidersLoginTest() {
    private val discordId = "${FAKE_SUBJECT_PREFIX}discord-1"

    /** A member made with Google, logged in on a new browser. */
    private fun googleMember(subject: String = "${FAKE_SUBJECT_PREFIX}google-1"): Pair<Long, TestBrowser> {
        val id = insertMember(subject)
        val browser = browser()
        assertEquals("/", browser.logInWithGoogle(subject).redirect)
        return id to browser
    }

    /** `POST /me/identities/{provider}/link`. */
    private fun TestBrowser.startLink(provider: String): Reply = send("POST", "/api/v1/me/identities/$provider/link")

    /** Starts a Discord link and follows the start address to the provider: its query. */
    private fun TestBrowser.toDiscord(): Map<String, String> {
        val start = startLink("discord")
        assertEquals(200, start.status, start.toString())
        assertEquals("/oauth2/authorization/discord?return=/me", start.json.get("location").asString())
        val toProvider = get(start.json.get("location").asString())
        assertEquals(302, toProvider.status, toProvider.toString())
        return toProvider.redirectQuery
    }

    private fun providersOf(memberId: Long): List<String> =
        dsl
            .select(USER_IDENTITIES.PROVIDER)
            .from(USER_IDENTITIES)
            .where(USER_IDENTITIES.USER_ID.eq(memberId))
            .orderBy(USER_IDENTITIES.ID)
            .fetch(USER_IDENTITIES.PROVIDER)
            .filterNotNull()

    private fun insertIdentity(
        memberId: Long,
        provider: String,
        subject: String,
    ) {
        dsl
            .insertInto(USER_IDENTITIES)
            .set(USER_IDENTITIES.USER_ID, memberId)
            .set(USER_IDENTITIES.PROVIDER, provider)
            .set(USER_IDENTITIES.SUBJECT, subject)
            .set(USER_IDENTITIES.CREATED_AT, clock.now().atOffset(ZoneOffset.UTC))
            .execute()
    }

    private fun TestBrowser.meProviders(): List<String> {
        val me = get("/api/v1/me")
        assertEquals(200, me.status, me.toString())
        val identities = me.json.get("identities")
        return (0 until identities.size()).map { identities.get(it).get("provider").asString() }
    }

    // ---- linking ----

    @Test
    fun `a member links Discord and stays the same member, then signs in with either`(output: CapturedOutput) {
        clock.freeze()
        val (memberId, browser) = googleMember()
        val before = browser.sessionId()

        clock.offset = Duration.ofMinutes(1)
        val back = browser.finishDiscord(browser.toDiscord(), discordId)
        assertEquals(302, back.status, back.toString())
        assertEquals("/me?link=done&provider=discord", back.redirect)
        // The framework changed the session id; the member and nothing else is in it again.
        assertNotEquals(before, browser.sessionId())
        assertEquals(1_209_600 to memberId.toString(), sessionOf(browser))
        assertEquals(MEMBER_LOGIN_ATTRIBUTES, sessionAttributesOf(browser))
        assertEquals(listOf("google", "discord"), browser.meProviders())
        assertEquals(listOf("google", "discord"), providersOf(memberId))
        assertTrue(logOfThisTest(output).lines().any { it.endsWith("Link with discord: done") })

        // Linking keeps the login time: the absolute limit still counts from the Google login.
        clock.offset = Duration.ofDays(14).minusSeconds(1)
        assertEquals(200, browser.get("/api/v1/me").status)
        clock.offset = Duration.ofDays(14).plusSeconds(1)
        assertEquals(401, browser.get("/api/v1/me").status)
        clock.reset()

        // Discord now signs the same member in, from a new browser.
        val other = browser()
        assertEquals("/", other.finishDiscord(other.startDiscord(), discordId).redirect)
        assertEquals(memberId.toString(), sessionOf(other)!!.second)
    }

    @Test
    fun `the intent is used once, and going to the provider again is an ordinary sign-in`() {
        val (memberId, browser) = googleMember()
        assertEquals("/me?link=done&provider=discord", browser.finishDiscord(browser.toDiscord(), discordId).redirect)

        // No intent now: the same Discord account signs its member in, back to the return address.
        assertEquals("/raids/1", browser.finishDiscord(browser.startDiscord("/raids/1"), discordId).redirect)
        assertEquals(memberId.toString(), sessionOf(browser)!!.second)
        assertEquals(listOf("google", "discord"), providersOf(memberId))
    }

    @Test
    fun `an account linked to another member is refused, and the member stays`() {
        val owner = insertMember("${FAKE_SUBJECT_PREFIX}owner")
        insertIdentity(owner, "discord", discordId)
        val (memberId, browser) = googleMember()

        val back = browser.finishDiscord(browser.toDiscord(), discordId)
        assertEquals("/me?link=taken&provider=discord", back.redirect)
        assertEquals(memberId.toString(), sessionOf(browser)!!.second)
        assertEquals(listOf("google"), providersOf(memberId))
        assertEquals(listOf("google", "discord"), providersOf(owner))
    }

    @Test
    fun `another Discord account linked meanwhile is refused as already`() {
        val (memberId, browser) = googleMember()
        val start = browser.toDiscord()
        // Another tab linked a different Discord account after this start.
        insertIdentity(memberId, "discord", "${FAKE_SUBJECT_PREFIX}discord-other")

        assertEquals("/me?link=already&provider=discord", browser.finishDiscord(start, discordId).redirect)
        assertEquals(memberId.toString(), sessionOf(browser)!!.second)
        assertEquals(0, dsl.fetchCount(USER_IDENTITIES, USER_IDENTITIES.SUBJECT.eq(discordId)))
    }

    @Test
    fun `the same Discord account linked meanwhile is done, and nothing changes`() {
        val (memberId, browser) = googleMember()
        val start = browser.toDiscord()
        insertIdentity(memberId, "discord", discordId)

        assertEquals("/me?link=done&provider=discord", browser.finishDiscord(start, discordId).redirect)
        assertEquals(listOf("google", "discord"), providersOf(memberId))
    }

    @Test
    fun `an expired intent is an error, and the session's member does not change`() {
        val (memberId, browser) = googleMember()
        val start = browser.toDiscord()
        clock.offset = Duration.ofMinutes(10).plusSeconds(1)

        assertEquals("/me?link=error&provider=discord", browser.finishDiscord(start, discordId).redirect)
        assertEquals(memberId.toString(), sessionOf(browser)!!.second)
        assertEquals(MEMBER_LOGIN_ATTRIBUTES, sessionAttributesOf(browser))
        assertEquals(listOf("google"), providersOf(memberId))
        // The Discord account's own member, had it one, would not be signed in either.
        assertEquals(0, dsl.fetchCount(USER_IDENTITIES, USER_IDENTITIES.SUBJECT.eq(discordId)))
    }

    @Test
    fun `an expired intent never signs in as the provider account's member`() {
        val owner = insertMember("${FAKE_SUBJECT_PREFIX}owner")
        insertIdentity(owner, "discord", discordId)
        val (memberId, browser) = googleMember()
        val start = browser.toDiscord()
        clock.offset = Duration.ofMinutes(11)

        assertEquals("/me?link=error&provider=discord", browser.finishDiscord(start, discordId).redirect)
        assertEquals(memberId.toString(), sessionOf(browser)!!.second)
        assertNotEquals(owner.toString(), sessionOf(browser)!!.second)
    }

    @Test
    fun `a link cancelled at the provider goes back with cancelled, still signed in`() {
        val (memberId, browser) = googleMember()
        val back = browser.cancelDiscord(browser.toDiscord())
        assertEquals("/me?link=cancelled&provider=discord", back.redirect)
        assertEquals(memberId.toString(), sessionOf(browser)!!.second)
        assertEquals(200, browser.get("/api/v1/me").status)
        assertEquals(MEMBER_LOGIN_ATTRIBUTES, sessionAttributesOf(browser))
    }

    @Test
    fun `a link the provider fails goes back with error, still signed in`() {
        val (memberId, browser) = googleMember()
        // Discord answers no id.
        assertEquals("/me?link=error&provider=discord", browser.finishDiscord(browser.toDiscord(), null).redirect)
        assertEquals(memberId.toString(), sessionOf(browser)!!.second)
        assertEquals(listOf("google"), providersOf(memberId))
    }

    @Test
    fun `a session that ended at the provider is an ordinary sign-in, with nothing linked`() {
        setSignupOpen(true)
        val (memberId, browser) = googleMember()
        val start = browser.toDiscord()
        // Logged out in another tab: the session and its intent are gone.
        assertEquals(204, browser.send("POST", "/logout").status)

        val back = browser.finishDiscord(start, discordId)
        // The start's state lived in the deleted session, so the framework refuses the callback.
        assertEquals("/?login=error", back.redirect)
        assertEquals(listOf("google"), providersOf(memberId))
    }

    @Test
    fun `another member's Google sign-in during a link ends the link as an error, and attaches nothing`() {
        val other = insertMember("${FAKE_SUBJECT_PREFIX}other")
        val (memberId, browser) = googleMember()
        val start = browser.toDiscord()

        // Another member's Google sign-in on the same browser comes back while the intent waits:
        // it is the link's end with the wrong provider, so nobody else is signed in.
        assertEquals("/me?link=error&provider=discord", browser.logInWithGoogle("${FAKE_SUBJECT_PREFIX}other").redirect)
        assertEquals(memberId.toString(), sessionOf(browser)!!.second)
        assertEquals(MEMBER_LOGIN_ATTRIBUTES, sessionAttributesOf(browser))

        // The intent was used up: the Discord answer that follows links nothing.
        val back = browser.finishDiscord(start, discordId)
        assertTrue(back.redirect?.startsWith("/me?link=") != true, back.toString())
        assertEquals(listOf("google"), providersOf(memberId))
        assertEquals(listOf("google"), providersOf(other))
        assertEquals(0, dsl.fetchCount(USER_IDENTITIES, USER_IDENTITIES.SUBJECT.eq(discordId)))
    }

    // ---- the start's refusals ----

    @Test
    fun `the start refuses a provider the member has, one that is not on, a guest and a GET`() {
        val (_, browser) = googleMember()
        browser.startLink("google").let {
            assertEquals(409, it.status, it.toString())
            assertEquals("providerAlreadyLinked", it.json.get("code").asString())
        }
        browser.startLink("github").let {
            assertEquals(400, it.status, it.toString())
            assertEquals("providerOff", it.json.get("code").asString())
        }
        // Without the CSRF header.
        assertEquals(403, browser.send("POST", "/api/v1/me/identities/discord/link", csrf = false).status)
        // Never a GET: it is not an address of the API.
        assertNotEquals(200, browser.get("/api/v1/me/identities/discord/link").status)
        assertEquals(MEMBER_LOGIN_ATTRIBUTES, sessionAttributesOf(browser))

        val guest = browser()
        guest.startLink("discord").let {
            assertEquals(401, it.status, it.toString())
            assertEquals("unauthenticated", it.json.get("code").asString())
        }
    }

    // ---- unlinking ----

    @Test
    fun `unlinking leaves the other login, keeps the session, and refuses the last one`() {
        val (memberId, browser) = googleMember()
        insertIdentity(memberId, "discord", discordId)

        // The provider this session signed in with: the session stays.
        assertEquals(204, browser.send("DELETE", "/api/v1/me/identities/google").status)
        assertEquals(listOf("discord"), browser.meProviders())

        browser.send("DELETE", "/api/v1/me/identities/google").let {
            assertEquals(404, it.status, it.toString())
            assertEquals("identityNotFound", it.json.get("code").asString())
        }
        browser.send("DELETE", "/api/v1/me/identities/discord").let {
            assertEquals(409, it.status, it.toString())
            assertEquals("lastSocialAccount", it.json.get("code").asString())
        }
        assertEquals(listOf("discord"), providersOf(memberId))

        // An unlinked account can be linked again.
        val start = linkGoogle(browser)
        val back =
            browser.finishGoogleLogin(
                start,
                FakeOidcProvider.Answer("${FAKE_SUBJECT_PREFIX}google-1", start["nonce"]),
            )
        assertEquals("/me?link=done&provider=google", back.redirect)
        assertEquals(listOf("discord", "google"), providersOf(memberId))
    }

    /** Starts a Google link and follows it to the fake provider. */
    private fun linkGoogle(browser: TestBrowser): Map<String, String> {
        val start = browser.startLink("google")
        assertEquals(200, start.status, start.toString())
        val toProvider = browser.get(start.json.get("location").asString())
        assertEquals(302, toProvider.status, toProvider.toString())
        return toProvider.redirectQuery
    }

    @Test
    fun `passkeys do not count, and the last social login stays`() {
        val (memberId, browser) = googleMember()
        dsl.execute("insert into user_entities (id, name) values ('handle-1', '$memberId')")
        dsl.execute(
            "insert into user_credentials (credential_id, user_entity_user_id, public_key, backup_eligible, " +
                "backup_state, label) values ('cred-1', 'handle-1', '\\x00', false, false, '패스키 1')",
        )
        try {
            browser.send("DELETE", "/api/v1/me/identities/google").let {
                assertEquals(409, it.status, it.toString())
                assertEquals("lastSocialAccount", it.json.get("code").asString())
            }
            browser.send("DELETE", "/api/v1/me/identities/github").let {
                assertEquals(404, it.status, it.toString())
                assertEquals("identityNotFound", it.json.get("code").asString())
            }
        } finally {
            dsl.execute("truncate user_entities, user_credentials cascade")
        }
        assertEquals(1, dsl.fetchCount(USERS))
    }

    @Test
    fun `the login that makes the admin cannot be unlinked, the admin's other one can`() {
        val admin = insertMember(TEST_ADMIN_SUBJECT, role = "admin")
        insertIdentity(admin, "discord", discordId)
        val browser = browser()
        assertEquals("/", browser.logInWithGoogle(TEST_ADMIN_SUBJECT).redirect)

        val identities = browser.get("/api/v1/me").json.get("identities")
        assertEquals(
            listOf("google" to true, "discord" to false),
            (0 until identities.size()).map {
                identities.get(it).get("provider").asString() to identities.get(it).get("adminIdentity").asBoolean()
            },
        )
        browser.send("DELETE", "/api/v1/me/identities/google").let {
            assertEquals(409, it.status, it.toString())
            assertEquals("adminIdentity", it.json.get("code").asString())
        }
        assertEquals(listOf("google", "discord"), providersOf(admin))

        assertEquals(204, browser.send("DELETE", "/api/v1/me/identities/discord").status)
        assertEquals(listOf("google"), providersOf(admin))
        assertEquals(1, dsl.fetchCount(USERS))
    }
}
