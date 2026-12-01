package mollu.archive.security

import mollu.archive.account.Role
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.Test
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken
import org.springframework.security.core.GrantedAuthority
import org.springframework.security.core.authority.AuthorityUtils
import org.springframework.security.core.context.SecurityContextHolder
import org.springframework.security.core.context.SecurityContextImpl
import kotlin.test.assertEquals
import kotlin.test.assertNull

/** [CurrentMember.viewer] (plan step 6, section 6 "보는 사람"): null exactly when `id()` is. */
class CurrentMemberTest {
    private val currentMember = CurrentMember()

    @AfterEach
    fun clearContext() {
        SecurityContextHolder.clearContext()
    }

    @Test
    fun `a member is a viewer without the admin flag`() {
        login("7", MemberLogin.authorities(Role.MEMBER))

        assertEquals(Viewer(7, isAdmin = false), currentMember.viewer())
    }

    @Test
    fun `an admin is a viewer with the admin flag`() {
        login("8", MemberLogin.authorities(Role.ADMIN))

        assertEquals(Viewer(8, isAdmin = true), currentMember.viewer())
    }

    @Test
    fun `a visitor and a login that is not a member's are no viewer`() {
        assertNull(currentMember.viewer())
        assertNull(currentMember.id())

        // A provider's own login, waiting for sign-up: no ROLE_MEMBER, even with ROLE_ADMIN.
        login("9", AuthorityUtils.createAuthorityList("ROLE_${SecurityConfig.ADMIN}"))
        assertNull(currentMember.viewer())
        assertNull(currentMember.id())
    }

    private fun login(
        name: String,
        authorities: List<GrantedAuthority>,
    ) {
        val login =
            UsernamePasswordAuthenticationToken.authenticated(
                name,
                null,
                authorities,
            )
        SecurityContextHolder.setContext(SecurityContextImpl(login))
    }
}
