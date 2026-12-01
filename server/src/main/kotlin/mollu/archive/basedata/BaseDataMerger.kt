package mollu.archive.basedata

/**
 * Computes effective values: the imported values with the corrections laid over them, field by
 * field (plan step 3, section 4). Pure; the import command and the admin API (step 14) both use
 * it. [BaseDataValidator.resolve] decides which corrections may be merged.
 */
object BaseDataMerger {
    /**
     * [source] with every correction in [corrections] applied. A correction with JSON null empties
     * its field.
     *
     * The corrections must belong to [source]'s row, name distinct fields and pass
     * [BaseDataValidator.checkCorrection]; anything else is a programming error and throws
     * [IllegalArgumentException].
     */
    fun <F : BaseDataFacts> effective(
        source: F,
        corrections: List<Correction>,
    ): F {
        requireOwnCorrections(source, corrections)
        return corrections.fold(source) { facts, correction ->
            val field =
                requireNotNull(facts.correctableField(correction.field)) {
                    "correction $correction names an unknown field"
                }
            val value =
                try {
                    field.read(correction.value)
                } catch (e: InvalidCorrectionValueException) {
                    throw IllegalArgumentException("correction $correction was not checked: ${e.message}", e)
                }
            field.set(facts, value)
        }
    }

    /**
     * The corrected fields whose imported value changed from [previous] to [current]: the
     * correction still wins, but someone should look (`correctedSourceChanged`). Corrections that
     * name an unknown field are skipped.
     */
    fun <F : BaseDataFacts> correctedSourceChanged(
        previous: F,
        current: F,
        corrections: List<Correction>,
    ): List<String> {
        require(previous.entityKey() == current.entityKey()) { "$previous and $current are different rows" }
        requireOwnCorrections(current, corrections)
        return corrections
            .mapNotNull { current.correctableField(it.field) }
            .filter { it.get(previous) != it.get(current) }
            .map { it.fieldName }
            .distinct()
    }

    internal fun requireOwnCorrections(
        facts: BaseDataFacts,
        corrections: List<Correction>,
    ) {
        for (correction in corrections) {
            require(correction.entity == facts.entity() && correction.entityKey == facts.entityKey()) {
                "correction $correction does not belong to ${facts.entity().code} ${facts.entityKey()}"
            }
        }
        val fields = corrections.map { it.field }
        require(fields.size == fields.toSet().size) {
            "two corrections of ${facts.entity().code} ${facts.entityKey()} name the same field: $fields"
        }
    }
}
