package mollu.archive.tactic

import mollu.archive.tactic.document.TacticJson
import tools.jackson.databind.JsonNode

/**
 * The checks of a draft (spec 6.5 "그 밖의 규칙"; plan step 6, section 4 "초안"). A draft is the
 * screen's half-filled content and is not read as a type: unknown items and wrong values stay.
 * The strict mapper already applied its parser limits and refused repeated keys; this looks at
 * what keeps a stored draft readable and storable, each error under `/draft` of the body:
 *
 * - it is an object (`invalidValue`, `/draft`),
 * - its size in the shape jsonb gives back is at most [TacticLimits.DRAFT_LENGTH] (`tooLarge`),
 * - no key or text holds U+0000 or an unpaired surrogate (`invalidText`),
 * - every number is finite and at most [TacticLimits.DRAFT_NUMBER_PLAIN_LENGTH] characters
 *   without an exponent (`numberOutOfRange`): jsonb writes `1e40` out in full, and the parser
 *   would refuse it when the draft is read back.
 */
object TacticDraftCheck {
    private const val ROOT = "/draft"

    fun errors(draft: JsonNode): List<TacticError> {
        if (!draft.isObject) return listOf(TacticError(TacticReason.INVALID_VALUE, ROOT))
        val errors = mutableListOf<TacticError>()
        // The node as the request mapper read it: a decimal is a double, 6.50 counts as 6.5.
        if (TacticJson.storedLength(draft) > TacticLimits.DRAFT_LENGTH) {
            errors += TacticError(TacticReason.TOO_LARGE, ROOT)
        }
        walk(draft, ROOT, errors)
        return errors.take(TacticLimits.ERRORS)
    }

    private fun walk(
        node: JsonNode,
        path: String,
        errors: MutableList<TacticError>,
    ) {
        when {
            node.isObject -> {
                node.properties().forEach { (key, value) ->
                    val child = "$path/${TacticJsonErrors.pointerToken(key)}"
                    if (TacticText.hasForbidden(key)) errors += TacticError(TacticReason.INVALID_TEXT, child)
                    walk(value, child, errors)
                }
            }

            node.isArray -> {
                node.values().forEachIndexed { index, value -> walk(value, "$path/$index", errors) }
            }

            node.isString -> {
                if (TacticText.hasForbidden(node.stringValue())) {
                    errors += TacticError(TacticReason.INVALID_TEXT, path)
                }
            }

            node.isNumber -> {
                if (!readsBack(node)) errors += TacticError(TacticReason.NUMBER_OUT_OF_RANGE, path)
            }
        }
    }

    private fun readsBack(node: JsonNode): Boolean {
        if ((node.isDouble || node.isFloat) && !node.doubleValue().isFinite()) return false
        return TacticJson.plainLength(node.decimalValue()) <= TacticLimits.DRAFT_NUMBER_PLAIN_LENGTH
    }
}
