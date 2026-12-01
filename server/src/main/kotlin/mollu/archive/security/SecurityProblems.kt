package mollu.archive.security

import jakarta.servlet.http.HttpServletRequest
import jakarta.servlet.http.HttpServletResponse
import org.springframework.http.HttpStatus
import org.springframework.http.MediaType
import org.springframework.security.access.AccessDeniedException
import org.springframework.security.core.AuthenticationException
import org.springframework.security.web.AuthenticationEntryPoint
import org.springframework.security.web.access.AccessDeniedHandler
import org.springframework.security.web.csrf.CsrfException
import tools.jackson.databind.json.JsonMapper

/**
 * The security filters turn a request away before Spring MVC sees it, so MVC's problem+json
 * handling never runs for their 401 and 403. These write the same members MVC writes (`detail`,
 * `status`, `title`; no `type`, which then means about:blank) and add `code`, which the screen
 * switches on (plan step 5, sections 4 and 6).
 *
 * Both are global. That also keeps a login's default entry point (a redirect to Google) away from
 * the screen's `fetch` calls.
 */
object SecurityProblems {
    /** Not logged in as a member: no session, an expired one, or a sign-up that is not finished. */
    const val UNAUTHENTICATED = "unauthenticated"

    /** Logged in, but not allowed; also any API that is not on the allow-list. */
    const val FORBIDDEN = "forbidden"

    /** A write without the CSRF token, or with a wrong one. */
    const val CSRF = "csrf"

    private val json: JsonMapper = JsonMapper.builder().build()

    fun write(
        response: HttpServletResponse,
        status: HttpStatus,
        code: String,
        detail: String,
    ) {
        if (response.isCommitted) return
        // MVC's order: its own members sorted by name, then the extra ones.
        val body =
            linkedMapOf(
                "detail" to detail,
                "status" to status.value(),
                "title" to status.reasonPhrase,
                "code" to code,
            )
        response.status = status.value()
        response.contentType = MediaType.APPLICATION_PROBLEM_JSON_VALUE
        response.outputStream.write(json.writeValueAsBytes(body))
    }
}

/** 401 `unauthenticated`. */
class ProblemAuthenticationEntryPoint : AuthenticationEntryPoint {
    override fun commence(
        request: HttpServletRequest,
        response: HttpServletResponse,
        authException: AuthenticationException,
    ) = SecurityProblems.write(response, HttpStatus.UNAUTHORIZED, SecurityProblems.UNAUTHENTICATED, "Not logged in.")
}

/** 403 `csrf` when the CSRF check failed, else 403 `forbidden`. */
class ProblemAccessDeniedHandler : AccessDeniedHandler {
    override fun handle(
        request: HttpServletRequest,
        response: HttpServletResponse,
        accessDeniedException: AccessDeniedException,
    ) = if (accessDeniedException is CsrfException) {
        SecurityProblems.write(
            response,
            HttpStatus.FORBIDDEN,
            SecurityProblems.CSRF,
            "The CSRF token is missing or wrong.",
        )
    } else {
        SecurityProblems.write(response, HttpStatus.FORBIDDEN, SecurityProblems.FORBIDDEN, "Not allowed.")
    }
}
