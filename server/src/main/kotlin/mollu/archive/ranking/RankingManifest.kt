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
    /** Paths under `/v2/`, checked: `<REGION>/<date>.db` and `<REGION>/<date>_unfiltered_runs.parquet`. */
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
        val read = mutableListOf<Pair<String, ManifestRaid>>()
        val refused = mutableListOf<String>()
        for (index in 0 until entries.size()) {
            val entry = entries.get(index)
            val name = "$region[$index] (${label(entry, "season")} ${label(entry, "date")})"
            try {
                read += name to raid(entry, region)
            } catch (e: ManifestEntryException) {
                refused += "$name: ${e.message}"
            }
        }
        // Two entries for one raid: neither is taken, as either could be the wrong one.
        val twice =
            read
                .groupBy { (_, raid) ->
                    raid.content to raid.date
                }.filterValues { it.size > 1 }
                .values
                .flatten()
        twice.forEach { (name, _) -> refused += "$name: another entry has the same type and date" }
        refused.forEach { log.warn("Ranking manifest entry left out: {}", it) }
        return ManifestRead((read - twice.toSet()).map { it.second }, refused)
    }

    /** Text from outside for a log line: no control characters, at most 80 characters. */
    fun outside(
        text: String?,
        max: Int = 80,
    ): String {
        val clean = text.orEmpty().filterNot { it.isISOControl() }
        return if (clean.length <= max) clean else clean.take(max) + "…"
    }

    /** An escaped NUL in JSON text: \\u0000 after an even number of backslashes (none, or escaped ones). */
    val NUL = Regex("""(?<!\\)((?:\\\\)*)\\u0000""")

    private fun raid(
        entry: JsonNode,
        region: String,
    ): ManifestRaid {
        val content =
            when (val type = text(entry, "type")) {
                TOTAL_ASSAULT -> Content.TOTAL_ASSAULT
                GRAND_ASSAULT -> Content.GRAND_ASSAULT
                else -> throw ManifestEntryException("unknown type '${outside(type)}'")
            }
        val date =
            text(entry, "date").let {
                runCatching { LocalDate.parse(it, DATE) }.getOrNull()
                    ?: throw ManifestEntryException("date '${outside(it)}' is not YYYYMMDD")
            }
        val terrains =
            text(entry, "terrain").split(',').map { name ->
                Terrain.fromSchaleDb(name.trim()) ?: throw ManifestEntryException("unknown terrain '${outside(name)}'")
            }
        val source = text(entry, "source")
        if (source !in SOURCES) throw ManifestEntryException("unknown source '${outside(source)}'")
        val tops =
            if (content == Content.GRAND_ASSAULT) {
                val armors = list(entry, "armors")
                val difficulties = list(entry, "difficulty")
                val sameLength = armors.size == difficulties.size
                if (!sameLength) throw ManifestEntryException("armors and difficulty differ in length")
                if (armors.map { armorType(it) }.toSet().size !=
                    armors.size
                ) {
                    throw ManifestEntryException("armors names a type twice")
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
            dbPath = path(entry, "db", "$region/${DATE.format(date)}.db"),
            runsPath = path(entry, "unfiltered_runs", "$region/${DATE.format(date)}_unfiltered_runs.parquet"),
            topDifficulties = tops,
            entry = entry,
        )
    }

    /** The files' armour type names: `Light`, `Heavy`, `Special`, `Elastic`, `Composite`. */
    fun armorType(name: String): ArmorType =
        ArmorType.entries.firstOrNull { it.name.equals(name, ignoreCase = true) }
            ?: throw ManifestEntryException("unknown armour type '${outside(name)}'")

    /** The files' difficulty names: `Normal` … `VeryHard` … `Lunatic`. */
    fun difficulty(name: String): Difficulty =
        difficultyOrNull(name) ?: throw ManifestEntryException("unknown difficulty '${outside(name)}'")

    fun difficultyOrNull(name: String): Difficulty? =
        Difficulty.entries.firstOrNull { it.name.replace("_", "").equals(name, ignoreCase = true) }

    private fun label(
        entry: JsonNode,
        key: String,
    ): String = outside(entry.get(key)?.takeIf { it.isString }?.stringValue() ?: "?")

    private fun path(
        entry: JsonNode,
        key: String,
        expected: String,
    ): String {
        val path = text(entry, key)
        if (path != expected) throw ManifestEntryException("$key '${outside(path)}' is not $expected")
        return path
    }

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
