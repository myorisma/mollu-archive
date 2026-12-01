package mollu.archive.tactic

import mollu.archive.tactic.document.MemberSpec
import mollu.archive.tactic.document.TacticJson

/**
 * The grade of a member's spec (plan step 11, section 5 and test 4), as one table for the two
 * places that compute it: PartySummaries (Kotlin, on every save) and V9's backfill (SQL, once).
 * The numbers are written out, not read from TacticLimits: a range that moved would move the
 * expectation with it.
 */
data class GradeCase(
    /** The spec as stored, or null for a member without one. */
    val specJson: String?,
    val grade: Int?,
) {
    fun spec(): MemberSpec? = specJson?.let { TacticJson.mapper.readValue(it, MemberSpec::class.java) }
}

object GradeCases {
    val all: List<GradeCase> =
        listOf(
            // Nothing written.
            GradeCase(null, null),
            GradeCase("""{}""", null),
            GradeCase("""{"weaponLevel":50,"bondRank":20}""", null),
            // Stars alone: 1 to 5.
            GradeCase("""{"star":1}""", 1),
            GradeCase("""{"star":2}""", 2),
            GradeCase("""{"star":3}""", 3),
            GradeCase("""{"star":4}""", 4),
            GradeCase("""{"star":5}""", 5),
            // The weapon's stars: 6 to 9.
            GradeCase("""{"weaponStar":1}""", 6),
            GradeCase("""{"weaponStar":2}""", 7),
            GradeCase("""{"weaponStar":3}""", 8),
            GradeCase("""{"weaponStar":4}""", 9),
            // Out of range, as a document saved before step 9's ranges may hold.
            GradeCase("""{"star":0}""", null),
            GradeCase("""{"star":6}""", null),
            GradeCase("""{"star":99}""", null),
            GradeCase("""{"weaponStar":0}""", null),
            GradeCase("""{"weaponStar":5}""", null),
            GradeCase("""{"weaponStar":100000}""", null),
            GradeCase("""{"weaponStar":2147483647}""", null),
            // Mixed: a written weapon star decides alone.
            GradeCase("""{"star":3,"weaponStar":1}""", 6),
            GradeCase("""{"star":99,"weaponStar":2}""", 7),
            GradeCase("""{"star":5,"weaponStar":0}""", null),
            GradeCase("""{"star":5,"weaponStar":5}""", null),
        )
}
