package mollu.archive.ranking

import mollu.archive.basedata.jpReleaseDays
import mollu.archive.jooq.tables.references.RANKING_STUDENT_USAGE
import mollu.archive.jooq.tables.references.SEASONS
import mollu.archive.jooq.tables.references.STUDENTS
import mollu.archive.schedule.KST
import org.jooq.DSLContext
import org.jooq.impl.DSL
import java.time.LocalDate

/**
 * The KST day from which each student's Japanese seasons count (recruitment guide plan 5): the earlier
 * of the first run in Japan ([jpReleaseDays]) and the first stored season that used the student, as
 * nobody is used before they are out. The two 폼 of a student (`linked_student_id`, a link on one
 * 폼 alone is enough, as the 학생부's withFormDates) count as one. Students with neither are left out.
 */
fun DSLContext.jpSeasonsFrom(studentIds: Collection<Int>): Map<Int, LocalDate> {
    val s = STUDENTS
    val other = mutableMapOf<Int, Int>()
    select(s.ID, s.LINKED_STUDENT_ID)
        .from(s)
        .where(s.LINKED_STUDENT_ID.isNotNull, s.ID.`in`(studentIds).or(s.LINKED_STUDENT_ID.`in`(studentIds)))
        .fetch()
        .forEach { (id, linked) ->
            other[id!!] = linked!!
            other.putIfAbsent(linked, id)
        }
    val forms = studentIds.associateWith { listOfNotNull(it, other[it]) }
    val u = RANKING_STUDENT_USAGE
    val firstUse =
        select(u.STUDENT_ID, DSL.min(SEASONS.STARTS_AT))
            .from(u)
            .join(SEASONS)
            .on(SEASONS.ID.eq(u.SEASON_ID))
            .where(u.STUDENT_ID.`in`(forms.values.flatten()))
            .groupBy(u.STUDENT_ID)
            .fetchMap({ it.value1()!! }, { it.value2()!!.atZoneSameInstant(KST).toLocalDate() })
    val known = jpReleaseDays()
    return forms
        .mapNotNull { (id, ids) ->
            val day = ids.flatMap { listOfNotNull(known[it], firstUse[it]) }.minOrNull()
            day?.let { id to it }
        }.toMap()
}
