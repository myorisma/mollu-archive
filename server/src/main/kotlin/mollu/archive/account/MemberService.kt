package mollu.archive.account

import mollu.archive.admin.ModerationLog
import mollu.archive.jooq.tables.references.MEMBER_GAME_PROFILES
import mollu.archive.jooq.tables.references.STUDENTS
import mollu.archive.security.AuthClock
import org.jooq.DSLContext
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import java.time.ZoneOffset

/** A member's own account: `GET` and `PATCH /me` (plan step 5, section 6). */
@Service
class MemberService(
    private val users: UserAccountRepository,
    private val identities: UserIdentityRepository,
    private val roles: MemberRoles,
    private val dsl: DSLContext,
    private val moderation: ModerationLog,
    private val clock: AuthClock,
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

    /**
     * `PUT /me/game-profiles/{server}` (plan 5.1): changes the fields [request] has; an empty text
     * clears its field. Null when there is no such member.
     *
     * @throws AccountException the code of the first field that breaks its rule; nothing changed then.
     */
    @Transactional
    fun putGameProfile(
        memberId: Long,
        server: String,
        request: GameProfileRequest,
    ): MeResponse? {
        val user = users.findById(memberId).orElse(null) ?: return null
        saveGameProfile(memberId, gameServer(server), request)
        return toResponse(user)
    }

    /**
     * `DELETE /me/game-profiles/{server}/{field}` (plan 5.1): empties `friendCode` or
     * `ingameNickname` (auto-accept, once said, is never emptied); open under 쓰기 정지, as it only
     * shows less (plan 14, R12).
     * Null when there is no such member.
     */
    @Transactional
    fun clearGameProfileField(
        memberId: Long,
        server: String,
        field: String,
    ): MeResponse? {
        val user = users.findById(memberId).orElse(null) ?: return null
        val game = gameServer(server)
        val stored = profile(memberId, game) ?: GameProfileResponse(game)
        val next =
            when (field) {
                "friendCode" -> stored.copy(friendCode = null)
                "ingameNickname" -> stored.copy(ingameNickname = null)
                else -> throw AccountException(AccountError.GAME_PROFILE_NOT_FOUND)
            }
        write(memberId, next)
        return toResponse(user)
    }

    /** `PUT` and `DELETE /me/profile-public` (plan 5.1, D9). Null when there is no such member. */
    @Transactional
    fun setProfilePublic(
        memberId: Long,
        on: Boolean,
    ): MeResponse? {
        val user = users.findById(memberId).orElse(null) ?: return null
        user.profilePublic = on
        return toResponse(user)
    }

    private fun gameServer(code: String): GameServer =
        GameServer.fromCode(code) ?: throw AccountException(AccountError.GAME_PROFILE_NOT_FOUND)

    /** Checks every field of [request] first, so a refused one changes nothing. */
    private fun saveGameProfile(
        memberId: Long,
        server: GameServer,
        request: GameProfileRequest,
    ) {
        val friendCode =
            request.friendCode?.let { raw ->
                cleared(raw, { Namecard.friendCode(it, server) }, AccountError.INVALID_FRIEND_CODE)
            }
        val nickname =
            request.ingameNickname?.let { cleared(it, Namecard::ingameNickname, AccountError.INVALID_INGAME_NICKNAME) }
        val stored = profile(memberId, server) ?: GameProfileResponse(server)
        write(
            memberId,
            GameProfileResponse(
                server = server,
                friendCode = if (request.friendCode != null) friendCode else stored.friendCode,
                ingameNickname = if (request.ingameNickname != null) nickname else stored.ingameNickname,
                autoAccept = request.autoAccept ?: stored.autoAccept,
            ),
        )
    }

    private fun profiles(memberId: Long): List<GameProfileResponse> =
        dsl
            .selectFrom(MEMBER_GAME_PROFILES)
            .where(MEMBER_GAME_PROFILES.USER_ID.eq(memberId))
            .fetch {
                GameProfileResponse(GameServer.fromCode(it.server!!)!!, it.friendCode, it.ingameNickname, it.autoAccept)
            }.sortedBy { it.server.ordinal }

    private fun profile(
        memberId: Long,
        server: GameServer,
    ): GameProfileResponse? = profiles(memberId).firstOrNull { it.server == server }

    /** Writes [profile] as the whole row of its server, or deletes the row when nothing is in it. */
    private fun write(
        memberId: Long,
        profile: GameProfileResponse,
    ) {
        val t = MEMBER_GAME_PROFILES
        if (profile.friendCode == null && profile.ingameNickname == null && profile.autoAccept == null) {
            dsl.deleteFrom(t).where(t.USER_ID.eq(memberId).and(t.SERVER.eq(profile.server.code))).execute()
            return
        }
        val at = clock.now().atOffset(ZoneOffset.UTC)
        dsl
            .insertInto(t)
            .set(t.USER_ID, memberId)
            .set(t.SERVER, profile.server.code)
            .set(t.FRIEND_CODE, profile.friendCode)
            .set(t.INGAME_NICKNAME, profile.ingameNickname)
            .set(t.AUTO_ACCEPT, profile.autoAccept)
            .set(t.UPDATED_AT, at)
            .onConflict(t.USER_ID, t.SERVER)
            .doUpdate()
            .set(t.FRIEND_CODE, profile.friendCode)
            .set(t.INGAME_NICKNAME, profile.ingameNickname)
            .set(t.AUTO_ACCEPT, profile.autoAccept)
            .set(t.UPDATED_AT, at)
            .execute()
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
        val gameProfiles = profiles(user.id!!)
        return MeResponse(
            displayName = user.displayName,
            role = user.role,
            joinedAt = user.createdAt,
            identities = linked.map { IdentityResponse(it.provider) },
            adminProvider = linked.firstOrNull { roles.isAdmin(it.provider, it.subject) }?.provider,
            dutyStudentId = user.dutyStudentId,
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
            profilePublic = user.profilePublic,
            gameProfiles = gameProfiles,
            writeSuspension =
                user.writeSuspendedAt?.let { WriteSuspensionResponse(it, moderation.suspensionReason(user.id!!)) },
            displayNameReset =
                user.displayNameResetAt?.let {
                    DisplayNameResetResponse(it, moderation.displayNameResetReason(user.id!!))
                },
        )
    }
}
