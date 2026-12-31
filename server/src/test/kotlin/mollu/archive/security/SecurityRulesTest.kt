package mollu.archive.security

import jakarta.servlet.http.Cookie
import mollu.archive.jooq.tables.references.SPRING_SESSION
import org.hamcrest.Matchers.containsString
import org.jooq.DSLContext
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc
import org.springframework.context.ApplicationContext
import org.springframework.http.HttpMethod
import org.springframework.http.MediaType
import org.springframework.security.provisioning.InMemoryUserDetailsManager
import org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.oidcLogin
import org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.get
import org.springframework.test.web.servlet.patch
import org.springframework.test.web.servlet.post
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders.request
import org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath
import org.springframework.test.web.servlet.result.MockMvcResultMatchers.status
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

/**
 * The request rules, the problem+json answers of the filters and CSRF (plan step 5, section 9,
 * test 5). MockMvc runs the Spring Session filter too. The test settings have no Google values, so
 * there is no login filter here; the flow test looks at the same addresses with it.
 *
 * The run's schema is shared, so this class does not empty the session tables. It checks instead
 * that no request of a test leaves a new spring_session row (spec 10, step 5, caution 5). Rows of
 * other classes may still be removed meanwhile by Spring Session's cleanup.
 */
@SpringBootTest
@AutoConfigureMockMvc
class SecurityRulesTest {
    @Autowired
    lateinit var mockMvc: MockMvc

    @Autowired
    lateinit var dsl: DSLContext

    @Autowired
    lateinit var context: ApplicationContext

    private lateinit var sessionsBefore: Set<String>

    private fun sessionIds(): Set<String> = dsl.fetch(SPRING_SESSION).map { it.primaryId!! }.toSet()

    @BeforeEach
    fun rememberSessions() {
        sessionsBefore = sessionIds()
    }

    @AfterEach
    fun noNewSession() {
        assertEquals(emptySet(), sessionIds() - sessionsBefore, "a request made a session")
    }

    @Test
    fun `a visitor gets 401 from the member and admin APIs and from any API not on the list`() {
        for (path in listOf("/api/v1/me", "/api/v1/admin/settings", "/api/v1/nothing", "/api")) {
            mockMvc.get(path) { accept(MediaType.TEXT_HTML, MediaType.ALL) }.andExpect {
                problem(401, SecurityProblems.UNAUTHENTICATED)
                // The members MVC's own problem+json has (title, status, detail), plus code.
                content { contentType(MediaType.APPLICATION_PROBLEM_JSON) }
                jsonPath("$.title") { value("Unauthorized") }
                jsonPath("$.detail") { value("Not logged in.") }
                jsonPath("$.type") { doesNotExist() }
            }
        }
    }

    @Test
    fun `anyone may read the base data and the health check`() {
        for (path in SecurityConfig.PUBLIC_READS) {
            mockMvc.get(path).andExpect { status { isOk() } }
        }
    }

    @Test
    fun `a member gets 403 from the admin API and from any API not on the list`() {
        for (path in listOf("/api/v1/admin/settings", "/api/v1/admin", "/api/v1/nothing")) {
            mockMvc.get(path) { with(user("1").roles(SecurityConfig.MEMBER)) }.andExpect {
                problem(403, SecurityProblems.FORBIDDEN)
                jsonPath("$.title") { value("Forbidden") }
            }
        }
        // A public read is open to a member as well.
        mockMvc.get("/api/v1/health") { with(user("1").roles(SecurityConfig.MEMBER)) }.andExpect { status { isOk() } }
    }

    @Test
    fun `the admin gets the admin API`() {
        // A login with the admin role; the account API test reads the body with a real admin row.
        mockMvc
            .get("/api/v1/admin/settings") { with(user("1").roles(SecurityConfig.MEMBER, SecurityConfig.ADMIN)) }
            .andExpect {
                status { isOk() }
                content { contentTypeCompatibleWith(MediaType.APPLICATION_JSON) }
                jsonPath("$.signupOpen") { isBoolean() }
            }
    }

    @Test
    fun `a provider's login as the framework makes it is not a member`() {
        // Only the login the app makes (member number and role) counts. The flow test goes through
        // the real login and the handler; this pins the rule alone.
        mockMvc.get("/api/v1/me") { with(oidcLogin()) }.andExpect { problem(403, SecurityProblems.FORBIDDEN) }
    }

    @Test
    fun `a write without the CSRF token, or with a wrong one, is 403 csrf`() {
        val member = user("1").roles(SecurityConfig.MEMBER)
        mockMvc.patch("/api/v1/me") { with(member) }.andExpect { problem(403, SecurityProblems.CSRF) }
        mockMvc.patch("/api/v1/me").andExpect { problem(403, SecurityProblems.CSRF) }
        mockMvc
            .patch("/api/v1/me") {
                with(member)
                cookie(Cookie(CSRF_COOKIE, "a-token"))
                header(CSRF_HEADER, "another-token")
            }.andExpect { problem(403, SecurityProblems.CSRF) }
        mockMvc.post("/api/v1/signup").andExpect { problem(403, SecurityProblems.CSRF) }
        mockMvc.post("/logout").andExpect { problem(403, SecurityProblems.CSRF) }
    }

    @Test
    fun `a write with the token passes the CSRF check`() {
        // No member row exists here, so what comes after the check is not this test's concern
        // (the account API test sends the same request for a real member).
        val status =
            mockMvc
                .patch("/api/v1/me") {
                    with(user("1").roles(SecurityConfig.MEMBER))
                    with(mockMvc.withCsrf())
                }.andReturn()
                .response.status
        assertNotEquals(403, status)
        // A visitor passes the check too, and is then turned away as a visitor.
        mockMvc
            .patch(
                "/api/v1/me",
            ) { with(mockMvc.withCsrf()) }
            .andExpect { problem(401, SecurityProblems.UNAUTHENTICATED) }
    }

    @Test
    fun `anyone may read a tactic, and the service answers`() {
        // Past the filters: the tactic API's own 404 (a public ID of another form, no query).
        mockMvc.get("/api/v1/tactics/x").andExpect { problem(404, "tacticNotFound") }
        mockMvc.get("/api/v1/tactics/AAAAAAAAAAAAAAAAAAAAAA").andExpect { problem(404, "tacticNotFound") }
    }

    @Test
    fun `the tactic writes and the edit read are for members, with the token`() {
        val writes =
            listOf(
                HttpMethod.POST to "/api/v1/tactics",
                HttpMethod.PUT to "/api/v1/tactics/x",
                HttpMethod.PUT to "/api/v1/tactics/x/draft",
                HttpMethod.DELETE to "/api/v1/tactics/x/draft?revision=0",
                HttpMethod.DELETE to "/api/v1/tactics/x",
                HttpMethod.PATCH to "/api/v1/tactics/x/visibility",
                HttpMethod.POST to "/api/v1/tactics/x/fork",
                HttpMethod.PUT to "/api/v1/tactics/x/like",
                HttpMethod.DELETE to "/api/v1/tactics/x/like",
            )
        for ((method, path) in writes) {
            mockMvc
                .perform(request(method, path).with(mockMvc.withCsrf()))
                .andExpect(status().isUnauthorized)
                .andExpect(jsonPath("$.code").value(SecurityProblems.UNAUTHENTICATED))
            mockMvc
                .perform(request(method, path).with(user("1").roles(SecurityConfig.MEMBER)))
                .andExpect(status().isForbidden)
                .andExpect(jsonPath("$.code").value(SecurityProblems.CSRF))
        }
        mockMvc.get("/api/v1/tactics/x/edit").andExpect { problem(401, SecurityProblems.UNAUTHENTICATED) }
        // A member gets past the filters to the tactic API.
        mockMvc
            .get("/api/v1/tactics/x/edit") { with(user("1").roles(SecurityConfig.MEMBER)) }
            .andExpect { problem(404, "tacticNotFound") }
        // The draft discard has its own rule before the `/api/**` deny (spec 8, 2026-12-06): a
        // member with the token reaches the tactic API, and only by DELETE (and PUT, the draft save).
        mockMvc
            .perform(
                request(HttpMethod.DELETE, "/api/v1/tactics/x/draft?revision=0")
                    .with(user("1").roles(SecurityConfig.MEMBER))
                    .with(mockMvc.withCsrf()),
            ).andExpect(status().isNotFound)
            .andExpect(jsonPath("$.code").value("tacticNotFound"))
        for (method in listOf(HttpMethod.POST, HttpMethod.PATCH)) {
            mockMvc
                .perform(
                    request(method, "/api/v1/tactics/x/draft")
                        .with(user("1").roles(SecurityConfig.MEMBER))
                        .with(mockMvc.withCsrf()),
                ).andExpect(status().isForbidden)
                .andExpect(jsonPath("$.code").value(SecurityProblems.FORBIDDEN))
        }
    }

    @Test
    fun `fork and like are opened for their methods only, and a member reaches the service`() {
        val member = user("1").roles(SecurityConfig.MEMBER)
        val opened =
            listOf(
                HttpMethod.POST to "/api/v1/tactics/x/fork",
                HttpMethod.PUT to "/api/v1/tactics/x/like",
                HttpMethod.DELETE to "/api/v1/tactics/x/like",
            )
        for ((method, path) in opened) {
            // Past the filters: the tactic API's own 404 (a public ID of another form, no query).
            mockMvc
                .perform(request(method, path).with(member).with(mockMvc.withCsrf()))
                .andExpect(status().isNotFound)
                .andExpect(jsonPath("$.code").value("tacticNotFound"))
        }
        val closed =
            listOf(
                HttpMethod.GET to "/api/v1/tactics/x/fork",
                HttpMethod.PUT to "/api/v1/tactics/x/fork",
                HttpMethod.GET to "/api/v1/tactics/x/like",
                HttpMethod.POST to "/api/v1/tactics/x/like",
                HttpMethod.PUT to "/api/v1/tactics/x/like/y",
                HttpMethod.POST to "/api/v1/tactics/fork",
            )
        for ((method, path) in closed) {
            mockMvc
                .perform(request(method, path).with(member).with(mockMvc.withCsrf()))
                .andExpect(status().isForbidden)
                .andExpect(jsonPath("$.code").value(SecurityProblems.FORBIDDEN))
        }
    }

    @Test
    fun `the old bookmark paths are closed, and the list's liked filter is a member's`() {
        val member = user("1").roles(SecurityConfig.MEMBER)
        // Removed (spec 8, 2026-12-04): closed as any path without a rule.
        mockMvc.get("/api/v1/me/bookmarks").andExpect { problem(401, SecurityProblems.UNAUTHENTICATED) }
        mockMvc.get("/api/v1/me/bookmarks") { with(member) }.andExpect { problem(403, SecurityProblems.FORBIDDEN) }
        // Removed with bookmarks (spec 14 item 74, 2026-12-05): the same.
        for (method in listOf(HttpMethod.PUT, HttpMethod.DELETE)) {
            mockMvc
                .perform(request(method, "/api/v1/tactics/x/bookmark").with(mockMvc.withCsrf()))
                .andExpect(status().isUnauthorized)
                .andExpect(jsonPath("$.code").value(SecurityProblems.UNAUTHENTICATED))
            mockMvc
                .perform(request(method, "/api/v1/tactics/x/bookmark").with(member).with(mockMvc.withCsrf()))
                .andExpect(status().isForbidden)
                .andExpect(jsonPath("$.code").value(SecurityProblems.FORBIDDEN))
        }
        // The filter passes the security filters for anyone; the list itself answers a visitor 401.
        mockMvc.get("/api/v1/tactics?liked=true").andExpect { problem(401, SecurityProblems.UNAUTHENTICATED) }
        mockMvc
            .get("/api/v1/tactics?liked=true&page=0") { with(member) }
            .andExpect { problem(400, "invalidPage") }
    }

    @Test
    fun `anyone may read the public tactic list, and only that path is opened`() {
        mockMvc.get("/api/v1/tactics").andExpect { status { isOk() } }
        mockMvc
            .get("/api/v1/tactics") { with(user("1").roles(SecurityConfig.MEMBER)) }
            .andExpect { status { isOk() } }
        // The list's address is no write for a visitor.
        mockMvc
            .perform(request(HttpMethod.PATCH, "/api/v1/tactics").with(mockMvc.withCsrf()))
            .andExpect(status().isUnauthorized)
        // Deeper paths than the API's are closed as well.
        mockMvc.get("/api/v1/tactics/x/y").andExpect { problem(401, SecurityProblems.UNAUTHENTICATED) }
    }

    @Test
    fun `the screen's addresses are the screen, not pages of the framework`() {
        // The screen sends the addresses it no longer has (/login, /signup, /bookmarks) and unknown
        // ones home; the server serves the screen for all of them, with no page of its own. Those
        // not in the screen's table are 404 with the same page (ScreenPages).
        val statuses =
            listOf("/login", "/login?error", "/signup", "/bookmarks", "/logout", "/no/such/page").map { it to 404 } +
                ("/me" to 200)
        for ((path, expected) in statuses) {
            mockMvc.get(path).andExpect {
                status { isEqualTo(expected) }
                content { contentTypeCompatibleWith(MediaType.TEXT_HTML) }
                content { string(containsString("test index")) }
            }
        }
    }

    @Test
    fun `logging out is a POST with the token and answers 204, also for a visitor`() {
        mockMvc.post("/logout") { with(mockMvc.withCsrf()) }.andExpect {
            status { isNoContent() }
            // The token cookie is dropped with the login.
            cookie { maxAge(CSRF_COOKIE, 0) }
        }
    }

    @Test
    fun `the first answer hands out the CSRF token in a cookie the screen can read`() {
        // MockMvc shows the cookie as the app made it (SessionSettingsTest reads the real header).
        val cookie =
            mockMvc
                .get("/")
                .andReturn()
                .response
                .getCookie(CSRF_COOKIE)!!
        assertFalse(cookie.isHttpOnly)
        assertEquals("Lax", cookie.getAttribute("SameSite"))
        assertEquals("/", cookie.path)
        // Plain http here: Secure follows the request (https behind Caddy in production).
        assertFalse(cookie.secure)

        // A request that brings the cookie keeps it: no new token.
        val again = mockMvc.get("/") { cookie(Cookie(CSRF_COOKIE, cookie.value)) }.andReturn().response
        assertNull(again.getCookie(CSRF_COOKIE))
    }

    @Test
    fun `there is no generated default user`() {
        // Boot makes one (and logs its password) as the bean inMemoryUserDetailsManager of this
        // type, unless a login such as OAuth2 is on the classpath and spring.security.user.* is not
        // set. Not UserDetailsService as a whole: passkeys (step 13) need a bean of that type.
        assertEquals(emptyList(), context.getBeanNamesForType(InMemoryUserDetailsManager::class.java).toList())
    }
}
