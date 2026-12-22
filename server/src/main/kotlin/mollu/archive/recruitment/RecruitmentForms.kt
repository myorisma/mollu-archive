package mollu.archive.recruitment

/**
 * One student ID for the two linked 폼 of a student in 내 모집 기록 (`linked_student_id`; a link on
 * one alone is enough): the one a started banner names, else the lower ID (both named or neither).
 * Records, banner pickups and the comparisons between them all go through it, so the kept ID may
 * change later without a pickup turning into another student. The screen keeps the same one
 * (`oneFormPerStudent`, web/src/recruitment.ts).
 */
object RecruitmentForms {
    /** The rule over [links] (student ID to its other 폼) and the IDs started banners [named]. */
    fun of(
        links: Map<Int, Int>,
        named: Set<Int>,
    ): (Int) -> Int {
        val pair = mutableMapOf<Int, Int>()
        for ((id, other) in links) {
            if (id == other) continue
            pair[id] = other
            pair.putIfAbsent(other, id)
        }
        return { id ->
            val other = pair[id]
            when {
                other == null -> id
                (id in named) == (other in named) -> minOf(id, other)
                id in named -> id
                else -> other
            }
        }
    }
}
