package mollu.archive.basedata

import org.springframework.core.io.DefaultResourceLoader
import org.springframework.core.io.Resource
import tools.jackson.core.JacksonException
import tools.jackson.core.StreamReadFeature
import tools.jackson.databind.DeserializationFeature
import tools.jackson.databind.JsonNode
import tools.jackson.databind.json.JsonMapper
import java.io.IOException

/**
 * Reads the corrections file (plan step 3, section 4), by default
 * `classpath:base-data/corrections.json` (`mollu.import.corrections`).
 *
 * ```json
 * {
 *   "_comment": "...",
 *   "corrections": [
 *     {"entity": "boss", "key": "nightmare", "field": "terrains", "value": ["indoor"], "note": "..."}
 *   ]
 * }
 * ```
 *
 * The file is checked for its shape only: what does not fit `base_data_corrections` (an unknown
 * entity, a value that is missing, a text too long for its column, the same entity, key and field
 * twice) makes the whole file fail with [CorrectionsFileException]. Whether a correction fits its
 * field is stage 1 of [BaseDataValidator], checked by the import for each correction, so that one
 * bad entry fails only itself.
 */
object CorrectionsFile {
    const val DEFAULT_LOCATION = "classpath:base-data/corrections.json"

    /** [location] is a Spring resource location: `classpath:…` or `file:…`. */
    fun read(location: String): List<Correction> = read(DefaultResourceLoader().getResource(location))

    fun read(resource: Resource): List<Correction> {
        val bytes =
            try {
                resource.inputStream.use { it.readBytes() }
            } catch (e: IOException) {
                throw CorrectionsFileException("corrections file $resource cannot be read: ${e.message}", e)
            }
        return parse(bytes, resource.description)
    }

    /** Every correction of the file, in file order, with origin `file`. */
    fun parse(
        bytes: ByteArray,
        name: String = "corrections file",
    ): List<Correction> {
        val root =
            try {
                mapper.readTree(bytes)
            } catch (e: JacksonException) {
                throw CorrectionsFileException("$name: not valid JSON (${e.originalMessage})", e)
            }
        if (root == null || !root.isObject) throw CorrectionsFileException("$name: the top level is not a JSON object")
        root.propertyNames().firstOrNull { it !in ROOT_PROPERTIES }?.let {
            throw CorrectionsFileException("$name: unknown property \"$it\"")
        }
        root.get(COMMENT)?.let {
            if (!it.isString) throw CorrectionsFileException("$name: $COMMENT is not text")
        }
        val list =
            root.get(CORRECTIONS)?.takeIf { it.isArray }
                ?: throw CorrectionsFileException("$name: $CORRECTIONS is missing or not a list")

        val corrections = list.values().mapIndexed { index, node -> entry(node, "$name: $CORRECTIONS[$index]") }
        val seen = mutableSetOf<Triple<BaseDataEntity, String, String>>()
        corrections.forEachIndexed { index, correction ->
            if (!seen.add(Triple(correction.entity, correction.entityKey, correction.field))) {
                throw CorrectionsFileException("$name: $CORRECTIONS[$index] repeats $correction")
            }
        }
        return corrections
    }

    private fun entry(
        node: JsonNode,
        label: String,
    ): Correction {
        if (!node.isObject) throw CorrectionsFileException("$label: not a JSON object")
        node.propertyNames().firstOrNull { it !in ENTRY_PROPERTIES }?.let {
            throw CorrectionsFileException("$label: unknown property \"$it\"")
        }
        val entityCode = node.requireText("entity", 16, label)
        val entity =
            BaseDataEntity.fromCode(entityCode)
                ?: throw CorrectionsFileException(
                    "$label: unknown entity \"$entityCode\", expected one of " +
                        BaseDataEntity.entries.joinToString { it.code },
                )
        val value = node.get("value") ?: throw CorrectionsFileException("$label: value is missing (use null to empty)")
        val note = node.get("note")?.takeUnless { it.isNull }
        if (note != null && !note.isString) throw CorrectionsFileException("$label: note is not text")
        return Correction(
            entity = entity,
            entityKey = node.requireText("key", BaseDataLimits.CORRECTION_KEY, label),
            field = node.requireText("field", BaseDataLimits.CORRECTION_FIELD, label),
            value = value,
            origin = CorrectionOrigin.FILE,
            note =
                note?.stringValue()?.also {
                    if (it.length > BaseDataLimits.CORRECTION_NOTE) {
                        throw CorrectionsFileException(
                            "$label: note is longer than ${BaseDataLimits.CORRECTION_NOTE} characters",
                        )
                    }
                },
        )
    }

    private fun JsonNode.requireText(
        name: String,
        maxLength: Int,
        label: String,
    ): String {
        val node = get(name)
        if (node == null || !node.isString) throw CorrectionsFileException("$label: $name is missing or not text")
        val text = node.stringValue()
        if (text.isBlank()) throw CorrectionsFileException("$label: $name is empty")
        if (text.length >
            maxLength
        ) {
            throw CorrectionsFileException("$label: $name is longer than $maxLength characters")
        }
        return text
    }

    private const val COMMENT = "_comment"
    private const val CORRECTIONS = "corrections"
    private val ROOT_PROPERTIES = setOf(COMMENT, CORRECTIONS)
    private val ENTRY_PROPERTIES = setOf("entity", "key", "field", "value", "note")

    /** Reads trees only. Duplicate properties are an error, so that no entry is silently lost. */
    private val mapper: JsonMapper =
        JsonMapper
            .builder()
            .enable(DeserializationFeature.FAIL_ON_TRAILING_TOKENS)
            .enable(StreamReadFeature.STRICT_DUPLICATE_DETECTION)
            .build()
}

/** The corrections file cannot be used: the run fails and no data is written. */
class CorrectionsFileException(
    message: String,
    cause: Throwable? = null,
) : RuntimeException(message, cause)
