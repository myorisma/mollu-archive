package mollu.archive.recruitment

import mollu.archive.account.AccountError
import mollu.archive.account.AccountException
import mollu.archive.assets.AssetPrefixes
import mollu.archive.assets.AssetTakedown
import mollu.archive.assets.AssetsProperties
import mollu.archive.assets.DetailPictureKind
import mollu.archive.assets.EventPictureKind
import mollu.archive.jooq.tables.references.DETAIL_PICTURES
import mollu.archive.jooq.tables.references.EVENT_PICTURES
import mollu.archive.jooq.tables.references.GAME_EVENTS
import mollu.archive.jooq.tables.references.MEMBER_STUDENTS
import mollu.archive.jooq.tables.references.RECRUITMENT_BANNERS
import mollu.archive.jooq.tables.references.RECRUITMENT_EXCHANGES
import mollu.archive.jooq.tables.references.RECRUITMENT_EXCHANGE_CHECKS
import mollu.archive.jooq.tables.references.RECRUITMENT_PERIODS
import mollu.archive.jooq.tables.references.RECRUITMENT_PERIOD_SPLITS
import mollu.archive.jooq.tables.references.RECRUITMENT_RECORDS
import mollu.archive.jooq.tables.references.RECRUITMENT_RECORD_STUDENTS
import mollu.archive.jooq.tables.references.STUDENTS
import mollu.archive.jooq.tables.references.STUDENT_ALIASES
import mollu.archive.jooq.tables.references.USERS
import mollu.archive.mystudents.MyStudentsAddRequest
import mollu.archive.mystudents.MyStudentsService
import mollu.archive.schedule.EventIds
import mollu.archive.schedule.KST
import mollu.archive.security.AuthClock
import mollu.archive.tactic.document.codeValueOf
import org.jooq.DSLContext
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import java.time.Instant
import java.time.ZoneOffset

/**
 * 내 모집 기록 (recruitment record plan 4–7; spec 8): a member's own records, in jOOQ. Every write
 * locks the member row, saves, then recalculates every record of the member and stores what
 * changed (plan 4.2: derived values with the rule version). Reads calculate afresh.
 */
@Service
class RecruitmentService(
    private val dsl: DSLContext,
    private val clock: AuthClock,
    private val assets: AssetsProperties,
    private val myStudents: MyStudentsService,
) {
    /** A banner as loaded: the calculation's facts and what the screen shows. */
    private class Banner(
        /** The pickups as the calculation compares them: the kept 폼 ([RecruitmentForms]). */
        val facts: BannerFacts,
        /** The pickups as the banner names them, the 폼 the screen shows with its own name and picture. */
        val shownPickupIds: List<Int>,
        val periodStartsAt: Instant,
        val periodEndsAt: Instant,
        val rerun: Boolean,
        val eventId: Int?,
        /** Its pickup picture's code, `<notice number>-<first pickup student>`; null for a source with no thread number. */
        val pictureCode: String?,
    )

    /** A record as stored, with its derived columns, to write only what a recalculation changes. */
    private class Stored(
        val id: Long,
        val facts: RecordFacts,
        val updatedAt: Instant,
        val memo: String?,
        val mode: PitySource,
        val derivedHalfFailures: Int?,
        val tags: List<Pair<PityTag?, PitySource>>,
        val pickupFlags: List<Boolean>,
        val newFlags: List<Boolean>,
    )

    /** What the screen needs besides the facts: names, pictures, the member's records. */
    private inner class View(
        val banners: Map<Long, Banner>,
        val records: Map<Long, Stored>,
        exchanged: Set<Int> = emptySet(),
    ) {
        private val names = studentNames(banners.values.flatMap { it.shownPickupIds }.toSet() + exchanged)
        private val events = eventNames(banners.values.mapNotNull { it.eventId }.toSet())
        private val collectionDown = AssetTakedown.isTakenDown(dsl, AssetPrefixes.STUDENT_COLLECTION)
        private val keyArts = eventPictures(EventPictureKind.KEY_ART, banners.values.mapNotNull { it.eventId }.toSet())
        private val eventBanners =
            eventPictures(EventPictureKind.BANNER, banners.values.mapNotNull { it.eventId }.toSet())
        private val pickupPictures = pickupPictures(banners.values.mapNotNull { it.pictureCode }.toSet())

        fun pickup(id: Int): RecruitmentPickup {
            val (name, key) = names.getValue(id)
            return RecruitmentPickup(id, name, if (collectionDown) null else assets.urlOf(key))
        }

        fun banner(id: Long): RecruitmentBanner {
            val b = banners.getValue(id)
            return RecruitmentBanner(
                id = id,
                periodId = b.facts.periodId,
                startsAt = b.periodStartsAt,
                endsAt = b.periodEndsAt,
                type = b.facts.type,
                rerun = b.rerun,
                stackScope = b.facts.scope,
                event =
                    b.eventId?.let {
                        val event = EventIds.eventIdOf(it)
                        RecruitmentEvent(
                            it,
                            events[event],
                            assets.urlOf(keyArts[event]),
                            assets.urlOf(eventBanners[event]),
                        )
                    },
                pickups = b.shownPickupIds.map(::pickup),
                pickupPictureUrl = assets.urlOf(b.pictureCode?.let(pickupPictures::get)),
                recorded = id in records,
            )
        }

        fun record(evaluation: Evaluation): RecruitmentRecord {
            val facts = evaluation.facts
            val stored = records.getValue(facts.bannerId)
            return RecruitmentRecord(
                banner = banner(facts.bannerId),
                pulls = facts.pulls,
                gemPulls = facts.gemPulls,
                ticketPulls = facts.ticketPulls,
                freePulls = facts.freePulls,
                star3Count = facts.star3Count,
                studentsUnnamed = facts.unnamed,
                students =
                    evaluation.entries.mapIndexed { i, it ->
                        RecruitmentRecordStudent(
                            it.studentId,
                            it.kind,
                            it.tag,
                            it.source,
                            stored.newFlags[i],
                        )
                    },
                startStack = evaluation.startStack,
                startStackTyped = facts.startTyped,
                endStack = evaluation.endStack,
                pityMode = evaluation.mode,
                ownChoice = facts.ownChoice,
                manualReason = evaluation.manualReason,
                halfFailures = evaluation.halfFailures,
                derivedHalfFailures = evaluation.derivedHalfFailures,
                memo = stored.memo,
                warnings = evaluation.warnings,
                createdAt = facts.createdAt,
                updatedAt = stored.updatedAt,
            )
        }
    }

    /** `GET /me/recruitment/banners`: the picker (plan 3.3), newest period first, paged by period. */
    @Transactional(readOnly = true)
    fun banners(
        memberId: Long,
        query: String?,
        typeCode: String?,
        page: Int,
    ): RecruitmentBannersResponse {
        val type =
            typeCode?.let { codeValueOf<BannerType>(it) ?: throw RecruitmentException(RecruitmentError.INVALID_FILTER) }
        val now = clock.now()
        val banners = loadBanners().filterValues { !it.periodStartsAt.isAfter(now) }
        val view = View(banners, loadRecords(memberId, banners).associateBy { it.facts.bannerId })
        val needle = query?.trim()?.lowercase()?.takeIf { it.isNotEmpty() }
        val aliases = if (needle == null) emptyMap() else aliases()
        val shown =
            banners.keys
                .map(view::banner)
                .filter { type == null || it.type == type }
                .filter { banner ->
                    needle == null ||
                        banner.event
                            ?.name
                            ?.lowercase()
                            ?.contains(needle) == true ||
                        banner.pickups.any { pickup ->
                            pickup.name.lowercase().contains(needle) ||
                                aliases[pickup.id].orEmpty().any { it.lowercase().contains(needle) }
                        }
                }
        val periods =
            shown
                .groupBy { it.periodId }
                .values
                .map { list ->
                    val first = list.first()
                    RecruitmentBannerPeriod(first.periodId, first.startsAt, first.endsAt, list.sortedBy { it.id })
                }.sortedWith(compareByDescending<RecruitmentBannerPeriod> { it.startsAt }.thenByDescending { it.id })
        // A far page is past the end, not an overflow.
        val from = page.coerceIn(0, PAGE_MAX) * PERIODS_PER_PAGE
        return RecruitmentBannersResponse(
            periods.drop(from).take(PERIODS_PER_PAGE),
            hasMore = periods.size > from + PERIODS_PER_PAGE,
        )
    }

    /** `GET /me/recruitment`: the records with their stats (plan 6, 7). */
    @Transactional(readOnly = true)
    fun list(memberId: Long): RecruitmentResponse {
        val pityAuto = pityAuto(memberId)
        val banners = loadBanners()
        val formOf = oneForm(banners)
        val stored = loadRecords(memberId, banners, formOf)
        val exchanges = loadExchanges(memberId, formOf)
        val news = exchangeNews(memberId, formOf)
        val checks = exchangeChecks(memberId)
        val book = RecruitmentBook(banners.values.map { it.facts }, stored.map { it.facts }, pityAuto)
        val view = View(banners, stored.associateBy { it.facts.bannerId }, exchanges.values.flatten().toSet())
        val evaluations = book.evaluate()
        val byPeriod = evaluations.groupBy { banners.getValue(it.facts.bannerId).facts.periodId }
        val periodBanner = banners.values.associateBy { it.facts.periodId }
        val gems = periodGems(byPeriod, periodBanner, loadSplits(memberId))
        val periods =
            (byPeriod.keys + exchanges.keys)
                .map { periodId ->
                    val list = byPeriod[periodId].orEmpty()
                    val period = periodBanner.getValue(periodId)
                    val pulls = list.sumOf { it.facts.pulls }
                    RecruitmentPeriodRecords(
                        id = periodId,
                        startsAt = period.periodStartsAt,
                        endsAt = period.periodEndsAt,
                        pulls = pulls,
                        mileageTickets = book.mileageTickets(period.periodStartsAt, pulls),
                        exchanges =
                            exchangeBlock(
                                view,
                                period,
                                pulls,
                                exchanges[periodId].orEmpty(),
                                news[periodId].orEmpty(),
                                periodId in checks,
                            ),
                        gems = gems[periodId],
                        records =
                            list
                                .sortedWith(
                                    compareByDescending<Evaluation> {
                                        banners
                                            .getValue(
                                                it.facts.bannerId,
                                            ).facts.startsAt
                                    }.thenByDescending { it.facts.bannerId },
                                ).map(view::record),
                    )
                }.sortedWith(compareByDescending<RecruitmentPeriodRecords> { it.startsAt }.thenByDescending { it.id })
        return RecruitmentResponse(
            pityAuto = pityAuto,
            addNewStudents = addNewStudents(memberId),
            stacks =
                RecruitmentStacks(
                    book.latest(StackScope.REGULAR)?.let { RecruitmentStackNow(it.bannerId, it.endStack) },
                    book.latest(StackScope.SPECIAL)?.let { RecruitmentStackNow(it.bannerId, it.endStack) },
                ),
            stats = stats(evaluations, banners, periods, exchanges),
            periods = periods,
        )
    }

    /**
     * The 청휘석 of the member's periods from 2026-11-10 with a record (old-rule plan 5.3–5.5, 5.7), in
     * start order so the unused tickets carry; [splits] are the member's overrides by period.
     */
    private fun periodGems(
        byPeriod: Map<Long, List<Evaluation>>,
        periodBanner: Map<Long, Banner>,
        splits: Map<Long, RecruitmentSplits.Split>,
    ): Map<Long, RecruitmentPeriodGems> {
        val ids =
            byPeriod.keys
                .filter { RecruitmentSplits.computed(periodBanner.getValue(it).periodStartsAt) }
                .sortedWith(compareBy<Long> { periodBanner.getValue(it).periodStartsAt }.thenBy { it })
        val inputs =
            ids.map { id ->
                val banners =
                    byPeriod.getValue(id).map {
                        RecruitmentGems.Banner(it.facts.pulls, it.facts.ticketPulls, it.facts.freePulls)
                    }
                RecruitmentSplits.Period(RecruitmentGems.Period(banners), splits[id])
            }
        val results = RecruitmentSplits.periods(inputs)
        return ids.indices.associate { i ->
            val banners = inputs[i].gems.banners
            val result = results[i]
            val c = result.computed
            val split = result.split
            val paid = split?.gemPulls ?: c.paidPulls
            ids[i] to
                RecruitmentPeriodGems(
                    otherTicketPulls = banners.sumOf { it.otherTicketPulls },
                    freePulls = banners.sumOf { it.freePulls },
                    mileageEarned = c.mileageEarned,
                    carriedIn = c.carriedIn,
                    ticketsUsed = split?.let { it.ticketPulls / RecruitmentGems.TICKET_PULLS } ?: c.ticketsUsed,
                    // An overridden period passes no ticket on and keeps what its split left (plan 5.7 P2).
                    carriedOut = if (split == null) c.carriedOut else 0,
                    leftTickets =
                        split?.let {
                            val used = it.ticketPulls / RecruitmentGems.TICKET_PULLS
                            (c.carriedIn + c.mileageEarned - used).coerceAtLeast(0)
                        } ?: c.leftTickets,
                    paidPulls = paid,
                    gems = paid * GEMS_PER_PULL,
                    paidBelowZero = split == null && c.paidBelowZero,
                    override = split?.let { RecruitmentPeriodSplit(it.gemPulls, it.ticketPulls, it.freePulls) },
                    overrideMismatch =
                        split != null &&
                            split.gemPulls + split.ticketPulls + split.freePulls != banners.sumOf { it.pulls },
                )
        }
    }

    private fun loadSplits(memberId: Long): Map<Long, RecruitmentSplits.Split> {
        val t = RECRUITMENT_PERIOD_SPLITS
        return dsl
            .selectFrom(t)
            .where(t.USER_ID.eq(memberId))
            .fetch()
            .associate { it.periodId!! to RecruitmentSplits.Split(it.gemPulls!!, it.ticketPulls!!, it.freePulls!!) }
    }

    /**
     * Deletes the overrides of [periodId] whose member has no record there any more: after the member's
     * last record of the period is deleted, or a banner correction moves it out (plan 5.7 P4, P7).
     */
    fun dropSplitsWithoutRecords(periodId: Long) {
        val t = RECRUITMENT_PERIOD_SPLITS
        dsl
            .deleteFrom(t)
            .where(t.PERIOD_ID.eq(periodId))
            .andNotExists(
                dsl
                    .selectOne()
                    .from(RECRUITMENT_RECORDS)
                    .join(RECRUITMENT_BANNERS)
                    .on(RECRUITMENT_BANNERS.ID.eq(RECRUITMENT_RECORDS.BANNER_ID))
                    .where(RECRUITMENT_RECORDS.USER_ID.eq(t.USER_ID), RECRUITMENT_BANNERS.PERIOD_ID.eq(t.PERIOD_ID)),
            ).execute()
    }

    private fun stats(
        evaluations: List<Evaluation>,
        banners: Map<Long, Banner>,
        periods: List<RecruitmentPeriodRecords>,
        exchanges: Map<Long, List<Int>>,
    ): RecruitmentStats {
        fun row(
            list: List<Evaluation>,
            exchanged: Int,
        ): RecruitmentStatsRow {
            val named = list.filterNot { it.facts.unnamed }
            return RecruitmentStatsRow(
                pulls = list.sumOf { it.facts.pulls },
                star3 = list.sumOf { it.facts.star3Count },
                namedPulls = named.sumOf { it.facts.pulls },
                pickups = named.sumOf { e -> e.entries.count { it.kind == StudentKind.PICKUP } },
                exchanges = exchanged,
            )
        }
        val (fes, general) = evaluations.partition { banners.getValue(it.facts.bannerId).facts.type == BannerType.FES }
        // An exchange counts under the type of the first banner of its period whose pickup it is. One the
        // screen hides, of a period corrected past the rule change or no pickup any more, does not count.
        val exchangeTypes =
            exchanges.flatMap { (periodId, students) ->
                val periodBanners =
                    banners.values
                        .filter { it.facts.periodId == periodId && RecruitmentPity.oldRule(it.periodEndsAt) }
                        .sortedBy { it.facts.id }
                students.mapNotNull { student ->
                    periodBanners.firstOrNull { student in it.facts.pickupIds }?.facts?.type
                }
            }
        val fesExchanges = exchangeTypes.count { it == BannerType.FES }
        val allExchanges = exchangeTypes.size
        val tags = evaluations.flatMap { e -> e.entries.mapNotNull { it.tag } }
        // Before 2026-11-10 the typed split; from then on the period results (old-rule plan 5.5).
        val computed = periods.filter { it.gems != null }.map { it.id }.toSet()
        val typed = evaluations.filter { banners.getValue(it.facts.bannerId).facts.periodId !in computed }
        val results = periods.mapNotNull { it.gems }
        val gemPulls = typed.sumOf { it.facts.gemPulls } + results.sumOf { it.paidPulls }
        return RecruitmentStats(
            records = evaluations.size,
            general = row(general, allExchanges - fesExchanges),
            fes = row(fes, fesExchanges),
            gemsSpent = gemPulls * GEMS_PER_PULL,
            gemPulls = gemPulls,
            ticketPulls =
                typed.sumOf { it.facts.ticketPulls } +
                    results.sumOf {
                        it.override?.ticketPulls
                            ?: (RecruitmentGems.TICKET_PULLS * it.ticketsUsed + it.otherTicketPulls)
                    },
            freePulls = typed.sumOf { it.facts.freePulls } + results.sumOf { it.override?.freePulls ?: it.freePulls },
            mileageTickets = periods.sumOf { it.mileageTickets ?: 0 },
            ceilings = tags.count { it == PityTag.CEILING } + allExchanges,
            halfSuccesses = tags.count { it == PityTag.HALF },
            halfFailures = evaluations.sumOf { it.halfFailures },
        )
    }

    /** `GET /me/recruitment/records/{bannerId}`; with [movedFrom], as the record there would get it (plan 4.4). */
    @Transactional(readOnly = true)
    fun page(
        memberId: Long,
        bannerId: Long,
        movedFrom: Long? = null,
    ): RecruitmentRecordPage = page(memberId, bannerId, loadBanners(), pityAuto(memberId), movedFrom)

    /**
     * `PUT /me/recruitment/records/{bannerId}`: creates or replaces the record (plan 7). With [movedFrom]
     * the record saved there moves here: the same row, so its created time and its students' New stay.
     */
    @Transactional
    fun save(
        memberId: Long,
        bannerId: Long,
        body: RecruitmentRecordRequest,
        movedFrom: Long? = null,
    ): RecruitmentRecordPage {
        val pityAuto = lockMember(memberId)
        val banners = loadBanners()
        val banner = started(banners, bannerId)
        val formOf = oneForm(banners)
        val students =
            if (body.studentsUnnamed) emptyList() else body.students.map { it.copy(studentId = formOf(it.studentId)) }
        // From 2026-11-10 the rest follows a sent total, so 다른 티켓 + 무료 above it is refused (plan 5.7 P5).
        val computed = RecruitmentSplits.computed(banner.periodStartsAt)
        val gemPulls =
            if (body.pulls != null && computed) body.pulls - body.ticketPulls - body.freePulls else body.gemPulls
        val pulls = gemPulls + body.ticketPulls + body.freePulls
        check(
            listOf(gemPulls, body.ticketPulls, body.freePulls).all { it in 0..PULLS_MAX } &&
                (body.pulls == null || body.pulls == pulls),
            RecruitmentError.INVALID_PULLS,
        )
        // The count is typed only with 학생은 적지 않기; otherwise it is the students named (old-rule plan 6.1).
        check(
            if (body.studentsUnnamed) {
                body.star3Count != null && body.star3Count in 0..pulls
            } else {
                body.star3Count ==
                    null
            },
            RecruitmentError.INVALID_STAR3_COUNT,
        )
        check(listOfNotNull(body.startStack, body.endStack).all { it in 0..STACK_MAX }, RecruitmentError.INVALID_STACK)
        check(
            students.size <= minOf(pulls, STUDENTS_MAX) &&
                students.all { it.pityTag == null || it.studentId in banner.facts.pickupIds },
            RecruitmentError.INVALID_STUDENTS,
        )
        val ids = students.map { it.studentId }.toSet()
        check(dsl.fetchCount(STUDENTS, STUDENTS.ID.`in`(ids)) == ids.size, RecruitmentError.STUDENT_NOT_FOUND)
        // ★3 students only (plan 3.2); a grade the import has not filled yet passes.
        check(
            dsl.fetchCount(STUDENTS, STUDENTS.ID.`in`(ids), STUDENTS.STAR_GRADE.ne(STAR3)) == 0,
            RecruitmentError.NOT_STAR3,
        )
        check(
            // Only with the students unnamed: a named record counts its own (design standard 94.3).
            body.manualHalfFailures == null ||
                (body.studentsUnnamed && body.manualHalfFailures in 0..HALF_FAILURES_MAX),
            RecruitmentError.INVALID_HALF_FAILURES,
        )
        val memo = body.memo?.takeIf { it.isNotBlank() }
        // PostgreSQL text takes no NUL.
        check(
            memo == null || ('\u0000' !in memo && memo.codePointCount(0, memo.length) <= MEMO_MAX),
            RecruitmentError.INVALID_MEMO,
        )

        val records = loadRecords(memberId, banners, formOf)
        val moved = movedFrom?.let { moving(records, bannerId, it, banners) }
        val (stored, others) = records.filter { it !== moved }.map { it.facts }.partition { it.bannerId == bannerId }
        // A moved record keeps none of its old banner's own results: no stored tag, pin or echo (plan 4.4).
        val existing = stored.singleOrNull()
        val now = clock.now()
        val createdAt = (moved?.facts ?: existing)?.createdAt ?: now
        val book = RecruitmentBook(banners.values.map { it.facts }, others, pityAuto)
        val (startStack, typed) = book.startStackOf(bannerId, createdAt, body.startStack)
        val incoming =
            RecordFacts(
                bannerId = bannerId,
                createdAt = createdAt,
                gemPulls = gemPulls,
                ticketPulls = body.ticketPulls,
                freePulls = body.freePulls,
                star3Count = body.star3Count ?: students.size,
                unnamed = body.studentsUnnamed,
                startStack = startStack,
                startTyped = typed,
                endStack = book.endStackOf(bannerId, body.endStack),
                entries = students.map { EntryFacts(it.studentId, it.pityTag) },
                ownHalfFailures = body.manualHalfFailures,
                // Only turning the setting back on clears it (plan 4.2); a save never does.
                ownChoice = body.ownChoice || existing?.ownChoice == true,
            )
        // A pinned record re-saved with its own rule inputs as they were keeps its snapshot (plan 4.2).
        val facts =
            book.withoutEchoes(incoming, existing, existing?.ownChoice == true && sameRuleInputs(existing, incoming))
        val at = now.atOffset(ZoneOffset.UTC)
        val values =
            mapOf(
                RECRUITMENT_RECORDS.GEM_PULLS to facts.gemPulls,
                RECRUITMENT_RECORDS.TICKET_PULLS to facts.ticketPulls,
                RECRUITMENT_RECORDS.FREE_PULLS to facts.freePulls,
                RECRUITMENT_RECORDS.STAR3_COUNT to facts.star3Count,
                RECRUITMENT_RECORDS.STUDENTS_UNNAMED to facts.unnamed,
                RECRUITMENT_RECORDS.START_STACK to facts.startStack?.toShort(),
                RECRUITMENT_RECORDS.START_STACK_TYPED to facts.startTyped,
                RECRUITMENT_RECORDS.END_STACK to facts.endStack?.toShort(),
                RECRUITMENT_RECORDS.MANUAL_HALF_FAILURES to facts.ownHalfFailures?.toShort(),
                RECRUITMENT_RECORDS.OWN_CHOICE to facts.ownChoice,
                RECRUITMENT_RECORDS.DERIVED_HALF_FAILURES to facts.frozenHalfFailures?.toShort(),
                RECRUITMENT_RECORDS.MEMO to memo,
                RECRUITMENT_RECORDS.UPDATED_AT to at,
            )
        if (moved != null) {
            // The same row: the upsert below then replaces its values; the old period's exchanges stay there,
            // as they belong to the period, not to the record (plan 4.4).
            dsl
                .update(RECRUITMENT_RECORDS)
                .set(RECRUITMENT_RECORDS.BANNER_ID, bannerId)
                .where(RECRUITMENT_RECORDS.ID.eq(moved.id))
                .execute()
        }
        val recordId =
            dsl
                .insertInto(RECRUITMENT_RECORDS)
                .set(values)
                .set(RECRUITMENT_RECORDS.USER_ID, memberId)
                .set(RECRUITMENT_RECORDS.BANNER_ID, bannerId)
                .set(RECRUITMENT_RECORDS.CREATED_AT, at)
                .set(RECRUITMENT_RECORDS.PITY_MODE, PitySource.AUTO.code)
                .set(RECRUITMENT_RECORDS.RULE_VERSION, RecruitmentPity.VERSION.toShort())
                .onConflict(RECRUITMENT_RECORDS.USER_ID, RECRUITMENT_RECORDS.BANNER_ID)
                .doUpdate()
                .set(values)
                .returningResult(RECRUITMENT_RECORDS.ID)
                .fetchSingle()
                .value1()!!
        // Read before writeStudents rewrites this record's rows: an offer the save moves to an exchange stays made.
        val periodBannerIds =
            banners.values
                .filter { it.facts.periodId == banner.facts.periodId }
                .map { it.facts.id }
        val offeredBefore = if (body.exchanges == null) emptySet() else recordOffers(memberId, periodBannerIds, formOf)
        val offered =
            writeStudents(
                recordId,
                facts.entries.map {
                    EvaluatedEntry(it.studentId, StudentKind.OTHER, it.ownTag ?: it.frozenTag, sourceOf(it.ownTag))
                },
                banner.facts.pickupIds,
                formOf,
                newFor = memberId,
                markedElsewhere = exchangeNews(memberId, formOf)[banner.facts.periodId].orEmpty(),
                offeredElsewhere = exchangeOffers(memberId, banner.facts.periodId, formOf),
                ownNew =
                    students
                        .filter { it.isNew != null }
                        .groupBy { it.studentId }
                        .mapValues { (_, copies) -> copies.first().isNew!! },
            )
        // The period's exchanges, sent from the form, after the record: the cap counts its pulls. One
        // transaction, so a refused list leaves the record unsaved too (design standard 94.1).
        val exchangeOffered =
            body.exchanges
                ?.let { writeExchanges(memberId, banners, banner.facts.periodId, it, now, offeredBefore).offered }
                .orEmpty()
        // As a delete does: the old period's split goes with its last record (plan 5.7 P4).
        moved?.let { dropSplitsWithoutRecords(banners.getValue(it.facts.bannerId).facts.periodId) }
        recalculate(memberId, banners, pityAuto)
        val newStudents = offer(memberId, (offered + exchangeOffered).distinct(), banner.periodStartsAt, now)
        return page(memberId, bannerId, banners, pityAuto).copy(newStudents = newStudents)
    }

    /**
     * The New students a save offers (old-rule plan 7.3): with 바로 추가 added at once as the
     * confirmation's 추가 would, ★3 on the period's Korean start, not after today.
     */
    private fun offer(
        memberId: Long,
        offered: List<Int>,
        periodStartsAt: Instant,
        now: Instant,
    ): RecruitmentNewStudents {
        if (offered.isEmpty() || addNewStudents(memberId) != AddNewStudents.AUTO) {
            return RecruitmentNewStudents(offered, emptyList())
        }
        val recruitedOn = minOf(periodStartsAt.atOffset(KST).toLocalDate(), now.atOffset(KST).toLocalDate())
        val added =
            myStudents
                .add(memberId, MyStudentsAddRequest(offered, STAR3.toInt(), recruitedOn))
                .students
                .filter { it.studentId in offered }
        return RecruitmentNewStudents(offered, added)
    }

    /**
     * `PUT /me/recruitment/periods/{periodId}/exchanges` (old-rule plan 3.2): replaces the member's
     * exchanges of a period before the rule change. Each must be a pickup of the period's banners, and
     * the list at most floor(points / 200) long, or as long as the exchanges stored and shown (plan
     * 12.1: those left over the cap can still be removed or have their New changed). New and "offered"
     * are one per student, on its first row, carried by student (as [writeStudents]). Clears the
     * period's "check" mark.
     */
    @Transactional
    fun exchanges(
        memberId: Long,
        periodId: Long,
        body: RecruitmentExchangesRequest,
    ): RecruitmentPeriodExchanges {
        lockMember(memberId)
        val banners = loadBanners()
        val now = clock.now()
        val written = writeExchanges(memberId, banners, periodId, body.students, now)
        val newStudents = offer(memberId, written.offered, written.period.periodStartsAt, now)
        return exchangeBlock(
            View(banners, emptyMap(), written.students.toSet()),
            written.period,
            written.pulls,
            written.students,
            written.news,
            false,
        )!!.copy(newStudents = newStudents)
    }

    private class WrittenExchanges(
        val period: Banner,
        val pulls: Int,
        val students: List<Int>,
        val news: Set<Int>,
        val offered: List<Int>,
    )

    /** Replaces the period's exchanges after the checks of [exchanges]; the caller holds the member's lock. */
    private fun writeExchanges(
        memberId: Long,
        banners: Map<Long, Banner>,
        periodId: Long,
        requested: List<RecruitmentExchangeRequest>,
        now: Instant,
        offeredBefore: Set<Int> = emptySet(),
    ): WrittenExchanges {
        val periodBanners = banners.values.filter { it.facts.periodId == periodId && !it.periodStartsAt.isAfter(now) }
        val period = periodBanners.firstOrNull() ?: throw RecruitmentException(RecruitmentError.PERIOD_NOT_FOUND)
        check(RecruitmentPity.oldRule(period.periodEndsAt), RecruitmentError.NO_EXCHANGE)
        val formOf = oneForm(banners)
        val students = requested.map { formOf(it.studentId) }
        val pickups = periodBanners.flatMap { it.facts.pickupIds }.toSet()
        check(students.size <= EXCHANGES_MAX && students.all { it in pickups }, RecruitmentError.INVALID_EXCHANGE)
        val records =
            loadRecords(memberId, banners, formOf).filter {
                banners.getValue(it.facts.bannerId).facts.periodId == periodId
            }
        val pulls = records.sumOf { it.facts.pulls }

        val t = RECRUITMENT_EXCHANGES
        val stored =
            dsl
                .select(t.STUDENT_ID, t.IS_NEW, t.ADD_OFFERED)
                .from(t)
                .where(t.USER_ID.eq(memberId), t.PERIOD_ID.eq(periodId))
                .fetch()
                .map { Triple(formOf(it.value1()!!), it.value2()!!, it.value3()!!) }
        // Hidden ones (no pickup any more, plan 3.2) count neither in the cap nor in what is stored.
        val shownStored = stored.count { it.first in pickups }
        check(
            students.size <= maxOf(pulls / RecruitmentPity.EXCHANGE_POINTS, shownStored),
            RecruitmentError.TOO_MANY_EXCHANGES,
        )
        val carried =
            stored.groupBy({ it.first }, { it.second to it.third }).mapValues { (_, rows) ->
                rows.any { it.first } to rows.any { it.second }
            }
        val ids = students.distinct()
        val owned = ownedOf(memberId, ids)
        // Once per student and period (plan 12.1): a record of the period that marks it New keeps it.
        val markedInRecords =
            if (records.isEmpty()) emptySet() else recordNews(memberId, records.map { it.facts.bannerId }, formOf)
        val ownNew =
            requested
                .filter { it.isNew != null }
                .groupBy { formOf(it.studentId) }
                .mapValues { (_, copies) -> copies.first().isNew!! }
        val isNew =
            ids.associateWith { id ->
                ownNew[id] ?: carried[id]?.first ?: (id !in owned && id !in markedInRecords)
            }
        // Offered once per student and period, whichever list holds its New (review r2 minor 4).
        val offeredInRecords =
            if (records.isEmpty()) emptySet() else recordOffers(memberId, records.map { it.facts.bannerId }, formOf)
        val wasOffered = { id: Int -> carried[id]?.second == true || id in offeredInRecords || id in offeredBefore }
        val offered = ids.filter { isNew.getValue(it) && it !in owned && !wasOffered(it) }

        dsl.deleteFrom(t).where(t.USER_ID.eq(memberId), t.PERIOD_ID.eq(periodId)).execute()
        if (students.isNotEmpty()) {
            val at = now.atOffset(ZoneOffset.UTC)
            val firsts = mutableSetOf<Int>()
            students
                .foldIndexed(
                    dsl.insertInto(
                        t,
                        t.USER_ID,
                        t.PERIOD_ID,
                        t.POSITION,
                        t.STUDENT_ID,
                        t.CREATED_AT,
                        t.IS_NEW,
                        t.ADD_OFFERED,
                    ),
                ) { i, insert, id ->
                    val first = firsts.add(id)
                    insert.values(
                        memberId,
                        periodId,
                        i.toShort(),
                        id,
                        at,
                        first && isNew.getValue(id),
                        first && (wasOffered(id) || id in offered),
                    )
                }.execute()
        }
        dsl
            .deleteFrom(RECRUITMENT_EXCHANGE_CHECKS)
            .where(RECRUITMENT_EXCHANGE_CHECKS.USER_ID.eq(memberId), RECRUITMENT_EXCHANGE_CHECKS.PERIOD_ID.eq(periodId))
            .execute()
        return WrittenExchanges(period, pulls, students, ids.filter { isNew.getValue(it) }.toSet(), offered)
    }

    /**
     * `PUT /me/recruitment/periods/{periodId}/split` (직접 고치기, design standard 78.2; old-rule plan 5.5):
     * saves the member's split of a period from the rule change with a record of theirs. A split that
     * does not add up is saved; it only warns (plan 5.7 P1). Answers the whole list, as the carry of
     * the later periods and the stats follow.
     */
    @Transactional
    fun split(
        memberId: Long,
        periodId: Long,
        body: RecruitmentPeriodSplit,
    ): RecruitmentResponse {
        lockMember(memberId)
        val startsAt = startedPeriod(periodId)
        val recorded =
            dsl.fetchExists(
                RECRUITMENT_RECORDS
                    .join(RECRUITMENT_BANNERS)
                    .on(RECRUITMENT_BANNERS.ID.eq(RECRUITMENT_RECORDS.BANNER_ID)),
                RECRUITMENT_RECORDS.USER_ID.eq(memberId).and(RECRUITMENT_BANNERS.PERIOD_ID.eq(periodId)),
            )
        check(RecruitmentSplits.computed(startsAt) && recorded, RecruitmentError.NO_SPLIT)
        check(
            listOf(body.gemPulls, body.ticketPulls, body.freePulls).all { it in 0..SPLIT_MAX },
            RecruitmentError.INVALID_SPLIT,
        )
        val t = RECRUITMENT_PERIOD_SPLITS
        val at = clock.now().atOffset(ZoneOffset.UTC)
        dsl
            .insertInto(t)
            .set(t.USER_ID, memberId)
            .set(t.PERIOD_ID, periodId)
            .set(t.GEM_PULLS, body.gemPulls)
            .set(t.TICKET_PULLS, body.ticketPulls)
            .set(t.FREE_PULLS, body.freePulls)
            .set(t.CREATED_AT, at)
            .set(t.UPDATED_AT, at)
            .onConflict(t.USER_ID, t.PERIOD_ID)
            .doUpdate()
            .set(t.GEM_PULLS, body.gemPulls)
            .set(t.TICKET_PULLS, body.ticketPulls)
            .set(t.FREE_PULLS, body.freePulls)
            .set(t.UPDATED_AT, at)
            .execute()
        return list(memberId)
    }

    /** `DELETE /me/recruitment/periods/{periodId}/split`: back to the computed split; none is no error. */
    @Transactional
    fun clearSplit(
        memberId: Long,
        periodId: Long,
    ): RecruitmentResponse {
        lockMember(memberId)
        startedPeriod(periodId)
        val t = RECRUITMENT_PERIOD_SPLITS
        dsl.deleteFrom(t).where(t.USER_ID.eq(memberId), t.PERIOD_ID.eq(periodId)).execute()
        return list(memberId)
    }

    /** The start of [periodId]; 404 `periodNotFound` for no such period or one not started. */
    private fun startedPeriod(periodId: Long): Instant =
        dsl
            .select(RECRUITMENT_PERIODS.STARTS_AT)
            .from(RECRUITMENT_PERIODS)
            .where(RECRUITMENT_PERIODS.ID.eq(periodId))
            .fetchOne()
            ?.value1()
            ?.toInstant()
            ?.takeUnless { it.isAfter(clock.now()) }
            ?: throw RecruitmentException(RecruitmentError.PERIOD_NOT_FOUND)

    /** The old rule's block of [period] (old-rule plan 3.3); null for a period from the rule change. */
    private fun exchangeBlock(
        view: View,
        period: Banner,
        pulls: Int,
        students: List<Int>,
        news: Set<Int>,
        checkNeeded: Boolean,
    ): RecruitmentPeriodExchanges? {
        if (!RecruitmentPity.oldRule(period.periodEndsAt)) return null
        val periodBanners = view.banners.values.filter { it.facts.periodId == period.facts.periodId }
        // An exchange whose student is no pickup any more is hidden, as the stats skip it (plan 3.2).
        val pickupIds = periodBanners.flatMap { it.facts.pickupIds }.toSet()
        val shown = students.filter { it in pickupIds }
        val result = RecruitmentPity.exchanges(pulls, shown.size)
        // The rim's kind (design standard 78.1): the period's lowest-ID banner with this pickup, as
        // the kept 폼 (an exchange) or as the banner names it (a pickup to take).
        val typeOf = { id: Int ->
            periodBanners
                .sortedBy { it.facts.id }
                .first { id in it.facts.pickupIds || id in it.shownPickupIds }
                .facts.type
        }
        // The event its card goes under (design standard 85.3b): the lowest-ID such banner with an event.
        val eventOf = { id: Int ->
            periodBanners
                .sortedBy { it.facts.id }
                .firstOrNull { it.eventId != null && (id in it.facts.pickupIds || id in it.shownPickupIds) }
                ?.eventId
        }
        return RecruitmentPeriodExchanges(
            points = pulls,
            students =
                shown.mapIndexed { i, id ->
                    val pickup = view.pickup(id)
                    // New on the student's first exchange only.
                    val first = shown.indexOf(id) == i
                    RecruitmentExchange(
                        pickup.id,
                        pickup.name,
                        pickup.collectionUrl,
                        first && id in news,
                        typeOf(id),
                        eventOf(id),
                    )
                },
            pointsLeft = result.pointsLeft,
            canExchange = result.canExchange,
            warnings = listOfNotNull(result.warning),
            checkNeeded = checkNeeded,
            pickups =
                periodBanners
                    .sortedBy { it.facts.id }
                    .flatMap { it.shownPickupIds }
                    .distinct()
                    .map { id ->
                        val pickup = view.pickup(id)
                        RecruitmentExchangePickup(pickup.id, pickup.name, pickup.collectionUrl, typeOf(id))
                    },
        )
    }

    /** The member's exchanges by period, in order, each student as [formOf] keeps it. */
    private fun loadExchanges(
        memberId: Long,
        formOf: (Int) -> Int,
    ): Map<Long, List<Int>> =
        dsl
            .select(RECRUITMENT_EXCHANGES.PERIOD_ID, RECRUITMENT_EXCHANGES.STUDENT_ID)
            .from(RECRUITMENT_EXCHANGES)
            .where(RECRUITMENT_EXCHANGES.USER_ID.eq(memberId))
            .orderBy(RECRUITMENT_EXCHANGES.PERIOD_ID, RECRUITMENT_EXCHANGES.POSITION)
            .fetch()
            .groupBy({ it.value1()!! }, { formOf(it.value2()!!) })

    /** The students the member's exchanges mark New, by period. */
    private fun exchangeNews(
        memberId: Long,
        formOf: (Int) -> Int,
    ): Map<Long, Set<Int>> =
        dsl
            .select(RECRUITMENT_EXCHANGES.PERIOD_ID, RECRUITMENT_EXCHANGES.STUDENT_ID)
            .from(RECRUITMENT_EXCHANGES)
            .where(RECRUITMENT_EXCHANGES.USER_ID.eq(memberId), RECRUITMENT_EXCHANGES.IS_NEW.isTrue)
            .fetch()
            .groupBy({ it.value1()!! }, { formOf(it.value2()!!) })
            .mapValues { (_, ids) -> ids.toSet() }

    /** The students the member's records on [bannerIds] mark New. */
    private fun recordNews(
        memberId: Long,
        bannerIds: List<Long>,
        formOf: (Int) -> Int,
    ): Set<Int> =
        dsl
            .selectDistinct(RECRUITMENT_RECORD_STUDENTS.STUDENT_ID)
            .from(RECRUITMENT_RECORD_STUDENTS)
            .join(RECRUITMENT_RECORDS)
            .on(RECRUITMENT_RECORDS.ID.eq(RECRUITMENT_RECORD_STUDENTS.RECORD_ID))
            .where(
                RECRUITMENT_RECORDS.USER_ID.eq(memberId),
                RECRUITMENT_RECORDS.BANNER_ID.`in`(bannerIds),
                RECRUITMENT_RECORD_STUDENTS.IS_NEW.isTrue,
            ).fetchSet { formOf(it.value1()!!) }

    /** The students already offered for 내 학생 on the period's exchanges (once per student and period). */
    private fun exchangeOffers(
        memberId: Long,
        periodId: Long,
        formOf: (Int) -> Int,
    ): Set<Int> =
        dsl
            .selectDistinct(RECRUITMENT_EXCHANGES.STUDENT_ID)
            .from(RECRUITMENT_EXCHANGES)
            .where(
                RECRUITMENT_EXCHANGES.USER_ID.eq(memberId),
                RECRUITMENT_EXCHANGES.PERIOD_ID.eq(periodId),
                RECRUITMENT_EXCHANGES.ADD_OFFERED.isTrue,
            ).fetchSet { formOf(it.value1()!!) }

    /** The students already offered for 내 학생 on the member's records of [bannerIds]. */
    private fun recordOffers(
        memberId: Long,
        bannerIds: List<Long>,
        formOf: (Int) -> Int,
    ): Set<Int> =
        dsl
            .selectDistinct(RECRUITMENT_RECORD_STUDENTS.STUDENT_ID)
            .from(RECRUITMENT_RECORD_STUDENTS)
            .join(RECRUITMENT_RECORDS)
            .on(RECRUITMENT_RECORDS.ID.eq(RECRUITMENT_RECORD_STUDENTS.RECORD_ID))
            .where(
                RECRUITMENT_RECORDS.USER_ID.eq(memberId),
                RECRUITMENT_RECORDS.BANNER_ID.`in`(bannerIds),
                RECRUITMENT_RECORD_STUDENTS.ADD_OFFERED.isTrue,
            ).fetchSet { formOf(it.value1()!!) }

    /** Which of [ids] are in the member's 내 학생. */
    private fun ownedOf(
        memberId: Long,
        ids: List<Int>,
    ): Set<Int> =
        if (ids.isEmpty()) {
            emptySet()
        } else {
            dsl
                .select(MEMBER_STUDENTS.STUDENT_ID)
                .from(MEMBER_STUDENTS)
                .where(MEMBER_STUDENTS.USER_ID.eq(memberId), MEMBER_STUDENTS.STUDENT_ID.`in`(ids))
                .fetchSet { it.value1()!! }
        }

    private fun exchangeChecks(memberId: Long): Set<Long> =
        dsl
            .select(RECRUITMENT_EXCHANGE_CHECKS.PERIOD_ID)
            .from(RECRUITMENT_EXCHANGE_CHECKS)
            .where(RECRUITMENT_EXCHANGE_CHECKS.USER_ID.eq(memberId))
            .fetchSet { it.value1()!! }

    /** `DELETE /me/recruitment/records/{bannerId}`; the later prefills follow (plan 7). */
    @Transactional
    fun delete(
        memberId: Long,
        bannerId: Long,
    ) {
        val pityAuto = lockMember(memberId)
        val deleted =
            dsl
                .deleteFrom(RECRUITMENT_RECORDS)
                .where(RECRUITMENT_RECORDS.USER_ID.eq(memberId), RECRUITMENT_RECORDS.BANNER_ID.eq(bannerId))
                .execute()
        check(deleted == 1, RecruitmentError.RECORD_NOT_FOUND)
        val banners = loadBanners()
        dropSplitsWithoutRecords(banners.getValue(bannerId).facts.periodId)
        recalculate(memberId, banners, pityAuto)
    }

    /** `PUT /me/recruitment/settings` (plan 5; design standard 63.7). */
    @Transactional
    fun settings(
        memberId: Long,
        body: RecruitmentSettings,
    ): RecruitmentSettings {
        val before = lockMember(memberId)
        val pityAuto = body.pityAuto ?: before
        if (pityAuto && !before) {
            // Back on: the 직접 고르기 pins go; tags the member changed stay theirs (plan 4.2).
            dsl
                .update(RECRUITMENT_RECORDS)
                .set(RECRUITMENT_RECORDS.OWN_CHOICE, false)
                .where(RECRUITMENT_RECORDS.USER_ID.eq(memberId))
                .execute()
        }
        dsl
            .update(USERS)
            .set(USERS.RECRUITMENT_PITY_AUTO, pityAuto)
            .set(USERS.RECRUITMENT_ADD_NEW_STUDENTS, (body.addNewStudents ?: addNewStudents(memberId)).code)
            .where(USERS.ID.eq(memberId))
            .execute()
        if (pityAuto != before) recalculate(memberId, loadBanners(), pityAuto)
        return RecruitmentSettings(pityAuto, addNewStudents(memberId))
    }

    private fun addNewStudents(memberId: Long): AddNewStudents =
        dsl
            .select(USERS.RECRUITMENT_ADD_NEW_STUDENTS)
            .from(USERS)
            .where(USERS.ID.eq(memberId))
            .fetchOne()
            ?.value1()
            ?.let { codeValueOf<AddNewStudents>(it) }
            ?: throw AccountException(AccountError.NOT_A_MEMBER)

    private fun page(
        memberId: Long,
        bannerId: Long,
        banners: Map<Long, Banner>,
        pityAuto: Boolean,
        movedFrom: Long? = null,
    ): RecruitmentRecordPage {
        started(banners, bannerId)
        val records = loadRecords(memberId, banners)
        // A record moving here (plan 4.4): left out, so its own end stack is not its start, at its own created time.
        val moved = movedFrom?.let { moving(records, bannerId, it, banners) }
        val stored = records.filter { it !== moved }
        val book = RecruitmentBook(banners.values.map { it.facts }, stored.map { it.facts }, pityAuto)
        val view = View(banners, stored.associateBy { it.facts.bannerId })
        val evaluation = book.evaluate().firstOrNull { it.facts.bannerId == bannerId }
        return RecruitmentRecordPage(
            banner = view.banner(bannerId),
            prefill = evaluation?.prefill ?: book.prefill(bannerId, moved?.facts?.createdAt ?: clock.now()),
            record = evaluation?.let(view::record),
        )
    }

    /**
     * The member's record of [movedFrom], which moves to [bannerId] (plan 4.4): their own one only, onto
     * a banner they have not recorded, since one record per banner. Null when [movedFrom] is [bannerId].
     */
    private fun moving(
        records: List<Stored>,
        bannerId: Long,
        movedFrom: Long,
        banners: Map<Long, Banner>,
    ): Stored? {
        if (movedFrom == bannerId) return null
        // A recorded target first: a move sent again after it landed (a lost answer, another tab)
        // finds its record already there, not a missing one (PR 609 review).
        check(records.none { it.facts.bannerId == bannerId }, RecruitmentError.BANNER_RECORDED)
        val moved =
            records.firstOrNull { it.facts.bannerId == movedFrom }
                ?: throw RecruitmentException(RecruitmentError.RECORD_NOT_FOUND)
        val oldRule = { id: Long -> RecruitmentPity.oldRule(banners.getValue(id).periodEndsAt) }
        check(
            MOVE_ACROSS_RULE_CHANGE || oldRule(movedFrom) == oldRule(bannerId),
            RecruitmentError.RECORDS_ACROSS_RULE_CHANGE,
        )
        return moved
    }

    /** Stores what a calculation over every record of the member changes (plan 4.2). */
    private fun recalculate(
        memberId: Long,
        banners: Map<Long, Banner>,
        pityAuto: Boolean,
    ) {
        val formOf = oneForm(banners)
        val stored = loadRecords(memberId, banners, formOf).associateBy { it.facts.bannerId }
        val book = RecruitmentBook(banners.values.map { it.facts }, stored.values.map { it.facts }, pityAuto)
        for (evaluation in book.evaluate()) {
            val record = stored.getValue(evaluation.facts.bannerId)
            if (record.mode != evaluation.mode ||
                record.derivedHalfFailures != evaluation.derivedHalfFailures ||
                record.facts.startStack != evaluation.startStack
            ) {
                dsl
                    .update(RECRUITMENT_RECORDS)
                    .set(RECRUITMENT_RECORDS.PITY_MODE, evaluation.mode.code)
                    .set(RECRUITMENT_RECORDS.DERIVED_HALF_FAILURES, evaluation.derivedHalfFailures?.toShort())
                    .set(RECRUITMENT_RECORDS.START_STACK, evaluation.startStack?.toShort())
                    .set(RECRUITMENT_RECORDS.RULE_VERSION, RecruitmentPity.VERSION.toShort())
                    .where(RECRUITMENT_RECORDS.ID.eq(record.id))
                    .execute()
            }
            val pickupIds = banners.getValue(record.facts.bannerId).facts.pickupIds
            // A row a banner correction takes out of the pickup set keeps its stored own or pinned tag, so a
            // correction back gives it again; the rule reads tags on pickup rows only.
            val entries =
                evaluation.entries.mapIndexed { i, entry ->
                    val (tag, source) = record.tags[i]
                    if (entry.kind == StudentKind.PICKUP) entry else entry.copy(tag = tag, source = source)
                }
            // A corrected banner can change the pickup student under unchanged tags.
            if (record.tags != entries.map { it.tag to it.source } ||
                record.pickupFlags != entries.map { it.studentId in pickupIds }
            ) {
                writeStudents(record.id, entries, pickupIds, formOf)
            }
        }
    }

    /**
     * After an admin banner change (plan 4.2): recalculates the members who recorded [bannerId] or a
     * banner of [scopes], so the later records of a scope and its 0 prefill follow. Members in ID order;
     * the caller holds [lockBannersForChange], so no record write runs between the read and the locks.
     */
    @Transactional
    fun recalculateMembers(
        bannerId: Long?,
        scopes: Collection<StackScope>,
    ) {
        val banners = loadBanners()
        val stacked = scopes.filter { it != StackScope.NONE }.map { it.code }
        dsl
            .selectDistinct(RECRUITMENT_RECORDS.USER_ID)
            .from(RECRUITMENT_RECORDS)
            .join(RECRUITMENT_BANNERS)
            .on(RECRUITMENT_BANNERS.ID.eq(RECRUITMENT_RECORDS.BANNER_ID))
            .where(RECRUITMENT_RECORDS.BANNER_ID.eq(bannerId).or(RECRUITMENT_BANNERS.STACK_SCOPE.`in`(stacked)))
            .orderBy(RECRUITMENT_RECORDS.USER_ID)
            .fetch { it.value1()!! }
            .forEach { recalculate(it, banners, lockMember(it)) }
    }

    /**
     * Replaces the record's ★3 rows. NEW and "offered" are one per student, on its first row, carried by
     * student ID (my students plan 6; old-rule plan 7.3). Only a save, [newFor] the member, changes them:
     * [ownNew] is the member's mark; a student new to the record without one is New when not in their 내
     * 학생 and not marked New by an exchange of the period ([markedElsewhere], plan 12.1). Returns, on a
     * save, the New students not in 내 학생 and not offered before, now marked offered.
     */
    private fun writeStudents(
        recordId: Long,
        entries: List<EvaluatedEntry>,
        pickupIds: List<Int>,
        formOf: (Int) -> Int,
        newFor: Long? = null,
        markedElsewhere: Set<Int> = emptySet(),
        ownNew: Map<Int, Boolean> = emptyMap(),
        offeredElsewhere: Set<Int> = emptySet(),
    ): List<Int> {
        val t = RECRUITMENT_RECORD_STUDENTS
        val carried =
            dsl
                .select(t.STUDENT_ID, t.IS_NEW, t.ADD_OFFERED)
                .from(t)
                .where(t.RECORD_ID.eq(recordId))
                .fetch()
                // A row of the other 폼, saved before, carries its marks to the one kept now.
                .groupBy({ formOf(it.value1()!!) }, { it.value2()!! to it.value3()!! })
                .mapValues { (_, rows) -> rows.any { it.first } to rows.any { it.second } }
        val ids = entries.map { it.studentId }.distinct()
        val owned = if (newFor == null) emptySet() else ownedOf(newFor, ids)
        val isNew =
            ids.associateWith { id ->
                ownNew[id] ?: carried[id]?.first ?: (newFor != null && id !in owned && id !in markedElsewhere)
            }
        val wasOffered = { id: Int -> carried[id]?.second == true || id in offeredElsewhere }
        val offered =
            if (newFor == null) {
                emptyList()
            } else {
                ids.filter { isNew.getValue(it) && it !in owned && !wasOffered(it) }
            }
        dsl.deleteFrom(t).where(t.RECORD_ID.eq(recordId)).execute()
        if (entries.isEmpty()) return offered
        val firsts = mutableSetOf<Int>()
        entries
            .foldIndexed(
                dsl.insertInto(
                    t,
                    t.RECORD_ID,
                    t.POSITION,
                    t.STUDENT_ID,
                    t.PICKUP,
                    t.PITY_TAG,
                    t.TAG_SOURCE,
                    t.IS_NEW,
                    t.ADD_OFFERED,
                ),
            ) { position, insert, entry ->
                val first = firsts.add(entry.studentId)
                insert.values(
                    recordId,
                    position.toShort(),
                    entry.studentId,
                    entry.studentId in pickupIds,
                    entry.tag?.code,
                    entry.source.code,
                    first && isNew.getValue(entry.studentId),
                    first && (wasOffered(entry.studentId) || entry.studentId in offered),
                )
            }.execute()
        return offered
    }

    private fun sourceOf(tag: PityTag?): PitySource = if (tag == null) PitySource.AUTO else PitySource.MANUAL

    /**
     * Before an admin banner change: waits out the record writes under way and holds the next ones until
     * commit, so none computes on the banners of before (the members' writes share the lock).
     */
    fun lockBannersForChange() {
        dsl.execute("select pg_advisory_xact_lock(hashtext('mollu.recruitment_banners:' || current_schema()))")
    }

    /** Locks the member row for the write, under the shared banner lock; returns their setting. */
    private fun lockMember(memberId: Long): Boolean {
        dsl.execute("select pg_advisory_xact_lock_shared(hashtext('mollu.recruitment_banners:' || current_schema()))")
        return dsl
            .select(USERS.RECRUITMENT_PITY_AUTO)
            .from(USERS)
            .where(USERS.ID.eq(memberId))
            .forUpdate()
            .fetchOne()
            ?.value1()
            ?: throw AccountException(AccountError.NOT_A_MEMBER)
    }

    private fun pityAuto(memberId: Long): Boolean =
        dsl
            .select(USERS.RECRUITMENT_PITY_AUTO)
            .from(USERS)
            .where(USERS.ID.eq(memberId))
            .fetchOne()
            ?.value1()
            ?: throw AccountException(AccountError.NOT_A_MEMBER)

    private fun started(
        banners: Map<Long, Banner>,
        bannerId: Long,
    ): Banner =
        banners[bannerId]?.takeUnless { it.periodStartsAt.isAfter(clock.now()) }
            ?: throw RecruitmentException(RecruitmentError.BANNER_NOT_FOUND)

    /**
     * Every banner, its pickups as [RecruitmentForms] keeps them, so a pickup and a record of either 폼
     * are the same student; the screen still shows the 폼 the banner names. The kept 폼 is the same over these banners as over the stored ones.
     */
    private fun loadBanners(): Map<Long, Banner> {
        val stored = storedBanners()
        val formOf = oneForm(stored)
        return stored.mapValues { (_, banner) ->
            Banner(
                banner.facts.copy(pickupIds = banner.facts.pickupIds.map(formOf)),
                banner.shownPickupIds,
                banner.periodStartsAt,
                banner.periodEndsAt,
                banner.rerun,
                banner.eventId,
                banner.pictureCode,
            )
        }
    }

    private fun storedBanners(): Map<Long, Banner> {
        // A grade not known yet counts as ★3, as the banner check lets it in.
        val belowStar3 =
            dsl
                .select(STUDENTS.ID)
                .from(STUDENTS)
                .where(STUDENTS.STAR_GRADE.lt(STAR3))
                .fetchSet { it.value1()!! }
        return dsl
            .select(
                RECRUITMENT_BANNERS.ID,
                RECRUITMENT_BANNERS.PERIOD_ID,
                RECRUITMENT_BANNERS.TYPE,
                RECRUITMENT_BANNERS.STACK_SCOPE,
                RECRUITMENT_PERIODS.STARTS_AT,
                RECRUITMENT_PERIODS.ENDS_AT,
                RECRUITMENT_BANNERS.PICKUP_STUDENT_ID,
                RECRUITMENT_BANNERS.SECOND_PICKUP_STUDENT_ID,
                RECRUITMENT_BANNERS.RERUN,
                RECRUITMENT_BANNERS.EVENT_ID,
                RECRUITMENT_BANNERS.SOURCE_URL,
            ).from(RECRUITMENT_BANNERS)
            .join(RECRUITMENT_PERIODS)
            .on(RECRUITMENT_PERIODS.ID.eq(RECRUITMENT_BANNERS.PERIOD_ID))
            .fetch()
            .associate { r ->
                val startsAt = r.value5()!!.toInstant()
                val endsAt = r.value6()!!.toInstant()
                r.value1()!! to
                    Banner(
                        BannerFacts(
                            id = r.value1()!!,
                            periodId = r.value2()!!,
                            type = codeValueOf<BannerType>(r.value3()!!)!!,
                            scope = codeValueOf<StackScope>(r.value4()!!)!!,
                            startsAt = startsAt,
                            endsAt = endsAt,
                            pickupIds = listOfNotNull(r.value7(), r.value8()),
                            star3Pickups = listOfNotNull(r.value7(), r.value8()).count { it !in belowStar3 },
                        ),
                        shownPickupIds = listOfNotNull(r.value7(), r.value8()),
                        periodStartsAt = startsAt,
                        periodEndsAt = endsAt,
                        rerun = r.value9()!!,
                        eventId = r.value10(),
                        pictureCode = THREAD.find(r.value11()!!)?.let { "${it.groupValues[1]}-${r.value7()}" },
                    )
            }
    }

    /** Whether [next] gives the rule what [stored] gave: pulls, the ★3 list, the end and a typed start. */
    private fun sameRuleInputs(
        stored: RecordFacts,
        next: RecordFacts,
    ) = stored.pulls == next.pulls &&
        stored.unnamed == next.unnamed &&
        stored.entries.map { it.studentId } == next.entries.map { it.studentId } &&
        stored.endStack == next.endStack &&
        stored.startTyped == next.startTyped &&
        (!next.startTyped || stored.startStack == next.startStack)

    /** The member's records, each ★3 row read as [formOf] keeps its student. */
    private fun loadRecords(
        memberId: Long,
        banners: Map<Long, Banner>,
        formOf: (Int) -> Int = oneForm(banners),
    ): List<Stored> {
        val records = dsl.selectFrom(RECRUITMENT_RECORDS).where(RECRUITMENT_RECORDS.USER_ID.eq(memberId)).fetch()
        val students =
            dsl
                .selectFrom(RECRUITMENT_RECORD_STUDENTS)
                .where(RECRUITMENT_RECORD_STUDENTS.RECORD_ID.`in`(records.map { it.id }))
                .orderBy(RECRUITMENT_RECORD_STUDENTS.POSITION)
                .fetch()
                .groupBy { it.recordId!! }
        return records.map { r ->
            val rows = students[r.id].orEmpty()
            val tags =
                rows.map { row ->
                    row.pityTag?.let { codeValueOf<PityTag>(it)!! } to
                        codeValueOf<PitySource>(row.tagSource!!)!!
                }
            Stored(
                id = r.id!!,
                facts =
                    RecordFacts(
                        bannerId = r.bannerId!!,
                        createdAt = r.createdAt!!.toInstant(),
                        gemPulls = r.gemPulls!!,
                        ticketPulls = r.ticketPulls!!,
                        freePulls = r.freePulls!!,
                        star3Count = r.star3Count!!,
                        unnamed = r.studentsUnnamed!!,
                        startStack = r.startStack?.toInt(),
                        startTyped = r.startStackTyped!!,
                        endStack = r.endStack?.toInt(),
                        entries =
                            rows.zip(tags) { row, (tag, source) ->
                                EntryFacts(
                                    formOf(row.studentId!!),
                                    tag.takeIf { source == PitySource.MANUAL },
                                    tag.takeIf { source == PitySource.AUTO },
                                )
                            },
                        ownHalfFailures = r.manualHalfFailures?.toInt(),
                        ownChoice = r.ownChoice!!,
                        frozenHalfFailures = r.derivedHalfFailures?.toInt(),
                    ),
                updatedAt = r.updatedAt!!.toInstant(),
                memo = r.memo,
                mode = codeValueOf<PitySource>(r.pityMode!!)!!,
                derivedHalfFailures = r.derivedHalfFailures?.toInt(),
                tags = tags,
                pickupFlags = rows.map { it.pickup!! },
                newFlags = rows.map { it.isNew!! },
            )
        }
    }

    /** [RecruitmentForms] over the students' links and the started banners' pickups. */
    private fun oneForm(banners: Map<Long, Banner>): (Int) -> Int {
        val now = clock.now()
        val named =
            banners.values
                .filterNot { it.periodStartsAt.isAfter(now) }
                .flatMap { it.facts.pickupIds }
                .toSet()
        val links =
            dsl
                .select(STUDENTS.ID, STUDENTS.LINKED_STUDENT_ID)
                .from(STUDENTS)
                .where(STUDENTS.LINKED_STUDENT_ID.isNotNull)
                .fetch()
                .associate { it.value1()!! to it.value2()!! }
        return RecruitmentForms.of(links, named)
    }

    /** Name and collection picture key per student. */
    private fun studentNames(ids: Set<Int>): Map<Int, Pair<String, String?>> =
        dsl
            .select(STUDENTS.ID, STUDENTS.NAME, STUDENTS.COLLECTION_KEY)
            .from(STUDENTS)
            .where(STUDENTS.ID.`in`(ids))
            .fetch()
            .associate { it.value1()!! to (it.value2()!! to it.value3()) }

    /** One name per event, as `GET /home` names a rerun run by its event (plan 3.1). */
    private fun eventNames(ids: Set<Int>): Map<Int, String?> =
        dsl
            .selectDistinct(GAME_EVENTS.EVENT_ID, GAME_EVENTS.NAME)
            .from(GAME_EVENTS)
            .where(GAME_EVENTS.EVENT_ID.`in`(ids.map(EventIds::eventIdOf)))
            .fetch()
            .associate { it.value1()!! to it.value2() }

    /** The [kind] picture's storage key per event ID (one picture serves every run, spec 11.1), none when taken down. */
    private fun eventPictures(
        kind: EventPictureKind,
        ids: Set<Int>,
    ): Map<Int, String> {
        if (AssetTakedown.isTakenDown(dsl, kind.prefix)) return emptyMap()
        return dsl
            .select(EVENT_PICTURES.EVENT_ID, EVENT_PICTURES.STORAGE_KEY)
            .from(EVENT_PICTURES)
            .where(
                EVENT_PICTURES.EVENT_ID.`in`(ids.map(EventIds::eventIdOf)),
                EVENT_PICTURES.KIND.eq(kind.value),
                EVENT_PICTURES.TAKEN_DOWN.isFalse,
                EVENT_PICTURES.STORAGE_KEY.isNotNull,
            ).fetch()
            .associate { it.value1()!! to it.value2()!! }
    }

    /** The pickup picture's storage key per code (spec 11.1), none when taken down. */
    private fun pickupPictures(codes: Set<String>): Map<String, String> {
        val kind = DetailPictureKind.PICKUP
        if (codes.isEmpty() || AssetTakedown.isTakenDown(dsl, kind.prefix)) return emptyMap()
        val p = DETAIL_PICTURES
        return dsl
            .select(p.CODE, p.STORAGE_KEY)
            .from(p)
            .where(p.KIND.eq(kind.value), p.CODE.`in`(codes), p.TAKEN_DOWN.isFalse, p.STORAGE_KEY.isNotNull)
            .fetch()
            .associate { it.value1()!! to it.value2()!! }
    }

    private fun aliases(): Map<Int, List<String>> =
        dsl
            .select(STUDENT_ALIASES.STUDENT_ID, STUDENT_ALIASES.ALIAS)
            .from(STUDENT_ALIASES)
            .where(STUDENT_ALIASES.ENABLED.isTrue)
            .fetch()
            .groupBy({ it.value1()!! }, { it.value2()!! })

    private fun check(
        ok: Boolean,
        error: RecruitmentError,
    ) {
        if (!ok) throw RecruitmentException(error)
    }

    companion object {
        const val PERIODS_PER_PAGE = 10

        /** The notice number in a banner's source address, the first half of its pickup picture's code. */
        private val THREAD = Regex("[?&]thread=(\\d+)")
        const val PAGE_MAX = 100_000

        /** ★3 entries per record: far above any real banner, and it bounds one save. */
        const val STUDENTS_MAX = 100

        /** Exchanges per period: far above any real period, and it bounds one save. */
        const val EXCHANGES_MAX = 100
        const val PULLS_MAX = 9999

        /** A split's count, as `recruitment_period_splits` checks it (V68). */
        const val SPLIT_MAX = 99_999
        const val STACK_MAX = 199
        const val HALF_FAILURES_MAX = 99
        const val MEMO_MAX = 500
        const val GEMS_PER_PULL = 120

        /** A record may move across 2026-11-10 11:00 KST, the form converting its pulls (plan 4.4); false refuses. */
        const val MOVE_ACROSS_RULE_CHANGE = true
        const val STAR3: Short = 3
    }
}
