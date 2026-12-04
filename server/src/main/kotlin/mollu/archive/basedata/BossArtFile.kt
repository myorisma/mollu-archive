package mollu.archive.basedata

import org.springframework.core.io.DefaultResourceLoader
import org.springframework.core.io.Resource
import tools.jackson.core.JacksonException
import tools.jackson.core.StreamReadFeature
import tools.jackson.databind.DeserializationFeature
import tools.jackson.databind.JsonNode
import tools.jackson.databind.json.JsonMapper
import java.io.IOException
import java.math.BigDecimal
import java.math.RoundingMode

/** Which boss picture a face point belongs to (spec 6.2 `bosses`, 11.1). */
enum class BossArtVariant(
    override val code: String,
) : BaseDataCode {
    /** The boss banner: the card's picture up to EXTREME, and above when there is no Insane one. */
    NORMAL("normal"),

    /** The Insane illustration: the card's picture for INSANE, TORMENT and LUNATIC. */
    INSANE("insane"),
    ;

    companion object {
        fun fromCode(code: String): BossArtVariant? = entries.firstOrNull { it.code == code }
    }
}

/** One face point of [BossArtFile]: x and y in percent of the picture, 0 to 100. */
data class FileBossFacePoint(
    /** `bosses.key`. Whether such a boss exists is checked by the import. */
    val boss: String,
    val variant: BossArtVariant,
    val faceX: Int,
    val faceY: Int,
    /**
     * How high the card draws the picture, as a share of its height ([BossArtFile.SCALES], two
     * decimals); null without one, which the card reads as 1.
     */
    val scale: BigDecimal? = null,
)

/**
 * Reads the face point file of the My tactics card's boss pictures (spec 6.2, 11.1), by default
 * `classpath:base-data/boss-art.json` (`mollu.import.boss-art`).
 *
 * ```json
 * {
 *   "_comment": "...",
 *   "points": [
 *     {"boss": "binah", "variant": "insane", "faceX": 27, "faceY": 60},
 *     {"boss": "perorodzilla", "variant": "insane", "faceX": 36, "faceY": 62, "scale": 0.75}
 *   ]
 * }
 * ```
 *
 * `scale` is optional. Strict, as [GimmickFile]: an unknown property, a missing one, a wrong type, a
 * point outside 0 to 100, a scale outside [SCALES] or with more than two decimals, or a boss and
 * variant twice makes the whole file fail with [BossArtFileException].
 */
object BossArtFile {
    const val DEFAULT_LOCATION = "classpath:base-data/boss-art.json"

    private const val MAX_BOSS_KEY = 32
    private val PERCENT = 0..100

    /** The scales a picture may have, as `bosses.banner_scale` and `insane_scale` allow (V27). */
    val SCALES = BigDecimal("0.50")..BigDecimal("1.50")

    /** [location] is a Spring resource location: `classpath:…` or `file:…`. */
    fun read(location: String): List<FileBossFacePoint> = read(DefaultResourceLoader().getResource(location))

    fun read(resource: Resource): List<FileBossFacePoint> {
        val bytes =
            try {
                resource.inputStream.use { it.readBytes() }
            } catch (e: IOException) {
                throw BossArtFileException("boss art file $resource cannot be read: ${e.message}", e)
            }
        return parse(bytes, "boss art file ${resource.description}")
    }

    /** Every point of the file, in file order. */
    fun parse(
        bytes: ByteArray,
        name: String = "boss art file",
    ): List<FileBossFacePoint> {
        val root =
            try {
                mapper.readTree(bytes)
            } catch (e: JacksonException) {
                throw BossArtFileException("$name: not valid JSON (${e.originalMessage})", e)
            }
        if (root == null || !root.isObject) throw BossArtFileException("$name: the top level is not a JSON object")
        root.propertyNames().firstOrNull { it !in ROOT_PROPERTIES }?.let {
            throw BossArtFileException("$name: unknown property \"$it\"")
        }
        root.get(COMMENT)?.let {
            if (!it.isString) throw BossArtFileException("$name: $COMMENT is not text")
        }
        val list =
            root.get(POINTS)?.takeIf { it.isArray }
                ?: throw BossArtFileException("$name: $POINTS is missing or not a list")
        val points = list.values().mapIndexed { index, node -> entry(node, "$name: $POINTS[$index]") }
        val seen = mutableSetOf<Pair<String, BossArtVariant>>()
        points.forEachIndexed { index, point ->
            if (!seen.add(point.boss to point.variant)) {
                throw BossArtFileException(
                    "$name: $POINTS[$index] repeats the ${point.variant.code} picture of boss ${point.boss}",
                )
            }
        }
        return points
    }

    private fun entry(
        node: JsonNode,
        label: String,
    ): FileBossFacePoint {
        if (!node.isObject) throw BossArtFileException("$label: not a JSON object")
        node.propertyNames().firstOrNull { it !in ENTRY_PROPERTIES }?.let {
            throw BossArtFileException("$label: unknown property \"$it\"")
        }
        val boss = node.get("boss")
        if (boss == null || !boss.isString || boss.stringValue().isBlank()) {
            throw BossArtFileException("$label: boss is missing or not text")
        }
        if (boss.stringValue().length > MAX_BOSS_KEY) {
            throw BossArtFileException("$label: boss is longer than $MAX_BOSS_KEY characters")
        }
        val variant =
            node.get("variant")?.takeIf { it.isString }?.let { BossArtVariant.fromCode(it.stringValue()) }
                ?: throw BossArtFileException(
                    "$label: variant is missing or not one of ${BossArtVariant.entries.joinToString { it.code }}",
                )
        return FileBossFacePoint(
            boss = boss.stringValue(),
            variant = variant,
            faceX = node.requirePercent("faceX", label),
            faceY = node.requirePercent("faceY", label),
            scale = node.optionalScale(label),
        )
    }

    /** A number in [SCALES] with at most two decimals, kept with exactly two; null when absent. */
    private fun JsonNode.optionalScale(label: String): BigDecimal? {
        val node = get("scale") ?: return null
        if (!node.isNumber) throw BossArtFileException("$label: scale is not a number")
        val value = node.decimalValue()
        if (value.stripTrailingZeros().scale() > 2) {
            throw BossArtFileException("$label: scale $value has more than two decimals")
        }
        if (value !in SCALES) {
            throw BossArtFileException("$label: scale $value is outside ${SCALES.start}..${SCALES.endInclusive}")
        }
        return value.setScale(2, RoundingMode.UNNECESSARY)
    }

    /** A whole number from 0 to 100; `1.0` and `"1"` are not. */
    private fun JsonNode.requirePercent(
        name: String,
        label: String,
    ): Int {
        val node = get(name)
        if (node == null || !node.isIntegralNumber || !node.canConvertToInt()) {
            throw BossArtFileException("$label: $name is missing or not a whole number")
        }
        val value = node.intValue()
        if (value !in PERCENT) throw BossArtFileException("$label: $name $value is outside 0..100")
        return value
    }

    private const val COMMENT = "_comment"
    private const val POINTS = "points"
    private val ROOT_PROPERTIES = setOf(COMMENT, POINTS)
    private val ENTRY_PROPERTIES = setOf("boss", "variant", "faceX", "faceY", "scale")

    /** Reads trees only. Duplicate properties are an error, so that no value is silently lost. */
    private val mapper: JsonMapper =
        JsonMapper
            .builder()
            .enable(DeserializationFeature.FAIL_ON_TRAILING_TOKENS)
            .enable(StreamReadFeature.STRICT_DUPLICATE_DETECTION)
            .build()
}

/** The boss art file cannot be used, or names a boss that does not exist: the run fails and rolls back. */
class BossArtFileException(
    message: String,
    cause: Throwable? = null,
) : RuntimeException(message, cause)

/**
 * One boss row's face points and picture scales, as the import compares and writes them (each null
 * without one). The scales have two decimals, as the column keeps them.
 */
data class BossFacePoints(
    val bannerX: Int?,
    val bannerY: Int?,
    val insaneX: Int?,
    val insaneY: Int?,
    val bannerScale: BigDecimal? = null,
    val insaneScale: BigDecimal? = null,
)
