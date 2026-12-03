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
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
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
    @BeforeEach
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
                """"clientExtensionResults":{},"authenticatorAttachment":"platform"},"label":"$label"}}"""
        val registered = browser.send("POST", "/webauthn/register", body)
        assertEquals(200, registered.status, registered.toString())
        return id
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
}
