package mollu.archive.recruitment

import mollu.archive.jooq.tables.references.RECRUITMENT_BANNERS
import mollu.archive.jooq.tables.references.RECRUITMENT_PERIODS
import mollu.archive.jooq.tables.references.STUDENTS
import mollu.archive.security.AuthClock
import mollu.archive.tactic.document.codeValueOf
import org.jooq.DSLContext
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import java.time.ZoneOffset

/**
 * The banner list of 내 모집 기록 (recruitment record plan 3, 7, 9): the admin list, add and
 * correct, and the backfill import. Every change recalculates the members it can move (plan 4.2).
 */
@Service
class RecruitmentBanners(
    private val dsl: DSLContext,
    private val clock: AuthClock,
    private val records: RecruitmentService,
) {
    /** `GET /admin/recruitment/banners`. */
    @Transactional(readOnly = true)
    fun list(): AdminRecruitmentBannersResponse =
        AdminRecruitmentBannersResponse(
            select()
                .orderBy(RECRUITMENT_PERIODS.STARTS_AT.desc(), RECRUITMENT_PERIODS.ID.desc(), RECRUITMENT_BANNERS.ID)
                .fetch { it.toBanner() },
        )

    /** `POST /admin/recruitment/banners`. */
    @Transactional
    fun add(input: RecruitmentBannerInput): AdminRecruitmentBanner {
        validate(input)
        check(existing(input) == null, RecruitmentError.BANNER_EXISTS)
        val id = write(null, input, input.stackScope ?: defaultScope(input.type))
        records.recalculateMembers(id, listOf(scopeOf(id)))
        return banner(id)
    }

    /** `PUT /admin/recruitment/banners/{id}`: the period, scope, pickup students or anything else. */
    @Transactional
    fun correct(
        id: Long,
        input: RecruitmentBannerInput,
    ): AdminRecruitmentBanner {
        val before = banner(id)
        validate(input)
        check(existing(input).let { it == null || it == id }, RecruitmentError.BANNER_EXISTS)
        write(id, input, input.stackScope ?: before.stackScope)
        dropEmptyPeriod(before.periodId)
        records.recalculateMembers(id, setOf(before.stackScope, scopeOf(id)))
        return banner(id)
    }

    /**
     * The backfill (plan 9 step 5): upserts every row by source notice and pickup student, keeping a
     * corrected scope when the row gives none, then recalculates every member with a record. Returns
     * how many banners were added and how many updated. A bad row throws [IllegalArgumentException]
     * naming it, and nothing is written.
     */
    @Transactional
    fun import(rows: List<RecruitmentBannerInput>): Pair<Int, Int> {
        for (row in rows) {
            try {
                validate(row)
            } catch (e: RecruitmentException) {
                throw IllegalArgumentException("${row.sourceUrl} ${row.pickupStudentIds}: ${e.error.code}", e)
            }
        }
        var added = 0
        for (row in rows) {
            val id = existing(row)
            val before = id?.let(::banner)
            write(id, row, row.stackScope ?: before?.stackScope ?: defaultScope(row.type))
            before?.let { dropEmptyPeriod(it.periodId) }
            if (id == null) added++
        }
        records.recalculateMembers(null, StackScope.entries)
        return added to rows.size - added
    }

    private fun validate(input: RecruitmentBannerInput) {
        val ids = input.pickupStudentIds
        check(
            input.startsAt.isBefore(input.endsAt) &&
                ids.size in 1..2 &&
                ids.distinct().size == ids.size &&
                (input.eventId == null || input.eventId > 0) &&
                input.sourceUrl.startsWith("https://") &&
                input.sourceUrl.length <= SOURCE_MAX,
            RecruitmentError.INVALID_BANNER,
        )
        val grades =
            dsl
                .select(STUDENTS.ID, STUDENTS.STAR_GRADE)
                .from(STUDENTS)
                .where(STUDENTS.ID.`in`(ids))
                .fetchMap(STUDENTS.ID, STUDENTS.STAR_GRADE)
        check(grades.size == ids.size, RecruitmentError.STUDENT_NOT_FOUND)
        // A launch-era tab's second student is a ★2 (plan 3.1); a grade not imported yet passes.
        check(grades[ids.first()].let { it == null || it == RecruitmentService.STAR3 }, RecruitmentError.NOT_STAR3)
    }

    /** The banner of the same source notice and first pickup student, if any. */
    private fun existing(input: RecruitmentBannerInput): Long? =
        dsl
            .select(RECRUITMENT_BANNERS.ID)
            .from(RECRUITMENT_BANNERS)
            .where(
                RECRUITMENT_BANNERS.SOURCE_URL.eq(input.sourceUrl),
                RECRUITMENT_BANNERS.PICKUP_STUDENT_ID.eq(input.pickupStudentIds.first()),
            ).fetchOne { it.value1() }

    /** Inserts ([id] null) or updates the banner; returns its ID. */
    private fun write(
        id: Long?,
        input: RecruitmentBannerInput,
        scope: StackScope,
    ): Long {
        val now = clock.now().atOffset(ZoneOffset.UTC)
        val values =
            mapOf(
                RECRUITMENT_BANNERS.PERIOD_ID to period(input),
                RECRUITMENT_BANNERS.TYPE to input.type.code,
                RECRUITMENT_BANNERS.RERUN to input.rerun,
                RECRUITMENT_BANNERS.EVENT_ID to input.eventId,
                RECRUITMENT_BANNERS.PICKUP_STUDENT_ID to input.pickupStudentIds.first(),
                RECRUITMENT_BANNERS.SECOND_PICKUP_STUDENT_ID to input.pickupStudentIds.getOrNull(1),
                RECRUITMENT_BANNERS.STACK_SCOPE to scope.code,
                RECRUITMENT_BANNERS.SOURCE_URL to input.sourceUrl,
                RECRUITMENT_BANNERS.UPDATED_AT to now,
            )
        if (id != null) {
            dsl
                .update(RECRUITMENT_BANNERS)
                .set(values)
                .where(RECRUITMENT_BANNERS.ID.eq(id))
                .execute()
            return id
        }
        return dsl
            .insertInto(RECRUITMENT_BANNERS)
            .set(values)
            .set(RECRUITMENT_BANNERS.CREATED_AT, now)
            .returningResult(RECRUITMENT_BANNERS.ID)
            .fetchSingle()
            .value1()!!
    }

    /** The period of the input's start and end, made when new (plan 3.1). */
    private fun period(input: RecruitmentBannerInput): Long {
        val start = input.startsAt.withOffsetSameInstant(ZoneOffset.UTC)
        val end = input.endsAt.withOffsetSameInstant(ZoneOffset.UTC)
        dsl
            .insertInto(RECRUITMENT_PERIODS)
            .set(RECRUITMENT_PERIODS.STARTS_AT, start)
            .set(RECRUITMENT_PERIODS.ENDS_AT, end)
            .onConflictDoNothing()
            .execute()
        return dsl
            .select(RECRUITMENT_PERIODS.ID)
            .from(RECRUITMENT_PERIODS)
            .where(RECRUITMENT_PERIODS.STARTS_AT.eq(start), RECRUITMENT_PERIODS.ENDS_AT.eq(end))
            .fetchSingle()
            .value1()!!
    }

    /** A period left without banners by a correction goes. */
    private fun dropEmptyPeriod(periodId: Long) {
        dsl
            .deleteFrom(RECRUITMENT_PERIODS)
            .where(RECRUITMENT_PERIODS.ID.eq(periodId))
            .andNotExists(dsl.selectOne().from(RECRUITMENT_BANNERS).where(RECRUITMENT_BANNERS.PERIOD_ID.eq(periodId)))
            .execute()
    }

    private fun scopeOf(id: Long): StackScope = banner(id).stackScope

    private fun banner(id: Long): AdminRecruitmentBanner =
        select().where(RECRUITMENT_BANNERS.ID.eq(id)).fetchOne { it.toBanner() }
            ?: throw RecruitmentException(RecruitmentError.BANNER_NOT_FOUND)

    private fun select() =
        dsl
            .select(
                RECRUITMENT_BANNERS.ID,
                RECRUITMENT_BANNERS.PERIOD_ID,
                RECRUITMENT_PERIODS.STARTS_AT,
                RECRUITMENT_PERIODS.ENDS_AT,
                RECRUITMENT_BANNERS.TYPE,
                RECRUITMENT_BANNERS.RERUN,
                RECRUITMENT_BANNERS.EVENT_ID,
                RECRUITMENT_BANNERS.PICKUP_STUDENT_ID,
                RECRUITMENT_BANNERS.SECOND_PICKUP_STUDENT_ID,
                RECRUITMENT_BANNERS.STACK_SCOPE,
                RECRUITMENT_BANNERS.SOURCE_URL,
            ).from(RECRUITMENT_BANNERS)
            .join(RECRUITMENT_PERIODS)
            .on(RECRUITMENT_PERIODS.ID.eq(RECRUITMENT_BANNERS.PERIOD_ID))

    private fun org.jooq.Record11<
        Long?,
        Long?,
        java.time.OffsetDateTime?,
        java.time.OffsetDateTime?,
        String?,
        Boolean?,
        Int?,
        Int?,
        Int?,
        String?,
        String?,
    >.toBanner() =
        AdminRecruitmentBanner(
            id = value1()!!,
            periodId = value2()!!,
            startsAt = value3()!!.toInstant(),
            endsAt = value4()!!.toInstant(),
            type = codeValueOf<BannerType>(value5()!!)!!,
            rerun = value6()!!,
            eventId = value7(),
            pickupStudentIds = listOfNotNull(value8(), value9()),
            stackScope = codeValueOf<StackScope>(value10()!!)!!,
            sourceUrl = value11()!!,
        )

    private fun check(
        ok: Boolean,
        error: RecruitmentError,
    ) {
        if (!ok) throw RecruitmentException(error)
    }

    companion object {
        const val SOURCE_MAX = 500

        /** Plan 3.1 (user): 픽업 → 통상 스택; 특별 픽업, 페스, 리콜렉트 and 앙코르 → 한정 스택. */
        fun defaultScope(type: BannerType): StackScope =
            if (type == BannerType.PICKUP) StackScope.REGULAR else StackScope.SPECIAL
    }
}
