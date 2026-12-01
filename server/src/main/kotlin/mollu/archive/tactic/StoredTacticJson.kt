package mollu.archive.tactic

import com.fasterxml.jackson.annotation.JsonTypeInfo
import mollu.archive.tactic.document.TacticDocument
import mollu.archive.tactic.document.TacticJson
import tools.jackson.core.JacksonException
import java.lang.reflect.Modifier

/**
 * A stored document or draft that no longer reads back with the strict [TacticJson.mapper]. It
 * carries only what [StoredTacticJson.describe] lets out: the tactic (where known), the class of
 * Jackson's exception and the masked schema path. It never has a cause: Tomcat and the log
 * frameworks print the whole cause chain, and Jackson's message quotes the stored JSON.
 */
class UnreadableStoredJsonException(
    /** The class of Jackson's exception, for the tests and the log; never the exception itself. */
    val kind: Class<out JacksonException>,
    /** [StoredTacticJson.schemaPath] of Jackson's exception. */
    val path: String,
    /** What was read, never its content: `document of tactic <id>`, `stored TacticDocument`. */
    val subject: String,
) : RuntimeException("Unreadable $subject: ${kind.simpleName} at ${path.ifEmpty { StoredTacticJson.ROOT }}") {
    /**
     * The same failure with the tactic named, again without a cause. The JPA paths fail inside
     * Hibernate, where the tactic is not known; [TacticService] adds it, as the Tomcat ERROR line
     * names neither the request's address nor the tactic, and there is no request log.
     */
    fun ofTactic(publicId: String): UnreadableStoredJsonException =
        UnreadableStoredJsonException(kind, path, "$subject of tactic $publicId")
}

/**
 * The one place that reads what is stored in the tactic's jsonb columns, or turns the failure of
 * such a read into an [UnreadableStoredJsonException]. The read of one tactic and the public
 * list read the document with jOOQ through
 * [readDocument]; the JPA paths (edit read, save, draft save) read both columns through
 * [StoredJsonFormatMapper], which uses [unreadable], and [TacticService] names the tactic there
 * ([UnreadableStoredJsonException.ofTactic]).
 *
 * What a stored value holds is the author's (memos, labels, and whatever an unknown key or kind
 * was called), so nothing of Jackson's message, the values or the cause is passed on.
 */
object StoredTacticJson {
    private val documentPackage = TacticDocument::class.java.packageName

    /** Shown for a path element that is not a name of our schema. */
    const val MASK = "*"

    /** Shown for an empty path: the failure is at the top, or the parser gave no place. */
    const val ROOT = "(root)"

    /** The stored document of tactic [publicId], read strictly. */
    fun readDocument(
        json: String,
        publicId: String,
    ): TacticDocument =
        try {
            TacticJson.mapper.readValue(json, TacticDocument::class.java)
        } catch (error: JacksonException) {
            throw unreadable("document of tactic $publicId", error)
        }

    /** The exception to throw instead of [error]; [subject] says what was read, never its content. */
    fun unreadable(
        subject: String,
        error: JacksonException,
    ): UnreadableStoredJsonException = UnreadableStoredJsonException(error.javaClass, schemaPath(error), subject)

    /** `UnrecognizedPropertyException at parties[0].steps[0].*`: the class and the masked path. */
    fun describe(
        error: JacksonException,
        path: String = schemaPath(error),
    ): String = "${error.javaClass.simpleName} at ${path.ifEmpty { ROOT }}"

    /**
     * Where Jackson was, as property names and list indexes (`parties[0].steps[2].blocks[1].kind`),
     * "" at the top.
     *
     * An index is always kept: it is a position, not content. A property name is kept only when it
     * is on the allow-list of [isSchemaName]; anything else is [MASK]. An allow-list rather than
     * masking by exception type, because the name of every reference comes from the stored JSON:
     * [tools.jackson.databind.exc.UnrecognizedPropertyException] names the unknown key, a missing
     * or wrong item names a known one, and a draft (a JSON tree, read with no type) or a map would
     * name its keys under any exception class. Only the names our document classes declare are
     * known to be ours.
     */
    fun schemaPath(error: JacksonException): String =
        buildString {
            for (reference in error.path) {
                val name = reference.propertyName
                when {
                    name != null -> {
                        if (isNotEmpty()) append('.')
                        append(if (isSchemaName(reference.from(), name)) name else MASK)
                    }

                    reference.index >= 0 -> {
                        append('[').append(reference.index).append(']')
                    }

                    else -> {
                        if (isNotEmpty()) append('.')
                        append(MASK)
                    }
                }
            }
        }

    /**
     * Whether [name] is a property of the document class Jackson was reading ([from] is that class,
     * or an instance of it): a declared non-static field of a class in the document package (the
     * JSON names are the Kotlin property names there, with no renaming), or the type property
     * (`kind`, `type`) of its [JsonTypeInfo]. Anything outside that package, such as a JSON tree
     * node or a map, has no schema names.
     */
    fun isSchemaName(
        from: Any?,
        name: String,
    ): Boolean {
        val type = from as? Class<*> ?: from?.javaClass ?: return false
        if (type.packageName != documentPackage) return false
        val declared =
            type.declaredFields.any { !Modifier.isStatic(it.modifiers) && !it.isSynthetic && it.name == name }
        return declared || typeProperties(type).contains(name)
    }

    private fun typeProperties(type: Class<*>): Set<String> =
        (listOf(type) + type.interfaces)
            .mapNotNull { it.getAnnotation(JsonTypeInfo::class.java)?.property }
            .filter { it.isNotEmpty() }
            .toSet()
}
