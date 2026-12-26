package mollu.archive.recruitment

import mollu.archive.jooq.tables.references.RECRUITMENT_BANNERS
import mollu.archive.jooq.tables.references.RECRUITMENT_EXCHANGES
import mollu.archive.jooq.tables.references.RECRUITMENT_EXCHANGE_CHECKS
import mollu.archive.jooq.tables.references.RECRUITMENT_PERIODS
import mollu.archive.jooq.tables.references.RECRUITMENT_RECORDS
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
        records.lockBannersForChange()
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
        records.lockBannersForChange()
        val before = banner(id)
        validate(input)
        check(existing(input).let { it == null || it == id }, RecruitmentError.BANNER_EXISTS)
        // The three pull counts mean typed 청휘석 / tickets before the change and the rest / 다른 티켓 after it
        // (old-rule plan 5.7), so recorded pulls cannot cross it.
        check(
            RecruitmentSplits.computed(before.startsAt) == RecruitmentSplits.computed(input.startsAt.toInstant()) ||
                !dsl.fetchExists(RECRUITMENT_RECORDS, RECRUITMENT_RECORDS.BANNER_ID.eq(id)),
            RecruitmentError.RECORDS_ACROSS_RULE_CHANGE,
        )
        write(id, input, input.stackScope ?: before.stackScope)
        moveExchanges(before.periodId, banner(id).periodId)
        // Overrides of members left with no record there go (plan 5.7 P7); the moved records count in the new period.
        records.dropSplitsWithoutRecords(before.periodId)
        dropEmptyPeriod(before.periodId)
        records.recalculateMembers(id, setOf(before.stackScope, scopeOf(id)))
        return banner(id)
    }

    /**
     * The backfill (plan 9 step 5): adds the rows of the notices not loaded yet, then recalculates
     * every member with a record. A notice that has a banner already is the admin's from then on, so
     * its rows are skipped: a run again never undoes a correction nor duplicates a corrected banner.
     * Returns how many banners were added and how many rows skipped. A bad row throws
     * [IllegalArgumentException] naming it, and nothing is written.
     */
    @Transactional
    fun import(rows: List<RecruitmentBannerRow>): Pair<Int, Int> {
        records.lockBannersForChange()
        for (row in rows) {
            try {
                validate(row.toInput())
            } catch (e: RecruitmentException) {
                throw IllegalArgumentException("${row.source} ${row.students}: ${e.error.code}", e)
            }
            require(row.pool == null || row.pool == RecruitmentPool.of(row.type)) {
                "${row.source} ${row.students}: pool ${row.pool?.code} does not match type ${row.type.code}"
            }
        }
        val loaded =
            dsl
                .selectDistinct(
                    RECRUITMENT_BANNERS.SOURCE_URL,
                ).from(RECRUITMENT_BANNERS)
                .fetchSet { it.value1() }
        val added = rows.filter { it.source !in loaded }
        require(added.distinctBy { it.source to it.students.first() }.size == added.size) {
            "two rows of one notice have the same first pickup student"
        }
        added.forEach { write(null, it.toInput(), it.scope ?: defaultScope(it.type)) }
        records.recalculateMembers(null, StackScope.entries)
        return added.size to rows.size - added.size
    }

    private fun validate(input: RecruitmentBannerInput) {
        val ids = input.pickupStudentIds
        check(
            input.startsAt.isBefore(input.endsAt) &&
                !input.endsAt.isAfter(input.startsAt.plusDays(PERIOD_DAYS_MAX)) &&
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
                RECRUITMENT_BANNERS.PERIOD_ID to period(input, RecruitmentPool.of(input.type)),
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

    /** The period of the input's start and end in [pool], made when new (plan 3.1). */
    private fun period(
        input: RecruitmentBannerInput,
        pool: RecruitmentPool,
    ): Long {
        val start = input.startsAt.withOffsetSameInstant(ZoneOffset.UTC)
        val end = input.endsAt.withOffsetSameInstant(ZoneOffset.UTC)
        dsl
            .insertInto(RECRUITMENT_PERIODS)
            .set(RECRUITMENT_PERIODS.STARTS_AT, start)
            .set(RECRUITMENT_PERIODS.ENDS_AT, end)
            .set(RECRUITMENT_PERIODS.POOL, pool.code)
            .onConflictDoNothing()
            .execute()
        return dsl
            .select(RECRUITMENT_PERIODS.ID)
            .from(RECRUITMENT_PERIODS)
            .where(
                RECRUITMENT_PERIODS.STARTS_AT.eq(start),
                RECRUITMENT_PERIODS.ENDS_AT.eq(end),
                RECRUITMENT_PERIODS.POOL.eq(pool.code),
            ).fetchSingle()
            .value1()!!
    }

    /**
     * A correction that empties an old period (old-rule plan 3.4) takes the members' exchanges and
     * check marks to the banner's new period, after any there, so none is lost. New dates from the rule
     * change on have no exchanges: refused while the old period has any.
     */
    private fun moveExchanges(
        from: Long,
        to: Long,
    ) {
        if (from == to || dsl.fetchExists(RECRUITMENT_BANNERS, RECRUITMENT_BANNERS.PERIOD_ID.eq(from))) return
        val held =
            dsl.fetchExists(RECRUITMENT_EXCHANGES, RECRUITMENT_EXCHANGES.PERIOD_ID.eq(from)) ||
                dsl.fetchExists(RECRUITMENT_EXCHANGE_CHECKS, RECRUITMENT_EXCHANGE_CHECKS.PERIOD_ID.eq(from))
        if (!held) return
        val endsAt = dsl.fetchValue(RECRUITMENT_PERIODS.ENDS_AT, RECRUITMENT_PERIODS.ID.eq(to))!!
        check(RecruitmentPity.oldRule(endsAt.toInstant()), RecruitmentError.PERIOD_HAS_EXCHANGES)
        dsl.execute(
            """
            insert into recruitment_exchanges (user_id, period_id, position, student_id, created_at, is_new, add_offered)
            select e.user_id, ?, e.position + coalesce(
                (select max(n.position) + 1 from recruitment_exchanges n where n.user_id = e.user_id and n.period_id = ?), 0),
              e.student_id, e.created_at, e.is_new, e.add_offered
            from recruitment_exchanges e where e.period_id = ?
            """.trimIndent(),
            to,
            to,
            from,
        )
        dsl.execute(
            "insert into recruitment_exchange_checks (user_id, period_id) " +
                "select user_id, ? from recruitment_exchange_checks where period_id = ? on conflict do nothing",
            to,
            from,
        )
    }

    /** A period left without banners by a correction goes, its moved exchanges with it. */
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

        /** The longest period: about two weeks is usual, and an event with no end must not slip in. */
        const val PERIOD_DAYS_MAX = 60L

        /** Plan 3.1 (user): 통상 (`pickup`) → 통상 스택; 한정, 페스, 리콜렉트 and 앙코르 → 한정 스택. */
        fun defaultScope(type: BannerType): StackScope =
            if (type == BannerType.PICKUP) StackScope.REGULAR else StackScope.SPECIAL
    }
}
