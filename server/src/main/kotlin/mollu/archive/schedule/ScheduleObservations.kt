package mollu.archive.schedule

import mollu.archive.basedata.Region
import mollu.archive.jooq.tables.references.SCHEDULE_OBSERVATIONS
import org.jooq.DSLContext
import org.jooq.JSON
import org.slf4j.LoggerFactory
import java.time.OffsetDateTime

/** One row of `schedule_observations` that this app can read. */
data class StoredObservation(
    val id: Long,
    val region: Region,
    val kind: ScheduleKind,
    val sourceId: String,
    val startsAt: OffsetDateTime,
    /** Null for no end. */
    val endsAt: OffsetDateTime?,
    val details: ScheduleDetails,
    val observedAt: OffsetDateTime,
)

/** What one import saw open now, before it is recorded. */
data class NewObservation(
    val region: Region,
    val sourceId: String,
    val startsAt: OffsetDateTime,
    /** Null for no end. */
    val endsAt: OffsetDateTime?,
    val details: ScheduleDetails,
) {
    val kind: ScheduleKind get() = ScheduleJson.kindOf(details)
}

/**
 * The daily record of what was open (`schedule_observations`, plan 3.3). Rows are only added,
 * never deleted, and their periods never change: a period missed cannot be had again. The one
 * later write is the import filling a multi floor raid row's missing boss name and key
 * (`ScheduleImportRun.fillRaidBosses`).
 *
 * Reading skips the rows this app cannot use (plan 3.2): a kind it does not know (left by a newer
 * app that was rolled back, for example) or one the record does not hold is a WARN; details that
 * do not read as their kind are an ERROR, because the app and the rows disagree.
 */
class ScheduleObservations(
    private val dsl: DSLContext,
) {
    private val log = LoggerFactory.getLogger(javaClass)

    /** The readable rows of [region], by start, then by `id`. */
    fun read(region: Region): List<StoredObservation> =
        dsl
            .selectFrom(SCHEDULE_OBSERVATIONS)
            .where(SCHEDULE_OBSERVATIONS.REGION.eq(region.code))
            .orderBy(SCHEDULE_OBSERVATIONS.STARTS_AT, SCHEDULE_OBSERVATIONS.ID)
            .fetch()
            .mapNotNull { row ->
                val kind = ScheduleKind.fromCode(row.kind!!)?.takeIf { it in ScheduleJson.RECORDED_KINDS }
                if (kind == null) {
                    log.warn(
                        "Schedule observation {} has the kind \"{}\", which this app does not record; skipped",
                        row.id,
                        row.kind!!.take(MAX_QUOTED),
                    )
                    return@mapNotNull null
                }
                val details =
                    try {
                        ScheduleJson.read(kind, row.details!!.data())
                    } catch (e: UnreadableDetailsException) {
                        log.error("Schedule observation {} skipped: {}", row.id, e.message)
                        return@mapNotNull null
                    }
                StoredObservation(
                    id = row.id!!,
                    region = region,
                    kind = kind,
                    sourceId = row.sourceId!!,
                    startsAt = row.startsAt!!,
                    endsAt = row.endsAt,
                    details = details,
                    observedAt = row.observedAt!!,
                )
            }

    /**
     * Records [observation] unless a row with the same region, kind, source ID and start exists,
     * which is then left as it is. True when a row was added.
     */
    fun insertIfAbsent(
        observation: NewObservation,
        now: OffsetDateTime,
    ): Boolean =
        dsl
            .insertInto(SCHEDULE_OBSERVATIONS)
            .set(SCHEDULE_OBSERVATIONS.REGION, observation.region.code)
            .set(SCHEDULE_OBSERVATIONS.KIND, observation.kind.code)
            .set(SCHEDULE_OBSERVATIONS.SOURCE_ID, observation.sourceId)
            .set(SCHEDULE_OBSERVATIONS.STARTS_AT, observation.startsAt)
            .set(SCHEDULE_OBSERVATIONS.ENDS_AT, observation.endsAt)
            .set(SCHEDULE_OBSERVATIONS.DETAILS, JSON.valueOf(ScheduleJson.write(observation.details)))
            .set(SCHEDULE_OBSERVATIONS.OBSERVED_AT, now)
            .onConflictDoNothing()
            .execute() == 1

    private companion object {
        const val MAX_QUOTED = 40
    }
}
