package mollu.archive.tactic

import tools.jackson.core.JacksonException
import tools.jackson.core.exc.InputCoercionException
import tools.jackson.core.exc.StreamConstraintsException
import tools.jackson.core.exc.StreamReadException
import tools.jackson.databind.DatabindException
import tools.jackson.databind.exc.InvalidTypeIdException
import tools.jackson.databind.exc.UnrecognizedPropertyException

/**
 * Turns a failure of the strict mapper while reading a request body into the one [TacticError]
 * of that stage (plan step 6, section 4 "오류로 바꾸기"). The parser stops at the first problem,
 * so there is only one. Jackson's message is never passed on: it quotes the input.
 */
object TacticJsonErrors {
    /** Jackson 3.1.8 has no type of its own for a repeated key; its message starts with this. */
    const val DUPLICATE_PROPERTY_MESSAGE = "Duplicate Object property"

    fun errorOf(cause: Throwable?): TacticError = TacticError(reasonOf(cause), pathOf(cause))

    /**
     * No single exception class decides it: a repeated key and a syntax error are both a plain
     * [StreamReadException], and an Int or Long overflow ([InputCoercionException]) is one too.
     * So the order matters.
     */
    fun reasonOf(cause: Throwable?): TacticReason =
        when (cause) {
            // An empty body never reaches Jackson.
            null -> {
                TacticReason.MALFORMED_JSON
            }

            // Body size, nesting depth, number length.
            is StreamConstraintsException -> {
                TacticReason.TOO_LARGE
            }

            is InputCoercionException -> {
                TacticReason.INVALID_VALUE
            }

            is InvalidTypeIdException -> {
                TacticReason.UNKNOWN_KIND
            }

            is UnrecognizedPropertyException -> {
                TacticReason.UNKNOWN_PROPERTY
            }

            // Wrong shape or type, a missing or null item, trailing content.
            is DatabindException -> {
                TacticReason.INVALID_VALUE
            }

            is StreamReadException -> {
                if (cause.originalMessage.orEmpty().startsWith(DUPLICATE_PROPERTY_MESSAGE)) {
                    TacticReason.DUPLICATE_PROPERTY
                } else {
                    TacticReason.MALFORMED_JSON
                }
            }

            else -> {
                TacticReason.MALFORMED_JSON
            }
        }

    /**
     * The JSON Pointer (RFC 6901) of the place Jackson was reading, from the root of the body. For
     * a parser error (a repeated key, a limit, a syntax error) that is the object or list around
     * the problem. "" when there is no path.
     */
    fun pathOf(cause: Throwable?): String {
        if (cause !is JacksonException) return ""
        return cause.path.joinToString("") { reference ->
            val name = reference.propertyName
            when {
                name != null -> "/" + pointerToken(name)
                reference.index >= 0 -> "/${reference.index}"
                else -> ""
            }
        }
    }

    /** A property name as one JSON Pointer token (RFC 6901): `~` becomes `~0`, `/` becomes `~1`. */
    fun pointerToken(name: String): String = name.replace("~", "~0").replace("/", "~1")
}
