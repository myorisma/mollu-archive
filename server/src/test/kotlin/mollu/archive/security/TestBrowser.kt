package mollu.archive.security

import tools.jackson.databind.JsonNode
import tools.jackson.databind.json.JsonMapper
import java.net.CookieManager
import java.net.CookiePolicy
import java.net.URI
import java.net.URLDecoder
import java.net.URLEncoder
import java.net.http.HttpClient
import java.net.http.HttpHeaders
import java.net.http.HttpRequest
import java.net.http.HttpResponse
import java.nio.charset.StandardCharsets
import java.util.Base64

private val jsonMapper: JsonMapper = JsonMapper.builder().build()

/** One answer the [TestBrowser] got. */
class Reply(
    val status: Int,
    val body: String,
    val headers: HttpHeaders,
) {
    val json: JsonNode
        get() = jsonMapper.readTree(body)

    /** Where a redirect goes: path and query, whether Tomcat wrote the address whole or not. */
    val redirect: String?
        get() =
            headers
                .firstValue("Location")
                .map { location ->
                    val uri = URI(location)
                    uri.rawPath + (uri.rawQuery?.let { "?$it" } ?: "")
                }.orElse(null)

    /** The query of the redirect, decoded. */
    val redirectQuery: Map<String, String>
        get() = queryOf(URI(headers.firstValue("Location").orElseThrow()).rawQuery.orEmpty())

    /** The `Set-Cookie` header for [name], if the answer has one. */
    fun setCookie(name: String): String? = headers.allValues("Set-Cookie").lastOrNull { it.startsWith("$name=") }

    /** Whether the answer deletes the cookie [name]: Max-Age=0, or (Tomcat's way) an Expires in 1970. */
    fun expiresCookie(name: String): Boolean =
        setCookie(name)?.let { "Max-Age=0" in it || "Expires=Thu, 01 Jan 1970" in it } ?: false

    override fun toString(): String = "Reply($status, ${headers.firstValue("Location").orElse("")}, $body)"
}

/**
 * A browser for the login tests (plan step 5, section 9): it keeps cookies and does not follow
 * redirects. A write sends the CSRF token the way the screen does: the `XSRF-TOKEN` cookie's value
 * in the `X-XSRF-TOKEN` header, after a `GET /api/v1/signup` when there is no cookie yet.
 */
class TestBrowser(
    private val baseUrl: String,
) : AutoCloseable {
    private val cookies = CookieManager(null, CookiePolicy.ACCEPT_ALL)
    private val client: HttpClient =
        HttpClient
            .newBuilder()
            .cookieHandler(cookies)
            .followRedirects(HttpClient.Redirect.NEVER)
            .build()

    fun get(path: String): Reply = exchange(HttpRequest.newBuilder(uri(path)).GET())

    fun send(
        method: String,
        path: String,
        body: String? = null,
        csrf: Boolean = true,
        contentType: String = "application/json",
    ): Reply {
        val builder =
            HttpRequest
                .newBuilder(uri(path))
                .method(method, HttpRequest.BodyPublishers.ofString(body ?: ""))
        if (body != null) builder.header("Content-Type", contentType)
        if (csrf) {
            if (cookie(CSRF_COOKIE) == null) get("/api/v1/signup")
            builder.header(CSRF_HEADER, cookie(CSRF_COOKIE) ?: error("no $CSRF_COOKIE cookie after GET /api/v1/signup"))
        }
        return exchange(builder)
    }

    /** A write with a binary [body], such as a multipart upload, with the CSRF token. */
    fun sendBytes(
        method: String,
        path: String,
        body: ByteArray,
        contentType: String,
    ): Reply {
        if (cookie(CSRF_COOKIE) == null) get("/api/v1/signup")
        val builder =
            HttpRequest
                .newBuilder(uri(path))
                .method(method, HttpRequest.BodyPublishers.ofByteArray(body))
                .header("Content-Type", contentType)
                .header(CSRF_HEADER, cookie(CSRF_COOKIE) ?: error("no $CSRF_COOKIE cookie after GET /api/v1/signup"))
        return exchange(builder)
    }

    fun cookie(name: String): String? =
        cookies.cookieStore.cookies
            .lastOrNull { it.name == name }
            ?.value

    /** The session id of the `SESSION` cookie (Spring Session writes it in Base64), or null. */
    fun sessionId(): String? = cookie("SESSION")?.let { String(Base64.getDecoder().decode(it)) }

    /** The start of a Google login: the app's redirect to the provider, and its query. */
    fun startGoogleLogin(): Map<String, String> {
        val start = get("/oauth2/authorization/google")
        check(start.status == 302) { "expected a redirect to the provider, got $start" }
        return start.redirectQuery
    }

    /**
     * What the provider sends the browser back to after a login: the callback with a code and
     * the [state] of the start. The fake provider answers the token request with [answer].
     */
    fun finishGoogleLogin(
        start: Map<String, String>,
        answer: FakeOidcProvider.Answer,
        state: String = start.getValue("state"),
    ): Reply {
        FakeOidcProvider.next = answer
        val callback = URI(start.getValue("redirect_uri")).path
        return get("$callback?code=fake-code&state=${URLEncoder.encode(state, StandardCharsets.UTF_8)}")
    }

    /**
     * What the provider sends the browser back to when the login did not happen there: the
     * callback with the [state] of the start and an `error` parameter, [error] as it is. Anyone
     * can send this, with any text.
     */
    fun failGoogleLogin(
        start: Map<String, String>,
        error: String,
        state: String = start.getValue("state"),
    ): Reply {
        val callback = URI(start.getValue("redirect_uri")).path
        val query =
            "error=${URLEncoder.encode(error, StandardCharsets.UTF_8)}" +
                "&state=${URLEncoder.encode(state, StandardCharsets.UTF_8)}"
        return get("$callback?$query")
    }

    /** A whole Google login of [subject]; [change] breaks the provider's answer on purpose. */
    fun logInWithGoogle(
        subject: String,
        change: (FakeOidcProvider.Answer) -> FakeOidcProvider.Answer = { it },
    ): Reply {
        val start = startGoogleLogin()
        return finishGoogleLogin(start, change(FakeOidcProvider.Answer(subject, start["nonce"])))
    }

    private fun uri(path: String) = URI.create(baseUrl + path)

    private fun exchange(builder: HttpRequest.Builder): Reply {
        val response = client.send(builder.build(), HttpResponse.BodyHandlers.ofString())
        return Reply(response.statusCode(), response.body(), response.headers())
    }

    override fun close() = client.close()
}

fun queryOf(rawQuery: String): Map<String, String> =
    rawQuery
        .split('&')
        .filter { it.isNotEmpty() }
        .associate {
            val (name, value) = (it.split('=', limit = 2) + "").take(2)
            URLDecoder.decode(name, StandardCharsets.UTF_8) to URLDecoder.decode(value, StandardCharsets.UTF_8)
        }
