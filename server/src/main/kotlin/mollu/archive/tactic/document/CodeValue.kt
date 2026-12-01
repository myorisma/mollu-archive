package mollu.archive.tactic.document

import com.fasterxml.jackson.annotation.JsonValue

/**
 * Code values of the tactic: the slot and HP unit inside the document, the server tag and the
 * visibility outside it (plan step 6, section 3). The same shape as the base data's
 * `BaseDataCode`: JSON, the database and OpenAPI all use the lowercase [code]. These are not base
 * data, so the interface has its own name.
 */
interface CodeValue {
    @get:JsonValue
    val code: String
}

/** Looks up an enum constant by its code. Null when the code is unknown. */
inline fun <reified E> codeValueOf(code: String): E? where E : Enum<E>, E : CodeValue =
    enumValues<E>().firstOrNull { it.code == code }
