package mollu.archive.security

import com.webauthn4j.data.AttestationConveyancePreference
import com.webauthn4j.data.AuthenticatorSelectionCriteria
import com.webauthn4j.data.PublicKeyCredentialCreationOptions
import com.webauthn4j.data.PublicKeyCredentialParameters
import com.webauthn4j.data.PublicKeyCredentialRequestOptions
import com.webauthn4j.data.PublicKeyCredentialRpEntity
import com.webauthn4j.data.PublicKeyCredentialType
import com.webauthn4j.data.PublicKeyCredentialUserEntity
import com.webauthn4j.data.ResidentKeyRequirement
import com.webauthn4j.data.UserVerificationRequirement
import com.webauthn4j.data.attestation.statement.COSEAlgorithmIdentifier
import com.webauthn4j.data.client.Origin
import com.webauthn4j.data.client.challenge.DefaultChallenge
import com.webauthn4j.test.authenticator.webauthn.NoneAttestationAuthenticator
import com.webauthn4j.test.authenticator.webauthn.WebAuthnAuthenticatorAdaptor
import com.webauthn4j.test.client.ClientPlatform
import mollu.archive.security.GoogleLoginFlowTest.Companion.MEMBER_LOGIN_ATTRIBUTES
import mollu.archive.security.GoogleLoginFlowTest.Companion.PENDING_ATTRIBUTES
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import tools.jackson.databind.json.JsonMapper
import java.util.Base64
import kotlin.test.assertEquals
import kotlin.test.assertNotEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

/**
 * Passkeys from end to end (spec 3.1, 3.2, 8, 10 step 13) on the real server, with webauthn4j's
 * software authenticator in place of the browser and the device: registering one from a member's
 * session, the list and deleting, and the sign-in with no user name.
 */
class PasskeyLoginTest : GoogleLoginTest() {
    // After too: WithdrawalTest starts from empty passkey tables, and member numbers start at 1 again.
    @BeforeEach
    @AfterEach
    fun clearPasskeys() {
        dsl.execute("truncate user_entities, user_credentials cascade")
    }

    private fun decode(text: String): ByteArray = Base64.getUrlDecoder().decode(text)

    private fun encode(bytes: ByteArray): String = Base64.getUrlEncoder().withoutPadding().encodeToString(bytes)

    /** A device whose browser shows the dev screen's origin, one of the allowed ones. */
    private fun device(origin: String = "http://localhost:5173") =
        ClientPlatform(Origin(origin), WebAuthnAuthenticatorAdaptor(NoneAttestationAuthenticator()))

    /** A member's browser, logged in with Google. Returns the member number with it. */
    private fun member(
        subject: String,
        displayName: String = "패스키회원",
    ): Pair<TestBrowser, Long> {
        val id = insertMember("$FAKE_SUBJECT_PREFIX$subject", displayName = displayName)
        val browser = browser()
        assertEquals("/", browser.logInWithGoogle("$FAKE_SUBJECT_PREFIX$subject").redirect)
        return browser to id
    }

    /** What 내 정보's "패스키 등록" does. Returns the credential id. */
    private fun register(
        browser: TestBrowser,
        device: ClientPlatform,
        label: String,
        expectName: String? = null,
    ): String {
        val (registered, id) = sendRegistration(browser, device, label, expectName)
        assertEquals(200, registered.status, registered.toString())
        return id
    }

    /** The registration's two requests, with [label] as the name. Returns the answer and the credential id. */
    private fun sendRegistration(
        browser: TestBrowser,
        device: ClientPlatform,
        label: String,
        expectName: String? = null,
        path: String = "/webauthn/register",
        contentType: String = "application/json",
    ): Pair<Reply, String> {
        val reply = browser.send("POST", "/webauthn/register/options")
        assertEquals(200, reply.status, reply.toString())
        val o = reply.json
        if (expectName != null) {
            assertEquals(expectName, o.get("user").get("name").asString())
            assertEquals(expectName, o.get("user").get("displayName").asString())
        }
        val options =
            PublicKeyCredentialCreationOptions(
                PublicKeyCredentialRpEntity(o.get("rp").get("id").asString(), o.get("rp").get("name").asString()),
                PublicKeyCredentialUserEntity(
                    decode(o.get("user").get("id").asString()),
                    o.get("user").get("name").asString(),
                    o.get("user").get("displayName").asString(),
                ),
                DefaultChallenge(decode(o.get("challenge").asString())),
                listOf(
                    PublicKeyCredentialParameters(PublicKeyCredentialType.PUBLIC_KEY, COSEAlgorithmIdentifier.ES256),
                ),
                o.get("timeout").asLong(),
                emptyList(),
                AuthenticatorSelectionCriteria(
                    null,
                    true,
                    ResidentKeyRequirement.REQUIRED,
                    UserVerificationRequirement.PREFERRED,
                ),
                AttestationConveyancePreference.NONE,
                null,
            )
        val credential = device.create(options)
        val id = encode(credential.rawId!!)
        val body =
            """{"publicKey":{"credential":{"id":"$id","rawId":"$id","type":"public-key",""" +
                """"response":{"attestationObject":"${encode(credential.response!!.attestationObject)}",""" +
                """"clientDataJSON":"${encode(credential.response!!.clientDataJSON)}","transports":["internal"]},""" +
                """"clientExtensionResults":{},"authenticatorAttachment":"platform"},"label":${json.writeValueAsString(
                    label,
                )}}}"""
        return browser.send("POST", path, body, contentType = contentType) to id
    }

    /** What the login popup's "패스키로 로그인" does: no user name anywhere. */
    private fun logIn(
        browser: TestBrowser,
        device: ClientPlatform,
    ): Reply {
        val reply = browser.send("POST", "/webauthn/authenticate/options")
        assertEquals(200, reply.status, reply.toString())
        val o = reply.json
        val options =
            PublicKeyCredentialRequestOptions(
                DefaultChallenge(decode(o.get("challenge").asString())),
                o.get("timeout").asLong(),
                o.get("rpId").asString(),
                emptyList(),
                UserVerificationRequirement.PREFERRED,
                null,
            )
        val assertion = device.get(options)
        val response = assertion.response!!
        val id = encode(assertion.rawId!!)
        val body =
            """{"id":"$id","rawId":"$id","type":"public-key",""" +
                """"response":{"authenticatorData":"${encode(response.authenticatorData)}",""" +
                """"clientDataJSON":"${encode(response.clientDataJSON)}",""" +
                """"signature":"${encode(response.signature)}","userHandle":"${encode(response.userHandle!!)}"},""" +
                """"clientExtensionResults":{},"authenticatorAttachment":"platform"}"""
        return browser.send("POST", "/login/webauthn", body)
    }

    private val json: JsonMapper = JsonMapper.builder().build()

    private fun credentialCount(): Int = dsl.fetchCount(dsl.selectFrom("user_credentials"))

    @Test
    fun `a passkey registered by a member logs the same member in, with a new session id`() {
        val (owner, ownerId) = member("owner", displayName = "패스키주인")
        member("someone-else")
        val device = device()

        val credentialId = register(owner, device, "내 휴대폰", expectName = "패스키주인")
        // The user entity is named by the member number; nothing of the provider is stored.
        assertEquals(
            listOf(ownerId.toString()),
            dsl.resultQuery("select name from user_entities").fetch(0, String::class.java),
        )
        val list = owner.get("/api/v1/me/passkeys")
        assertEquals(200, list.status, list.toString())
        assertEquals(1, list.json.size())
        assertEquals(
            credentialId,
            list.json
                .get(0)
                .get("id")
                .asString(),
        )
        assertEquals(
            "내 휴대폰",
            list.json
                .get(0)
                .get("label")
                .asString(),
        )
        assertNotNull(
            list.json
                .get(0)
                .get("createdAt")
                .asString(),
        )

        // A fresh browser: no cookie, no user name.
        val fresh = browser()
        val login =
            run {
                val options = fresh.send("POST", "/webauthn/authenticate/options")
                assertEquals(200, options.status)
                val before = fresh.sessionId()
                assertNotNull(before)
                logIn(fresh, device).also { assertNotEquals(before, fresh.sessionId()) }
            }
        assertEquals(200, login.status, login.toString())
        assertEquals("""{"authenticated":true}""", login.body)
        assertEquals(MEMBER_LOGIN_ATTRIBUTES, sessionAttributesOf(fresh))
        assertEquals(ownerId.toString(), sessionOf(fresh)!!.second)
        val me = fresh.get("/api/v1/me")
        assertEquals(200, me.status, me.toString())
        assertEquals("패스키주인", me.json.get("displayName").asString())
        assertEquals("member", me.json.get("role").asString())
        // A member's write works after a passkey login: the new CSRF token comes with the next GET.
        assertEquals(1, fresh.get("/api/v1/me/passkeys").json.size())
    }

    /** A request that loaded the session of the passkey's start ends after the passkey login. */
    @Test
    fun `a late save of the session the passkey started keeps the member logged in`() {
        val (owner, ownerId) = member("late-passkey")
        val device = device()
        register(owner, device, "노트북")

        val fresh = browser()
        assertEquals(200, fresh.send("POST", "/webauthn/authenticate/options").status)
        val startId = fresh.sessionId()!!
        val late = loadedByAnotherRequest(startId)
        val login = logIn(fresh, device)
        assertEquals("""{"authenticated":true}""", login.body)
        val memberSessionId = fresh.sessionId()!!
        assertNotEquals(startId, memberSessionId)
        saveLate(late)

        assertTrue(memberSessionId in sessionIds(), "session ids after the late save (start $startId): ${sessionIds()}")
        assertTrue(startId !in sessionIds(), "the start's id is dead")
        assertEquals(ownerId.toString(), sessionOf(fresh)!!.second)
        assertEquals(MEMBER_LOGIN_ATTRIBUTES, sessionAttributesOf(fresh))
        fresh.get("/api/v1/me").let { assertEquals(200, it.status, it.toString()) }
    }

    @Test
    fun `a member on older terms waits for agreeing again after a passkey`() {
        val (owner, _) = member("old-terms")
        val device = device()
        register(owner, device, "노트북")

        clock.termsVersionOverride = 2
        val fresh = browser()
        val login = logIn(fresh, device)
        assertEquals(200, login.status, login.toString())
        assertEquals("""{"authenticated":false,"step":"consent"}""", login.body)
        assertEquals(PENDING_ATTRIBUTES, sessionAttributesOf(fresh))
        assertEquals(401, fresh.get("/api/v1/me").status)
        val pending = pendingOf(fresh)!!
        assertEquals("reconsent", pending.get("reason").asString())
        assertEquals("google", pending.get("provider").asString())
        // Only the owner's own session holds a login.
        assertEquals(1, storedLogins())
    }

    @Test
    fun `a deleted passkey signs in no more, and only its member deletes it`() {
        val (owner, _) = member("deletes")
        val (other, _) = member("intruder")
        val device = device()
        val credentialId = register(owner, device, "지울 것")

        val notHis = other.send("DELETE", "/api/v1/me/passkeys/$credentialId")
        assertEquals(404, notHis.status, notHis.toString())
        assertEquals("passkeyNotFound", notHis.json.get("code").asString())
        val notHisEither = other.send("DELETE", "/webauthn/register/$credentialId")
        assertTrue(notHisEither.status in listOf(403, 404), notHisEither.toString())
        assertEquals(1, credentialCount())
        assertEquals(0, other.get("/api/v1/me/passkeys").json.size())

        assertEquals(403, owner.send("DELETE", "/api/v1/me/passkeys/$credentialId", csrf = false).status)
        assertEquals(204, owner.send("DELETE", "/api/v1/me/passkeys/$credentialId").status)
        assertEquals(0, credentialCount())

        val fresh = browser()
        val login = logIn(fresh, device)
        assertEquals(401, login.status, login.toString())
        assertEquals(PasskeyLoginFailureHandler.CODE, login.json.get("code").asString())
        assertEquals(401, fresh.get("/api/v1/me").status)
    }

    @Test
    fun `a passkey is renamed under the registration's rule, only by its member, and still signs in`() {
        val (owner, _) = member("renames", displayName = "바꾸는회원")
        val (other, _) = member("renames-not")
        val device = device()
        val credentialId = register(owner, device, "옛 이름")
        val path = "/api/v1/me/passkeys/$credentialId"

        val refused = listOf("", "   ", "가".repeat(41), "줄\n바꿈", "탭\t이름")
        refused.forEach { label ->
            val reply = owner.send("PATCH", path, json.writeValueAsString(mapOf("label" to label)))
            assertEquals(400, reply.status, "${label.take(20)}: $reply")
            assertEquals(PasskeyLabelFilter.CODE, reply.json.get("code").asString())
        }
        val notHis = other.send("PATCH", path, """{"label":"가로채기"}""")
        assertEquals(404, notHis.status, notHis.toString())
        assertEquals("passkeyNotFound", notHis.json.get("code").asString())
        assertEquals(404, owner.send("PATCH", "/api/v1/me/passkeys/none", """{"label":"없음"}""").status)
        assertEquals(403, owner.send("PATCH", path, """{"label":"토큰 없음"}""", csrf = false).status)
        assertEquals(401, browser().send("PATCH", path, """{"label":"손님"}""").status)

        val renamed =
            owner.send(
                "PATCH",
                path,
                json.writeValueAsString(
                    mapOf("label" to "  가가가가가가가가가가가가가가가가가가가가가가가가가가가가가가가가가가가가가가가가  "),
                ),
            )
        assertEquals(204, renamed.status, renamed.toString())
        val list = owner.get("/api/v1/me/passkeys").json
        assertEquals(1, list.size())
        assertEquals("가".repeat(40), list.get(0).get("label").asString())

        // Only the name changed: the same passkey signs the same member in.
        val fresh = browser()
        assertEquals(200, logIn(fresh, device).status)
        assertEquals(
            "바꾸는회원",
            fresh
                .get("/api/v1/me")
                .json
                .get("displayName")
                .asString(),
        )
    }

    @Test
    fun `a passkey from another origin is refused`() {
        val (owner, _) = member("origin")
        val device = device()
        register(owner, device, "기기")
        device.origin = Origin("https://evil.example")
        val login = logIn(browser(), device)
        assertEquals(401, login.status, login.toString())
        assertEquals(PasskeyLoginFailureHandler.CODE, login.json.get("code").asString())
    }

    @Test
    fun `the passkey name follows the screen's rule, and the server stores it trimmed`() {
        val (owner, _) = member("labels")
        val refused =
            listOf(
                "",
                "   ",
                "가".repeat(41),
                "a".repeat(10_000),
                "줄\n바꿈",
                "탭\t이름",
                "널\u0000",
                "\u007f",
            )
        refused.forEach { label ->
            val (reply, _) = sendRegistration(owner, device(), label)
            assertEquals(400, reply.status, "${label.take(20)}: $reply")
            assertEquals("application/problem+json", reply.headers.firstValue("Content-Type").orElse(null))
            assertEquals(PasskeyLabelFilter.CODE, reply.json.get("code").asString())
        }
        assertEquals(0, credentialCount())

        // A missing name is refused as well; a body the framework cannot read is its own 400.
        val noLabel = owner.send("POST", "/webauthn/register", """{"publicKey":{"credential":{}}}""")
        assertEquals(400, noLabel.status, noLabel.toString())
        assertEquals(PasskeyLabelFilter.CODE, noLabel.json.get("code").asString())
        assertEquals(400, owner.send("POST", "/webauthn/register", "not json").status)
        // Without the CSRF token the token check answers first.
        val noToken = owner.send("POST", "/webauthn/register", """{"publicKey":{"label":""}}""", csrf = false)
        assertEquals(403, noToken.status, noToken.toString())
        assertEquals(SecurityProblems.CSRF, noToken.json.get("code").asString())

        // 40 characters fit, counted as the screen counts them; the ends' white space is dropped.
        register(owner, device(), "가".repeat(40))
        register(owner, device(), "  내 노트북  ")
        val list = owner.get("/api/v1/me/passkeys").json
        val labels = (0 until list.size()).map { list.get(it).get("label").asString() }
        assertEquals(listOf("가".repeat(40), "내 노트북"), labels)
    }

    @Test
    fun `a registration body over 64 KiB is 413 passkeyTooLarge`() {
        val (owner, _) = member("too-large")
        val shell = """{"publicKey":{"label":""}}"""
        // Exactly 64 KiB still reaches the name check.
        val fits =
            owner.send(
                "POST",
                "/webauthn/register",
                shell.replace(
                    "\"\"",
                    "\"" + "a".repeat(65_536 - shell.length) + "\"",
                ),
            )
        assertEquals(400, fits.status, fits.toString())
        assertEquals(PasskeyLabelFilter.CODE, fits.json.get("code").asString())
        val over =
            owner.send(
                "POST",
                "/webauthn/register",
                shell.replace(
                    "\"\"",
                    "\"" + "a".repeat(65_537 - shell.length) + "\"",
                ),
            )
        assertEquals(413, over.status, over.toString())
        assertEquals("application/problem+json", over.headers.firstValue("Content-Type").orElse(null))
        assertEquals("passkeyTooLarge", over.json.get("code").asString())
        assertEquals(0, credentialCount())
    }

    @Test
    fun `the name is checked on the registration's encoded path too`() {
        val (owner, _) = member("encoded-path")
        listOf("가".repeat(41), "a".repeat(2000)).forEach { label ->
            val (reply, _) = sendRegistration(owner, device(), label, path = "/webauthn/regist%65r")
            assertEquals(400, reply.status, reply.toString())
            assertEquals(PasskeyLabelFilter.CODE, reply.json.get("code").asString())
        }
        assertEquals(0, credentialCount())
        // A good name on the same encoded address is the framework's registration, as before.
        val (good, _) = sendRegistration(owner, device(), "기기", path = "/webauthn/regist%65r")
        assertEquals(200, good.status, good.toString())
        assertEquals(1, credentialCount())
    }

    @Test
    fun `the framework reads the name that was checked, whatever charset the request names`() {
        val (owner, _) = member("charset")
        val latin1 = "application/json;charset=ISO-8859-1"
        // UTF-8 bytes under a Latin-1 header: a C1 control character is refused.
        val (c1, _) = sendRegistration(owner, device(), "이름\u0085", contentType = latin1)
        assertEquals(400, c1.status, c1.toString())
        assertEquals(PasskeyLabelFilter.CODE, c1.json.get("code").asString())
        val (long, _) = sendRegistration(owner, device(), "가".repeat(41), contentType = latin1)
        assertEquals(400, long.status, long.toString())
        assertEquals(0, credentialCount())

        // 40 Korean characters stay 40: the framework reads them as UTF-8, as they were checked.
        val (fits, _) = sendRegistration(owner, device(), "가".repeat(40), contentType = latin1)
        assertEquals(200, fits.status, fits.toString())
        val list = owner.get("/api/v1/me/passkeys").json
        assertEquals(1, list.size())
        assertEquals("가".repeat(40), list.get(0).get("label").asString())
    }

    @Test
    fun `a passkey whose member is gone signs nobody in`() {
        val (owner, ownerId) = member("gone")
        val device = device()
        register(owner, device, "남은 패스키")
        dsl.execute("delete from users where id = ?", ownerId)
        // V23 has no key to users, so the passkey stays behind.
        assertEquals(1, credentialCount())

        val fresh = browser()
        val login = logIn(fresh, device)
        assertEquals(401, login.status, login.toString())
        assertEquals(PasskeyLoginFailureHandler.CODE, login.json.get("code").asString())
        assertNull(sessionOf(fresh)?.second)
        assertEquals(401, fresh.get("/api/v1/me").status)
    }

    @Test
    fun `a member on older terms with no social login left is not signed in either`() {
        // The success handler's "no member" branch: the passkey checks out and the member row is
        // there, but there is no social login to agree again with.
        val (owner, ownerId) = member("no-identity")
        val device = device()
        register(owner, device, "기기")
        dsl.execute("delete from user_identities where user_id = ?", ownerId)
        clock.termsVersionOverride = 2

        val fresh = browser()
        val login = logIn(fresh, device)
        assertEquals(401, login.status, login.toString())
        assertEquals(PasskeyLoginFailureHandler.CODE, login.json.get("code").asString())
        assertTrue(sessionAttributesOf(fresh).intersect(MEMBER_LOGIN_ATTRIBUTES + PENDING_ATTRIBUTES).isEmpty())
        assertNull(pendingOf(fresh))
        assertEquals(401, fresh.get("/api/v1/me").status)
    }

    @Test
    fun `a visitor gets no registration and no list, and the rest of webauthn is closed`() {
        val visitor = browser()
        // The framework's registration filter answers before the rules: 400 with no member.
        assertTrue(visitor.send("POST", "/webauthn/register/options").status in listOf(400, 401))
        assertTrue(visitor.send("POST", "/webauthn/register", "{}").status in listOf(400, 401))
        assertEquals(401, visitor.get("/api/v1/me/passkeys").status)
        assertEquals(401, visitor.send("DELETE", "/api/v1/me/passkeys/x").status)
        // The framework's registration page is off, and nothing else under /webauthn is open.
        assertTrue(visitor.get("/webauthn/register").status in listOf(401, 403, 404))
        assertNull(dsl.resultQuery("select name from user_entities").fetchOne())
    }

    @Test
    fun `another member's passkey sign-in during a link drops the intent, and attaches nothing to either`() {
        val device = device()
        val (owner, ownerId) = member("passkey-owner")
        register(owner, device, "주인 패스키")
        // A member with no social login left, linking Google.
        val (browser, linkerId) = member("linker")
        dsl.execute("delete from user_identities where user_id = $linkerId")
        val start = browser.send("POST", "/api/v1/me/identities/google/link")
        assertEquals(200, start.status, start.toString())
        val toProvider = browser.get(start.json.get("location").asString())
        assertEquals(302, toProvider.status, toProvider.toString())

        // The passkey's member signs in on the same browser before Google answers.
        assertEquals(200, logIn(browser, device).status)
        assertEquals(ownerId.toString(), sessionOf(browser)!!.second)
        // The intent went with the new login; the provider's round trip itself is still there.
        assertTrue(sessionAttributesOf(browser).none { it.startsWith("mollu.link.") })

        val newcomer = "${FAKE_SUBJECT_PREFIX}newcomer"
        val back =
            browser.finishGoogleLogin(
                toProvider.redirectQuery,
                FakeOidcProvider.Answer(newcomer, toProvider.redirectQuery["nonce"]),
            )
        assertTrue(back.redirect?.startsWith("/me?link=") != true, back.toString())
        assertEquals(0, dsl.fetchCount(dsl.selectFrom("user_identities").where("subject = ?", newcomer)))
        assertEquals(0, dsl.fetchCount(dsl.selectFrom("user_identities").where("user_id = ?", linkerId)))
        assertEquals(1, dsl.fetchCount(dsl.selectFrom("user_identities").where("user_id = ?", ownerId)))
    }
}
