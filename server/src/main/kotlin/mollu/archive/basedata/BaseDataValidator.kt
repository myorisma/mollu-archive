package mollu.archive.basedata

/**
 * Checks corrections and effective values before anything is written (plan step 3, section 4).
 * The database constraints are only the last line of defence.
 *
 * - Stage 1, [checkCorrection]: one correction on its own. Unknown field, wrong type, null for a
 *   field that takes no null, a code outside the allow list (inside lists and objects too), a key
 *   that cannot be a key of the entity.
 * - Stage 2, [checkEffective]: the merged values as a whole. A season's boss must be a boss of
 *   this run (manual rows included), `startsAt < endsAt`, a grand assault season has armor types
 *   and a total assault season has none, and every value keeps the rules of its field. Codes are typed, so a code outside the allow list cannot get this far.
 *
 * [resolve] runs both: a rejected correction is left out and the values are merged again, so one
 * bad correction never fails more than itself. The import (step 4) and the admin API (step 14)
 * use the same checks.
 */
object BaseDataValidator {
    /** Stage 1. Why [correction] cannot be applied on its own, or null when it can. */
    fun checkCorrection(correction: Correction): String? {
        correction.entity.keyProblem(correction.entityKey)?.let { return "key ${quote(correction.entityKey)}: $it" }
        // A season's partner is no column of its row: the import pairs after the rows are written.
        if (SeasonPairing.isPairingCorrection(correction)) return SeasonPairing.checkCorrection(correction)
        val field =
            correction.entity.field(correction.field)
                ?: return "unknown ${correction.entity.code} field ${quote(correction.field)}"
        return try {
            field.read(correction.value)
            null
        } catch (e: InvalidCorrectionValueException) {
            "${field.fieldName} ${e.message}"
        }
    }

    /** Stage 2. Every rule that [facts] breaks; empty when it keeps them all. */
    fun checkEffective(
        facts: BaseDataFacts,
        context: ValidationContext,
    ): List<Violation> {
        val violations = mutableListOf<Violation>()
        for (field in facts.correctableFields()) {
            val value = field.get(facts)
            val problem =
                when {
                    value == null -> if (field.nullable) null else "must not be null"
                    else -> field.type.problem(value)
                }
            if (problem != null) violations += Violation(setOf(field.fieldName), "${field.fieldName} $problem")
        }
        if (facts is SeasonFacts) {
            if (facts.bossKey !in context.bossKeys) {
                violations +=
                    Violation(
                        setOf(SeasonField.BOSS_KEY.fieldName),
                        "bossKey ${quote(facts.bossKey)} is not a known boss",
                    )
            }
            if (!facts.startsAt.isBefore(facts.endsAt)) {
                violations +=
                    Violation(
                        setOf(SeasonField.STARTS_AT.fieldName, SeasonField.ENDS_AT.fieldName),
                        "startsAt ${facts.startsAt} is not before endsAt ${facts.endsAt}",
                    )
            }
            // Only grand assault has armor types (plan section 2): never empty there, always empty
            // for total assault, as the parser reads them.
            val hasArmorTypes = facts.armorTypes.isNotEmpty()
            val armorTypesProblem =
                when (facts.key.content) {
                    Content.GRAND_ASSAULT -> if (hasArmorTypes) null else "is empty for a grand assault season"
                    Content.TOTAL_ASSAULT -> if (hasArmorTypes) "must be empty for a total assault season" else null
                }
            if (armorTypesProblem != null) {
                violations +=
                    Violation(setOf(SeasonField.ARMOR_TYPES.fieldName), "armorTypes $armorTypesProblem")
            }
        }
        if (facts is StudentFacts) {
            // The other form must be another known student; the import drops a source link that is not.
            val linked = facts.linkedStudentId
            if (linked != null && (linked == facts.id || linked !in context.studentIds)) {
                violations +=
                    Violation(
                        setOf(StudentField.LINKED_STUDENT_ID.fieldName),
                        "linkedStudentId $linked is not another known student",
                    )
            }
        }
        return violations
    }

    /**
     * Both stages for one row. [corrections] are the corrections of [source]'s row, at most one per
     * field (the import has already let an `admin` row win over a `file` row).
     *
     * A correction that fails stage 1 is rejected. When the merged values break a stage 2 rule,
     * the corrections of the fields that rule names are rejected and the rest is merged again.
     * When the imported values alone break a rule, the row is [Resolution.Invalid] and keeps its
     * previous state.
     */
    fun <F : BaseDataFacts> resolve(
        source: F,
        corrections: List<Correction>,
        context: ValidationContext,
    ): Resolution<F> {
        BaseDataMerger.requireOwnCorrections(source, corrections)
        val rejected = mutableListOf<RejectedCorrection>()
        var accepted =
            corrections.filter { correction ->
                val problem = checkCorrection(correction)
                if (problem != null) rejected += RejectedCorrection(correction, problem)
                problem == null
            }
        while (true) {
            val effective = BaseDataMerger.effective(source, accepted)
            val violations = checkEffective(effective, context)
            if (violations.isEmpty()) return Resolution.Valid(effective, accepted, rejected)
            val culprits =
                accepted
                    .associateWith { correction ->
                        violations.filter { correction.field in it.fields }.map { it.reason }
                    }.filterValues { it.isNotEmpty() }
            if (culprits.isEmpty()) return Resolution.Invalid(violations.map { it.reason }, rejected)
            culprits.forEach { (correction, reasons) ->
                rejected += RejectedCorrection(correction, reasons.joinToString("; "))
            }
            accepted = accepted - culprits.keys
        }
    }

    private fun quote(value: String): String = "\"${value.take(MAX_QUOTED)}\""

    private const val MAX_QUOTED = 40
}

/** What stage 2 needs to know about this run. */
data class ValidationContext(
    /** Every boss key of this run: imported, kept and manual. */
    val bossKeys: Set<String>,
    /** Every student ID of this run: imported, kept and manual. Only the students need it. */
    val studentIds: Set<Int> = emptySet(),
)

/** One broken stage 2 rule. [fields] are the fields whose corrections are to blame, if corrected. */
data class Violation(
    val fields: Set<String>,
    val reason: String,
)

/** A correction left out of the effective values (`failed`, reason `invalidCorrection`). */
data class RejectedCorrection(
    val correction: Correction,
    val reason: String,
)

/** The outcome of [BaseDataValidator.resolve] for one row. */
sealed interface Resolution<F : BaseDataFacts> {
    val rejected: List<RejectedCorrection>

    /** [effective] may be written. [applied] are the corrections it contains. */
    data class Valid<F : BaseDataFacts>(
        val effective: F,
        val applied: List<Correction>,
        override val rejected: List<RejectedCorrection>,
    ) : Resolution<F>

    /** The imported values themselves break [reasons]: the item fails and the row stays as it was. */
    data class Invalid<F : BaseDataFacts>(
        val reasons: List<String>,
        override val rejected: List<RejectedCorrection>,
    ) : Resolution<F>
}
