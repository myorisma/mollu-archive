package mollu.archive.basedata

import mollu.archive.jooq.tables.references.GAME_EVENTS
import mollu.archive.jooq.tables.references.SCHEDULE_ENTRIES
import mollu.archive.jooq.tables.references.SCHEDULE_OBSERVATIONS
import mollu.archive.jooq.tables.references.STUDENTS
import mollu.archive.schedule.EntryRegion
import mollu.archive.schedule.EventRunType
import mollu.archive.schedule.KST
import mollu.archive.schedule.PickupDetails
import mollu.archive.schedule.PickupRunType
import mollu.archive.schedule.ScheduleJson
import mollu.archive.schedule.ScheduleKind
import mollu.archive.schedule.UnreadableDetailsException
import org.jooq.DSLContext
import java.time.LocalDate
import java.time.OffsetDateTime

/**
 * Each student's first run in Japan, `jpReleasedOn` (학생부 최신순, direction.md 68.1): the KST day
 * of the earliest Japanese first pickup that names the student, from the daily record and the
 * Japan entries, or of the Japanese start of the first run of the event that gives the student
 * away. The 미래시 reads the same rows. Details that do not read are skipped: the 미래시 logs
 * them. Three statements.
 */
fun DSLContext.jpReleaseDays(): Map<Int, LocalDate> {
    val days = mutableMapOf<Int, LocalDate>()

    fun pickup(
        startsAt: OffsetDateTime,
        json: String,
    ) {
        val details =
            try {
                ScheduleJson.read(ScheduleKind.PICKUP, json) as PickupDetails
            } catch (_: UnreadableDetailsException) {
                return
            }
        if (details.runType != PickupRunType.FIRST) return
        val day = startsAt.atZoneSameInstant(KST).toLocalDate()
        details.studentIds.forEach { days.merge(it, day, ::minOf) }
    }
    select(SCHEDULE_OBSERVATIONS.STARTS_AT, SCHEDULE_OBSERVATIONS.DETAILS)
        .from(SCHEDULE_OBSERVATIONS)
        .where(SCHEDULE_OBSERVATIONS.REGION.eq(Region.JP.code))
        .and(SCHEDULE_OBSERVATIONS.KIND.eq(ScheduleKind.PICKUP.code))
        .fetch()
        .forEach { (startsAt, details) -> pickup(startsAt!!, details!!.data()) }
    select(SCHEDULE_ENTRIES.STARTS_AT, SCHEDULE_ENTRIES.DETAILS)
        .from(SCHEDULE_ENTRIES)
        .where(SCHEDULE_ENTRIES.REGION.eq(EntryRegion.JP.code))
        .and(SCHEDULE_ENTRIES.KIND.eq(ScheduleKind.PICKUP.code))
        .fetch()
        .forEach { (startsAt, details) -> pickup(startsAt!!, details!!.data()) }
    select(STUDENTS.ID, GAME_EVENTS.JP_STARTS_AT)
        .from(STUDENTS)
        .join(GAME_EVENTS)
        .on(GAME_EVENTS.EVENT_ID.eq(STUDENTS.WELFARE_EVENT_ID))
        .where(GAME_EVENTS.RUN_TYPE.eq(EventRunType.FIRST.code))
        .and(GAME_EVENTS.JP_STARTS_AT.isNotNull)
        .fetch()
        .forEach { (id, startsAt) -> days.merge(id!!, startsAt!!.atZoneSameInstant(KST).toLocalDate(), ::minOf) }
    return days
}
