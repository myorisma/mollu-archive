package mollu.archive.account

import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional

/** A member's own account: `GET` and `PATCH /me` (plan step 5, section 6). */
@Service
class MemberService(
    private val users: UserAccountRepository,
    private val identities: UserIdentityRepository,
    private val roles: MemberRoles,
) {
    /** Null when there is no such member. */
    @Transactional(readOnly = true)
    fun me(memberId: Long): MeResponse? = users.findById(memberId).orElse(null)?.let(::toResponse)

    /**
     * Gives the member a new display name. Null when there is no such member.
     *
     * @throws AccountException [AccountError.INVALID_DISPLAY_NAME]; nothing changed then.
     */
    @Transactional
    fun rename(
        memberId: Long,
        displayName: String,
    ): MeResponse? {
        val user = users.findById(memberId).orElse(null) ?: return null
        user.displayName = DisplayName.parse(displayName) ?: throw AccountException(AccountError.INVALID_DISPLAY_NAME)
        return toResponse(user)
    }

    private fun toResponse(user: UserAccount): MeResponse {
        val linked = identities.findByUserIdOrderByCreatedAtAscIdAsc(user.id!!)
        return MeResponse(
            displayName = user.displayName,
            role = user.role,
            joinedAt = user.createdAt,
            identities = linked.map { IdentityResponse(it.provider) },
            adminProvider = linked.firstOrNull { roles.isAdmin(it.provider, it.subject) }?.provider,
        )
    }
}
