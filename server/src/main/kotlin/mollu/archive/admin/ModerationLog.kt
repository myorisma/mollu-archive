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

    /** An action with no target row, such as a settings change: [text] names what changed. */
    fun untargeted(
        adminId: Long,
        text: String,
        action: String,
        reason: String,
    ) = insert(adminId, null, null, text, action, reason)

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
        const val SUSPEND_WRITING = "suspendWriting"
        const val UNSUSPEND_WRITING = "unsuspendWriting"
    }
}
