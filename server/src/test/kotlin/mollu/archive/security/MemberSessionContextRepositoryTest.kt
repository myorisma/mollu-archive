package mollu.archive.security

import org.junit.jupiter.api.Test
import org.springframework.mock.web.MockHttpServletRequest
import org.springframework.mock.web.MockHttpServletResponse
import org.springframework.mock.web.MockHttpSession
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken
import org.springframework.security.core.Authentication
import org.springframework.security.core.authority.AuthorityUtils
import org.springframework.security.core.context.SecurityContextImpl
import org.springframework.security.oauth2.client.authentication.OAuth2AuthenticationToken
import org.springframework.security.oauth2.core.oidc.OidcIdToken
import org.springframework.security.oauth2.core.oidc.user.DefaultOidcUser
import org.springframework.security.web.context.HttpSessionSecurityContextRepository.SPRING_SECURITY_CONTEXT_KEY
import java.time.Instant
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertSame

/**
 * The provider's login stays in the request; the member's login reaches the session (plan step 5,
 * section 4, the shared login repository). No database: a mock session stands in for Spring
 * Session. The flow test checks the same with the real login and spring_session.
 */
class MemberSessionContextRepositoryTest {
    private val repository = MemberSessionContextRepository()

    private val member: Authentication =
        UsernamePasswordAuthenticationToken.authenticated(
            "7",
            null,
            AuthorityUtils.createAuthorityList("ROLE_MEMBER"),
        )

    private val providerLogin: Authentication =
        OAuth2AuthenticationToken(
            DefaultOidcUser(
                AuthorityUtils.createAuthorityList("OIDC_USER"),
                OidcIdToken(
                    "id-token",
                    Instant.now(),
                    Instant.now().plusSeconds(60),
                    mapOf("sub" to "provider-subject", "email" to "someone@example.test"),
                ),
            ),
            AuthorityUtils.createAuthorityList("OIDC_USER"),
            "google",
        )

    private fun save(
        authentication: Authentication,
        request: MockHttpServletRequest,
    ) = repository.saveContext(SecurityContextImpl(authentication), request, MockHttpServletResponse())

    private fun loaded(request: MockHttpServletRequest): Authentication? =
        repository.loadDeferredContext(request).get().authentication

    @Test
    fun `a member's login is kept in the request and in the session`() {
        val session = MockHttpSession()
        save(member, MockHttpServletRequest().apply { setSession(session) })

        assertSame(member, loaded(MockHttpServletRequest().apply { setSession(session) }))
    }

    @Test
    fun `a provider's login stays in its request and empties the session's login`() {
        val session = MockHttpSession()
        save(member, MockHttpServletRequest().apply { setSession(session) })

        val callback = MockHttpServletRequest().apply { setSession(session) }
        save(providerLogin, callback)

        // The rest of the callback request sees it (the success handler reads it from there).
        assertSame(providerLogin, loaded(callback))
        // The session holds no login any more, neither the provider's nor the earlier member's.
        assertNull(session.getAttribute(SPRING_SECURITY_CONTEXT_KEY))
        assertNull(loaded(MockHttpServletRequest().apply { setSession(session) }))
    }

    @Test
    fun `a provider's login never makes a session`() {
        val request = MockHttpServletRequest()
        save(providerLogin, request)

        assertNull(request.getSession(false))
        assertEquals(providerLogin, loaded(request))
    }
}
