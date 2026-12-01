package mollu.archive.security

import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.boot.test.web.server.LocalServerPort
import org.springframework.http.HttpHeaders
import org.springframework.mock.web.MockCookie
import org.springframework.mock.web.MockHttpServletRequest
import org.springframework.mock.web.MockHttpServletResponse
import org.springframework.session.FlushMode
import org.springframework.session.SessionRepository
import org.springframework.session.jdbc.JdbcIndexedSessionRepository
import org.springframework.session.web.http.CookieSerializer
import org.springframework.test.util.ReflectionTestUtils
import java.net.URI
import java.net.http.HttpClient
import java.net.http.HttpRequest
import java.net.http.HttpResponse
import java.time.Duration
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

/**
 * The session and cookie settings of plan step 5, section 4, in a real server.
 *
 * Not MockMvc: there the servlet context exists before the application context, so Boot takes it
 * for a war deployment and builds the session cookie from the mock servlet context's cookie
 * settings, not from `server.servlet.session.cookie.*` (spring-boot-session 4.2.0,
 * `SessionAutoConfiguration`). MockMvc's SESSION cookie is not HttpOnly and has no SameSite and no
 * Max-Age; the cookie a browser gets from the JAR comes from the settings checked here.
 *
 * Nothing here makes a session row: a new session is not saved.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class SessionSettingsTest {
    @LocalServerPort
    var port: Int = 0

    /** The JdbcIndexedSessionRepository. Its session class is package-private, hence the star. */
    @Autowired
    lateinit var sessions: SessionRepository<*>

    @Autowired
    lateinit var cookies: CookieSerializer

    @Test
    fun `a session that only started a login ends after 10 idle minutes`() {
        assertEquals(Duration.ofMinutes(10), sessions.createSession().maxInactiveInterval)
    }

    @Test
    fun `session attributes are written with insert on conflict, and only when the request ends`() {
        assertTrue(sessions is JdbcIndexedSessionRepository, sessions.javaClass.name)
        val insert = ReflectionTestUtils.getField(sessions, "createSessionAttributeQuery") as String
        assertTrue(insert.contains("ON CONFLICT (SESSION_PRIMARY_ID, ATTRIBUTE_NAME)"), insert)
        assertEquals(FlushMode.ON_SAVE, ReflectionTestUtils.getField(sessions, "flushMode"))
    }

    @Test
    fun `the session cookie is HttpOnly and SameSite=Lax, and lasts 14 days`() {
        val response = MockHttpServletResponse()
        cookies.writeCookieValue(CookieSerializer.CookieValue(MockHttpServletRequest(), response, "id"))

        val cookie = response.getCookie("SESSION") as MockCookie
        assertTrue(cookie.isHttpOnly)
        assertEquals("Lax", cookie.sameSite)
        assertEquals(Duration.ofDays(14).toSeconds().toInt(), cookie.maxAge)
        assertEquals("/", cookie.path)
        // Production adds Secure (application-prod.yml, ProdProfileTest).
        assertFalse(cookie.secure)
    }

    @Test
    fun `the CSRF cookie a browser gets is readable by the screen and SameSite=Lax`() {
        val response =
            HttpClient.newHttpClient().use { client ->
                client.send(
                    HttpRequest.newBuilder(URI.create("http://localhost:$port/")).GET().build(),
                    HttpResponse.BodyHandlers.discarding(),
                )
            }
        assertEquals(200, response.statusCode())
        val setCookies = response.headers().allValues(HttpHeaders.SET_COOKIE)
        val csrf = setCookies.single { it.startsWith("$CSRF_COOKIE=") }
        val attributes = csrf.split(';').drop(1).map { it.trim() }
        assertTrue("SameSite=Lax" in attributes, csrf)
        assertTrue("Path=/" in attributes, csrf)
        assertFalse(attributes.any { it.equals("HttpOnly", ignoreCase = true) }, csrf)
        assertFalse(attributes.any { it.equals("Secure", ignoreCase = true) }, csrf)
        // An anonymous visit gets no session.
        assertFalse(setCookies.any { it.startsWith("SESSION=") }, setCookies.toString())
    }
}
