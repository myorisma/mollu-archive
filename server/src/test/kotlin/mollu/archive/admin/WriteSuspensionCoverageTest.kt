package mollu.archive.admin

import mollu.archive.account.AccountDbTest
import mollu.archive.security.WriteSuspensionFilter
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.beans.factory.annotation.Qualifier
import org.springframework.http.HttpMethod
import org.springframework.web.servlet.mvc.method.annotation.RequestMappingHandlerMapping

/**
 * Every member write the API has is either refused under 쓰기 정지 or named here as allowed (gates
 * plan section 5): a new write endpoint fails this test until someone decides which it is. The
 * admin's paths and sign-up (no member yet) are not member writes.
 */
class WriteSuspensionCoverageTest : AccountDbTest() {
    @Autowired
    @Qualifier("requestMappingHandlerMapping")
    lateinit var mappings: RequestMappingHandlerMapping

    @Test
    fun `every member write is refused under suspension or named as allowed`() {
        val writes =
            mappings.handlerMethods.keys
                .flatMap { info ->
                    val paths = info.pathPatternsCondition?.patternValues.orEmpty()
                    info.methodsCondition.methods.flatMap { method ->
                        paths.map { HttpMethod.valueOf(method.name) to it.replace(VARIABLE, "*") }
                    }
                }.filter { (method, path) ->
                    method in WRITES && !path.startsWith("/api/v1/admin/") && path != "/api/v1/signup"
                }.toSet()
        val refused = WriteSuspensionFilter.REFUSED.toSet()
        assertEquals(emptySet<Pair<HttpMethod, String>>(), writes - refused - ALLOWED, "decide: refuse or allow")
        assertEquals(emptySet<Pair<HttpMethod, String>>(), refused + ALLOWED - writes, "no such endpoint")
    }

    private companion object {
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
            )
    }
}
