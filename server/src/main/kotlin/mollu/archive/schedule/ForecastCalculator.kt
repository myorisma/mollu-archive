package mollu.archive.schedule

import org.slf4j.LoggerFactory
import java.time.Duration
import java.time.Instant
import java.time.LocalDate

/**
 * Works out the 미래시 from [ForecastInput] (plan 4.1 to 4.6 and section 5). Pure: the same input
 * gives the same result, so the tests check it against hand-worked values.
 *
 * - Korea's rounds are the confirmed `kr` entries and the global records (the SchaleDB global
 *   schedule and the daily global record). When an entry and a record are the same thing, one round
 *   is made and the entry is what is shown (4.5).
 * - Each kind pairs Korea's rounds with Japan's in Korea's start order ([pairKind]). The lag of a
 *   kind is Korea's start minus Japan's of its latest pair; a kind without a pair borrows the event
 *   lag (4.2). A forecast is a Japan round after the one paired with Korea's last round, moved by the
 *   lag, with the Japan length (4.1).
 * - Total assault and grand assault take the pairs the import made (`seasons.jp_season_id`); events
 *   pair by run, main story chapters by volume and chapter; the three kinds forecast from the record
 *   pair by order from a first pair, with the 14 and 30 days of the lag check (4.1). A pickup pairs
 *   per student and run type.
 * - A kind whose last pair broke the order (other cells, or the lag check) is hidden (4.5).
 */
class ForecastCalculator(
    private val input: ForecastInput,
) {
    private val log = LoggerFactory.getLogger(javaClass)
    private val now = input.now
    private val today: LocalDate = now.atOffset(KST).toLocalDate()
    private val hidden = sortedSetOf<ScheduleKind>()
    private val rows = mutableListOf<Row>()
    private val undated = mutableListOf<Row>()

    /** Lag per kind: its own when it has a pair, else null. */
    private val ownLags = mutableMapOf<ScheduleKind, Duration>()
    private var borrowed: Duration? = null

    private val kr = input.entries.filter { it.region == EntryRegion.KR }
    private val jp = input.entries.filter { it.region == EntryRegion.JP }

    fun calculate(): ForecastResult {
        events()
        assaults(ScheduleKind.TOTAL_ASSAULT)
        assaults(ScheduleKind.GRAND_ASSAULT)
        mainStory()
        recordedRaids(ScheduleKind.TIME_ATTACK)
        recordedRaids(ScheduleKind.MULTI_FLOOR_RAID)
        pickups()
        kr.filter { it.kind == ScheduleKind.OTHER }.forEach { rows += Row.confirmed(it) }
        hideUnderUnnamedEntries()
        japanOnlyTimeAttacks()
        japanOnlyStudents()
        return ForecastResult(collectingSince(), hidden.toList(), arrange())
    }

    // -----------------------------------------------------------------------------------------
    // Kinds
    // -----------------------------------------------------------------------------------------

    /**
     * Events pair by run: Japan's and Korea's dates of one `game_events` row, or a confirmed entry
     * of that run. A run made permanent shows only when it opened in Korea, without an end (it
     * stays 14 days, plan section 5); it is not paired, as its date says nothing of the lag.
     */
    private fun events() {
        val entries = kr.filter { it.kind == ScheduleKind.EVENT }
        val named = entries.filter { (it.details as EventDetails).eventId != null }
        val runs = input.events.associateBy { it.key }
        val japan =
            input.events
                .filter { it.jp != null && it.runType != EventRunType.PERMANENT }
                .map { JRound(Unit, it.jp!!, EventDetails(it.eventId, it.runType), source = it) }
        val japanByKey = japan.associateBy { (it.source as EventRun).key }
        val used = mutableSetOf<StoredEntry>()
        val korea = mutableListOf<KRound>()
        for (run in input.events.filter { it.global != null }) {
            val entry =
                named.firstOrNull { e ->
                    (e.details as EventDetails).let { it.eventId == run.eventId && it.runType == run.runType }
                }
            entry?.let { used += it }
            val row = entry?.let { Row.confirmed(it) } ?: Row.globalEvent(run)
            rows += row
            korea += KRound(Unit, row.span.start, row.details!!, japanByKey[run.key], Mode.FIXED_ONLY)
        }
        for (entry in named - used) {
            val row = Row.confirmed(entry)
            rows += row
            val key = (entry.details as EventDetails).let { EventKey(it.eventId!!, it.runType) }
            korea +=
                KRound(Unit, entry.span.start, entry.details, runs[key]?.let { japanByKey[it.key] }, Mode.FIXED_ONLY)
        }
        entries.filter { (it.details as EventDetails).eventId == null }.forEach { rows += Row.confirmed(it) }

        val pairing = pairKind(ScheduleKind.EVENT, japan, korea, { _, _ -> true }, null)
        borrowed = ownLags[ScheduleKind.EVENT]
        forecasts(ScheduleKind.EVENT, pairing) { j, lag ->
            val run = j.source as EventRun
            Row.forecast(ScheduleKind.EVENT, j.span.shifted(lag), j.span.start, j.details, eventKey = run.key)
        }
    }

    /**
     * Total assault and grand assault: a global season pairs with the Japanese season the import
     * paired it with. A global season the import left alone after a pair breaks the order (the
     * cells of the next Japanese season decide), and a confirmed season the global schedule does
     * not have yet pairs by order.
     */
    private fun assaults(kind: ScheduleKind) {
        val seasons = input.seasons.filter { it.kind == kind }
        val japan =
            seasons.filter { it.japanese }.map { JRound(Unit, it.span, it.details, source = it) }
        val japanById = japan.associateBy { (it.source as SeasonRun).id }
        val entries = kr.filter { it.kind == kind }
        val used = mutableSetOf<StoredEntry>()
        val korea = mutableListOf<KRound>()
        for (season in seasons.filterNot { it.japanese }) {
            val entry = entries.firstOrNull { sameAssault(it.details, season.details) && it.span.overlaps(season.span) }
            entry?.let { used += it }
            rows += entry?.let { Row.confirmed(it) } ?: Row.record(kind, season.span, season.details)
            val pair = season.jpSeasonId?.let { japanById[it] }
            korea += KRound(Unit, (entry?.span ?: season.span).start, season.details, pair, Mode.ORDER_AFTER_PAIR)
        }
        for (entry in entries - used) {
            rows += Row.confirmed(entry)
            korea += KRound(Unit, entry.span.start, entry.details, null, Mode.ORDER)
        }
        val pairing = pairKind(kind, japan, korea, ::sameAssault, null)
        forecasts(kind, pairing) { j, lag -> Row.forecast(kind, j.span.shifted(lag), j.span.start, j.details) }
    }

    /** Main story chapters pair by volume and chapter with the Japan items of Japan notices (4.1). */
    private fun mainStory() {
        val kind = ScheduleKind.MAIN_STORY
        val japan =
            jp.filter { it.kind == kind }.map {
                JRound(
                    Unit,
                    it.span,
                    it.details,
                    fromEntry = true,
                    source = it,
                )
            }
        val korea =
            kr.filter { it.kind == kind }.map { entry ->
                rows += Row.confirmed(entry)
                KRound(
                    Unit,
                    entry.span.start,
                    entry.details,
                    japan.firstOrNull { it.details == entry.details },
                    Mode.FIXED_ONLY,
                )
            }
        val pairing = pairKind(kind, japan, korea, { a, b -> a == b }, null)
        forecasts(kind, pairing) { j, lag -> Row.forecast(kind, j.span.shifted(lag), j.span.start, j.details) }
    }

    /** Time attacks and multi floor raids: forecast from the daily record (4.1). */
    private fun recordedRaids(kind: ScheduleKind) {
        val japan =
            merged(input.jpObservations.filter { it.kind == kind }, jp.filter { it.kind == kind })
                .map { (obs, entry) ->
                    if (obs != null) {
                        JRound(Unit, obs.span, obs.details, source = obs)
                    } else {
                        JRound(Unit, entry!!.span, entry.details, fromEntry = true, source = entry)
                    }
                }
        val korea = mutableListOf<KRound>()
        for ((obs, entry) in merged(
            input.globalObservations.filter { it.kind == kind },
            kr.filter { it.kind == kind },
        )) {
            val row = entry?.let { Row.confirmed(it) } ?: Row.record(kind, obs!!.span, obs.details)
            val details = obs?.details ?: entry!!.details
            // An entry that cannot name its round hides the forecasts it overlaps instead (4.5).
            if (obs != null || raidId(details) != null) korea += KRound(Unit, row.span.start, details, null, Mode.ORDER)
            rows += row
        }
        val pairing = pairKind(kind, japan, korea, ::sameRaid, RecordRules(baseStart(kind)))
        forecasts(kind, pairing) { j, lag -> Row.forecast(kind, j.span.shifted(lag), j.span.start, j.details) }
        // A forecast of a round that has opened in Korea (one the lag check kept from pairing) is
        // the same thing as the confirmed row: the confirmed one is shown (4.5).
        val confirmed = rows.filter { it.kind == kind && it.state == ForecastState.CONFIRMED }
        rows.removeAll { r ->
            r.kind == kind && r.state == ForecastState.FORECAST &&
                confirmed.any { it.span.overlaps(r.span) && sameRaid(it.details!!, r.details!!) }
        }
    }

    /**
     * Pickups pair per student and run type (4.1). A Korean pickup row is a confirmed entry or a
     * global record; a student a confirmed entry has is taken off the overlapping record, so the
     * entry is shown (4.5). A forecast row is one Japan pickup's students that have no Korean
     * pickup yet.
     */
    private fun pickups() {
        val kind = ScheduleKind.PICKUP
        val japan = mutableListOf<JRound>()
        val jpRecords = input.jpObservations.filter { it.kind == kind }
        for (obs in jpRecords) {
            val details = obs.details as PickupDetails
            details.studentIds.forEach { japan += JRound(it to details.runType, obs.span, details, source = obs) }
        }
        for (entry in jp.filter { it.kind == kind }) {
            val details = entry.details as PickupDetails
            for (id in details.studentIds) {
                val recorded =
                    jpRecords.any { o ->
                        id in (o.details as PickupDetails).studentIds &&
                            o.span.overlaps(entry.span)
                    }
                if (!recorded) {
                    japan +=
                        JRound(id to details.runType, entry.span, details, fromEntry = true, source = entry)
                }
            }
        }

        val entries = kr.filter { it.kind == kind }
        val korea = mutableListOf<KRound>()
        for (entry in entries) {
            val details = entry.details as PickupDetails
            val binding =
                when (details.eventBound) {
                    true -> Binding.SameNotice(entry.sourceUrl)
                    false -> Binding.None
                    null -> Binding.KoreanStart
                }
            rows += Row.confirmed(entry).also { it.binding = binding }
            details.studentIds.forEach {
                korea +=
                    KRound(it to details.runType, entry.span.start, details, null, Mode.ORDER)
            }
        }
        for (obs in input.globalObservations.filter { it.kind == kind }) {
            val details = obs.details as PickupDetails
            val span = obs.span
            val students =
                details.studentIds.filterNot { id ->
                    entries.any { id in (it.details as PickupDetails).studentIds && it.span.overlaps(span) }
                }
            if (students.isEmpty()) continue
            rows +=
                Row.pickup(
                    ForecastState.CONFIRMED,
                    span,
                    null,
                    students.map {
                        PickupStudent(it, details.runType)
                    },
                    Binding.KoreanStart,
                )
            students.forEach { korea += KRound(it to details.runType, span.start, details, null, Mode.ORDER) }
        }

        val base = baseStart(kind)
        val pairing = pairKind(kind, japan, korea, { _, _ -> true }, RecordRules(base), wholeKind = false)
        if (pairing == null) return
        logDroppedPickups(japan, pairing, base)
        val lag = lagOf(kind)
        val japanRuns = input.events.filter { it.jp != null }
        for (rounds in pairing.upcoming.groupBy { it.source }.values) {
            val span = rounds.first().span
            val students =
                rounds.map {
                    PickupStudent((it.group as Pair<*, *>).first as Int, (it.details as PickupDetails).runType)
                }
            val run = nearestWithinHour(span.start, japanRuns) { it.jp!!.start }
            val binding = run?.let { Binding.JapanRun(it.key) } ?: Binding.None
            if (lag == null) {
                undated += Row.pickup(ForecastState.FORECAST, null, span.start, students, Binding.None)
            } else {
                rows += Row.pickup(ForecastState.FORECAST, span.shifted(lag), span.start, students, binding)
            }
        }
    }

    /**
     * One INFO line per Japan pickup that makes no forecast row because every student of it was left
     * out by a broken order (pairKind with wholeKind false): each of its rounds is one left out. Only
     * a pickup that opened in Japan from the base date [base] on (the date pairKind dates forecasts
     * from) is logged; an older one logs nothing. Without a base date every one is logged.
     */
    private fun logDroppedPickups(
        japan: List<JRound>,
        pairing: Pairing,
        base: Instant?,
    ) {
        val leftOut = pairing.leftOut.toSet()
        for ((source, rounds) in japan.groupBy { it.source }) {
            if (!rounds.all { it in leftOut }) continue
            if (base != null && rounds.first().span.start < base) continue
            val details = rounds.first().details as PickupDetails
            log.info(
                "Pickup forecast dropped: Japan {} starting {} ({}) has no student left; " +
                    "every one ({}) is hidden by a broken pickup order",
                when (source) {
                    is StoredObservation -> "record ${source.id}"
                    is StoredEntry -> "entry ${source.id}"
                    else -> "pickup"
                },
                rounds.first().span.start,
                details.runType.code,
                rounds.joinToString(",") { (it.group as Pair<*, *>).first.toString() },
            )
        }
    }

    /**
     * The time attacks SchaleDB has made public only in Japan (4.1 table, 4.3): each one in 날짜
     * 예상 전 without a date, from the first day, judged by SchaleDB's list and not by the record.
     * One leaves once anything of ours names it: a Japan or global record, or a confirmed or Japan
     * entry with its ID. A recorded one is the record's to show (forecast or undated with its Japan
     * date); a confirmed or global one is Korea's. They are shown when the kind is hidden too: they
     * claim no date and no order. After the recorded undated drills, by ID.
     */
    private fun japanOnlyTimeAttacks() {
        val kind = ScheduleKind.TIME_ATTACK
        val known =
            (input.jpObservations + input.globalObservations)
                .filter { it.kind == kind }
                .map { it.details } + input.entries.filter { it.kind == kind }.map { it.details }
        val named = known.mapNotNull { raidId(it) }.toSet()
        input.japanOnlyTimeAttacks
            .filter { it.timeAttackId !in named }
            .sortedBy { it.timeAttackId }
            .forEach { undated += Row(ForecastState.FORECAST, kind, null, false, null, it) }
    }

    /**
     * The one 픽업 row of the Japan-only students that got no date (4.1, design standard 5.14). A
     * student already in a pickup row is left out: a dated one, or one undated with its Japan
     * start because no lag is known yet, so that a student shows in one row only.
     */
    private fun japanOnlyStudents() {
        val dated =
            (
                rows.filter { it.kind == ScheduleKind.PICKUP && place(it) } +
                    undated.filter { it.kind == ScheduleKind.PICKUP }
            ).flatMap { r -> r.students.map { it.studentId } }
                .toSet()
        val students = input.japanOnlyStudents.filterNot { it in dated }.map { PickupStudent(it, PickupRunType.FIRST) }
        if (students.isNotEmpty()) undated += Row.pickup(ForecastState.FORECAST, null, null, students, Binding.None)
    }

    // -----------------------------------------------------------------------------------------
    // Pairing
    // -----------------------------------------------------------------------------------------

    /**
     * Pairs [korea] with [japan], each [JRound.group] apart, in Korea's start order. Null when the
     * kind is hidden (4.5); otherwise the Japan rounds to forecast and those without a date.
     *
     * A broken order hides the whole kind, unless [wholeKind] is false (pickups, paired per student
     * and run type): then only that group's rounds are left out, the kind is not in [hidden], and a
     * forecast row whose every student is left out has no students and is not made.
     */
    private fun pairKind(
        kind: ScheduleKind,
        japan: List<JRound>,
        korea: List<KRound>,
        sameCells: (ScheduleDetails, ScheduleDetails) -> Boolean,
        rules: RecordRules?,
        wholeKind: Boolean = true,
    ): Pairing? {
        val japanByGroup = japan.sortedBy { it.span.start }.groupBy { it.group }
        val states = mutableMapOf<Any, GroupState>()
        val paired = mutableSetOf<JRound>()
        var ownLag: Duration? = null

        fun lagFits(
            lag: Duration,
            reference: Duration?,
        ) = rules == null || reference == null || lag.minus(reference).abs() <= LAG_TOLERANCE

        for (k in korea.sortedBy { it.start }) {
            val rounds = japanByGroup[k.group].orEmpty()
            val state = states.getOrPut(k.group) { GroupState() }

            fun take(index: Int) {
                val j = rounds[index]
                paired += j
                state.last = index
                state.lastEver = maxOf(state.lastEver, index)
                state.hidden = false
                ownLag = Duration.between(j.span.start, k.start)
            }

            fun fits(
                j: JRound,
                reference: Duration?,
            ) = j !in paired && j.span.start <= k.start && sameCells(k.details, j.details) &&
                lagFits(Duration.between(j.span.start, k.start), reference)

            if (k.fixed != null) {
                rounds.indexOf(k.fixed).takeIf { it >= 0 }?.let(::take)
                continue
            }
            if (k.mode == Mode.FIXED_ONLY) continue
            if (state.last >= 0) {
                // By order: Korea's next round is Japan's next one (4.1), or the order broke.
                val next = state.last + 1
                if (next < rounds.size && fits(rounds[next], ownLag)) {
                    take(next)
                } else {
                    state.hidden = true
                    state.last = -1
                }
            } else if (k.mode == Mode.ORDER) {
                // The first pair (4.1): not for a round whose pair opened before the base date.
                if (rules != null) {
                    val lag = borrowed ?: continue
                    val base = rules.baseStart
                    if (base != null && k.start < base + lag - FIRST_PAIR_MARGIN) continue
                }
                val reference = ownLag ?: borrowed
                rounds.indices
                    .firstOrNull { it > state.lastEver && fits(rounds[it], reference) }
                    ?.let(::take)
            }
        }
        ownLag?.let { ownLags[kind] = it }
        if (wholeKind && states.values.any { it.hidden }) {
            hidden += kind
            return null
        }
        val upcoming = mutableListOf<JRound>()
        val noDate = mutableListOf<JRound>()
        val leftOut = mutableListOf<JRound>()
        for ((group, rounds) in japanByGroup) {
            val state = states[group]
            if (state != null && state.hidden) {
                leftOut += rounds.filterNot { it in paired }
                continue
            }
            if (state != null && state.last >= 0) {
                upcoming += rounds.drop(state.last + 1).filterNot { it in paired }
            } else {
                // No reference point yet: what opened in Japan from the base date on has not come
                // to Korea; what opened before it may have, so it has no date (4.1, 4.3).
                val base = rules?.baseStart
                rounds.filterNot { it in paired }.forEach {
                    if (base == null || it.fromEntry || it.span.start >= base) upcoming += it else noDate += it
                }
            }
        }
        return Pairing(upcoming, noDate, leftOut)
    }

    /** Adds [kind]'s forecasts, or its rounds without a date when it has no lag to use. */
    private fun forecasts(
        kind: ScheduleKind,
        pairing: Pairing?,
        row: (JRound, Duration) -> Row,
    ) {
        if (pairing == null) return
        val recorded = kind == ScheduleKind.TIME_ATTACK || kind == ScheduleKind.MULTI_FLOOR_RAID
        val lag = lagOf(kind)
        for (j in pairing.upcoming) {
            when {
                lag != null -> rows += row(j, lag)
                recorded -> undated += Row.undated(kind, j)
            }
        }
        if (recorded) pairing.noDate.forEach { undated += Row.undated(kind, it) }
    }

    private fun lagOf(kind: ScheduleKind): Duration? = ownLags[kind] ?: borrowed

    // -----------------------------------------------------------------------------------------
    // Base date and the empty period
    // -----------------------------------------------------------------------------------------

    /**
     * The Japan base date of a kind forecast from the record (4.1): its backfill start when a
     * Japan item of the kind lies between it and the first day of the record (section 5), else the
     * first day of the record.
     */
    private fun baseDate(kind: ScheduleKind): LocalDate? {
        val first = input.firstRecordDay
        val from = input.backfillFrom[kind] ?: return first
        if (first != null && from >= first) return first
        val backed =
            jp.any { e ->
                e.kind == kind &&
                    e.span.start
                        .atOffset(KST)
                        .toLocalDate()
                        .let { it >= from && (first == null || it < first) }
            }
        return if (backed) from else first
    }

    private fun baseStart(kind: ScheduleKind): Instant? = baseDate(kind)?.atStartOfDay()?.toInstant(KST)

    /**
     * The first day of the record while the empty period lasts: until each kind forecast from the
     * record reaches the confirmed two weeks, its base date plus its lag being no later than today
     * plus 14 days (plan section 5).
     */
    private fun collectingSince(): LocalDate? {
        val first = input.firstRecordDay ?: return null
        val ended =
            RECORDED.all { kind ->
                val start = baseStart(kind)
                val lag = lagOf(kind)
                start != null && lag != null &&
                    !(start + lag).atOffset(KST).toLocalDate().isAfter(today.plusDays(DAYS_14))
            }
        return if (ended) null else first
    }

    // -----------------------------------------------------------------------------------------
    // Rows
    // -----------------------------------------------------------------------------------------

    /** A confirmed entry without a detail ID hides the forecasts of its kind it overlaps (4.5). */
    private fun hideUnderUnnamedEntries() {
        val unnamed =
            kr.filter { e ->
                when (val d = e.details) {
                    is EventDetails -> d.eventId == null
                    is TimeAttackDetails, is MultiFloorRaidDetails -> raidId(d) == null
                    else -> false
                }
            }
        rows.removeAll { r ->
            r.state == ForecastState.FORECAST && unnamed.any { it.kind == r.kind && it.span.overlaps(r.span) }
        }
    }

    /** Groups, nests the event pickups and orders the rows (plan section 5, 4.6). */
    private fun arrange(): List<ForecastItem> {
        val shown = rows.filter { place(it) }
        val events = shown.filter { it.kind == ScheduleKind.EVENT }
        val kept = mutableListOf<Row>()
        for (row in shown) {
            val host = if (row.kind == ScheduleKind.PICKUP) hostOf(row, events) else null
            if (host != null && host.group == row.group) host.pickups += row else kept += row
        }
        val ongoing =
            kept
                .filter { it.group == ForecastGroup.ONGOING }
                .sortedWith(
                    compareBy<Row> { it.span.end == null }
                        .thenBy { it.span.end }
                        .thenByDescending { if (it.span.end == null) it.span.start else Instant.MIN }
                        .thenBy { it.kind.ordinal },
                )
        val upcoming =
            kept
                .filter { it.group == ForecastGroup.UPCOMING }
                .sortedWith(
                    compareBy<Row> { !it.late }
                        .thenBy { it.span.start }
                        .thenBy { it.kind != ScheduleKind.EVENT }
                        .thenBy { it.kind.ordinal }
                        .thenBy { it.state.ordinal },
                )
        val noDate = undated.sortedWith(compareBy<Row> { it.jpStart == null }.thenBy { it.jpStart })
        return (mergePickups(ongoing) + mergePickups(upcoming)).map { it.item() } +
            noDate.map { it.item(ForecastGroup.UNDATED) }
    }

    /** Sets the group and lateness of [row]; false when it is not shown (ended, or past 14 days). */
    private fun place(row: Row): Boolean {
        val span = row.span
        val gone = span.end?.let { now >= it } ?: (now >= span.start + Duration.ofDays(DAYS_14))
        if (gone) return false
        val started = span.start <= now
        row.group =
            if (row.state == ForecastState.CONFIRMED && started) ForecastGroup.ONGOING else ForecastGroup.UPCOMING
        row.late = row.state == ForecastState.FORECAST && started
        return true
    }

    /** The event row a pickup row is drawn in (4.6), or null. */
    private fun hostOf(
        pickup: Row,
        events: List<Row>,
    ): Row? =
        when (val binding = pickup.binding) {
            Binding.None -> {
                null
            }

            is Binding.SameNotice -> {
                events.filter { it.sourceUrl == binding.sourceUrl && it.span.start == pickup.span.start }.singleOrNull()
            }

            Binding.KoreanStart -> {
                nearestWithinHour(
                    pickup.span.start,
                    events.filter { it.state == ForecastState.CONFIRMED },
                ) { it.span.start }
            }

            is Binding.JapanRun -> {
                events.firstOrNull { it.eventKey == binding.key && it.state == ForecastState.FORECAST }
                    ?: events.firstOrNull { it.eventKey == binding.key }
            }
        }

    /** One row for pickups of the same group, state and dates (SchaleDB splits a period by run type). */
    private fun mergePickups(sorted: List<Row>): List<Row> {
        val out = mutableListOf<Row>()
        for (row in sorted) {
            val merged = mutableListOf<Row>()
            for (p in row.pickups.sortedBy { it.span.start }) {
                val same = merged.firstOrNull { it.samePickup(p) }
                if (same != null) same.students += p.students else merged += p
            }
            row.pickups.clear()
            row.pickups += merged
            val same =
                if (row.kind ==
                    ScheduleKind.PICKUP
                ) {
                    out.firstOrNull { it.kind == ScheduleKind.PICKUP && it.samePickup(row) }
                } else {
                    null
                }
            if (same != null) same.students += row.students else out += row
        }
        return out
    }

    // -----------------------------------------------------------------------------------------
    // Types
    // -----------------------------------------------------------------------------------------

    /** A Japan round. [group] keeps rounds apart that pair separately (a pickup's student and run type). */
    private class JRound(
        val group: Any,
        val span: Span,
        val details: ScheduleDetails,
        /** Copied from a Japan notice, so it has a date even before the base date (4.1). */
        val fromEntry: Boolean = false,
        val source: Any? = null,
    )

    /** A Korean round: [fixed] is its Japan pair when the data names it. */
    private class KRound(
        val group: Any,
        val start: Instant,
        val details: ScheduleDetails,
        val fixed: JRound?,
        val mode: Mode,
    )

    private enum class Mode {
        /** Pairs only through [KRound.fixed]. */
        FIXED_ONLY,

        /** Pairs by order after a pair, and looks for a first pair without one. */
        ORDER,

        /** Pairs by order after a pair (where a broken order hides the kind), never a first pair. */
        ORDER_AFTER_PAIR,
    }

    private class GroupState {
        /** The Japan index of the current reference pair; -1 without one. */
        var last = -1

        /** The highest Japan index ever paired, so a first pair after hiding moves forward. */
        var lastEver = -1
        var hidden = false
    }

    private class RecordRules(
        val baseStart: Instant?,
    )

    private class Pairing(
        val upcoming: List<JRound>,
        val noDate: List<JRound>,
        /** The unpaired rounds of the groups whose order broke ([wholeKind] false only). */
        val leftOut: List<JRound> = emptyList(),
    )

    /** How a pickup row finds the event row it belongs to (4.6). */
    private sealed interface Binding {
        data object None : Binding

        /** `eventBound: true`: the event entry of the same notice with the same start. */
        data class SameNotice(
            val sourceUrl: String,
        ) : Binding

        /** The record rule against the Korean event rows. */
        data object KoreanStart : Binding

        /** A forecast: the Korean row of the event run its Japan pickup belonged to. */
        data class JapanRun(
            val key: EventKey,
        ) : Binding
    }

    private class Row(
        val state: ForecastState,
        val kind: ScheduleKind,
        /** Null only for an undated row. */
        val spanOrNull: Span?,
        val afterMaintenance: Boolean,
        val jpStart: Instant?,
        val details: ScheduleDetails?,
        val students: MutableList<PickupStudent> = mutableListOf(),
        val eventKey: EventKey? = null,
        val sourceUrl: String? = null,
    ) {
        val span: Span get() = spanOrNull!!
        var binding: Binding = Binding.None
        lateinit var group: ForecastGroup
        var late = false
        val pickups = mutableListOf<Row>()

        fun samePickup(other: Row): Boolean =
            group == other.group && state == other.state && span == other.span &&
                afterMaintenance == other.afterMaintenance && jpStart == other.jpStart && late == other.late

        fun item(undatedGroup: ForecastGroup? = null): ForecastItem =
            ForecastItem(
                group = undatedGroup ?: group,
                state = state,
                kind = kind,
                span = spanOrNull,
                afterMaintenance = afterMaintenance,
                jpStart = jpStart,
                late = undatedGroup == null && late,
                details = details,
                students = students.toList(),
                pickups =
                    pickups.map {
                        ForecastPickup(
                            it.state,
                            it.span,
                            it.afterMaintenance,
                            it.jpStart,
                            it.late,
                            it.students.toList(),
                        )
                    },
            )

        companion object {
            fun confirmed(entry: StoredEntry): Row {
                val details = entry.details
                return Row(
                    ForecastState.CONFIRMED,
                    entry.kind,
                    entry.span,
                    entry.afterMaintenance,
                    null,
                    if (details is PickupDetails) null else details,
                    students =
                        if (details is PickupDetails) {
                            details.studentIds.map { PickupStudent(it, details.runType) }.toMutableList()
                        } else {
                            mutableListOf()
                        },
                    eventKey = (details as? EventDetails)?.let { d -> d.eventId?.let { EventKey(it, d.runType) } },
                    sourceUrl = entry.sourceUrl,
                )
            }

            /** A global event run; one made permanent has no end (plan section 5). */
            fun globalEvent(run: EventRun): Row {
                val global = run.global!!
                val span = if (run.runType == EventRunType.PERMANENT) Span(global.start, null) else global
                return Row(
                    ForecastState.CONFIRMED,
                    ScheduleKind.EVENT,
                    span,
                    false,
                    null,
                    EventDetails(run.eventId, run.runType),
                    eventKey = run.key,
                )
            }

            fun record(
                kind: ScheduleKind,
                span: Span,
                details: ScheduleDetails,
            ) = Row(ForecastState.CONFIRMED, kind, span, false, null, details)

            fun forecast(
                kind: ScheduleKind,
                span: Span,
                jpStart: Instant,
                details: ScheduleDetails,
                eventKey: EventKey? = null,
            ) = Row(ForecastState.FORECAST, kind, span, false, jpStart, details, eventKey = eventKey)

            fun undated(
                kind: ScheduleKind,
                j: JRound,
            ) = Row(ForecastState.FORECAST, kind, null, false, j.span.start, j.details)

            fun pickup(
                state: ForecastState,
                span: Span?,
                jpStart: Instant?,
                students: List<PickupStudent>,
                binding: Binding,
            ) = Row(state, ScheduleKind.PICKUP, span, false, jpStart, null, students.toMutableList()).also {
                it.binding = binding
            }
        }
    }

    companion object {
        /** Kinds forecast from the daily record (4.1). */
        val RECORDED = listOf(ScheduleKind.TIME_ATTACK, ScheduleKind.MULTI_FLOOR_RAID, ScheduleKind.PICKUP)

        /** The lag check's ±30 days (4.1). */
        val LAG_TOLERANCE: Duration = Duration.ofDays(30)

        /** A first pair is not looked for before base date + borrowed lag − 14 days (4.1). */
        val FIRST_PAIR_MARGIN: Duration = Duration.ofDays(14)

        /** An item without an end leaves 14 days after its start (plan section 5). */
        const val DAYS_14 = 14L

        /** A pickup belongs to an event run starting within one hour of it (4.6). */
        val EVENT_PICKUP_WINDOW: Duration = Duration.ofHours(1)

        /** The same assault: boss and terrain, and for a grand assault the armor types that open (4.5). */
        fun sameAssault(
            a: ScheduleDetails,
            b: ScheduleDetails,
        ): Boolean =
            when {
                a is TotalAssaultDetails && b is TotalAssaultDetails -> {
                    a == b
                }

                a is GrandAssaultDetails && b is GrandAssaultDetails -> {
                    a.bossKey == b.bossKey && a.terrain == b.terrain && a.armorTypes.toSet() == b.armorTypes.toSet()
                }

                else -> {
                    false
                }
            }

        /** The detail ID of a time attack or multi floor raid. */
        fun raidId(details: ScheduleDetails): Int? =
            when (details) {
                is TimeAttackDetails -> details.timeAttackId
                is MultiFloorRaidDetails -> details.multiFloorRaidId
                else -> null
            }

        /**
         * The same round for pairing and for telling a record and an entry apart (4.1, 4.5): a time
         * attack's ID and kind, a multi floor raid's ID, terrain and armor type. A missing ID leaves
         * the other cells to decide.
         */
        fun sameRaid(
            a: ScheduleDetails,
            b: ScheduleDetails,
        ): Boolean {
            val ids = raidId(a) == null || raidId(b) == null || raidId(a) == raidId(b)
            return ids &&
                when {
                    a is TimeAttackDetails && b is TimeAttackDetails -> {
                        a.dungeonType == b.dungeonType
                    }

                    a is MultiFloorRaidDetails && b is MultiFloorRaidDetails -> {
                        a.terrain == b.terrain && a.armorTypes == b.armorTypes
                    }

                    else -> {
                        false
                    }
                }
        }

        /** Records and entries of one region as one list: an entry the same as a record goes with it. */
        fun merged(
            records: List<StoredObservation>,
            entries: List<StoredEntry>,
        ): List<Pair<StoredObservation?, StoredEntry?>> {
            val used = mutableSetOf<StoredEntry>()
            val out =
                records.map { obs ->
                    val span = obs.span
                    val entry =
                        entries.firstOrNull {
                            it !in used &&
                                it.span.overlaps(
                                    span,
                                ) && sameRaid(it.details, obs.details)
                        }
                    entry?.let { used += it }
                    obs to entry
                }
            return out + (entries - used).map { null to it }
        }

        /** The one candidate starting nearest [start] within an hour; none on a tie (4.6). */
        fun <T> nearestWithinHour(
            start: Instant,
            candidates: List<T>,
            startOf: (T) -> Instant,
        ): T? {
            val near =
                candidates
                    .map { it to Duration.between(start, startOf(it)).abs() }
                    .filter { it.second <= EVENT_PICKUP_WINDOW }
            val best = near.minOfOrNull { it.second } ?: return null
            return near.filter { it.second == best }.singleOrNull()?.first
        }
    }
}
