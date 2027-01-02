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

    /** Lag per kind: its own when it has a pair, else null. */
    private val ownLags = mutableMapOf<ScheduleKind, Duration>()
    private var borrowed: Duration? = null
    private val pickupJapanStarts = mutableMapOf<Pair<PickupStudent, Instant>, Instant>()
    private val runJapanStarts = mutableMapOf<Pair<RecollectMode, Instant>, Instant>()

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
        recollects()
        kr.filter { it.kind in CONFIRMED_ONLY }.forEach {
            rows +=
                Row.confirmed(it)
        }
        hideUnderUnnamedEntries()
        tacticalChallenges()
        assaultSeasons(ScheduleKind.TOTAL_ASSAULT)
        assaultSeasons(ScheduleKind.GRAND_ASSAULT)
        anchoredSeasons(ScheduleKind.MULTI_FLOOR_RAID, MULTI_FLOOR_RAID_ANCHOR)
        drillSeasons()
        japanOnlyTimeAttacks()
        japanOnlyStudents()
        return ForecastResult(collectingSince(), hidden.toList(), arrange(), pickupJapanStarts, runJapanStarts)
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
            val row = entry?.let { Row.confirmed(it) } ?: Row.record(kind, season.span, season.details)
            row.season = season.display
            row.fromSeason = true
            rows += row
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

    /**
     * Season numbers (spec 8): a Korean round with a Global number keeps it, and every later round of
     * the kind, confirmed or forecast, is one more than the round before. Rounds before the first
     * number, and every round when the last number is not a number, have none.
     */
    private fun assaultSeasons(kind: ScheduleKind) {
        var last: Int? = null
        for (row in rows.filter { it.kind == kind && it.spanOrNull != null }.sortedBy { it.span.start }) {
            if (row.fromSeason) {
                // A Korean round has its own Global number, or none when that is not a number.
                row.season?.let { last = it }
            } else {
                last = last?.plus(1)
                row.season = last
            }
        }
    }

    /**
     * Season numbers counted from one fixed round (spec 8): the rows of the kind fold into rounds
     * (one source ID, starts within [Anchor.fold] of each other), the anchor round gets its number,
     * and each later round one more. Rounds before the anchor have none. A row whose source ID is
     * not known (an entry saved without one and no record) has none and is not counted.
     */
    private fun anchoredSeasons(
        kind: ScheduleKind,
        anchor: Anchor,
    ) {
        val rounds = mutableListOf<Pair<Int, MutableList<Row>>>()
        val ofKind = rows.filter { it.kind == kind && it.spanOrNull != null }
        // A guess older than the last confirmed round was run or dropped since: it takes no number, as
        // the boss page counts only what ran (plan 2026-12-28-boss-pages-floor-drill 5).
        val lastConfirmed = ofKind.filter { it.state == ForecastState.CONFIRMED }.maxOfOrNull { it.span.start }
        val counted =
            ofKind.filter {
                it.state != ForecastState.FORECAST || lastConfirmed == null || it.span.start >= lastConfirmed
            }
        for (row in counted.sortedBy { it.span.start }) {
            val id = row.sourceId ?: raidId(row.details!!) ?: continue
            val round =
                rounds.lastOrNull { (roundId, members) ->
                    roundId == id &&
                        Duration.between(members.first().span.start, row.span.start) <= anchor.fold
                }
            if (round != null) round.second += row else rounds += id to mutableListOf(row)
        }
        var number: Int? = null
        for ((id, members) in rounds) {
            val start = members.first().span.start
            number =
                if (id == anchor.id &&
                    (anchor.near == null || Duration.between(anchor.near, start).abs() <= anchor.fold)
                ) {
                    anchor.season
                } else {
                    number?.plus(1)
                }
            members.forEach { it.season = number }
        }
    }

    /**
     * A drill's season is its drill ID (plan 2026-12-28-boss-pages-floor-drill 5), as on the boss
     * page: a drill Korea skips or swaps changes no other number. A row with no known ID has none.
     */
    private fun drillSeasons() {
        for (row in rows.filter { it.kind == ScheduleKind.TIME_ATTACK }) {
            row.season = row.sourceId ?: row.details?.let { raidId(it) }
        }
    }

    /**
     * 전술 대회 (plan 2026-12-22-tactical-challenge-jp-forecast 3.2, 3.3): the confirmed Korean
     * seasons, and the next one predicted from the Japanese seasons. `jp` entries make no row.
     *
     * - A season without an entered end runs until the next one starts: the next confirmed Korean
     *   season, else the prediction ([Row.endForecast]); with neither it has no end and stays open.
     * - A prediction at or before [now] is dropped, and the open season is late (design 5.14).
     * - After the event and pickup rows are final, as the prediction reads their Korean dates.
     */
    private fun tacticalChallenges() {
        val seasons = kr.filter { it.kind == ScheduleKind.TACTICAL_CHALLENGE }.sortedBy { it.span.start }
        val predicted = nextTacticalChallenge(seasons)
        val passed = predicted != null && predicted.span.start <= now
        val shown = predicted.takeUnless { passed }
        for (entry in seasons) {
            if (entry.span.end != null) {
                rows += Row.confirmed(entry)
                continue
            }
            val next = seasons.firstOrNull { it.span.start > entry.span.start }?.span?.start
            val end = next ?: shown?.span?.start
            rows +=
                Row.confirmed(entry.copy(span = Span(entry.span.start, end))).also {
                    it.endForecast = next == null && end != null
                    it.endLate = next == null && passed
                }
        }
        shown?.let { rows += it }
    }

    /**
     * Plan 2026-12-22 3.2: the first Japanese season (by start) whose anchor's Korean date is after
     * the last Korean start; numbered the last Korean season + 1, always 예상. None when no Korean
     * season has started, a confirmed one is still to start, or nothing qualifies.
     */
    private fun nextTacticalChallenge(seasons: List<StoredEntry>): Row? {
        val lastStart = seasons.lastOrNull()?.span?.start ?: return null
        if (lastStart > now) return null
        val lastSeason =
            seasons.filter { it.span.start == lastStart }.maxOf { (it.details as TacticalChallengeDetails).season }
        val (japan, start) =
            jp
                .filter { it.kind == ScheduleKind.TACTICAL_CHALLENGE }
                .sortedBy { it.span.start }
                .firstNotNullOfOrNull { j -> anchorStart(j)?.takeIf { it > lastStart }?.let { j to it } }
                ?: return null
        return Row.forecast(
            ScheduleKind.TACTICAL_CHALLENGE,
            Span(start, null),
            japan.span.start,
            TacticalChallengeDetails(lastSeason + 1, null),
        )
    }

    /**
     * The Korean start (confirmed or 예상) of a Japanese season's anchor (plan 2026-12-22 3.1):
     * the Korean row of its event run; or for pickup students, the forecast pickup row derived
     * from the Japanese pickup of the same update (its Japan start within an hour of the season's),
     * else the first Korean pickup start after the Japanese season. The pickup rows of one start
     * count together, as the 미래시 merges them (two banners opening together): they must hold all
     * the anchor's students.
     */
    private fun anchorStart(japan: StoredEntry): Instant? {
        val anchor = (japan.details as TacticalChallengeDetails).anchor ?: return null
        anchor.eventId?.let { id ->
            val runType = if (id in EventIds.RERUN_IDS) EventRunType.RERUN else EventRunType.FIRST
            val key = EventKey(EventIds.eventIdOf(id), runType)
            return rows.filter { it.kind == ScheduleKind.EVENT && it.eventKey == key }.minOfOrNull { it.span.start }
        }
        val students = anchor.pickupStudents?.toSet() ?: return null
        val pickups = rows.filter { it.kind == ScheduleKind.PICKUP && it.spanOrNull != null }
        val derived =
            pickups.filter { r ->
                r.state == ForecastState.FORECAST &&
                    r.jpStart?.let { Duration.between(japan.span.start, it).abs() <= EVENT_PICKUP_WINDOW } == true
            }
        val later = pickups.filter { it.span.start > japan.span.start }
        // Later, an exact start wins over an earlier one that also holds an unrelated banner.
        return firstHolding(derived) { it.containsAll(students) }
            ?: firstHolding(later) { it == students }
            ?: firstHolding(later) { it.containsAll(students) }
    }

    /** The first start whose pickup rows' students together pass [holds]. */
    private fun firstHolding(
        pickups: List<Row>,
        holds: (Set<Int>) -> Boolean,
    ): Instant? =
        pickups
            .groupBy { it.span.start }
            .toSortedMap()
            .entries
            .firstOrNull { (_, rs) -> holds(rs.flatMap { r -> r.students.map { it.studentId } }.toSet()) }
            ?.key

    /** Main story chapters pair by part, volume, chapter and half with the Japan items of Japan notices (4.1). */
    private fun mainStory() {
        val kind = ScheduleKind.MAIN_STORY
        // A date not from an official notice neither sets the lag nor makes a forecast (main story plan 3).
        val japan =
            jp.filter { it.kind == kind && !ScheduleDraftCheck.isUnofficial(it.sourceUrl) }.map {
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
                    japan.firstOrNull { sameChapter(it.details, entry.details) },
                    Mode.FIXED_ONLY,
                )
            }
        val pairing = pairKind(kind, japan, korea, ::sameChapter, null)
        forecasts(kind, pairing) { j, lag -> Row.forecast(kind, j.span.shifted(lag), j.span.start, j.details) }
    }

    private fun sameChapter(
        a: ScheduleDetails,
        b: ScheduleDetails,
    ): Boolean = a is MainStoryDetails && b is MainStoryDetails && a.pairsWith(b)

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
            // An entry may leave the ID out; the record's is the round's (spec 8).
            row.sourceId = raidId(details)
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
        val jpRuns = jp.filter { it.kind == ScheduleKind.RECOLLECT }
        for (obs in jpRecords) {
            val details = obs.details as PickupDetails
            details.studentIds
                .filterNot { id -> inRun(id, obs.span, jpRuns) }
                .forEach { japan += JRound(it to details.runType, obs.span, details, source = obs) }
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
        val runs = kr.filter { it.kind == ScheduleKind.RECOLLECT }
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
                    entries.any { id in (it.details as PickupDetails).studentIds && it.span.overlaps(span) } ||
                        inRun(id, span, runs)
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
        for ((k, j) in pairing.pairs) {
            val (id, runType) = k.group as Pair<*, *>
            pickupJapanStarts[PickupStudent(id as Int, runType as PickupRunType) to k.start] = j.span.start
        }
        logDroppedPickups(japan, pairing, base)
        val lag = lagOf(kind) ?: return
        val japanRuns = input.events.filter { it.jp != null }
        for (rounds in pairing.upcoming.groupBy { it.source }.values) {
            val span = rounds.first().span
            val students =
                rounds.map {
                    PickupStudent((it.group as Pair<*, *>).first as Int, (it.details as PickupDetails).runType)
                }
            val run = nearestWithinHour(span.start, japanRuns) { it.jp!!.start }
            val binding = run?.let { Binding.JapanRun(it.key) } ?: Binding.None
            rows += Row.pickup(ForecastState.FORECAST, span.shifted(lag), span.start, students, binding)
        }
    }

    /**
     * SchaleDB lists a 리콜렉트 or 앙코르 run as a pickup of every candidate, so a run entry takes
     * its candidates off the overlapping pickup records of its region, student by student (plan 4.8).
     */
    private fun inRun(
        id: Int,
        span: Span,
        runs: List<StoredEntry>,
    ): Boolean = runs.any { id in (it.details as RecollectDetails).studentIds && it.span.overlaps(span) }

    /**
     * 리콜렉트 and 앙코르 runs (plan 4.8): a whole run pairs with Japan's by order and mode, the
     * first pair within 30 days of the event lag and each later one of the last pair's, so an older
     * Japan run never takes Korea's first. A forecast takes the event lag, not the kind's own, and
     * keeps the Japan length.
     */
    private fun recollects() {
        val kind = ScheduleKind.RECOLLECT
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
                KRound(Unit, entry.span.start, entry.details, null, Mode.ORDER)
            }
        val sameMode = { a: ScheduleDetails, b: ScheduleDetails ->
            (a as RecollectDetails).mode ==
                (b as RecollectDetails).mode
        }
        val pairing = pairKind(kind, japan, korea, sameMode, RecordRules(null))
        pairing?.pairs?.forEach { (k, j) ->
            runJapanStarts[(k.details as RecollectDetails).mode to k.start] = j.span.start
        }
        val lag = borrowed ?: return
        pairing?.upcoming?.forEach { rows += Row.forecast(kind, it.span.shifted(lag), it.span.start, it.details) }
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
     * The time attacks SchaleDB has made public only in Japan with no Japan date (4.3 "Items with no
     * Japan date"): one fallback line, judged by SchaleDB's list and not by the record. One leaves
     * once anything of ours names it: a Japan or global record, or a confirmed or Japan entry with
     * its ID. Shown when the kind is hidden too: the bound does not depend on the order. By ID.
     */
    private fun japanOnlyTimeAttacks() {
        val kind = ScheduleKind.TIME_ATTACK
        val known =
            (input.jpObservations + input.globalObservations)
                .filter { it.kind == kind }
                .map { it.details } + input.entries.filter { it.kind == kind }.map { it.details }
        val named = known.mapNotNull { raidId(it) }.toSet()
        val drills = input.japanOnlyTimeAttacks.filter { it.timeAttackId !in named }.sortedBy { it.timeAttackId }
        if (drills.isEmpty()) return
        val by = fallbackBound(kind) ?: return
        rows += Row(ForecastState.FORECAST, kind, null, false, null, null, startsBy = by, drills = drills)
    }

    /**
     * The fallback line of the Japan-only students that no pickup of ours names (4.3, 4.1 "Not
     * overlapping with new students"): a student in any pickup record or entry is that pickup's, and
     * a welfare student is its event's.
     */
    private fun japanOnlyStudents() {
        val named =
            (input.jpObservations + input.globalObservations)
                .filter { it.kind == ScheduleKind.PICKUP }
                .map { it.details } + input.entries.filter { it.kind == ScheduleKind.PICKUP }.map { it.details }
        val ids = named.flatMap { (it as PickupDetails).studentIds }.toSet() + input.welfareEvents.keys
        val students = input.japanOnlyStudents.filterNot { it in ids }.map { PickupStudent(it, PickupRunType.FIRST) }
        if (students.isEmpty()) return
        val by = fallbackBound(ScheduleKind.PICKUP) ?: return
        rows +=
            Row(
                ForecastState.FORECAST,
                ScheduleKind.PICKUP,
                null,
                false,
                null,
                null,
                students.toMutableList(),
                startsBy = by,
            )
    }

    /**
     * A fallback line's bound (4.3): such an item opened in Japan before the first day of the record,
     * so its Korean start is before that day plus the kind's lag. Null without a record or a lag.
     */
    private fun fallbackBound(kind: ScheduleKind): Instant? {
        val first = input.firstRecordDay?.atStartOfDay()?.toInstant(KST) ?: return null
        return lagOf(kind)?.let { first + it }
    }

    // -----------------------------------------------------------------------------------------
    // Pairing
    // -----------------------------------------------------------------------------------------

    /**
     * Pairs [korea] with [japan], each [JRound.group] apart, in Korea's start order. Null when the
     * kind is hidden (4.5); otherwise the Japan rounds to forecast and those without a date, and the
     * pairs it made.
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
        val pairs = mutableListOf<Pair<KRound, JRound>>()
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
                pairs += k to j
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
                // to Korea. What opened before it is forecast too, unless Korea may have had it
                // (4.1 "A Japan date always gives a Korean date", 4.5 "Already in Korea").
                val base = rules?.baseStart
                val lag = lagOf(kind)
                rounds.filterNot { it in paired }.forEach {
                    if (base == null || it.fromEntry || it.span.start >= base) {
                        upcoming += it
                    } else if (lag != null && !alreadyInKorea(it, it.span.start + lag, korea, sameCells)) {
                        upcoming += it
                    }
                }
            }
        }
        return Pairing(upcoming, leftOut, pairs)
    }

    /** Adds [kind]'s forecasts; none when it has no lag to use. */
    private fun forecasts(
        kind: ScheduleKind,
        pairing: Pairing?,
        row: (JRound, Duration) -> Row,
    ) {
        if (pairing == null) return
        val lag = lagOf(kind) ?: return
        pairing.upcoming.forEach { rows += row(it, lag) }
    }

    /**
     * A forecast from a Japan round before the base date that Korea may already have had (4.5
     * "Already in Korea", steps 2 and 3): a Korean round of the same cells starts within 30 days of
     * [start], or [start] is before the first day of the record. Step 1 (ended) is [place]'s.
     */
    private fun alreadyInKorea(
        j: JRound,
        start: Instant,
        korea: List<KRound>,
        sameCells: (ScheduleDetails, ScheduleDetails) -> Boolean,
    ): Boolean {
        val first = input.firstRecordDay?.atStartOfDay()?.toInstant(KST)
        if (first != null && start < first) return true
        return korea.any {
            it.group == j.group && sameCells(it.details, j.details) &&
                Duration.between(it.start, start).abs() <= LAG_TOLERANCE
        }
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

    /** An event row with the welfare students its event gives away (plan 4.3); other rows as they are. */
    private fun withWelfare(item: ForecastItem): ForecastItem {
        val event = item.details as? EventDetails ?: return item
        val eventId = event.eventId ?: return item
        val runType = if (event.runType == EventRunType.FIRST) PickupRunType.FIRST else PickupRunType.RERUN
        val students =
            input.welfareEvents
                .filterValues { it == eventId }
                .keys
                .sorted()
                .map { PickupStudent(it, runType) }
        return if (students.isEmpty()) item else item.copy(welfareStudents = students)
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
                    compareBy<Row> { row -> ONGOING_ORDER.indexOfFirst { row.kind in it } }
                        .thenBy { it.span.end == null }
                        .thenBy { it.span.end }
                        .thenByDescending { if (it.span.end == null) it.span.start else Instant.MIN }
                        .thenBy { it.kind.ordinal },
                )
        val upcoming =
            kept
                .filter { it.group == ForecastGroup.UPCOMING }
                .sortedWith(
                    compareBy<Row> { !it.late }
                        .thenBy { it.placedAt }
                        .thenBy { it.kind != ScheduleKind.EVENT }
                        .thenBy { it.kind.ordinal }
                        .thenBy { it.state.ordinal },
                )
        return (mergePickups(ongoing) + mergePickups(upcoming)).map { withWelfare(it.item()) }
    }

    /** Sets the group and lateness of [row]; false when it is not shown (ended, or past 14 days). */
    private fun place(row: Row): Boolean {
        // A fallback line leaves 30 days after its bound, not 14 after a start (4.3, section 5).
        row.startsBy?.let { by ->
            if (now >= by + LAG_TOLERANCE) return false
            row.group = ForecastGroup.UPCOMING
            row.late = now >= by
            return true
        }
        val span = row.span
        // A confirmed 전술 대회 season without an end runs until the next one starts (2026-12-22 3.3).
        val open = row.state == ForecastState.CONFIRMED && row.kind == ScheduleKind.TACTICAL_CHALLENGE
        val gone = span.end?.let { now >= it } ?: (!open && now >= span.start + Duration.ofDays(DAYS_14))
        if (gone) return false
        val started = span.start <= now
        row.group =
            if (row.state == ForecastState.CONFIRMED && started) ForecastGroup.ONGOING else ForecastGroup.UPCOMING
        row.late = (row.state == ForecastState.FORECAST && started) || row.endLate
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
        /** The unpaired rounds of the groups whose order broke ([wholeKind] false only). */
        val leftOut: List<JRound> = emptyList(),
        /** Every pair made, each Korean round with its Japan round. */
        val pairs: List<Pair<KRound, JRound>> = emptyList(),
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
        /** Null only for a fallback line. */
        val spanOrNull: Span?,
        val afterMaintenance: Boolean,
        val jpStart: Instant?,
        val details: ScheduleDetails?,
        val students: MutableList<PickupStudent> = mutableListOf(),
        val eventKey: EventKey? = null,
        val sourceUrl: String? = null,
        /** A fallback line's bound (4.3). */
        val startsBy: Instant? = null,
        /** A drill fallback line's drills. */
        val drills: List<TimeAttackDetails> = emptyList(),
    ) {
        var season: Int? = null

        /** A Korean 전술 대회 season whose end is the predicted next season's start (2026-12-22 3.3). */
        var endForecast = false

        /** An open 전술 대회 season whose predicted next start has passed: shown as [late]. */
        var endLate = false

        /** A Korean assault round from the season list: [season] is its Global number, if any. */
        var fromSeason = false

        /** A multi floor raid or drill round's source ID when the details lack it (its record's). */
        var sourceId: Int? = null
        val span: Span get() = spanOrNull!!

        /** Where the row sits in 다가오는 일정: its start, or a fallback line's bound. */
        val placedAt: Instant get() = spanOrNull?.start ?: startsBy!!
        var binding: Binding = Binding.None
        lateinit var group: ForecastGroup
        var late = false
        val pickups = mutableListOf<Row>()

        fun samePickup(other: Row): Boolean =
            startsBy == null && other.startsBy == null &&
                group == other.group && state == other.state && span == other.span &&
                afterMaintenance == other.afterMaintenance && jpStart == other.jpStart && late == other.late

        fun item(): ForecastItem =
            ForecastItem(
                group = group,
                state = state,
                kind = kind,
                span = spanOrNull,
                afterMaintenance = afterMaintenance,
                jpStart = jpStart,
                late = late,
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
                startsBy = startsBy,
                timeAttacks = drills,
                season = season,
                endForecast = endForecast,
                sourceUrl = sourceUrl,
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
                            candidates(details)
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
            ) = Row(
                ForecastState.FORECAST,
                kind,
                span,
                false,
                jpStart,
                details,
                candidates(details),
                eventKey = eventKey,
            )

            /** A 리콜렉트 or 앙코르 run's candidates, in the notice's order, as reruns (plan 4.8); else none. */
            private fun candidates(details: ScheduleDetails): MutableList<PickupStudent> =
                (details as? RecollectDetails)
                    ?.studentIds
                    ?.map { PickupStudent(it, PickupRunType.RERUN) }
                    .orEmpty()
                    .toMutableList()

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
        /**
         * Kinds that are only ever confirmed Korean rows, shown as entered (4.1; home plan 3a). 전술
         * 대회 left it for its predicted row (plan 2026-12-22 3.4): [tacticalChallenges].
         */
        val CONFIRMED_ONLY = setOf(ScheduleKind.OTHER, ScheduleKind.MAINTENANCE)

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

/** A fixed round a season count starts from (spec 8). */
private data class Anchor(
    val id: Int,
    val season: Int,
    /** For an ID that returns: the anchor round starts within [fold] of this. */
    val near: Instant?,
    /** Rows of one ID starting within this of the round's first are one round. */
    val fold: Duration,
)

/**
 * The 진행 중 kind tiers, top first (plan section 5, user 2026-12-22): inside a tier, ending soonest
 * first, then no end, newest start first. 기타 last is provisional. 점검 and 전술 대회 go with it: the
 * 미래시 draws neither, and the home finds them by kind, not by place.
 */
private val ONGOING_ORDER: List<Set<ScheduleKind>> =
    listOf(
        setOf(ScheduleKind.EVENT),
        setOf(ScheduleKind.PICKUP),
        setOf(ScheduleKind.RECOLLECT),
        setOf(ScheduleKind.MAIN_STORY),
        setOf(ScheduleKind.TOTAL_ASSAULT, ScheduleKind.GRAND_ASSAULT),
        setOf(ScheduleKind.TIME_ATTACK),
        setOf(ScheduleKind.MULTI_FLOOR_RAID),
        setOf(ScheduleKind.OTHER, ScheduleKind.MAINTENANCE, ScheduleKind.TACTICAL_CHALLENGE),
    )

/** 제약해제결전 30 = ID 1000002 (호크마) opened in Korea on 2026-12-09 (spec 8). */
private val MULTI_FLOOR_RAID_ANCHOR =
    Anchor(1000002, 30, Instant.parse("2026-12-08T15:00:00Z"), Duration.ofDays(14))
