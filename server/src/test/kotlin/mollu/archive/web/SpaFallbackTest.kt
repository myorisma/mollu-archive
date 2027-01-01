package mollu.archive.web

import mollu.archive.security.SecurityConfig
import mollu.archive.security.SecurityProblems
import mollu.archive.security.problem
import org.hamcrest.Matchers.containsString
import org.hamcrest.Matchers.not
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc
import org.springframework.http.HttpHeaders
import org.springframework.http.MediaType
import org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.get
import org.springframework.test.web.servlet.post
import kotlin.test.assertFalse
import kotlin.test.assertTrue

/** `src/test/resources/static/` stands in for the web build. */
@SpringBootTest
@AutoConfigureMockMvc
class SpaFallbackTest {
    @Autowired
    lateinit var mockMvc: MockMvc

    @Test
    fun `a screen address that is not a file is the screen`() {
        // An unknown tactic is 404 with the same page (ScreenPagesTest has every row).
        val statuses = listOf("/tactics" to 200, "/me" to 200, "/tactics/abc" to 404, "/tactics/abc.def" to 404)
        for ((path, expected) in statuses) {
            mockMvc.get(path).andExpect {
                status { isEqualTo(expected) }
                content { contentTypeCompatibleWith(MediaType.TEXT_HTML) }
                content { string(containsString("test index")) }
                header { string(HttpHeaders.CACHE_CONTROL, "no-cache") }
            }
        }
    }

    @Test
    fun `a build file may be kept by the browser for good`() {
        mockMvc.get("/assets/test-abc123.css").andExpect {
            status { isOk() }
            header { string(HttpHeaders.CACHE_CONTROL, "max-age=31536000, public, immutable") }
        }
    }

    @Test
    fun `an unknown api path is 401 as json for a visitor, also for a browser`() {
        // Closed by the security rules (SecurityRulesTest has the member's 403).
        for (path in listOf("/api/v1/nothing", "/api")) {
            mockMvc.get(path) { accept(MediaType.TEXT_HTML, MediaType.ALL) }.andExpect {
                problem(401, SecurityProblems.UNAUTHENTICATED)
            }
        }
        // An API path the rules let through but no controller answers is not the screen either.
        assertFalse(SpaFallbackResolver.isScreenPath("api/v1/signup"))
        assertFalse(SpaFallbackResolver.isScreenPath("/api"))
    }

    @Test
    fun `the start of a social login is never the screen`() {
        // The test settings have no Google values: the start of a provider that is off goes back
        // home with the error flag (DisabledProviderStartFilter), never to the screen's page.
        mockMvc.get("/oauth2/authorization/google").andExpect {
            status { isFound() }
            redirectedUrl("/?login=error")
            content { string(not(containsString("test index"))) }
        }
        assertFalse(SpaFallbackResolver.isScreenPath("oauth2/authorization/google"))
        assertTrue(SpaFallbackResolver.isScreenPath("login"))
    }

    @Test
    fun `a missing build file is 404, not the screen`() {
        mockMvc.get("/assets/missing.js").andExpect { status { isNotFound() } }
    }

    @Test
    fun `an address under images is never the screen`() {
        // With the default local store the asset handler answers; with an S3 store the fallback
        // must not hand out the screen either (AssetServingS3SettingsTest).
        for (path in listOf("/images/foo", "/images/students/icon/missing.webp", "/images")) {
            mockMvc.get(path).andExpect {
                status { isNotFound() }
                content { string(not(containsString("test index"))) }
            }
        }
        assertFalse(SpaFallbackResolver.isScreenPath("images/foo"))
        assertFalse(SpaFallbackResolver.isScreenPath("/images/students/icon/x"))
        assertTrue(SpaFallbackResolver.isScreenPath("tactics/images"))
    }

    @Test
    fun `a missing file outside the build folder is 404, not the screen`() {
        for (path in listOf("/favicon.ico", "/old-build.js", "/tactics/x/image.PNG", "/wp-login.php")) {
            mockMvc.get(path).andExpect { status { isNotFound() } }
        }
    }

    @Test
    fun `search engines are asked to stay out`() {
        mockMvc.get("/robots.txt").andExpect {
            status { isOk() }
            content { string(containsString("Disallow: /")) }
        }
        for (path in listOf("/", "/tactics/abc", "/api/v1/health")) {
            mockMvc.get(path).andExpect { header { string("X-Robots-Tag", "noindex, nofollow") } }
        }
    }

    @Test
    fun `the security filters' own 401 and 403 stay out of the index too`() {
        // Not a screen, so noindex in every state of the switch (NoIndexFilterTest).
        val member = user("1").roles(SecurityConfig.MEMBER)
        mockMvc.get("/api/v1/me").andExpect {
            problem(401, SecurityProblems.UNAUTHENTICATED)
            header { string("X-Robots-Tag", "noindex, nofollow") }
        }
        mockMvc.get("/api/v1/admin/settings") { with(member) }.andExpect {
            problem(403, SecurityProblems.FORBIDDEN)
            header { string("X-Robots-Tag", "noindex, nofollow") }
        }
        mockMvc.post("/api/v1/signup").andExpect {
            problem(403, SecurityProblems.CSRF)
            header { string("X-Robots-Tag", "noindex, nofollow") }
        }
    }
}
