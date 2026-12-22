package mollu.archive.schedule

import io.swagger.v3.oas.annotations.media.Schema
import mollu.archive.jooq.tables.records.UpdateNoticesRecord
import mollu.archive.jooq.tables.references.SCHEDULE_ENTRIES
import mollu.archive.jooq.tables.references.UPDATE_NOTICES
import org.jooq.DSLContext
import org.jooq.impl.DSL
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneOffset

/** The body of an update notice's add and edit (plan 2026-12-22-home-update-news, 3.2). */
data class UpdateNoticeRequest(
    /** The official notice title as it is (user decision 2026-12-22), 1 to 200 characters on one line. */
    val title: String,
    val region: ScheduleRegion,
    /** The day the notice was posted, `YYYY-MM-DD`, not after today in Korea. */
    @field:Schema(format = "date", example = "2026-01-01")
    val noticeDate: String,
    /** The notice; the official notice address prefix of [region], as a schedule draft's. */
    val sourceUrl: String,
) : ScheduleJsonBody

/** One stored update notice, as the admin list shows it. */
data class UpdateNoticeView(
    val id: Long,
    val title: String,
    val region: ScheduleRegion,
    /** `YYYY-MM-DD`. */
    val noticeDate: String,
    val sourceUrl: String,
    /**
     * The schedule entries saved under the same address and region (plan 5.1): 0 shows an address
     * that does not match its draft's, so the home draws a plain title line.
     */
    val itemCount: Int,
)

/**
 * The official update notices of the home's 업데이트 소식 (`update_notices`, plan 3.1 to 3.3),
 * entered by hand. An address is stored once: a second add of it stops and names the stored row.
 */
class UpdateNotices(
    private val dsl: DSLContext,
) {
    /** Writes one at a time, so the duplicate check holds. */
    fun lock() {
        dsl.execute("select pg_advisory_xact_lock(hashtext('update_notices'))")
    }

    /** Newest notice date first, then the later entered. */
    fun list(): List<UpdateNoticeView> =
        dsl
            .selectFrom(UPDATE_NOTICES)
            .orderBy(UPDATE_NOTICES.NOTICE_DATE.desc(), UPDATE_NOTICES.CREATED_AT.desc(), UPDATE_NOTICES.ID.desc())
            .fetch()
            .let(::views)

    /** The latest [limit] of [region], in the order of [list]. */
    fun latest(
        region: ScheduleRegion,
        limit: Int,
    ): List<UpdateNoticeView> =
        dsl
            .selectFrom(UPDATE_NOTICES)
            .where(UPDATE_NOTICES.REGION.eq(region.code))
            .orderBy(UPDATE_NOTICES.NOTICE_DATE.desc(), UPDATE_NOTICES.CREATED_AT.desc(), UPDATE_NOTICES.ID.desc())
            .limit(limit)
            .fetch()
            .let(::views)

    fun create(
        request: UpdateNoticeRequest,
        now: Instant,
    ): UpdateNoticeView {
        val date = check(request, now)
        refuseTaken(request.sourceUrl, null)
        val record =
            dsl
                .insertInto(UPDATE_NOTICES)
                .set(UPDATE_NOTICES.SOURCE_URL, request.sourceUrl)
                .set(UPDATE_NOTICES.REGION, request.region.code)
                .set(UPDATE_NOTICES.NOTICE_DATE, date)
                .set(UPDATE_NOTICES.TITLE, request.title)
                .set(UPDATE_NOTICES.CREATED_AT, now.atOffset(ZoneOffset.UTC))
                .set(UPDATE_NOTICES.UPDATED_AT, now.atOffset(ZoneOffset.UTC))
                .returning()
                .fetchOne()!!
        return views(listOf(record)).single()
    }

    fun update(
        id: Long,
        request: UpdateNoticeRequest,
        now: Instant,
    ): UpdateNoticeView {
        if (!dsl.fetchExists(UPDATE_NOTICES, UPDATE_NOTICES.ID.eq(id))) {
            throw ScheduleException(ScheduleProblemCode.UPDATE_NOTICE_NOT_FOUND)
        }
        val date = check(request, now)
        refuseTaken(request.sourceUrl, id)
        val record =
            dsl
                .update(UPDATE_NOTICES)
                .set(UPDATE_NOTICES.SOURCE_URL, request.sourceUrl)
                .set(UPDATE_NOTICES.REGION, request.region.code)
                .set(UPDATE_NOTICES.NOTICE_DATE, date)
                .set(UPDATE_NOTICES.TITLE, request.title)
                .set(UPDATE_NOTICES.UPDATED_AT, now.atOffset(ZoneOffset.UTC))
                .where(UPDATE_NOTICES.ID.eq(id))
                .returning()
                .fetchOne()!!
        return views(listOf(record)).single()
    }

    fun delete(id: Long) {
        if (dsl.deleteFrom(UPDATE_NOTICES).where(UPDATE_NOTICES.ID.eq(id)).execute() == 0) {
            throw ScheduleException(ScheduleProblemCode.UPDATE_NOTICE_NOT_FOUND)
        }
    }

    /** Every refused field at once; the notice date when all pass. */
    private fun check(
        request: UpdateNoticeRequest,
        now: Instant,
    ): LocalDate {
        val errors = mutableListOf<ScheduleError>()
        if (!ScheduleDraftCheck.isSourceUrl(request.sourceUrl, request.region)) {
            errors += ScheduleError(ScheduleReason.INVALID_SOURCE_URL, "/sourceUrl")
        }
        val date = ScheduleDraftCheck.parseDate(request.noticeDate)
        when {
            date == null -> {
                errors += ScheduleError(ScheduleReason.INVALID_DATE, "/noticeDate")
            }

            date.isAfter(now.atZone(KST).toLocalDate()) -> {
                errors +=
                    ScheduleError(ScheduleReason.FUTURE_DATE, "/noticeDate")
            }
        }
        if (!MainStoryDetails.isText(request.title, MAX_TITLE)) {
            errors += ScheduleError(ScheduleReason.INVALID_TEXT, "/title")
        }
        if (errors.isNotEmpty()) throw ScheduleException(ScheduleProblemCode.UPDATE_NOTICE_REJECTED, errors)
        return date!!
    }

    private fun refuseTaken(
        sourceUrl: String,
        exceptId: Long?,
    ) {
        val condition =
            UPDATE_NOTICES.SOURCE_URL.eq(sourceUrl).let {
                if (exceptId ==
                    null
                ) {
                    it
                } else {
                    it.and(UPDATE_NOTICES.ID.ne(exceptId))
                }
            }
        val taken = dsl.selectFrom(UPDATE_NOTICES).where(condition).fetchOne() ?: return
        throw ScheduleException(ScheduleProblemCode.UPDATE_NOTICE_DUPLICATE, existing = views(listOf(taken)).single())
    }

    /** [records] as views, with their schedule entries counted in one grouped query. */
    private fun views(records: List<UpdateNoticesRecord>): List<UpdateNoticeView> {
        if (records.isEmpty()) return emptyList()
        val counts =
            dsl
                .select(SCHEDULE_ENTRIES.SOURCE_URL, SCHEDULE_ENTRIES.REGION, DSL.count())
                .from(SCHEDULE_ENTRIES)
                .where(SCHEDULE_ENTRIES.SOURCE_URL.`in`(records.map { it.sourceUrl }))
                .groupBy(SCHEDULE_ENTRIES.SOURCE_URL, SCHEDULE_ENTRIES.REGION)
                .fetch()
                .associate { (it.value1()!! to it.value2()!!) to it.value3()!! }
        return records.map { record ->
            UpdateNoticeView(
                id = record.id!!,
                title = record.title!!,
                region = ScheduleRegion.fromCode(record.region!!)!!,
                noticeDate = record.noticeDate!!.toString(),
                sourceUrl = record.sourceUrl!!,
                itemCount = counts[record.sourceUrl to record.region] ?: 0,
            )
        }
    }

    companion object {
        /** `update_notices.title` (V60), in UTF-16 units as the other texts count them. */
        const val MAX_TITLE = 200
    }
}
