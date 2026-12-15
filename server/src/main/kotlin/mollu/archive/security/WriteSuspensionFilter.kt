package mollu.archive.security

import jakarta.servlet.FilterChain
import jakarta.servlet.http.HttpServletRequest
import jakarta.servlet.http.HttpServletResponse
import mollu.archive.jooq.tables.references.USERS
import org.jooq.DSLContext
import org.springframework.http.HttpMethod
import org.springframework.http.HttpStatus
import org.springframework.security.web.servlet.util.matcher.PathPatternRequestMatcher
import org.springframework.web.filter.OncePerRequestFilter

/**
 * 쓰기 정지 (spec 3, 11.4): a member whose `write_suspended_at` is set gets 403 `writeSuspended` on
 * the writes others can see. Scope from the user (2026-12-15, answer "1"): tactic create, save,
 * draft save, visibility and fork, picture upload, likes, and the display name and 명함 (`PATCH
 * /me`); reports join when they are built (P4). Deleting an own tactic, discarding a draft, unliking, passkeys, withdrawal and
 * sign-out stay open (AI pick for unliking and passkey registration: they show nothing new).
 *
 * After the rules (AuthorizationFilter), so it sees only a member's writes that passed the login and
 * CSRF checks. The column is read on every such write, so a suspension holds at once. The admin
 * cannot be suspended, and is not looked up.
 */
class WriteSuspensionFilter(
    private val dsl: DSLContext,
    private val current: CurrentMember = CurrentMember(),
) : OncePerRequestFilter() {
    private val refused =
        PathPatternRequestMatcher.withDefaults().let { paths ->
            listOf(
                paths.matcher(HttpMethod.POST, "/api/v1/tactics"),
                paths.matcher(HttpMethod.PUT, "/api/v1/tactics/*"),
                paths.matcher(HttpMethod.PUT, "/api/v1/tactics/*/draft"),
                paths.matcher(HttpMethod.PATCH, "/api/v1/tactics/*/visibility"),
                paths.matcher(HttpMethod.POST, "/api/v1/tactics/*/fork"),
                paths.matcher(HttpMethod.PUT, "/api/v1/tactics/*/like"),
                paths.matcher(HttpMethod.POST, "/api/v1/tactics/*/pictures"),
                paths.matcher(HttpMethod.PATCH, "/api/v1/me"),
            )
        }

    override fun doFilterInternal(
        request: HttpServletRequest,
        response: HttpServletResponse,
        chain: FilterChain,
    ) {
        if (refused.any { it.matches(request) }) {
            val viewer = current.viewer()
            if (viewer != null && !viewer.isAdmin && isSuspended(viewer.memberId)) {
                SecurityProblems.write(response, HttpStatus.FORBIDDEN, WRITE_SUSPENDED, "Writing is suspended.")
                return
            }
        }
        chain.doFilter(request, response)
    }

    private fun isSuspended(memberId: Long): Boolean =
        dsl.fetchExists(USERS, USERS.ID.eq(memberId).and(USERS.WRITE_SUSPENDED_AT.isNotNull))

    companion object {
        const val WRITE_SUSPENDED = "writeSuspended"
    }
}
