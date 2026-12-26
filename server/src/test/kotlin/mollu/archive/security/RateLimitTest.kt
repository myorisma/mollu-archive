package mollu.archive.security

import mollu.archive.account.TestAuthClock
import mollu.archive.account.TestAuthClockConfiguration
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc
import org.springframework.context.annotation.Import
import org.springframework.http.MediaType
import org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user
import org.springframework.test.web.servlet.MockHttpServletRequestDsl
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.ResultActionsDsl
import org.springframework.test.web.servlet.delete
import org.springframework.test.web.servlet.get
import org.springframework.test.web.servlet.post
import org.springframework.test.web.servlet.put
import org.springframework.test.web.servlet.request.RequestPostProcessor
import java.time.Duration
import kotlin.test.assertEquals
import kotlin.test.assertNotEquals
import kotlin.test.assertTrue

/**
 * The write request limits (spec 11.4, gates plan 2026-12-15 §4): sign-up and the login start per
 * IP, a member's writes, creates and inquiries per member, admins exempt. The run's other tests use
 * the limits ×1000 (build.gradle.kts); this class the real ones.
 */
@SpringBootTest(
    properties = [
        "mollu.rate-limit.scale=1",
        // Google sign-in on, so its login start reaches the framework's redirect, after the limit.
        "mollu.auth.google.client-id=$FAKE_CLIENT_ID",
        "mollu.auth.google.client-secret=$FAKE_CLIENT_SECRET",
    ],
)
@AutoConfigureMockMvc
@Import(TestAuthClockConfiguration::class)
class RateLimitTest {
    @Autowired
    lateinit var mockMvc: MockMvc

    @Autowired
    lateinit var limiter: RateLimiter

    @Autowired
    lateinit var clock: TestAuthClock

    @BeforeEach
    fun start() {
        limiter.clear()
        clock.freeze()
    }

    @AfterEach
    fun reset() {
        limiter.clear()
        clock.reset()
    }

    private fun from(ip: String) =
        RequestPostProcessor { request ->
            request.remoteAddr = ip
            request
        }

    private fun member(id: Long) = user(id.toString()).roles(SecurityConfig.MEMBER)

    private fun admin(id: Long) = user(id.toString()).roles(SecurityConfig.MEMBER, SecurityConfig.ADMIN)

    private fun ResultActionsDsl.isLimited(): Boolean = andReturn().response.status == 429

    private fun ResultActionsDsl.expectLimited(window: Duration) {
        andExpect { problem(429, RateLimiter.TOO_MANY_REQUESTS) }
        val retryAfter = andReturn().response.getHeader("Retry-After")?.toLong()
        assertTrue(retryAfter != null && retryAfter in 1..window.seconds, "Retry-After $retryAfter")
    }

    @Test
    fun `sign-up takes 20 an hour from one IP, then 429 with Retry-After, and another IP still gets in`() {
        val csrf = mockMvc.withCsrf()
        val signup: MockHttpServletRequestDsl.(String) -> Unit = { ip ->
            with(csrf)
            with(from(ip))
            contentType = MediaType.APPLICATION_JSON
            content = "{}"
        }
        repeat(
            20,
        ) {
            assertNotEquals(
                429,
                mockMvc
                    .post("/api/v1/signup") { signup("203.0.113.5") }
                    .andReturn()
                    .response.status,
            )
        }
        mockMvc.post("/api/v1/signup") { signup("203.0.113.5") }.expectLimited(Duration.ofHours(1))
        assertTrue(!mockMvc.post("/api/v1/signup") { signup("203.0.113.6") }.isLimited())

        clock.offset = Duration.ofHours(1)
        assertTrue(!mockMvc.post("/api/v1/signup") { signup("203.0.113.5") }.isLimited())
    }

    @Test
    fun `leaving at the re-consent step takes 20 an hour from one IP`() {
        val csrf = mockMvc.withCsrf()
        repeat(20) {
            assertTrue(
                !mockMvc
                    .delete("/api/v1/signup/member") {
                        with(csrf)
                        with(from("203.0.113.8"))
                    }.isLimited(),
            )
        }
        mockMvc
            .delete("/api/v1/signup/member") {
                with(csrf)
                with(from("203.0.113.8"))
            }.expectLimited(Duration.ofHours(1))
    }

    @Test
    fun `the login start, a provider's or a passkey's, takes 60 in 10 minutes from one IP`() {
        val csrf = mockMvc.withCsrf()
        repeat(30) {
            assertTrue(!mockMvc.get("/oauth2/authorization/google") { with(from("203.0.113.7")) }.isLimited())
        }
        repeat(30) {
            assertTrue(
                !mockMvc
                    .post("/webauthn/authenticate/options") {
                        with(csrf)
                        with(from("203.0.113.7"))
                    }.isLimited(),
            )
        }
        mockMvc.get("/oauth2/authorization/google") { with(from("203.0.113.7")) }.expectLimited(Duration.ofMinutes(10))
        mockMvc
            .post("/login/webauthn") {
                with(csrf)
                with(from("203.0.113.7"))
            }.expectLimited(Duration.ofMinutes(10))
    }

    @Test
    fun `a member's writes are 120 a minute, counted per member, and admins and reads are not counted`() {
        val csrf = mockMvc.withCsrf()
        val unlike: MockHttpServletRequestDsl.(RequestPostProcessor) -> Unit = { who ->
            with(csrf)
            with(who)
        }
        repeat(120) { assertTrue(!mockMvc.delete("/api/v1/tactics/NONE/like") { unlike(member(1)) }.isLimited()) }
        mockMvc.delete("/api/v1/tactics/NONE/like") { unlike(member(1)) }.expectLimited(Duration.ofMinutes(1))
        // Another member, the same IP: their own count.
        assertTrue(!mockMvc.delete("/api/v1/tactics/NONE/like") { unlike(member(2)) }.isLimited())
        // Reads are free.
        assertTrue(!mockMvc.get("/api/v1/tactics") { with(member(1)) }.isLimited())
        // An admin is never counted.
        repeat(130) { assertTrue(!mockMvc.delete("/api/v1/tactics/NONE/like") { unlike(admin(3)) }.isLimited()) }

        clock.offset = Duration.ofMinutes(1)
        assertTrue(!mockMvc.delete("/api/v1/tactics/NONE/like") { unlike(member(1)) }.isLimited())
    }

    @Test
    fun `a member creates or forks 60 tactics an hour`() {
        val csrf = mockMvc.withCsrf()
        repeat(30) {
            mockMvc.post("/api/v1/tactics") {
                with(csrf)
                with(member(4))
                contentType = MediaType.APPLICATION_JSON
                content = "{}"
            }
            clock.offset = clock.offset.plusSeconds(30)
            mockMvc.post("/api/v1/tactics/NONE/fork") {
                with(csrf)
                with(member(4))
            }
            clock.offset = clock.offset.plusSeconds(30)
        }
        // 60 in the last 30 minutes, none refused by the minute rule.
        mockMvc
            .post("/api/v1/tactics/NONE/fork") {
                with(csrf)
                with(member(4))
            }.expectLimited(Duration.ofHours(1))
    }

    @Test
    fun `a member's 내 학생 upserts, adds and removes share 600 an hour`() {
        val csrf = mockMvc.withCsrf()
        val body: MockHttpServletRequestDsl.(String) -> Unit = { json ->
            with(csrf)
            with(member(5))
            contentType = MediaType.APPLICATION_JSON
            content = json
        }
        // 20 a minute, under the minute rule.
        repeat(300) {
            assertTrue(!mockMvc.put("/api/v1/me/students") { body("""{"students": []}""") }.isLimited())
            assertTrue(!mockMvc.post("/api/v1/me/students/add") { body("""{"studentIds": []}""") }.isLimited())
            clock.offset = clock.offset.plusSeconds(6)
        }
        mockMvc.post("/api/v1/me/students/add") { body("""{"studentIds": []}""") }.expectLimited(Duration.ofHours(1))
        mockMvc.put("/api/v1/me/students") { body("""{"students": []}""") }.expectLimited(Duration.ofHours(1))
        mockMvc.post("/api/v1/me/students/remove") { body("""{"studentIds": []}""") }.expectLimited(Duration.ofHours(1))
    }

    @Test
    fun `a member sends 10 inquiries a day`() {
        val csrf = mockMvc.withCsrf()
        val send: MockHttpServletRequestDsl.() -> Unit = {
            with(csrf)
            with(member(5))
            contentType = MediaType.APPLICATION_JSON
            content = "{}"
        }
        repeat(10) {
            assertTrue(!mockMvc.post("/api/v1/inquiries", dsl = send).isLimited())
            clock.offset = clock.offset.plusMinutes(1)
        }
        mockMvc.post("/api/v1/inquiries", dsl = send).expectLimited(Duration.ofDays(1))

        clock.offset = Duration.ofDays(1)
        assertTrue(!mockMvc.post("/api/v1/inquiries", dsl = send).isLimited())
    }

    @Test
    fun `a visitor's write is not counted, the security rules answer it`() {
        val csrf = mockMvc.withCsrf()
        repeat(125) {
            assertEquals(
                401,
                mockMvc
                    .delete("/api/v1/tactics/NONE/like") {
                        with(csrf)
                        with(from("203.0.113.8"))
                    }.andReturn()
                    .response.status,
            )
        }
    }
}
