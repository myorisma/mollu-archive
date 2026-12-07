package mollu.archive.security

import com.nimbusds.jose.JOSEObjectType
import com.nimbusds.jose.JWSAlgorithm
import com.nimbusds.jose.JWSHeader
import com.nimbusds.jose.crypto.RSASSASigner
import com.nimbusds.jose.jwk.JWKSet
import com.nimbusds.jose.jwk.RSAKey
import com.nimbusds.jose.jwk.gen.RSAKeyGenerator
import com.nimbusds.jwt.JWTClaimsSet
import com.nimbusds.jwt.SignedJWT
import com.sun.net.httpserver.HttpExchange
import com.sun.net.httpserver.HttpServer
import java.net.InetSocketAddress
import java.net.URLDecoder
import java.nio.charset.StandardCharsets
import java.time.Duration
import java.time.Instant
import java.util.Date
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.atomic.AtomicInteger

const val FAKE_CLIENT_ID = "fake-client-id"
const val FAKE_CLIENT_SECRET = "fake-client-secret"
const val GOOGLE_ISSUER = "https://accounts.google.com"

// What the fake provider puts in every answer on purpose, more than Google sends for scope openid.
// None of it may reach a table or the log (plan step 5, A4).
const val LEAK_EMAIL_DOMAIN = "leak-domain.example"
const val LEAK_EMAIL = "leak-check@$LEAK_EMAIL_DOMAIN"
const val LEAK_NAME = "Leaky Display Name"
const val FAKE_ACCESS_TOKEN = "fake-access-token-0123456789"

/**
 * Plays Google for the login tests (plan step 5, section 9): a token endpoint, a JWK set and a
 * UserInfo endpoint on a free local port. The browser never visits an authorization page: a test
 * reads `state` and `nonce` from the app's redirect and calls the app's callback itself.
 *
 * One per JVM, so the tests that use it share one Spring context.
 */
object FakeOidcProvider {
    /** What the next token answer says. A test changes it to make a login fail on purpose. */
    data class Answer(
        val subject: String,
        /** The `nonce` claim; the login's own value unless a test breaks it. */
        val nonce: String?,
        val audience: String = FAKE_CLIENT_ID,
        val issuer: String = GOOGLE_ISSUER,
        val issuedAt: Duration = Duration.ZERO,
        val expiresAt: Duration = Duration.ofMinutes(10),
        /** Signed with another key under the same key id: the signature is wrong. */
        val otherKey: Boolean = false,
        /** The token endpoint answers 400 `invalid_grant`. */
        val tokenError: Boolean = false,
    )

    private val key: RSAKey = RSAKeyGenerator(2048).keyID("fake-key").generate()
    private val otherKey: RSAKey = RSAKeyGenerator(2048).keyID("fake-key").generate()
    private val server: HttpServer = HttpServer.create(InetSocketAddress("localhost", 0), 0)

    @Volatile
    var next: Answer? = null

    /** The Discord id `/discord/users/@me` answers with; null makes the token request fail. */
    @Volatile
    var discordId: String? = null

    val discordUserRequests = AtomicInteger()

    val tokenRequests = AtomicInteger()
    val userInfoRequests = AtomicInteger()

    /** The header every ID token of this provider has: its first part, the same for all. */
    private val idTokenHeader: JWSHeader =
        JWSHeader
            .Builder(JWSAlgorithm.RS256)
            .keyID(key.keyID)
            .type(JOSEObjectType.JWT)
            .build()

    /** That header as the ID token writes it (base64url), which no stored value may hold. */
    val idTokenHeaderPart: String = idTokenHeader.toBase64URL().toString()

    /** The ID tokens handed out since [reset], whole. */
    val issuedIdTokens: MutableList<String> = CopyOnWriteArrayList()

    /** The `code_verifier` of the last token request (PKCE). */
    @Volatile
    var lastCodeVerifier: String? = null

    val baseUrl: String
        get() = "http://localhost:${server.address.port}"

    init {
        server.createContext("/token") { exchange -> token(exchange) }
        server.createContext("/jwks") { exchange -> respond(exchange, 200, JWKSet(key.toPublicJWK()).toString()) }
        server.createContext("/userinfo") { exchange ->
            userInfoRequests.incrementAndGet()
            respond(exchange, 200, """{"sub":"userinfo-sub","email":"$LEAK_EMAIL","name":"$LEAK_NAME"}""")
        }
        // Discord (plain OAuth2): a token with no ID token, and the user with more than the id.
        server.createContext("/discord/token") { exchange ->
            tokenRequests.incrementAndGet()
            exchange.requestBody.readAllBytes()
            if (discordId == null) {
                respond(exchange, 400, """{"error":"invalid_grant"}""")
            } else {
                respond(
                    exchange,
                    200,
                    """{"access_token":"$FAKE_ACCESS_TOKEN","token_type":"Bearer","expires_in":3600,"scope":"identify"}""",
                )
            }
        }
        server.createContext("/discord/users/@me") { exchange ->
            discordUserRequests.incrementAndGet()
            respond(
                exchange,
                200,
                """{"id":"$discordId","username":"$LEAK_NAME","global_name":"$LEAK_NAME",""" +
                    """"avatar":"leak-avatar-hash","email":"$LEAK_EMAIL","locale":"ko"}""",
            )
        }
        server.start()
    }

    fun reset() {
        next = null
        discordId = null
        discordUserRequests.set(0)
        tokenRequests.set(0)
        userInfoRequests.set(0)
        lastCodeVerifier = null
        issuedIdTokens.clear()
    }

    private fun token(exchange: HttpExchange) {
        tokenRequests.incrementAndGet()
        val form =
            String(exchange.requestBody.readAllBytes(), StandardCharsets.UTF_8)
                .split('&')
                .filter { it.isNotEmpty() }
                .associate {
                    val (name, value) = it.split('=', limit = 2)
                    name to URLDecoder.decode(value, StandardCharsets.UTF_8)
                }
        lastCodeVerifier = form["code_verifier"]
        val answer = next ?: return respond(exchange, 500, """{"error":"server_error"}""")
        if (answer.tokenError) {
            return respond(exchange, 400, """{"error":"invalid_grant","error_description":"$LEAK_EMAIL"}""")
        }
        val now = Instant.now()
        val claims =
            JWTClaimsSet
                .Builder()
                .issuer(answer.issuer)
                .subject(answer.subject)
                .audience(answer.audience)
                .issueTime(Date.from(now.plus(answer.issuedAt)))
                .expirationTime(Date.from(now.plus(answer.expiresAt)))
                .claim("nonce", answer.nonce)
                .claim("email", LEAK_EMAIL)
                .claim("email_verified", true)
                .claim("name", LEAK_NAME)
                .build()
        val jwt =
            SignedJWT(idTokenHeader, claims)
        jwt.sign(RSASSASigner(if (answer.otherKey) otherKey else key))
        issuedIdTokens.add(jwt.serialize())
        respond(
            exchange,
            200,
            """{"access_token":"$FAKE_ACCESS_TOKEN","token_type":"Bearer","expires_in":3600,""" +
                """"scope":"openid","id_token":"${jwt.serialize()}"}""",
        )
    }

    private fun respond(
        exchange: HttpExchange,
        status: Int,
        body: String,
    ) {
        val bytes = body.toByteArray()
        exchange.requestBody.readAllBytes()
        exchange.responseHeaders.add("Content-Type", "application/json")
        exchange.sendResponseHeaders(status, bytes.size.toLong())
        exchange.responseBody.use { it.write(bytes) }
    }
}
