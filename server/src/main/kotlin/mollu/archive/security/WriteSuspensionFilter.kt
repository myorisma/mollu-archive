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
 * draft save, visibility and fork, picture upload, likes, and the display name and 명함
 * (`PATCH /me`); from 조력자 찾기 A1 also saving a game profile and turning 프로필 공개 on (plan
 * 2026-12-22 14, R12; emptying a field and turning it off stay open). Deleting an own tactic,
 * discarding a draft, unliking, passkeys, linking and unlinking logins, withdrawal and sign-out stay
 * open (unliking: AI pick; passkeys and logins: main's pick, account security), and so does
 * 제안/문의 (Step 11k: appeals and reports come that way).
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
            REFUSED.map { (method, path) -> paths.matcher(method, path) }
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

        /** The refused writes. WriteSuspensionCoverageTest checks each member write is here or allowed. */
        val REFUSED: List<Pair<HttpMethod, String>> =
            listOf(
                HttpMethod.POST to "/api/v1/tactics",
                HttpMethod.PUT to "/api/v1/tactics/*",
                HttpMethod.PUT to "/api/v1/tactics/*/draft",
                HttpMethod.PATCH to "/api/v1/tactics/*/visibility",
                HttpMethod.POST to "/api/v1/tactics/*/fork",
                HttpMethod.PUT to "/api/v1/tactics/*/like",
                HttpMethod.POST to "/api/v1/tactics/*/pictures",
                HttpMethod.PATCH to "/api/v1/me",
                // Shown to others on the board; emptying a field and turning it off stay open (plan 14, R12).
                HttpMethod.PUT to "/api/v1/me/game-profiles/*",
                HttpMethod.PUT to "/api/v1/me/profile-public",
            )
    }
}
