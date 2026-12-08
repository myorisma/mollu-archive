package mollu.archive.tactic

import mollu.archive.tactic.document.Member
import mollu.archive.tactic.document.MemberSpec
import mollu.archive.tactic.document.Slot
import mollu.archive.tactic.document.TacticDocument

/** One row of `tactic_party_members`. */
data class PartySummaryMember(
    val slot: Slot,
    val studentId: Int,
    val assist: Boolean,
    /** 1 to 9 ([PartySummaries.gradeOf]), or null when the spec says none. */
    val grade: Int?,
)

/** One row of `tactic_parties` with its members (spec 6.2). */
data class PartySummary(
    /** The 1-based position of the party in the document; parties without a student are skipped. */
    val partyNo: Int,
    /** The student IDs in ascending numeric order joined by '-': `9001-10001`. */
    val compositionKey: String,
    val members: List<PartySummaryMember>,
)

/**
 * The party summary derived from a saved document (spec 6.2, 6.4; plan step 6, section 5). The
 * server rewrites it on every save and nobody writes it by hand. It is built from a validated
 * document: at most six members per party, as the slots do not repeat.
 */
object PartySummaries {
    private val STARS = TacticLimits.STAR_MIN..TacticLimits.STAR_MAX
    private val WEAPON_STARS = TacticLimits.WEAPON_STAR_MIN..TacticLimits.WEAPON_STAR_MAX

    fun from(document: TacticDocument): List<PartySummary> =
        document.parties.mapIndexedNotNull { index, party ->
            if (party.members.isEmpty()) return@mapIndexedNotNull null
            PartySummary(
                partyNo = index + 1,
                // The same student may stand in two slots of one party: 10001-10001.
                compositionKey =
                    party.members
                        .map { it.studentId }
                        .sorted()
                        .joinToString("-"),
                members =
                    party.members.map {
                        PartySummaryMember(it.slot, it.studentId, it.assist, gradeOf(it))
                    },
            )
        }

    /** A member's grade: with 퍼펙트 적용 on, the top one over its stored spec (spec 6.3). */
    fun gradeOf(member: Member): Int? =
        if (member.perfect == true) TacticLimits.STAR_MAX + TacticLimits.WEAPON_STAR_MAX else gradeOf(member.spec)

    /**
     * One number for the stars and the unique weapon's stars (plan step 11, section 5): 1 to 5
     * stars are 1 to 5, the weapon's 1 to 4 stars are 6 to 9. A weapon star that is written
     * decides alone; without one the star decides. A value outside the in-game ranges gives no
     * grade: documents saved before step 9's ranges may hold any number. V9 filled the rows
     * stored before it by the same rule.
     */
    fun gradeOf(spec: MemberSpec?): Int? {
        val weaponStar = spec?.weaponStar ?: return spec?.star?.takeIf { it in STARS }
        return if (weaponStar in WEAPON_STARS) TacticLimits.STAR_MAX + weaponStar else null
    }
}
