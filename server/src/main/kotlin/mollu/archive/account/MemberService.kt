package mollu.archive.account

import mollu.archive.admin.ModerationLog
import mollu.archive.jooq.tables.references.STUDENTS
import org.jooq.DSLContext
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional

/** A member's own account: `GET` and `PATCH /me` (plan step 5, section 6). */
@Service
class MemberService(
    private val users: UserAccountRepository,
    private val identities: UserIdentityRepository,
    private val roles: MemberRoles,
    private val dsl: DSLContext,
    private val moderation: ModerationLog,
) {
    /** Null when there is no such member. */
    @Transactional(readOnly = true)
    fun me(memberId: Long): MeResponse? = users.findById(memberId).orElse(null)?.let(::toResponse)

    /**
     * Changes the fields [request] has (spec 8): the display name and the 명함's (spec 6.2). A
     * field left out is unchanged; an empty code or line clears it. Null when there is no such
     * member.
     *
     * @throws AccountException the code of the first field that breaks its rule; nothing changed then.
     */
    @Transactional
    fun update(
        memberId: Long,
        request: UpdateMeRequest,
    ): MeResponse? {
        val user = users.findById(memberId).orElse(null) ?: return null
        request.displayName?.let {
            user.displayName = DisplayName.parse(it) ?: throw AccountException(AccountError.INVALID_DISPLAY_NAME)
            // A rename answers the reset notice (spec 11.4).
            user.displayNameResetAt = null
        }
        request.dutyStudentId?.let { picked ->
            val id = picked.orElse(null)
            if (id != null && !dsl.fetchExists(STUDENTS, STUDENTS.ID.eq(id))) {
                throw AccountException(AccountError.STUDENT_NOT_FOUND)
            }
            user.dutyStudentId = id
        }
        request.friendCode?.let {
            user.friendCode = cleared(it, Namecard::friendCode, AccountError.INVALID_FRIEND_CODE)
        }
        request.memberCode?.let {
            user.memberCode = cleared(it, Namecard::memberCode, AccountError.INVALID_MEMBER_CODE)
        }
        request.namecardBackground?.let { user.namecardBackground = it }
        request.namecardLineMode?.let { user.namecardLineMode = it }
        request.namecardLine?.let {
            user.namecardLine = cleared(it, Namecard::line, AccountError.INVALID_NAMECARD_LINE)
        }
        return toResponse(user)
    }

    /** Closes the reset notice (spec 8 `DELETE /me/display-name-reset`); nothing to close is fine. */
    @Transactional
    fun closeDisplayNameReset(memberId: Long) {
        users.findById(memberId).orElse(null)?.displayNameResetAt = null
    }

    /** Null for a blank [raw] (the field is cleared), else what [rule] keeps of it. */
    private fun cleared(
        raw: String,
        rule: (String) -> String?,
        error: AccountError,
    ): String? = if (raw.isBlank()) null else rule(raw) ?: throw AccountException(error)

    private fun toResponse(user: UserAccount): MeResponse {
        val linked = identities.findByUserIdOrderByCreatedAtAscIdAsc(user.id!!)
        val officialLine =
            user.dutyStudentId?.let {
                dsl
                    .select(STUDENTS.OFFICIAL_LINE)
                    .from(STUDENTS)
                    .where(STUDENTS.ID.eq(it))
                    .fetchOne(STUDENTS.OFFICIAL_LINE)
            }
        return MeResponse(
            displayName = user.displayName,
            role = user.role,
            joinedAt = user.createdAt,
            identities = linked.map { IdentityResponse(it.provider) },
            adminProvider = linked.firstOrNull { roles.isAdmin(it.provider, it.subject) }?.provider,
            dutyStudentId = user.dutyStudentId,
            friendCode = user.friendCode,
            memberCode = user.memberCode,
            namecardBackground = user.namecardBackground,
            namecardLineMode = user.namecardLineMode,
            namecardLine = user.namecardLine,
            officialLine = officialLine,
            cardLine =
                when (user.namecardLineMode) {
                    NamecardLineMode.OFFICIAL -> officialLine ?: user.namecardLine
                    NamecardLineMode.CUSTOM -> user.namecardLine
                    NamecardLineMode.HIDDEN -> null
                },
            writeSuspension =
                user.writeSuspendedAt?.let { WriteSuspensionResponse(it, moderation.suspensionReason(user.id!!)) },
            displayNameReset =
                user.displayNameResetAt?.let {
                    DisplayNameResetResponse(it, moderation.displayNameResetReason(user.id!!))
                },
        )
    }
}
