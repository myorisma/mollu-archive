package mollu.archive.schedule

import mollu.archive.basedata.Region
import org.slf4j.LoggerFactory
import java.time.Duration
import java.time.Instant
import java.util.concurrent.ConcurrentHashMap

/** One server's run of a 제약해제결전 or 종합전술시험 round. */
data class FloorDrillRun(
    val span: Span,
    val details: ScheduleDetails,
    /** A Korean run the 미래시 predicts. */
    val forecast: Boolean = false,
    /** Its dates come from an official entry. */
    val fromEntry: Boolean = false,
)

/** One season of the boss page (design standard 88.15): the two servers' runs of one round. */
data class FloorDrillSeason(
    /** Null for a round that cannot be counted (「—」). */
    val season: Int?,
    val jp: FloorDrillRun?,
    val kr: FloorDrillRun?,
) {
    /** The Korean run's facts, else the Japanese run's. */
    val details: ScheduleDetails get() = (kr ?: jp)!!.details
    val raidId: Int? get() = ForecastCalculator.raidId(details)
}

/**
 * The seasons of the 제약해제결전 and 종합전술시험 boss pages (plan 2026-12-28-boss-pages-floor-drill,
 * section 5), from our own rows: per server the entries and the records of what was open, an entry
 * and a record of one round being one run (as in the 미래시), plus the 미래시's predicted Korean runs.
 * Newest first ([newestFirst]). Pure, as [ForecastCalculator].
 */
class FloorDrillSeasons(
    private val input: ForecastInput,
    /** The 미래시's items ([ForecastCalculator]); only the predicted runs of the kind are read. */
    private val forecast: List<ForecastItem>,
) {
    private val log = LoggerFactory.getLogger(javaClass)

    /** 종합전술시험: one season per drill ID, numbered by the ID (spec 8); a run with no ID stands alone. */
    fun drills(): List<FloorDrillSeason> {
        val kind = ScheduleKind.TIME_ATTACK
        val kr = runs(kind, Region.GLOBAL) + predicted(kind).map { it.first }
        val jp = runs(kind, Region.JP)
        val ids = (kr + jp).mapNotNull { ForecastCalculator.raidId(it.details) }.toSortedSet()
        val numbered =
            ids.map { id ->
                fun of(list: List<FloorDrillRun>) = list.firstOrNull { ForecastCalculator.raidId(it.details) == id }
                FloorDrillSeason(id, of(jp), of(kr))
            }
        val unnumbered =
            (jp.map { FloorDrillSeason(null, it, null) } + kr.map { FloorDrillSeason(null, null, it) })
                .filter { it.raidId == null }
        return newestFirst(numbered + unnumbered)
    }

    /**
     * 제약해제결전: each server counted on its own from its round 30, forward and back, one per round
     * with a known ID in order of start (a run with no ID has no number). Korea from round 30 on
     * counts as the 미래시 does, so both give one number; back from it, and for Japan, a gap of more
     * than [MAX_GAP] between a round's end and the next start stops the count there. The runs of one
     * number are one season when their IDs are equal; if not, the Japanese run and those beyond it,
     * seen from round 30, have no number and no pair. A predicted Korean run keeps the 미래시's number.
     */
    fun multiFloorRaids(): List<FloorDrillSeason> {
        val kind = ScheduleKind.MULTI_FLOOR_RAID
        val kr = counted(runs(kind, Region.GLOBAL), KR_ANCHOR, gapForward = false)
        val predicted = predicted(kind)
        val jp = counted(runs(kind, Region.JP), JP_ANCHOR, gapForward = true).toMutableList()
        val krByNumber = (kr + predicted).mapNotNull { (run, n) -> n?.let { it to run } }.toMap()
        val mismatched =
            jp.mapNotNull { (run, n) ->
                val partner = n?.let { krByNumber[it] } ?: return@mapNotNull null
                n.takeIf { ForecastCalculator.raidId(partner.details) != ForecastCalculator.raidId(run.details) }
            }
        if (mismatched.isNotEmpty()) {
            // Once per process and mismatch, not on every page view.
            if (WARNED.add(mismatched)) {
                log.warn(
                    "제약해제결전: the Japanese and Korean rounds {} have other IDs; not paired from there",
                    mismatched,
                )
            }
            val above = mismatched.filter { it >= ANCHOR_SEASON }.minOrNull()
            val below = mismatched.filter { it < ANCHOR_SEASON }.maxOrNull()
            jp.replaceAll { (run, n) ->
                run to n?.takeUnless { (above != null && it >= above) || (below != null && it <= below) }
            }
        }
        val jpByNumber = jp.mapNotNull { (run, n) -> n?.let { it to run } }.toMap()
        val seasons =
            (kr + predicted).map { (run, n) -> FloorDrillSeason(n, n?.let { jpByNumber[it] }, run) } +
                jp.filter { (_, n) -> n == null || n !in krByNumber }.map { (run, n) -> FloorDrillSeason(n, run, null) }
        return newestFirst(seasons)
    }

    /**
     * One server's confirmed runs of [kind] by start: an entry and a record of one round are one run
     * (the entry's dates shown, the record's facts), and runs of one ID starting within [FOLD] of
     * each other are one round (a record whose start moved).
     */
    private fun runs(
        kind: ScheduleKind,
        region: Region,
    ): List<FloorDrillRun> {
        val records =
            (
                if (region ==
                    Region.JP
                ) {
                    input.jpObservations
                } else {
                    input.globalObservations
                }
            ).filter { it.kind == kind }
        val entryRegion = if (region == Region.JP) EntryRegion.JP else EntryRegion.KR
        val entries = input.entries.filter { it.kind == kind && it.region == entryRegion }
        val runs =
            ForecastCalculator
                .merged(records, entries)
                .map { (obs, entry) ->
                    FloorDrillRun(entry?.span ?: obs!!.span, obs?.details ?: entry!!.details, fromEntry = entry != null)
                }.sortedBy { it.span.start }
        val out = mutableListOf<FloorDrillRun>()
        // Each round's first start: the fold counts from it, as the 미래시 does, not from shown dates.
        val firsts = mutableListOf<Instant>()
        for (run in runs) {
            val id = ForecastCalculator.raidId(run.details)
            val at =
                out.indices.lastOrNull {
                    id != null && ForecastCalculator.raidId(out[it].details) == id &&
                        Duration.between(firsts[it], run.span.start) <= FOLD
                } ?: -1
            if (at < 0) {
                out += run
                firsts += run.span.start
            } else {
                // An entry's dates win; between records, the first start and the latest known end.
                val same = out[at]
                val end = listOfNotNull(same.span.end, run.span.end).maxOrNull()
                out[at] =
                    when {
                        same.fromEntry -> same
                        run.fromEntry -> run.copy(details = same.details)
                        else -> same.copy(span = Span(same.span.start, end))
                    }
            }
        }
        return out
    }

    /** The 미래시's predicted Korean runs of [kind], with its season numbers. */
    private fun predicted(kind: ScheduleKind): List<Pair<FloorDrillRun, Int?>> =
        forecast
            .filter { it.kind == kind && it.state == ForecastState.FORECAST && it.span != null && it.details != null }
            .map { FloorDrillRun(it.span!!, it.details!!, forecast = true) to it.season }

    private fun counted(
        runs: List<FloorDrillRun>,
        anchor: Pair<Int, Instant>,
        gapForward: Boolean,
    ): List<Pair<FloorDrillRun, Int?>> {
        val at =
            runs.indexOfFirst {
                ForecastCalculator.raidId(it.details) == anchor.first &&
                    Duration.between(anchor.second, it.span.start).abs() <= FOLD
            }
        if (at < 0) return runs.map { it to null }
        val numbers = arrayOfNulls<Int>(runs.size)
        numbers[at] = ANCHOR_SEASON

        fun joined(
            earlier: FloorDrillRun,
            later: FloorDrillRun,
        ) = earlier.span.end.let { it == null || Duration.between(it, later.span.start) <= MAX_GAP }

        fun counts(run: FloorDrillRun) = ForecastCalculator.raidId(run.details) != null
        var last = runs[at]
        var number = ANCHOR_SEASON
        for (i in at + 1 until runs.size) {
            if (!counts(runs[i])) continue
            if (gapForward && !joined(last, runs[i])) break
            number += 1
            numbers[i] = number
            last = runs[i]
        }
        last = runs[at]
        number = ANCHOR_SEASON
        for (i in at - 1 downTo 0) {
            if (!counts(runs[i])) continue
            if (!joined(runs[i], last) || number - 1 < 1) break
            number -= 1
            numbers[i] = number
            last = runs[i]
        }
        return runs.mapIndexed { i, run -> run to numbers[i] }
    }

    /**
     * Newest first by start, Korean else Japanese (a predicted Korean run is Korean); on one start
     * a season with a number first, then the bigger number (design standard 88.15).
     */
    private fun newestFirst(seasons: List<FloorDrillSeason>) =
        seasons.sortedWith(
            compareByDescending<FloorDrillSeason> { (it.kr ?: it.jp)!!.span.start }
                .thenBy { it.season == null }
                .thenByDescending { it.season },
        )

    private companion object {
        const val ANCHOR_SEASON = 30

        /** The mismatches already logged. */
        val WARNED: MutableSet<List<Int>> = ConcurrentHashMap.newKeySet()
        val FOLD: Duration = Duration.ofDays(14)
        val MAX_GAP: Duration = Duration.ofDays(7)

        /** Round 30, ID 1000002: Korea 2026-12-09, Japan 2026-08-27 (plan section 5). */
        val KR_ANCHOR = 1000002 to Instant.parse("2026-12-08T15:00:00Z")
        val JP_ANCHOR = 1000002 to Instant.parse("2026-08-26T15:00:00Z")
    }
}
