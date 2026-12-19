package mollu.archive.admin

import mollu.archive.inquiry.InquiryStatus
import mollu.archive.jooq.tables.references.INQUIRIES
import mollu.archive.jooq.tables.references.MODERATION_ACTIONS
import mollu.archive.jooq.tables.references.REPORTS
import mollu.archive.jooq.tables.references.USERS
import mollu.archive.report.ReportStatus
import org.jooq.DSLContext
import org.jooq.impl.DSL
import org.springframework.stereotype.Service
import java.time.Instant
import java.time.ZoneOffset

/**
 * The records' retention (spec 11.3, legal D6; user 2026-12-15): `moderation_actions` rows and
 * handled reports are deleted [YEARS] years after they were written or handled. A pending report
 * stays until it is handled, and so does the latest `suspendWriting` row of a member still suspended:
 * `GET /me` and the admin's list read the reason there. Run by the daily cleanup
 * (`clean-card-pictures`).
 */
@Service
class RecordRetention(
    private val dsl: DSLContext,
) {
    /** The moderation records and the reports deleted. */
    fun purge(now: Instant): Pair<Int, Int> {
        val before = now.atOffset(ZoneOffset.UTC).minusYears(YEARS)
        val latest = MODERATION_ACTIONS.`as`("latest")
        val suspensionInForce =
            MODERATION_ACTIONS.ACTION
                .eq(ModerationLog.SUSPEND_WRITING)
                .and(MODERATION_ACTIONS.TARGET_KIND.eq(ModerationLog.MEMBER_TARGET))
                .andExists(
                    DSL
                        .selectOne()
                        .from(USERS)
                        .where(USERS.ID.eq(MODERATION_ACTIONS.TARGET_ID).and(USERS.WRITE_SUSPENDED_AT.isNotNull)),
                ).andNotExists(
                    DSL
                        .selectOne()
                        .from(latest)
                        .where(
                            latest.ACTION
                                .eq(ModerationLog.SUSPEND_WRITING)
                                .and(latest.TARGET_KIND.eq(ModerationLog.MEMBER_TARGET))
                                .and(latest.TARGET_ID.eq(MODERATION_ACTIONS.TARGET_ID))
                                .and(latest.ID.gt(MODERATION_ACTIONS.ID)),
                        ),
                )
        val records =
            dsl
                .deleteFrom(MODERATION_ACTIONS)
                .where(MODERATION_ACTIONS.CREATED_AT.lt(before).andNot(suspensionInForce))
                .execute()
        val reports =
            dsl
                .deleteFrom(REPORTS)
                .where(REPORTS.STATUS.ne(ReportStatus.PENDING.code).and(REPORTS.HANDLED_AT.lt(before)))
                .execute()
        return records to reports
    }

    /**
     * 제안/문의 (spec 11.3, Step 11k): inquiries handled more than a year ago are deleted, and the
     * reply emails of those handled more than [REPLY_EMAIL_DAYS] days ago emptied; a 접수 one stays.
     * Answers both counts.
     */
    fun purgeInquiries(now: Instant): Pair<Int, Int> {
        val at = now.atOffset(ZoneOffset.UTC)
        val handled = INQUIRIES.STATUS.eq(InquiryStatus.HANDLED.code)
        val deleted =
            dsl
                .deleteFrom(INQUIRIES)
                .where(handled.and(INQUIRIES.HANDLED_AT.lt(at.minusYears(1))))
                .execute()
        val emptied =
            dsl
                .update(INQUIRIES)
                .setNull(INQUIRIES.REPLY_EMAIL)
                .where(
                    handled
                        .and(INQUIRIES.REPLY_EMAIL.isNotNull)
                        .and(INQUIRIES.HANDLED_AT.lt(at.minusDays(REPLY_EMAIL_DAYS))),
                ).execute()
        return deleted to emptied
    }

    companion object {
        const val YEARS = 3L
        const val REPLY_EMAIL_DAYS = 30L
    }
}
