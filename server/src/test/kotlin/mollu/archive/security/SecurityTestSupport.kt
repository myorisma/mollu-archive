package mollu.archive.security

import jakarta.servlet.http.Cookie
import org.springframework.http.MediaType
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.MockMvcResultMatchersDsl
import org.springframework.test.web.servlet.get
import org.springframework.test.web.servlet.request.RequestPostProcessor

const val CSRF_COOKIE = "XSRF-TOKEN"
const val CSRF_HEADER = "X-XSRF-TOKEN"

/**
 * Sends a write with the CSRF token the way the screen does (plan step 5, section 9): a GET first,
 * then the value of its `XSRF-TOKEN` cookie as that cookie and as the `X-XSRF-TOKEN` header. So a
 * test goes through the real `spa()` handling and the cookie repository.
 *
 * Use this, never `SecurityMockMvcRequestPostProcessors.csrf()`. That one puts a session-based
 * token repository into the CsrfFilter of the cached context, for good (spring-security-test
 * 7.2.0). From then on every test on that context would use it: an anonymous GET would make a
 * spring_session row and hand out no `XSRF-TOKEN` cookie.
 */
fun MockMvc.withCsrf(): RequestPostProcessor {
    val token =
        get("/api/v1/signup")
            .andReturn()
            .response
            .getCookie(CSRF_COOKIE)
            ?.value
            ?: error("GET /api/v1/signup set no $CSRF_COOKIE cookie")
    return RequestPostProcessor { request ->
        request.setCookies(*(request.cookies?.toList().orEmpty() + Cookie(CSRF_COOKIE, token)).toTypedArray())
        request.addHeader(CSRF_HEADER, token)
        request
    }
}

/** A problem+json answer with this status and `code` (plan step 5, section 6). */
fun MockMvcResultMatchersDsl.problem(
    expectedStatus: Int,
    expectedCode: String,
) {
    status { isEqualTo(expectedStatus) }
    content { contentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON) }
    jsonPath("$.status") { value(expectedStatus) }
    jsonPath("$.code") { value(expectedCode) }
}
