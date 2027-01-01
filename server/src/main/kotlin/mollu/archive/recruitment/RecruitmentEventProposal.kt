package mollu.archive.recruitment

import mollu.archive.basedata.ImportResult
import mollu.archive.basedata.Region
import mollu.archive.event.EventReviewedEnds
import mollu.archive.jooq.tables.references.GAME_EVENTS
import mollu.archive.jooq.tables.references.STUDENTS
import mollu.archive.schedule.EventIds
import mollu.archive.schedule.KST
import mollu.archive.tactic.document.CodeValue
import org.jooq.DSLContext
import org.slf4j.LoggerFactory
import org.springframework.beans.factory.annotation.Value
import org.springframework.core.io.DefaultResourceLoader
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import java.nio.file.Path
import java.time.Instant
import java.time.OffsetDateTime
import java.time.format.DateTimeFormatter
import kotlin.io.path.createParentDirectories
import kotlin.io.path.writeLines

/** One Korean event run: its own ID (a rerun 10000 + the event ID), name and Korean period (end null: no end). */
data class EventRun(
    val eventId: Int,
    val name: String?,
    val startsAt: Instant,
    val endsAt: Instant?,
)

/** How the proposal was reached (old rule and banner pictures plan 4.3). */
enum class EventMatchRule(
    override val code: String,
) : CodeValue {
    /** One run holds the banner's start day. */
    ONE("one"),

    /** Several hold it; the one that starts that day. */
    SAME_DAY_START("sameDayStart"),

    /** Several hold it and not exactly one starts that day: left empty for the reviewer. */
    AMBIGUOUS("ambiguous"),

    /** No run holds it (a banner outside any event). */
    NONE("none"),
}

/** Why a proposal line needs a manual check against its notice; [label] is what the review list shows. */
enum class EventMatchCheck(
    val label: String,
) {
    /** A candidate run has no end (SchaleDB's "no end"): it is a candidate only by its first two weeks. */
    NO_END("종료일 없음"),
}

/**
 * The proposed run (null: none), every run that holds the banner's start day, earliest first, and the
 * manual checks the line needs.
 */
data class EventMatch(
    val eventId: Int?,
    val rule: EventMatchRule,
    val candidates: List<EventRun>,
    val checks: List<EventMatchCheck> = emptyList(),
)

/**
 * The rule of plan 4.3 (AI pick): a banner's event is the run whose Korean period holds the banner's
 * start, by KST day. A run holds the day only if it ends on a later day: on a change day the old run
 * ends that morning and the banner starts with the new run, so the old run is out. A run with no end
 * holds only the days within [NO_END_DAYS] of its start, and the line gets [EventMatchCheck.NO_END].
 * Of several runs that hold the day, the one that starts that day wins.
 */
object RecruitmentEventMatch {
    /** Events normally run about two weeks. */
    const val NO_END_DAYS = 14L

    fun propose(
        start: Instant,
        runs: List<EventRun>,
    ): EventMatch {
        val day = start.atOffset(KST).toLocalDate()
        val holding =
            runs
                .filter {
                    val startDay = it.startsAt.atOffset(KST).toLocalDate()
                    val endDay = it.endsAt?.atOffset(KST)?.toLocalDate() ?: startDay.plusDays(NO_END_DAYS)
                    !day.isBefore(startDay) && day.isBefore(endDay)
                }.sortedWith(compareBy({ it.startsAt }, { it.eventId }))
        val checks = listOfNotNull(EventMatchCheck.NO_END.takeIf { holding.any { it.endsAt == null } })
        if (holding.isEmpty()) return EventMatch(null, EventMatchRule.NONE, holding)
        if (holding.size == 1) return EventMatch(holding.single().eventId, EventMatchRule.ONE, holding, checks)
        val startingThatDay = holding.filter { it.startsAt.atOffset(KST).toLocalDate() == day }
        return if (startingThatDay.size == 1) {
            EventMatch(startingThatDay.single().eventId, EventMatchRule.SAME_DAY_START, holding, checks)
        } else {
            EventMatch(null, EventMatchRule.AMBIGUOUS, holding, checks)
        }
    }
}

/** `GET /admin/recruitment/banners/event-proposal`: the run proposed for a new banner (plan 4.3). */
data class AdminRecruitmentEventProposal(
    /** The proposed run's own ID; null when no run, or not exactly one, fits. The person confirms it. */
    val eventId: Int?,
    val rule: EventMatchRule,
    /** Every Korean run that holds the banner's start day, earliest start first. */
    val candidates: List<EventRun>,
)

/**
 * Banner to event proposals (old rule and banner pictures plan 4.3, R0): the admin's proposal for a
 * new banner, and the one-off list of every banner in the banner file for the person who checks each
 * line against its notice. Proposes only: nothing is written to the banners or the file.
 */
@Service
class RecruitmentEventProposal(
    private val dsl: DSLContext,
    @Value("\${mollu.recruitment.proposal-file:storage/recruitment-event-proposal.md}")
    private val proposalFile: String,
) {
    private val log = LoggerFactory.getLogger(javaClass)

    /** The Korean runs of `game_events`: first and rerun runs with a Korean period. */
    @Transactional(readOnly = true)
    fun runs(): List<EventRun> =
        dsl
            .select(
                GAME_EVENTS.EVENT_ID,
                GAME_EVENTS.RUN_TYPE,
                GAME_EVENTS.NAME,
                GAME_EVENTS.GLOBAL_STARTS_AT,
                GAME_EVENTS.GLOBAL_ENDS_AT,
            ).from(GAME_EVENTS)
            .where(GAME_EVENTS.RUN_TYPE.`in`(FIRST, RERUN), GAME_EVENTS.GLOBAL_STARTS_AT.isNotNull)
            .fetch { r ->
                val id = r.value1()!!
                EventRun(
                    eventId = if (r.value2() == RERUN) id + EventIds.RERUN_ID_OFFSET else id,
                    name = r.value3(),
                    startsAt = r.value4()!!.toInstant(),
                    // The import stores SchaleDB's "no end" as null; an older row may still hold the far-off close.
                    // Either reads as no end, or as the reviewed end when the list has one.
                    endsAt = EventReviewedEnds.endOf(id, r.value2()!!, Region.GLOBAL, r.value5()?.toInstant()),
                )
            }

    fun propose(startsAt: OffsetDateTime): AdminRecruitmentEventProposal =
        RecruitmentEventMatch.propose(startsAt.toInstant(), runs()).let {
            AdminRecruitmentEventProposal(it.eventId, it.rule, it.candidates)
        }

    /** The CLI (`propose-recruitment-events`): the list of the shipped banner file. Exit 0 when written. */
    fun run(): Int {
        val rows =
            try {
                RecruitmentBannerImport
                    .parse(
                        DefaultResourceLoader()
                            .getResource(
                                RecruitmentBannerImport.LOCATION,
                            ).inputStream
                            .use { it.readBytes() },
                    ).banners
            } catch (e: Exception) {
                log.error("Recruitment banner file cannot be read: {}", e.message)
                return ImportResult.EXIT_FAILED
            }
        val counts = write(rows, Path.of(proposalFile))
        log.info("Recruitment event proposal written to {}: {}", proposalFile, counts)
        return 0
    }

    /** Writes one line per banner with its evidence; returns how many lines took each rule. */
    fun write(
        rows: List<RecruitmentBannerRow>,
        out: Path,
    ): Map<EventMatchRule, Int> {
        val runs = runs()
        val names =
            dsl
                .select(STUDENTS.ID, STUDENTS.NAME)
                .from(STUDENTS)
                .where(STUDENTS.ID.`in`(rows.flatMap { it.students }.toSet()))
                .fetchMap(STUDENTS.ID, STUDENTS.NAME)
        val matches = rows.map { RecruitmentEventMatch.propose(it.start.toInstant(), runs) }
        val counts = matches.groupingBy { it.rule }.eachCount()
        val lines =
            listOf(
                "# Recruitment banner to event proposal (old rule and banner pictures plan 4.3)",
                "",
                "Proposed only. Check each line against its notice: set no event when the notice names none, " +
                    "or another run when it names a different one; the reviewed value wins. Write run IDs into " +
                    "recruitment-banners.json only after that review.",
                "",
                "Rule: the Korean run (first or rerun, a rerun under 10000 + its event ID) whose period holds the " +
                    "banner's start, by KST day (a run ending that day does not hold it); of several, the run " +
                    "that starts that day; otherwise empty. A run with no end holds only its first " +
                    "${RecruitmentEventMatch.NO_END_DAYS} days, and its lines say check: " +
                    "${EventMatchCheck.NO_END.label}.",
                "",
                "- Banners: ${rows.size}; Korean runs read: ${runs.size}",
                EventMatchRule.entries.joinToString("; ", prefix = "- ") { "${it.code}: ${counts[it] ?: 0}" },
                "",
                "| # | start (KST) | type | 복각 | students | notice | proposed | run name | rule | candidates and notes |",
                "|---|---|---|---|---|---|---|---|---|---|",
            ) +
                rows.zip(matches).mapIndexed { i, (row, match) ->
                    val proposed = match.candidates.firstOrNull { it.eventId == match.eventId }
                    listOf(
                        "${i + 1}",
                        time(row.start.toInstant()),
                        row.type.code,
                        if (row.rerun) "yes" else "no",
                        row.students.joinToString(", ") { "$it ${names[it] ?: "?"}" },
                        "[${THREAD.find(row.source)?.groupValues?.get(1) ?: "notice"}](${row.source})",
                        proposed?.eventId?.toString() ?: "—",
                        proposed?.let { it.name ?: "?" } ?: "—",
                        match.rule.code,
                        evidence(row, match, proposed),
                    ).joinToString(" | ", prefix = "| ", postfix = " |")
                }
        out.createParentDirectories()
        out.writeLines(lines)
        return counts
    }

    private fun evidence(
        row: RecruitmentBannerRow,
        match: EventMatch,
        proposed: EventRun?,
    ): String {
        val notes =
            match.candidates
                .map {
                    val end = it.endsAt?.let(::time) ?: "no end"
                    "${it.eventId} ${it.name ?: "?"} (${time(it.startsAt)} – $end)"
                }.toMutableList()
        notes += match.checks.map { "check: ${it.label}" }
        if (proposed != null) {
            val rerunRun = proposed.eventId in EventIds.RERUN_IDS
            if (row.rerun && !rerunRun) notes += "marked 복각, but the run is a first run"
            if (!row.rerun && rerunRun) notes += "not marked 복각, but the run is a rerun"
        }
        return notes.joinToString("; ").ifEmpty { "—" }
    }

    private fun time(at: Instant) = at.atOffset(KST).format(TIME)

    private companion object {
        const val FIRST = "first"
        const val RERUN = "rerun"
        val TIME: DateTimeFormatter = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm")
        val THREAD = Regex("[?&]thread=(\\d+)")
    }
}
