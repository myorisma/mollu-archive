package mollu.archive.security

import org.springframework.security.core.context.SecurityContextHolder
import org.springframework.stereotype.Component

/**
 * The member of the current request. Controllers use this instead of an `Authentication`
 * parameter, so no security type reaches the OpenAPI document (plan step 5, section 4).
 */
@Component
class CurrentMember {
    /**
     * The member's number, or null for a visitor and for any login that is not a member's (a
     * provider's own login has no `ROLE_MEMBER`).
     */
    fun id(): Long? {
        val authentication = SecurityContextHolder.getContextHolderStrategy().context.authentication ?: return null
        if (!authentication.isAuthenticated) return null
        if (authentication.authorities.none { it.authority == "ROLE_${SecurityConfig.MEMBER}" }) return null
        return authentication.name.toLongOrNull()
    }

    /**
     * Who reads (plan step 6, section 6 "보는 사람"): null exactly when [id] is null. [Viewer.isAdmin]
     * is the session's `ROLE_ADMIN`, the same ground as `hasRole(ADMIN)` on the admin API, so a
     * changed role shows from the next login on, as [mollu.archive.account.MemberRoles] notes.
     */
    fun viewer(): Viewer? {
        val memberId = id() ?: return null
        val authentication = SecurityContextHolder.getContextHolderStrategy().context.authentication ?: return null
        val isAdmin = authentication.authorities.any { it.authority == "ROLE_${SecurityConfig.ADMIN}" }
        return Viewer(memberId, isAdmin)
    }
}

/** A member who reads a tactic; a visitor is a null viewer. */
data class Viewer(
    val memberId: Long,
    val isAdmin: Boolean,
)
