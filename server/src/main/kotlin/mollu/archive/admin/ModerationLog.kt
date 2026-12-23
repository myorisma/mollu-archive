package mollu.archive.admin

import mollu.archive.jooq.tables.references.MODERATION_ACTIONS
import mollu.archive.security.AuthClock
import org.jooq.DSLContext
import org.springframework.stereotype.Component
import java.time.ZoneOffset

/**
 * Writes `moderation_actions` rows (spec 6.2, 11.4) for the member and settings actions. 그림 지우기
 * writes its own row in [mollu.archive.picture.CardPictures]. Called inside the action's transaction.
 */
@Component
class ModerationLog(
    private val dsl: DSLContext,
    private val clock: AuthClock,
) {
    /** An action on a member, named by their display name at the time. */
    fun member(
        adminId: Long,
        memberId: Long,
        displayName: String,
        action: String,
        reason: String,
    ) = insert(adminId, MEMBER_TARGET, memberId, displayName, action, reason)

    /** An action on a tactic, named by "{public ID} {title}" at the time (spec 6.2). */
    fun tactic(
        adminId: Long,
        tacticId: Long,
        text: String,
        action: String,
        reason: String,
    ) = insert(adminId, TACTIC_TARGET, tacticId, text, action, reason)

    /** An action with no target row, such as a settings change: [text] names what changed. */
    fun untargeted(
        adminId: Long,
        text: String,
        action: String,
        reason: String,
    ) = insert(adminId, null, null, text, action, reason)

    /** The reason of member [memberId]'s latest `suspendWriting` row (no column of its own: main, 2026-12-15). */
    fun suspensionReason(memberId: Long): String? = suspensionReasons(listOf(memberId))[memberId]

    /** [suspensionReason] for each of [memberIds], in one query; a member with no row is left out. */
    fun suspensionReasons(memberIds: Collection<Long>): Map<Long, String?> = latestReasons(memberIds, SUSPEND_WRITING)

    /** The reason of member [memberId]'s latest `resetDisplayName` row (spec 11.4), or null. */
    fun displayNameResetReason(memberId: Long): String? = latestReasons(listOf(memberId), RESET_DISPLAY_NAME)[memberId]

    private fun latestReasons(
        memberIds: Collection<Long>,
        action: String,
    ): Map<Long, String?> =
        if (memberIds.isEmpty()) {
            emptyMap()
        } else {
            dsl
                .selectDistinct(MODERATION_ACTIONS.TARGET_ID, MODERATION_ACTIONS.REASON)
                .on(MODERATION_ACTIONS.TARGET_ID)
                .from(MODERATION_ACTIONS)
                .where(
                    MODERATION_ACTIONS.TARGET_KIND
                        .eq(MEMBER_TARGET)
                        .and(MODERATION_ACTIONS.TARGET_ID.`in`(memberIds))
                        .and(MODERATION_ACTIONS.ACTION.eq(action)),
                ).orderBy(MODERATION_ACTIONS.TARGET_ID, MODERATION_ACTIONS.ID.desc())
                .fetch()
                .associate { it.value1()!! to it.value2() }
        }

    private fun insert(
        adminId: Long,
        kind: String?,
        targetId: Long?,
        text: String,
        action: String,
        reason: String,
    ) {
        dsl
            .insertInto(MODERATION_ACTIONS)
            .set(MODERATION_ACTIONS.ADMIN_ID, adminId)
            .set(MODERATION_ACTIONS.TARGET_KIND, kind)
            .set(MODERATION_ACTIONS.TARGET_ID, targetId)
            .set(MODERATION_ACTIONS.TARGET_TEXT, text)
            .set(MODERATION_ACTIONS.ACTION, action)
            .set(MODERATION_ACTIONS.REASON, reason)
            .set(MODERATION_ACTIONS.CREATED_AT, clock.now().atOffset(ZoneOffset.UTC))
            .execute()
    }

    companion object {
        const val MEMBER_TARGET = "member"
        const val TACTIC_TARGET = "tactic"
        const val HIDE_TACTIC = "hideTactic"
        const val UNHIDE_TACTIC = "unhideTactic"
        const val DISMISS_REPORT = "dismissReport"
        const val SUSPEND_WRITING = "suspendWriting"
        const val UNSUSPEND_WRITING = "unsuspendWriting"
        const val RESET_DISPLAY_NAME = "resetDisplayName"
    }
}
