package mollu.archive.admin

import mollu.archive.jooq.tables.references.MODERATION_ACTIONS
import mollu.archive.jooq.tables.references.REPORTS
import mollu.archive.report.ReportStatus
import org.jooq.DSLContext
import org.springframework.stereotype.Service
import java.time.Instant
import java.time.ZoneOffset

/**
 * The records' retention (spec 11.3, legal D6; user 2026-12-15): `moderation_actions` rows and
 * handled reports are deleted [YEARS] years after they were written or handled. A pending report
 * stays until it is handled. Run by the daily cleanup (`clean-card-pictures`).
 */
@Service
class RecordRetention(
    private val dsl: DSLContext,
) {
    /** The moderation records and the reports deleted. */
    fun purge(now: Instant): Pair<Int, Int> {
        val before = now.atOffset(ZoneOffset.UTC).minusYears(YEARS)
        val records = dsl.deleteFrom(MODERATION_ACTIONS).where(MODERATION_ACTIONS.CREATED_AT.lt(before)).execute()
        val reports =
            dsl
                .deleteFrom(REPORTS)
                .where(REPORTS.STATUS.ne(ReportStatus.PENDING.code).and(REPORTS.HANDLED_AT.lt(before)))
                .execute()
        return records to reports
    }

    companion object {
        const val YEARS = 3L
    }
}
