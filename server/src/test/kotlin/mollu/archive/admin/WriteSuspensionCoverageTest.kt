package mollu.archive.admin

import mollu.archive.account.AccountDbTest
import mollu.archive.security.WriteSuspensionFilter
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.beans.factory.annotation.Qualifier
import org.springframework.http.HttpMethod
import org.springframework.web.servlet.mvc.method.RequestMappingInfo
import org.springframework.web.servlet.mvc.method.annotation.RequestMappingHandlerMapping

/**
 * Every member write the API has is either refused under 쓰기 정지 or named here as allowed (gates
 * plan section 5): a new write endpoint fails this test until someone decides which it is. The
 * admin's paths and sign-up (no member yet) are not member writes, nor Spring Boot's `/error` outside
 * the API. A mapping that names no method answers every write, so it counts as all of them.
 */
class WriteSuspensionCoverageTest : AccountDbTest() {
    @Autowired
    @Qualifier("requestMappingHandlerMapping")
    lateinit var mappings: RequestMappingHandlerMapping

    @Test
    fun `every member write is refused under suspension or named as allowed`() {
        val writes = memberWrites(mappings.handlerMethods.keys)
        val refused = WriteSuspensionFilter.REFUSED.toSet()
        assertEquals(emptySet<Pair<HttpMethod, String>>(), writes - refused - ALLOWED, "decide: refuse or allow")
        assertEquals(emptySet<Pair<HttpMethod, String>>(), refused + ALLOWED - writes, "no such endpoint")
    }

    @Test
    fun `a mapping without methods counts as every write`() {
        val bare = RequestMappingInfo.paths("/api/v1/things/{id}").build()
        assertEquals(WRITES.map { it to "/api/v1/things/*" }.toSet(), memberWrites(listOf(bare)))
    }

    private companion object {
        /** The member writes of [infos]; a mapping that names no method answers them all. */
        fun memberWrites(infos: Collection<RequestMappingInfo>): Set<Pair<HttpMethod, String>> =
            infos
                .flatMap { info ->
                    val paths = info.pathPatternsCondition?.patternValues.orEmpty()
                    val methods =
                        info.methodsCondition.methods
                            .map { HttpMethod.valueOf(it.name) }
                            .ifEmpty { WRITES }
                    methods.flatMap { method -> paths.map { method to it.replace(VARIABLE, "*") } }
                }.filter { (method, path) ->
                    method in WRITES &&
                        path.startsWith("/api/") &&
                        !path.startsWith("/api/v1/admin/") &&
                        path != "/api/v1/signup"
                }.toSet()

        val VARIABLE = Regex("\\{[^}]+}")
        val WRITES = setOf(HttpMethod.POST, HttpMethod.PUT, HttpMethod.PATCH, HttpMethod.DELETE)

        /** Open under suspension: own deletions, and account security (user and main, 2026-12-15). */
        val ALLOWED =
            setOf(
                HttpMethod.DELETE to "/api/v1/tactics/*",
                HttpMethod.DELETE to "/api/v1/tactics/*/draft",
                HttpMethod.DELETE to "/api/v1/tactics/*/like",
                HttpMethod.PATCH to "/api/v1/me/passkeys/*",
                HttpMethod.DELETE to "/api/v1/me/passkeys/*",
                HttpMethod.POST to "/api/v1/me/identities/*/link",
                HttpMethod.DELETE to "/api/v1/me/identities/*",
                HttpMethod.DELETE to "/api/v1/me",
                // Closing the display name reset notice changes no name (spec 11.4).
                HttpMethod.DELETE to "/api/v1/me/display-name-reset",
                // Leaving at the re-consent step, the same deletion (spec 8, 2026-12-15).
                HttpMethod.DELETE to "/api/v1/signup/member",
                // 내 모집 기록 is owner-only, never seen by others (spec 4.1, 11.4; AI pick 2026-12-18).
                HttpMethod.PUT to "/api/v1/me/recruitment/records/*",
                HttpMethod.DELETE to "/api/v1/me/recruitment/records/*",
                HttpMethod.PUT to "/api/v1/me/recruitment/settings",
                HttpMethod.PUT to "/api/v1/me/recruitment/periods/*/exchanges",
                HttpMethod.PUT to "/api/v1/me/recruitment/periods/*/split",
                HttpMethod.DELETE to "/api/v1/me/recruitment/periods/*/split",
                // 내 학생 is private too (my students plan 1).
                HttpMethod.PUT to "/api/v1/me/students",
                HttpMethod.POST to "/api/v1/me/students/add",
                HttpMethod.POST to "/api/v1/me/students/remove",
                HttpMethod.DELETE to "/api/v1/me/students/*",
                // 제안/문의, appeals and content reports included (spec 11.4, Step 11k).
                HttpMethod.POST to "/api/v1/inquiries",
                // 쿠폰's 등록했어요 marks are a private note, as 내 학생 (spec 8).
                HttpMethod.PUT to "/api/v1/me/coupons/*",
                HttpMethod.DELETE to "/api/v1/me/coupons/*",
                // Showing less of the game profiles (plan 2026-12-22 14, R12).
                HttpMethod.DELETE to "/api/v1/me/game-profiles/*/*",
                HttpMethod.DELETE to "/api/v1/me/profile-public",
            )
    }
}
