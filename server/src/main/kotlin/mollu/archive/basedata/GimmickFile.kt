package mollu.archive.basedata

import org.springframework.core.io.DefaultResourceLoader
import org.springframework.core.io.Resource
import tools.jackson.core.JacksonException
import tools.jackson.core.StreamReadFeature
import tools.jackson.databind.DeserializationFeature
import tools.jackson.databind.JsonNode
import tools.jackson.databind.json.JsonMapper
import java.io.IOException

/** One boss gimmick of [GimmickFile]. The columns of `gimmicks` (V5, V6) that the file sets. */
data class FileGimmick(
    val id: Long,
    /** `bosses.key`. Whether such a boss exists is checked by the import. */
    val boss: String,
    val name: String,
    val category: GimmickCategory?,
    val playerAction: Boolean,
    val arrowBefore: Boolean,
    val displayOrder: Int,
    val active: Boolean,
)

/**
 * Reads the boss gimmick file (plan step 10, section 3.3), by default
 * `classpath:base-data/gimmicks.json` (`mollu.import.gimmicks`).
 *
 * ```json
 * {
 *   "_comment": "...",
 *   "gimmicks": [
 *     {"id": 103, "boss": "drumbarka", "name": "크레인", "category": "field_object",
 *      "playerAction": true, "arrowBefore": true, "displayOrder": 1, "active": true}
 *   ]
 * }
 * ```
 *
 * Strict: an unknown property, a missing one (only `category` may be left out or null), a wrong
 * type, an ID outside [MIN_ID]..[MAX_ID], an ID twice or one name twice for a boss makes the whole
 * file fail with [GimmickFileException]. Only what needs no database is checked here.
 */
object GimmickFile {
    const val DEFAULT_LOCATION = "classpath:base-data/gimmicks.json"

    /**
     * The file's ID range (plan step 10, section 3.2). Below it are the common blocks (V6), above
     * it what the sequence gives out: the import moves the sequence past [MAX_ID].
     */
    const val MIN_ID = 101L
    const val MAX_ID = 9999L

    /** `gimmicks.name` and `gimmicks.boss_key`. */
    private const val MAX_NAME = 100
    private const val MAX_BOSS_KEY = 32

    /** [location] is a Spring resource location: `classpath:…` or `file:…`. */
    fun read(location: String): List<FileGimmick> = read(DefaultResourceLoader().getResource(location))

    fun read(resource: Resource): List<FileGimmick> {
        val bytes =
            try {
                resource.inputStream.use { it.readBytes() }
            } catch (e: IOException) {
                throw GimmickFileException("gimmick file $resource cannot be read: ${e.message}", e)
            }
        return parse(bytes, "gimmick file ${resource.description}")
    }

    /** Every gimmick of the file, in file order. */
    fun parse(
        bytes: ByteArray,
        name: String = "gimmick file",
    ): List<FileGimmick> {
        val root =
            try {
                mapper.readTree(bytes)
            } catch (e: JacksonException) {
                throw GimmickFileException("$name: not valid JSON (${e.originalMessage})", e)
            }
        if (root == null || !root.isObject) throw GimmickFileException("$name: the top level is not a JSON object")
        root.propertyNames().firstOrNull { it !in ROOT_PROPERTIES }?.let {
            throw GimmickFileException("$name: unknown property \"$it\"")
        }
        root.get(COMMENT)?.let {
            if (!it.isString) throw GimmickFileException("$name: $COMMENT is not text")
        }
        val list =
            root.get(GIMMICKS)?.takeIf { it.isArray }
                ?: throw GimmickFileException("$name: $GIMMICKS is missing or not a list")

        val gimmicks = list.values().mapIndexed { index, node -> entry(node, "$name: $GIMMICKS[$index]") }
        val ids = mutableSetOf<Long>()
        val names = mutableSetOf<Pair<String, String>>()
        gimmicks.forEachIndexed { index, gimmick ->
            if (!ids.add(gimmick.id)) {
                throw GimmickFileException("$name: $GIMMICKS[$index] repeats id ${gimmick.id}")
            }
            if (!names.add(gimmick.boss to gimmick.name)) {
                throw GimmickFileException(
                    "$name: $GIMMICKS[$index] repeats the name \"${gimmick.name}\" of boss ${gimmick.boss}",
                )
            }
        }
        return gimmicks
    }

    private fun entry(
        node: JsonNode,
        label: String,
    ): FileGimmick {
        if (!node.isObject) throw GimmickFileException("$label: not a JSON object")
        node.propertyNames().firstOrNull { it !in ENTRY_PROPERTIES }?.let {
            throw GimmickFileException("$label: unknown property \"$it\"")
        }
        val id = node.requireInt("id", label).toLong()
        if (id !in MIN_ID..MAX_ID) throw GimmickFileException("$label: id $id is outside $MIN_ID..$MAX_ID")
        val category =
            node.get("category")?.takeUnless { it.isNull }?.let { value ->
                value.takeIf { it.isString }?.let { GimmickCategory.fromCode(it.stringValue()) }
                    ?: throw GimmickFileException(
                        "$label: unknown category $value, expected null or one of " +
                            GimmickCategory.entries.joinToString { it.code },
                    )
            }
        return FileGimmick(
            id = id,
            boss = node.requireText("boss", MAX_BOSS_KEY, label),
            name = node.requireText("name", MAX_NAME, label),
            category = category,
            playerAction = node.requireBoolean("playerAction", label),
            arrowBefore = node.requireBoolean("arrowBefore", label),
            displayOrder = node.requireInt("displayOrder", label),
            active = node.requireBoolean("active", label),
        )
    }

    private fun JsonNode.requireText(
        name: String,
        maxLength: Int,
        label: String,
    ): String {
        val node = get(name)
        if (node == null || !node.isString) throw GimmickFileException("$label: $name is missing or not text")
        val text = node.stringValue()
        if (text.isBlank()) throw GimmickFileException("$label: $name is empty")
        if (text.length > maxLength) {
            throw GimmickFileException("$label: $name is longer than $maxLength characters")
        }
        return text
    }

    /** A whole number that fits an `Int`; `1.0` and `"1"` are not. */
    private fun JsonNode.requireInt(
        name: String,
        label: String,
    ): Int {
        val node = get(name)
        if (node == null || !node.isIntegralNumber || !node.canConvertToInt()) {
            throw GimmickFileException("$label: $name is missing or not a whole number")
        }
        return node.intValue()
    }

    private fun JsonNode.requireBoolean(
        name: String,
        label: String,
    ): Boolean {
        val node = get(name)
        if (node == null || !node.isBoolean) throw GimmickFileException("$label: $name is missing or not true or false")
        return node.booleanValue()
    }

    private const val COMMENT = "_comment"
    private const val GIMMICKS = "gimmicks"
    private val ROOT_PROPERTIES = setOf(COMMENT, GIMMICKS)
    private val ENTRY_PROPERTIES =
        setOf("id", "boss", "name", "category", "playerAction", "arrowBefore", "displayOrder", "active")

    /** Reads trees only. Duplicate properties are an error, so that no value is silently lost. */
    private val mapper: JsonMapper =
        JsonMapper
            .builder()
            .enable(DeserializationFeature.FAIL_ON_TRAILING_TOKENS)
            .enable(StreamReadFeature.STRICT_DUPLICATE_DETECTION)
            .build()
}

/**
 * The boss gimmick file cannot be used, or does not fit the gimmicks already there: the run fails
 * and all of its data is rolled back.
 */
class GimmickFileException(
    message: String,
    cause: Throwable? = null,
) : RuntimeException(message, cause)
