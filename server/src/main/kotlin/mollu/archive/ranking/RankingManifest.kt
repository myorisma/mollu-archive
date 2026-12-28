package mollu.archive.ranking

import mollu.archive.basedata.ArmorType
import mollu.archive.basedata.Content
import mollu.archive.basedata.Difficulty
import mollu.archive.basedata.Terrain
import org.slf4j.LoggerFactory
import tools.jackson.core.StreamReadFeature
import tools.jackson.databind.DeserializationFeature
import tools.jackson.databind.JsonNode
import tools.jackson.databind.json.JsonMapper
import java.time.LocalDate
import java.time.format.DateTimeFormatter

/**
 * One raid of the ranking data's manifest (japan ranking stats plan 2, 5): `databases.<REGION>[]`.
 * Keys this code does not know are ignored; [entry] keeps the entry as read, so that a later import
 * can tell whether it changed.
 */
data class ManifestRaid(
    val content: Content,
    /** `S43`, or `B1` and `B2` for the two 대결전 betas. */
    val season: String,
    /** The Japanese start day. */
    val date: LocalDate,
    /** The boss with or without its terrain (`Chesed`, `Chesed_Indoor`). */
    val internal: String,
    /** One or more (`Indoor,Street`). */
    val terrains: Set<Terrain>,
    val source: String,
    /** Paths under `/v2/`. */
    val dbPath: String,
    val runsPath: String,
    /** 대결전: the highest difficulty per armour type, in the manifest's order. Empty for 총력전. */
    val topDifficulties: Map<ArmorType, Difficulty>,
    val entry: JsonNode,
)

/** What one region of the manifest gave: the raids, and one line per entry that could not be read. */
data class ManifestRead(
    val raids: List<ManifestRaid>,
    val refused: List<String>,
)

object RankingManifest {
    private val log = LoggerFactory.getLogger(RankingManifest::class.java)
    private const val TOTAL_ASSAULT = "Total Assault"
    private const val GRAND_ASSAULT = "Grand Assault"
    private val DATE = DateTimeFormatter.BASIC_ISO_DATE
    private val SOURCES = setOf("plana", "herdatasam", "leerdix")

    /** Reads `databases.<region>` only; `calendar` lists raids without a file. */
    fun read(
        json: ByteArray,
        region: String,
    ): ManifestRead {
        val entries = mapper.readTree(json).path("databases").path(region)
        require(entries.isArray) { "The manifest has no databases.$region list." }
        val raids = mutableListOf<ManifestRaid>()
        val refused = mutableListOf<String>()
        for (index in 0 until entries.size()) {
            val entry = entries.get(index)
            try {
                raids += raid(entry)
            } catch (e: ManifestEntryException) {
                refused += "$region[$index] (${label(entry, "season")} ${label(entry, "date")}): ${e.message}"
            }
        }
        refused.forEach { log.warn("Ranking manifest entry left out: {}", it) }
        return ManifestRead(raids, refused)
    }

    private fun raid(entry: JsonNode): ManifestRaid {
        val content =
            when (val type = text(entry, "type")) {
                TOTAL_ASSAULT -> Content.TOTAL_ASSAULT
                GRAND_ASSAULT -> Content.GRAND_ASSAULT
                else -> throw ManifestEntryException("unknown type '$type'")
            }
        val date =
            text(entry, "date").let {
                runCatching { LocalDate.parse(it, DATE) }.getOrNull()
                    ?: throw ManifestEntryException("date '$it' is not YYYYMMDD")
            }
        val terrains =
            text(entry, "terrain").split(',').map { name ->
                Terrain.fromSchaleDb(name.trim()) ?: throw ManifestEntryException("unknown terrain '$name'")
            }
        val source = text(entry, "source")
        if (source !in SOURCES) throw ManifestEntryException("unknown source '$source'")
        val tops =
            if (content == Content.GRAND_ASSAULT) {
                val armors = list(entry, "armors")
                val difficulties = list(entry, "difficulty")
                if (armors.size !=
                    difficulties.size
                ) {
                    throw ManifestEntryException("armors and difficulty differ in length")
                }
                armors.zip(difficulties).associate { (armor, difficulty) -> armorType(armor) to difficulty(difficulty) }
            } else {
                emptyMap()
            }
        return ManifestRaid(
            content = content,
            season = text(entry, "season"),
            date = date,
            internal = text(entry, "internal"),
            terrains = terrains.toSet(),
            source = source,
            dbPath = text(entry, "db"),
            runsPath = text(entry, "unfiltered_runs"),
            topDifficulties = tops,
            entry = entry,
        )
    }

    /** The files' armour type names: `Light`, `Heavy`, `Special`, `Elastic`, `Composite`. */
    fun armorType(name: String): ArmorType =
        ArmorType.entries.firstOrNull { it.name.equals(name, ignoreCase = true) }
            ?: throw ManifestEntryException("unknown armour type '$name'")

    /** The files' difficulty names: `Normal` … `VeryHard` … `Lunatic`. */
    fun difficulty(name: String): Difficulty =
        Difficulty.entries.firstOrNull { it.name.replace("_", "").equals(name, ignoreCase = true) }
            ?: throw ManifestEntryException("unknown difficulty '$name'")

    private fun label(
        entry: JsonNode,
        key: String,
    ): String = entry.get(key)?.takeIf { it.isString }?.stringValue() ?: "?"

    private fun text(
        entry: JsonNode,
        key: String,
    ): String {
        val node = entry.get(key)
        if (node == null || !node.isString || node.stringValue().isBlank()) throw ManifestEntryException("no $key")
        return node.stringValue()
    }

    private fun list(
        entry: JsonNode,
        key: String,
    ): List<String> {
        val node = entry.get(key)
        if (node == null || !node.isArray || node.size() == 0 ||
            (0 until node.size()).any { !node.get(it).isString }
        ) {
            throw ManifestEntryException("no $key list")
        }
        return (0 until node.size()).map { node.get(it).stringValue() }
    }

    private val mapper: JsonMapper =
        JsonMapper
            .builder()
            .enable(DeserializationFeature.FAIL_ON_TRAILING_TOKENS)
            .enable(StreamReadFeature.STRICT_DUPLICATE_DETECTION)
            .build()
}

class ManifestEntryException(
    message: String,
) : RuntimeException(message)
