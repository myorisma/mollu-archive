package mollu.archive.schedule

import mollu.archive.basedata.ArmorType
import mollu.archive.basedata.Region
import mollu.archive.basedata.Terrain
import mollu.archive.basedata.codeOf
import mollu.archive.event.EventReviewedEnds
import mollu.archive.jooq.tables.references.FORECAST_BASELINES
import mollu.archive.jooq.tables.references.GAME_EVENTS
import mollu.archive.jooq.tables.references.IMPORT_RUNS
import mollu.archive.jooq.tables.references.JP_ONLY_TIME_ATTACKS
import mollu.archive.jooq.tables.references.SCHEDULE_ENTRIES
import mollu.archive.jooq.tables.references.SEASONS
import mollu.archive.jooq.tables.references.SEASON_ARMOR_TYPES
import mollu.archive.jooq.tables.references.STUDENTS
import org.jooq.DSLContext
import org.jooq.impl.DSL
import org.slf4j.LoggerFactory
import java.time.Instant
import java.time.LocalDate
import java.time.OffsetDateTime

/**
 * Reads what the forecast needs ([ForecastInput]) from the stored schedule, the seasons and the
 * students. Run it inside one read-only transaction so every table is read at the same moment.
 */
class ForecastSource(
    private val dsl: DSLContext,
) {
    private val log = LoggerFactory.getLogger(javaClass)

    fun read(now: Instant): ForecastInput {
        val observations = ScheduleObservations(dsl)
        return ForecastInput(
            now = now,
            events = events(),
            seasons = seasons(),
            jpObservations = observations.read(Region.JP),
            globalObservations = observations.read(Region.GLOBAL),
            entries = entries(),
            backfillFrom = backfillFrom(),
            firstRecordDay = ScheduleBaselines(dsl).firstRecordedDay(),
            japanOnlyStudents =
                dsl
                    .select(STUDENTS.ID)
                    .from(STUDENTS)
                    .where(STUDENTS.RELEASED_JP.isTrue.and(STUDENTS.RELEASED_GLOBAL.isFalse))
                    .orderBy(STUDENTS.ID)
                    .fetch { it.value1()!! },
            japanOnlyTimeAttacks = japanOnlyTimeAttacks(),
            welfareEvents =
                dsl
                    .select(STUDENTS.ID, STUDENTS.WELFARE_EVENT_ID)
                    .from(STUDENTS)
                    .where(STUDENTS.WELFARE_EVENT_ID.isNotNull)
                    .fetch()
                    .associate { it.value1()!! to it.value2()!! },
        )
    }

    /** `jp_only_time_attacks` by ID; a row whose details do not read is skipped with an ERROR. */
    private fun japanOnlyTimeAttacks(): List<TimeAttackDetails> =
        dsl
            .selectFrom(JP_ONLY_TIME_ATTACKS)
            .orderBy(JP_ONLY_TIME_ATTACKS.TIME_ATTACK_ID)
            .fetch()
            .mapNotNull { r ->
                try {
                    ScheduleJson.read(ScheduleKind.TIME_ATTACK, r.details!!.data()) as TimeAttackDetails
                } catch (e: UnreadableDetailsException) {
                    log.error("Japan-only time attack {} skipped: {}", r.timeAttackId, e.message)
                    null
                }
            }

    /** The event names by event ID; null for an event without one. */
    fun eventNames(): Map<Int, String?> =
        dsl
            .select(GAME_EVENTS.EVENT_ID, GAME_EVENTS.NAME)
            .from(GAME_EVENTS)
            .fetch()
            .groupBy({ it.value1()!! }, { it.value2() })
            .mapValues { (_, names) -> names.firstNotNullOfOrNull { it } }

    /**
     * The end of the last import whose schedule part was applied (plan section 5): a finished run
     * with `details.schedule`, whose problems do not say the record was not saved. Null before any.
     */
    fun lastImportAt(): Instant? =
        dsl
            .select(IMPORT_RUNS.FINISHED_AT)
            .from(IMPORT_RUNS)
            .where(IMPORT_RUNS.FINISHED_AT.isNotNull)
            .and(DSL.condition("({0} -> 'schedule') is not null", IMPORT_RUNS.DETAILS))
            .and(
                DSL.condition(
                    "not exists (select 1 from jsonb_array_elements(" +
                        "coalesce({0} -> 'schedule' -> 'problems', cast('[]' as jsonb))) p " +
                        "where p ->> 'source' = 'record')",
                    IMPORT_RUNS.DETAILS,
                ),
            ).orderBy(IMPORT_RUNS.FINISHED_AT.desc())
            .limit(1)
            .fetchOne { it.value1()!!.toInstant() }

    private fun events(): List<EventRun> =
        dsl.selectFrom(GAME_EVENTS).orderBy(GAME_EVENTS.EVENT_ID, GAME_EVENTS.RUN_TYPE).fetch().mapNotNull { r ->
            val runType = EventRunType.fromCode(r.runType!!) ?: return@mapNotNull null

            // A row an earlier import wrote with SchaleDB's "no end" close reads as no end too; an end
            // the source leaves out comes from the reviewed list.
            fun end(
                region: Region,
                stored: OffsetDateTime?,
            ) = EventReviewedEnds.endOf(r.eventId!!, r.runType!!, region, stored?.toInstant())
            EventRun(
                eventId = r.eventId!!,
                runType = runType,
                jp = r.jpStartsAt?.let { Span(it.toInstant(), end(Region.JP, r.jpEndsAt)) },
                global = r.globalStartsAt?.let { Span(it.toInstant(), end(Region.GLOBAL, r.globalEndsAt)) },
            )
        }

    private fun seasons(): List<SeasonRun> {
        val armorTypes =
            dsl
                .selectFrom(SEASON_ARMOR_TYPES)
                .fetch()
                .groupBy({ it.seasonId!! }, { codeOf<ArmorType>(it.armorType!!)!! })
        return dsl.selectFrom(SEASONS).orderBy(SEASONS.STARTS_AT, SEASONS.ID).fetch().mapNotNull { r ->
            val terrain = codeOf<Terrain>(r.terrain!!)!!
            val details =
                when (r.content) {
                    ScheduleKind.TOTAL_ASSAULT.code -> {
                        TotalAssaultDetails(r.bossKey!!, terrain)
                    }

                    ScheduleKind.GRAND_ASSAULT.code -> {
                        val types = armorTypes[r.id].orEmpty().sortedBy { it.ordinal }
                        // A grand assault season without armor types cannot be told apart; skip it.
                        if (types.isEmpty()) return@mapNotNull null
                        GrandAssaultDetails(r.bossKey!!, terrain, types)
                    }

                    else -> {
                        return@mapNotNull null
                    }
                }
            SeasonRun(
                id = r.id!!,
                japanese = r.region == Region.JP.code,
                details = details,
                span = Span(r.startsAt!!.toInstant(), openEnd(r.endsAt!!.toInstant())),
                jpSeasonId = r.jpSeasonId,
                display = r.seasonDisplay?.toIntOrNull()?.takeIf { it > 0 },
            )
        }
    }

    /**
     * The readable confirmed and Japan entries. A kind this app does not know, or details that do
     * not read as their kind, are skipped with an ERROR: a confirmed item that should show must not
     * vanish quietly (plan 3.2).
     */
    private fun entries(): List<StoredEntry> =
        dsl
            .selectFrom(SCHEDULE_ENTRIES)
            .orderBy(SCHEDULE_ENTRIES.STARTS_AT, SCHEDULE_ENTRIES.ID)
            .fetch()
            .mapNotNull { r ->
                val kind = ScheduleKind.fromCode(r.kind!!)
                val region = codeOf<EntryRegion>(r.region!!)
                if (kind == null || region == null) {
                    log.error(
                        "Schedule entry {} has the kind \"{}\", which this app does not know; skipped",
                        r.id,
                        r.kind!!.take(MAX_QUOTED),
                    )
                    return@mapNotNull null
                }
                val details =
                    try {
                        ScheduleJson.read(kind, r.details!!.data())
                    } catch (e: UnreadableDetailsException) {
                        log.error("Schedule entry {} skipped: {}", r.id, e.message)
                        return@mapNotNull null
                    }.let { normalized(it, r.id!!) }
                StoredEntry(
                    id = r.id!!,
                    sourceUrl = r.sourceUrl!!,
                    region = region,
                    span = Span(r.startsAt!!.toInstant(), r.endsAt?.toInstant()),
                    afterMaintenance = r.afterMaintenance!!,
                    details = details,
                )
            }

    /**
     * An event entry that names a rerun by the rerun's own ID, 10000 + the event ID, as the event
     * run `game_events` keeps: the event ID with run type `rerun` (10844 → 844). The import never
     * stores the 10000 + form; it reaches us only through a confirmed entry's `eventId`, written
     * from SchaleDB's list of open events, which names a rerun this way. Once normalized here, the
     * entry merges with that run's global record, pairs with its Japan dates, and finds the
     * event's name and pictures. Such an ID is a rerun whatever the entry's `runType` says, so
     * another run type is corrected to `rerun` with a WARN. Only 10001 to 19999 is this form; any
     * other ID (60000, say) is kept as it is and finds no run, so it shows as its own confirmed row.
     */
    private fun normalized(
        details: ScheduleDetails,
        entryId: Long,
    ): ScheduleDetails {
        val id = (details as? EventDetails)?.eventId ?: return details
        if (id !in EventIds.RERUN_IDS) return details
        if (details.runType != EventRunType.RERUN) {
            log.warn(
                "Schedule entry {} names the rerun ID {} with the run type \"{}\"; read as a rerun",
                entryId,
                id,
                details.runType.code,
            )
        }
        return EventDetails(EventIds.eventIdOf(id), EventRunType.RERUN)
    }

    private fun backfillFrom(): Map<ScheduleKind, LocalDate> =
        dsl
            .selectFrom(FORECAST_BASELINES)
            .where(FORECAST_BASELINES.JP_BACKFILL_FROM.isNotNull)
            .fetch()
            .mapNotNull { r -> ScheduleKind.fromCode(r.kind!!)?.let { it to r.jpBackfillFrom!! } }
            .toMap()

    private companion object {
        const val MAX_QUOTED = 40
    }
}
