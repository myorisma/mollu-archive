package mollu.archive.tactic.document

import tools.jackson.core.StreamReadConstraints
import tools.jackson.core.StreamReadFeature
import tools.jackson.core.io.JsonStringEncoder
import tools.jackson.core.json.JsonFactory
import tools.jackson.databind.DeserializationFeature
import tools.jackson.databind.JsonNode
import tools.jackson.databind.MapperFeature
import tools.jackson.databind.cfg.CoercionAction
import tools.jackson.databind.cfg.CoercionInputShape
import tools.jackson.databind.cfg.EnumFeature
import tools.jackson.databind.json.JsonMapper
import tools.jackson.databind.type.LogicalType
import tools.jackson.module.kotlin.KotlinModule
import java.math.BigDecimal

/**
 * The one strict mapper of tactic documents (plan step 6, section 4; spec 10, step 6, notes 1 and
 * 2). The tactic API reads and writes its bodies with it, and Hibernate reads and writes the jsonb
 * columns with it, so a document the API refuses is never read back from the database either.
 *
 * It is built from Jackson 3's defaults, not from Boot's mapper: a `spring.jackson.*` setting must
 * not loosen the document rules. Spec 6.5-11 is the reason for each setting below.
 */
object TacticJson {
    /** Request body: spec 6.5-8. Counted in UTF-8 bytes for byte input, UTF-16 units for text. */
    const val MAX_REQUEST_LENGTH = 1024 * 1024

    const val MAX_NESTING_DEPTH = 32

    /** The longest number token, in characters. */
    const val MAX_NUMBER_LENGTH = 32

    private val factory: JsonFactory =
        JsonFactory
            .builder()
            .streamReadConstraints(
                StreamReadConstraints
                    .builder()
                    .maxDocumentLength(MAX_REQUEST_LENGTH.toLong())
                    .maxNestingDepth(MAX_NESTING_DEPTH)
                    .maxNumberLength(MAX_NUMBER_LENGTH)
                    .build(),
            ).build()

    val mapper: JsonMapper =
        JsonMapper
            .builder(factory)
            .addModule(KotlinModule.Builder().build())
            // Jackson 3 ignores unknown properties by default; a typo must not vanish (6.5-10).
            .enable(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES)
            .enable(DeserializationFeature.FAIL_ON_NULL_FOR_PRIMITIVES)
            .enable(DeserializationFeature.FAIL_ON_INVALID_SUBTYPE)
            // Jackson 3's default, written out so that a changed default does not loosen it.
            .enable(DeserializationFeature.FAIL_ON_TRAILING_TOKENS)
            // 10001.5, 10001.0 and 1e4 in an integer place.
            .disable(DeserializationFeature.ACCEPT_FLOAT_AS_INT)
            // 0 for a slot, read as the constant's position.
            .enable(EnumFeature.FAIL_ON_NUMBERS_FOR_ENUMS)
            // The same key twice in one object; otherwise the later value wins.
            .enable(StreamReadFeature.STRICT_DUPLICATE_DETECTION)
            // "10001" in a number place.
            .disable(MapperFeature.ALLOW_COERCION_OF_SCALARS)
            // 123, 1.5 and true in a text place.
            .withCoercionConfig(LogicalType.Textual) {
                it.setCoercion(CoercionInputShape.Integer, CoercionAction.Fail)
                it.setCoercion(CoercionInputShape.Float, CoercionAction.Fail)
                it.setCoercion(CoercionInputShape.Boolean, CoercionAction.Fail)
            }
            // No mapper-wide NON_NULL: the HTTP converter writes the responses with this mapper too,
            // and their envelopes write null. The document types carry NON_NULL themselves.
            .build()

    private val encoder = JsonStringEncoder.getInstance()

    /**
     * The length of [node] in the shape jsonb gives it back, in UTF-16 units (plan step 6, section 4
     * "숫자와 jsonb"; spec 6.5-8). The size limits of the document and the draft are measured with
     * it, so what is stored always reads back under the parser's [MAX_REQUEST_LENGTH].
     *
     * - A number is the text this mapper writes for it, turned into plain notation: jsonb writes
     *   numbers without an exponent (`1e31` comes back as 32 digits).
     * - `,` and `:` count with the space jsonb puts after them.
     * - A text value or a key counts as this mapper escapes it, quotes included.
     *
     * The count depends on how the node was made: `valueToTree` keeps a document's BigDecimal 6.50
     * as 4 characters, while reading a draft makes the same 6.50 a double, 6.5. Callers measure the
     * nodes they store.
     */
    fun storedLength(node: JsonNode): Int = measure(node).coerceAtMost(Int.MAX_VALUE.toLong()).toInt()

    /** In Long: a number alone can be longer than an Int counts, and many of them add up. */
    private fun measure(node: JsonNode): Long =
        when {
            node.isObject -> {
                val entries = node.properties()
                entries.sumOf { (key, value) -> quotedLength(key) + 2 + measure(value) } +
                    separators(entries.size) + 2
            }

            node.isArray -> {
                val values = node.values()
                values.sumOf { measure(it) } + separators(values.size) + 2
            }

            node.isString -> {
                quotedLength(node.stringValue())
            }

            node.isNumber -> {
                numberLength(node)
            }

            else -> {
                mapper.writeValueAsString(node).length.toLong()
            }
        }

    private fun separators(count: Int): Long = if (count > 1) 2L * (count - 1) else 0L

    private fun quotedLength(text: String): Long = encoder.quoteAsCharArray(text).size + 2L

    private fun numberLength(node: JsonNode): Long {
        val written = mapper.writeValueAsString(node)
        if (node.isIntegralNumber) return written.length.toLong()
        if (node.isDouble || node.isFloat) {
            val value = node.doubleValue()
            if (value.isNaN() || value.isInfinite()) return written.length.toLong()
        }
        return plainLength(BigDecimal(written))
    }

    /**
     * The length of [value]'s `toPlainString()`, counted without building it: an 11-character token
     * such as `1e999999999` has a billion digits in plain notation, and the parser's number limit
     * only bounds the token.
     */
    fun plainLength(value: BigDecimal): Long {
        val sign = if (value.signum() < 0) 1L else 0L
        val precision = value.precision().toLong()
        val scale = value.scale().toLong()
        val digits =
            when {
                scale == 0L -> precision

                // 0E+5 is written "0".
                scale < 0L -> if (value.signum() == 0) 1L else precision - scale

                // A point, and leading zeros when the digits are all after it: 0.005.
                else -> maxOf(precision, scale + 1) + 1
            }
        return sign + digits
    }
}
