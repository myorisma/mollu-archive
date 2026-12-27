package mollu.archive.basedata

import mollu.archive.jooq.tables.references.RECRUITMENT_BANNERS
import mollu.archive.jooq.tables.references.RECRUITMENT_PERIODS
import mollu.archive.jooq.tables.references.STUDENT_KR_RELEASE_DATES
import mollu.archive.schedule.KST
import org.jooq.DSLContext
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneOffset

/**
 * Each student's Korean release day, `releasedOn` (spec 8): the stored date, else the start day of
 * the first pickup banner that has started by [now] (a 미래시 banner is no release yet). Two
 * statements.
 */
fun DSLContext.krReleaseDays(now: Instant): Map<Int, LocalDate> {
    val days = mutableMapOf<Int, LocalDate>()
    select(
        RECRUITMENT_BANNERS.PICKUP_STUDENT_ID,
        RECRUITMENT_BANNERS.SECOND_PICKUP_STUDENT_ID,
        RECRUITMENT_PERIODS.STARTS_AT,
    ).from(RECRUITMENT_BANNERS)
        .join(RECRUITMENT_PERIODS)
        .on(RECRUITMENT_PERIODS.ID.eq(RECRUITMENT_BANNERS.PERIOD_ID))
        .where(RECRUITMENT_PERIODS.STARTS_AT.le(now.atOffset(ZoneOffset.UTC)))
        .fetch()
        .forEach { (first, second, startsAt) ->
            val day = startsAt!!.atZoneSameInstant(KST).toLocalDate()
            listOfNotNull(first, second).forEach { days.merge(it, day, ::minOf) }
        }
    selectFrom(STUDENT_KR_RELEASE_DATES).fetch().forEach { days[it.studentId!!] = it.releasedOn!! }
    return days
}
