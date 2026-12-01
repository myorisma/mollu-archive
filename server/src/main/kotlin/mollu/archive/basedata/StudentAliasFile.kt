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
 * One line of the costume prefix table: the user rule alias of a costume student starts with each
 * of [prefixes] instead of the costume's first letter (spec 14.62, "옷 이름 머리글자 표").
 */
data class CostumePrefix(
    /** The costume name as it stands in the brackets of a student name: "무장". */
    val costume: String,
    val prefixes: List<String>,
)

/**
 * One exception of the alias file (spec 14.62, "처음 예외 목록"). [enabled] true adds [alias] to
 * the student; false turns off that student's rule or SchaleDB alias of the same text.
 */
data class FileAlias(
    val studentId: Int,
    val alias: String,
    val enabled: Boolean,
)

data class StudentAliasFileContent(
    val costumePrefixes: List<CostumePrefix>,
    val aliases: List<FileAlias>,
) {
    companion object {
        val EMPTY = StudentAliasFileContent(emptyList(), emptyList())
    }
}

/**
 * Reads the student alias file (spec section 10, step 11f), by default
 * `classpath:base-data/student-aliases.json` (`mollu.import.student-aliases`).
 *
 * ```json
 * {
 *   "_comment": "...",
 *   "costumePrefixes": [{ "costume": "무장", "prefixes": ["무", "임"] }],
 *   "aliases": [
 *     { "studentId": 10145, "alias": "수키키" },
 *     { "studentId": 10145, "alias": "수사키", "enabled": false }
 *   ]
 * }
 * ```
 *
 * Strict like [GimmickFile]: an unknown or missing property, a wrong type, a costume twice, or one
 * alias twice for a student (compared as the search compares, [StudentAliases.searchText]) makes
 * the whole file fail with [StudentAliasFileException]. Whether a student exists is checked by the
 * import, which skips such a line with a warning.
 */
object StudentAliasFile {
    const val DEFAULT_LOCATION = "classpath:base-data/student-aliases.json"

    /** `student_aliases.alias`. */
    const val MAX_ALIAS = 100

    /** [location] is a Spring resource location: `classpath:…` or `file:…`. */
    fun read(location: String): StudentAliasFileContent = read(DefaultResourceLoader().getResource(location))

    fun read(resource: Resource): StudentAliasFileContent {
        val bytes =
            try {
                resource.inputStream.use { it.readBytes() }
            } catch (e: IOException) {
                throw StudentAliasFileException("student alias file $resource cannot be read: ${e.message}", e)
            }
        return parse(bytes, "student alias file ${resource.description}")
    }

    fun parse(
        bytes: ByteArray,
        name: String = "student alias file",
    ): StudentAliasFileContent {
        val root =
            try {
                mapper.readTree(bytes)
            } catch (e: JacksonException) {
                throw StudentAliasFileException("$name: not valid JSON (${e.originalMessage})", e)
            }
        if (root == null || !root.isObject) throw StudentAliasFileException("$name: the top level is not a JSON object")
        root.checkProperties(ROOT_PROPERTIES, name)
        root.get(COMMENT)?.let {
            if (!it.isString) throw StudentAliasFileException("$name: $COMMENT is not text")
        }

        val prefixes =
            root.requireList(COSTUME_PREFIXES, name).mapIndexed { index, node ->
                prefix(node, "$name: $COSTUME_PREFIXES[$index]")
            }
        val costumes = mutableSetOf<String>()
        prefixes.forEachIndexed { index, line ->
            if (!costumes.add(line.costume)) {
                throw StudentAliasFileException(
                    "$name: $COSTUME_PREFIXES[$index] repeats the costume \"${line.costume}\"",
                )
            }
        }

        val aliases =
            root.requireList(ALIASES, name).mapIndexed { index, node ->
                alias(node, "$name: $ALIASES[$index]")
            }
        val seen = mutableSetOf<Pair<Int, String>>()
        aliases.forEachIndexed { index, line ->
            if (!seen.add(line.studentId to StudentAliases.searchText(line.alias))) {
                throw StudentAliasFileException(
                    "$name: $ALIASES[$index] repeats the alias \"${line.alias}\" of student ${line.studentId}",
                )
            }
        }
        return StudentAliasFileContent(prefixes, aliases)
    }

    private fun prefix(
        node: JsonNode,
        label: String,
    ): CostumePrefix {
        if (!node.isObject) throw StudentAliasFileException("$label: not a JSON object")
        node.checkProperties(PREFIX_PROPERTIES, label)
        val costume = node.requireText("costume", label)
        val list = node.requireList("prefixes", label)
        val prefixes =
            list.mapIndexed { index, value ->
                if (!value.isString || value.stringValue().isBlank()) {
                    throw StudentAliasFileException("$label: prefixes[$index] is not text or is empty")
                }
                value.stringValue().trim()
            }
        if (prefixes.isEmpty()) throw StudentAliasFileException("$label: prefixes is empty")
        if (prefixes.toSet().size != prefixes.size) {
            throw StudentAliasFileException("$label: prefixes repeats a prefix")
        }
        return CostumePrefix(costume, prefixes)
    }

    private fun alias(
        node: JsonNode,
        label: String,
    ): FileAlias {
        if (!node.isObject) throw StudentAliasFileException("$label: not a JSON object")
        node.checkProperties(ALIAS_PROPERTIES, label)
        val id = node.get("studentId")
        if (id == null || !id.isIntegralNumber || !id.canConvertToInt()) {
            throw StudentAliasFileException("$label: studentId is missing or not a whole number")
        }
        val enabled =
            node.get("enabled")?.let {
                if (!it.isBoolean) throw StudentAliasFileException("$label: enabled is not true or false")
                it.booleanValue()
            } ?: true
        return FileAlias(id.intValue(), node.requireText("alias", label), enabled)
    }

    private fun JsonNode.checkProperties(
        allowed: Set<String>,
        label: String,
    ) {
        propertyNames().firstOrNull { it !in allowed }?.let {
            throw StudentAliasFileException("$label: unknown property \"$it\"")
        }
    }

    private fun JsonNode.requireList(
        name: String,
        label: String,
    ): List<JsonNode> =
        get(name)?.takeIf { it.isArray }?.values()?.toList()
            ?: throw StudentAliasFileException("$label: $name is missing or not a list")

    private fun JsonNode.requireText(
        name: String,
        label: String,
    ): String {
        val node = get(name)
        if (node == null || !node.isString) throw StudentAliasFileException("$label: $name is missing or not text")
        val text = node.stringValue().trim()
        if (text.isEmpty() || StudentAliases.searchText(text).isEmpty()) {
            throw StudentAliasFileException("$label: $name is empty")
        }
        if (text.length > MAX_ALIAS) {
            throw StudentAliasFileException("$label: $name is longer than $MAX_ALIAS characters")
        }
        return text
    }

    private const val COMMENT = "_comment"
    private const val COSTUME_PREFIXES = "costumePrefixes"
    private const val ALIASES = "aliases"
    private val ROOT_PROPERTIES = setOf(COMMENT, COSTUME_PREFIXES, ALIASES)
    private val PREFIX_PROPERTIES = setOf("costume", "prefixes")
    private val ALIAS_PROPERTIES = setOf("studentId", "alias", "enabled")

    /** Reads trees only. Duplicate properties are an error, so that no value is silently lost. */
    private val mapper: JsonMapper =
        JsonMapper
            .builder()
            .enable(DeserializationFeature.FAIL_ON_TRAILING_TOKENS)
            .enable(StreamReadFeature.STRICT_DUPLICATE_DETECTION)
            .build()
}

/** The student alias file cannot be used: the run fails and all of its data is rolled back. */
class StudentAliasFileException(
    message: String,
    cause: Throwable? = null,
) : RuntimeException(message, cause)
