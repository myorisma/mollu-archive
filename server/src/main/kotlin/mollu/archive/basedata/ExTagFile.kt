package mollu.archive.basedata

import org.springframework.core.io.DefaultResourceLoader
import org.springframework.core.io.Resource
import tools.jackson.core.JacksonException
import tools.jackson.core.StreamReadFeature
import tools.jackson.databind.DeserializationFeature
import tools.jackson.databind.JsonNode
import tools.jackson.databind.json.JsonMapper
import java.io.IOException

/** The values of one tag that a [FileExTag] sets. */
data class FileExTagValues(
    val name: String,
    val mark: ExTagMark,
    val number: Int?,
    val modeState: ExTagModeState?,
    val order: Int,
    /** How many students the player picks with the tag (`target_count`): 1 or 2. */
    val targets: Int = 1,
)

/**
 * One entry of [ExTagFile] (spec 6.2 "EX 단계 태그").
 *
 * - [values] set: a tag. It fills the seeded blank tag of [seedId], or is added as a new tag.
 * - [values] null: a "switch off" entry (`"enabled": false` alone). It switches off the seeded
 *   blank tag of [seedId], which it always has.
 */
data class FileExTag(
    /** Unique in the file; the tag keeps it in `file_key`, so the entry is applied once. */
    val key: String,
    /** Whether such a student exists is checked by the import. */
    val studentId: Int,
    /** A SchaleDB extra skill `Id`, or null for a tag no seed made (the main EX's own tag). */
    val seedId: String?,
    val values: FileExTagValues?,
    val enabled: Boolean,
)

/**
 * Reads the EX step tag file (spec 6.2), by default `classpath:base-data/ex-tags.json`
 * (`mollu.import.ex-tags`). The top level is a list of entries:
 *
 * ```json
 * [
 *   {"key": "aris-armed-charge-2", "studentId": 10134, "seedId": "CH0334Ex04", "name": "2충전",
 *    "mark": "charge", "number": 2, "order": 2},
 *   {"key": "ibuki-swimsuit-aim", "studentId": 20060, "seedId": null, "name": "지정",
 *    "mark": "designate", "order": 1, "targets": 2},
 *   {"key": "aris-armed-extra-as-ex", "studentId": 10134, "seedId": "CH0334Ex01", "enabled": false}
 * ]
 * ```
 *
 * Strict, like [GimmickFile]: an unknown property, a wrong type, a bad key, a key twice, a seed
 * twice for one student, a number outside 1..9, a mode tag without a state (or with a number) or
 * a state on another tag makes the whole file fail with [ExTagFileException]. Only what needs no
 * database is checked here.
 */
object ExTagFile {
    const val DEFAULT_LOCATION = "classpath:base-data/ex-tags.json"

    /** `student_ex_tags.name`, `file_key` and `seed_id`. */
    private const val MAX_NAME = 100
    private const val MAX_KEY = 100
    private const val MAX_SEED_ID = 64

    const val MIN_NUMBER = 1
    const val MAX_NUMBER = 9

    /** Lowercase letters, digits and single hyphens between them. */
    private val KEY = Regex("^[a-z0-9]+(-[a-z0-9]+)*$")

    /** [location] is a Spring resource location: `classpath:…` or `file:…`. */
    fun read(location: String): List<FileExTag> = read(DefaultResourceLoader().getResource(location))

    fun read(resource: Resource): List<FileExTag> {
        val bytes =
            try {
                resource.inputStream.use { it.readBytes() }
            } catch (e: IOException) {
                throw ExTagFileException("EX tag file $resource cannot be read: ${e.message}", e)
            }
        return parse(bytes, "EX tag file ${resource.description}")
    }

    /** Every entry of the file, in file order. */
    fun parse(
        bytes: ByteArray,
        name: String = "EX tag file",
    ): List<FileExTag> {
        val root =
            try {
                mapper.readTree(bytes)
            } catch (e: JacksonException) {
                throw ExTagFileException("$name: not valid JSON (${e.originalMessage})", e)
            }
        if (root == null || !root.isArray) throw ExTagFileException("$name: the top level is not a list")

        val tags = root.values().mapIndexed { index, node -> entry(node, "$name: [$index]") }
        val keys = mutableSetOf<String>()
        val seeds = mutableSetOf<Pair<Int, String>>()
        tags.forEachIndexed { index, tag ->
            if (!keys.add(tag.key)) throw ExTagFileException("$name: [$index] repeats the key \"${tag.key}\"")
            if (tag.seedId != null && !seeds.add(tag.studentId to tag.seedId)) {
                throw ExTagFileException(
                    "$name: [$index] repeats the seed ${tag.seedId} of student ${tag.studentId}",
                )
            }
        }
        return tags
    }

    private fun entry(
        node: JsonNode,
        label: String,
    ): FileExTag {
        if (!node.isObject) throw ExTagFileException("$label: not a JSON object")
        node.propertyNames().firstOrNull { it !in PROPERTIES }?.let {
            throw ExTagFileException("$label: unknown property \"$it\"")
        }
        val key = node.requireText("key", MAX_KEY, label)
        if (!KEY.matches(key)) {
            throw ExTagFileException("$label: key \"$key\" is not lowercase letters and digits joined by hyphens")
        }
        val at = "$label (key $key)"
        val studentId = node.requireInt("studentId", at)
        val seedId = node.optionalText("seedId", MAX_SEED_ID, at)
        val enabled =
            node.present("enabled")?.let {
                if (!it.isBoolean) throw ExTagFileException("$at: enabled is not true or false")
                it.booleanValue()
            } ?: true

        if (VALUE_PROPERTIES.none { node.present(it) != null }) {
            // A switch-off entry: the seeded blank tag it switches off is found by its seed.
            if (enabled) throw ExTagFileException("$at: no name; only an entry with \"enabled\": false may have none")
            if (seedId == null) throw ExTagFileException("$at: an entry that only switches off needs a seedId")
            return FileExTag(key, studentId, seedId, null, enabled = false)
        }

        val mark =
            node.requireText("mark", MAX_NAME, at).let {
                ExTagMark.fromCode(it)
                    ?: throw ExTagFileException(
                        "$at: unknown mark \"$it\", expected one of ${ExTagMark.entries.joinToString { m -> m.code }}",
                    )
            }
        val number =
            node.present("number")?.let {
                if (!it.isIntegralNumber || !it.canConvertToInt() || it.intValue() !in MIN_NUMBER..MAX_NUMBER) {
                    throw ExTagFileException("$at: number is not a whole number from $MIN_NUMBER to $MAX_NUMBER")
                }
                it.intValue()
            }
        val modeState =
            node.optionalText("modeState", MAX_NAME, at)?.let {
                ExTagModeState.fromCode(it)
                    ?: throw ExTagFileException("$at: unknown modeState \"$it\", expected on or off")
            }
        if (mark == ExTagMark.MODE) {
            if (modeState == null) throw ExTagFileException("$at: a mode tag needs a modeState")
            if (number != null) throw ExTagFileException("$at: a mode tag has no number")
        } else if (modeState != null) {
            throw ExTagFileException("$at: only a mode tag has a modeState")
        }
        val values =
            FileExTagValues(
                name = node.requireText("name", MAX_NAME, at),
                mark = mark,
                number = number,
                modeState = modeState,
                order = node.requireInt("order", at),
                targets =
                    node.present("targets")?.let {
                        if (!it.isIntegralNumber || !it.canConvertToInt() || it.intValue() !in 1..2) {
                            throw ExTagFileException("$at: targets is not 1 or 2")
                        }
                        it.intValue()
                    } ?: 1,
            )
        return FileExTag(key, studentId, seedId, values, enabled)
    }

    /** The value of [name], or null when it is absent or JSON null. */
    private fun JsonNode.present(name: String): JsonNode? = get(name)?.takeUnless { it.isNull }

    private fun JsonNode.requireText(
        name: String,
        maxLength: Int,
        label: String,
    ): String = optionalText(name, maxLength, label) ?: throw ExTagFileException("$label: $name is missing")

    private fun JsonNode.optionalText(
        name: String,
        maxLength: Int,
        label: String,
    ): String? {
        val node = present(name) ?: return null
        if (!node.isString) throw ExTagFileException("$label: $name is not text")
        val text = node.stringValue()
        if (text.isBlank()) throw ExTagFileException("$label: $name is empty")
        if (text.length > maxLength) throw ExTagFileException("$label: $name is longer than $maxLength characters")
        return text
    }

    /** A whole number that fits an `Int`; `1.0` and `"1"` are not. */
    private fun JsonNode.requireInt(
        name: String,
        label: String,
    ): Int {
        val node = present(name)
        if (node == null || !node.isIntegralNumber || !node.canConvertToInt()) {
            throw ExTagFileException("$label: $name is missing or not a whole number")
        }
        return node.intValue()
    }

    /** What only a tag (not a switch-off entry) has. */
    private val VALUE_PROPERTIES = listOf("name", "mark", "number", "modeState", "order", "targets")
    private val PROPERTIES = setOf("key", "studentId", "seedId", "enabled") + VALUE_PROPERTIES

    /** Reads trees only. Duplicate properties are an error, so that no value is silently lost. */
    private val mapper: JsonMapper =
        JsonMapper
            .builder()
            .enable(DeserializationFeature.FAIL_ON_TRAILING_TOKENS)
            .enable(StreamReadFeature.STRICT_DUPLICATE_DETECTION)
            .build()
}

/** The EX step tag file cannot be used: the run fails and all of its data is rolled back. */
class ExTagFileException(
    message: String,
    cause: Throwable? = null,
) : RuntimeException(message, cause)
