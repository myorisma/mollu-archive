package mollu.archive.basedata

import mollu.archive.assets.RaidPictureKind
import org.springframework.core.io.DefaultResourceLoader
import tools.jackson.core.JacksonException
import tools.jackson.core.StreamReadFeature
import tools.jackson.databind.DeserializationFeature
import tools.jackson.databind.json.JsonMapper
import java.io.IOException

/**
 * Reads the main story volume picture file (spec 11.1 v1.209), by default
 * `classpath:base-data/main-story-art.json` (`mollu.import.main-story-art`): each volume label as
 * written in `main_story` details (`volume`) to the slug of its picture under `stories/main-volume/`.
 *
 * ```json
 * {
 *   "_comment": "...",
 *   "volumes": {"Vol.4 카르바노그의 토끼 편": "vol-4"}
 * }
 * ```
 *
 * Strict, as [BossArtFile]: an unknown property, a value that is not text, a duplicate label or a
 * slug the code has no picture for ([RaidPictureKind.MAIN_VOLUME]) makes the whole file fail with
 * [MainStoryArtFileException].
 */
object MainStoryArtFile {
    const val DEFAULT_LOCATION = "classpath:base-data/main-story-art.json"

    /** [location] is a Spring resource location: `classpath:…` or `file:…`. Label to slug. */
    fun read(location: String): Map<String, String> {
        val resource = DefaultResourceLoader().getResource(location)
        val bytes =
            try {
                resource.inputStream.use { it.readBytes() }
            } catch (e: IOException) {
                throw MainStoryArtFileException("main story art file $resource cannot be read: ${e.message}", e)
            }
        return parse(bytes, "main story art file ${resource.description}")
    }

    fun parse(
        bytes: ByteArray,
        name: String = "main story art file",
        slugs: Set<String> =
            RaidPictureKind.MAIN_VOLUME.pictures
                .map { it.name }
                .toSet(),
    ): Map<String, String> {
        val root =
            try {
                mapper.readTree(bytes)
            } catch (e: JacksonException) {
                throw MainStoryArtFileException("$name: not valid JSON (${e.originalMessage})", e)
            }
        if (root == null || !root.isObject) throw MainStoryArtFileException("$name: the top level is not a JSON object")
        root.propertyNames().firstOrNull { it != COMMENT && it != VOLUMES }?.let {
            throw MainStoryArtFileException("$name: unknown property \"$it\"")
        }
        root.get(COMMENT)?.let {
            if (!it.isString) throw MainStoryArtFileException("$name: $COMMENT is not text")
        }
        val volumes =
            root.get(VOLUMES)?.takeIf { it.isObject }
                ?: throw MainStoryArtFileException("$name: $VOLUMES is missing or not an object")
        return volumes.propertyNames().associateWith { label ->
            val slug = volumes.get(label)
            if (!slug.isString) throw MainStoryArtFileException("$name: $VOLUMES.\"$label\" is not text")
            if (slug.stringValue() !in slugs) {
                throw MainStoryArtFileException(
                    "$name: $VOLUMES.\"$label\": no main story volume picture has the slug \"${slug.stringValue()}\"",
                )
            }
            slug.stringValue()
        }
    }

    /** The labels of [volumes] without an entry in [art], each once, in order. */
    fun unmapped(
        volumes: List<String>,
        art: Map<String, String>,
    ): List<String> = volumes.distinct().filter { it !in art }

    private const val COMMENT = "_comment"
    private const val VOLUMES = "volumes"

    /** Reads trees only. Duplicate labels are an error, so that no value is silently lost. */
    private val mapper: JsonMapper =
        JsonMapper
            .builder()
            .enable(DeserializationFeature.FAIL_ON_TRAILING_TOKENS)
            .enable(StreamReadFeature.STRICT_DUPLICATE_DETECTION)
            .build()
}

/** The main story art file cannot be used: the import fails and rolls back. */
class MainStoryArtFileException(
    message: String,
    cause: Throwable? = null,
) : RuntimeException(message, cause)
