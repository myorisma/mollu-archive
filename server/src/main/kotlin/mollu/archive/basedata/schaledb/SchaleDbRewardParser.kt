package mollu.archive.basedata.schaledb

import mollu.archive.basedata.Content
import mollu.archive.basedata.RaidGrade
import mollu.archive.basedata.Region
import mollu.archive.basedata.RewardKind
import mollu.archive.basedata.Terrain
import tools.jackson.core.JacksonException
import tools.jackson.databind.JsonNode

/**
 * Reads the boss page's reward data (spec 4.1 "점수 보상", "Reward pictures and 순위 보상"):
 *
 * - from `raids.min.json` each season's score tiers: `RaidSeasons[slot].RewardSets` (총력전) or
 *   `EliminateRewardSets` (대결전) at the season's `RewardSet`, cut to its `RewardSetMax`;
 * - the Korean `Name` of every item, equipment and currency (`items.min.json`, `equipment.min.json`,
 *   `currency.min.json`; spec 11.1 "Exception: 점수 보상 item names");
 * - from `furniture.min.json` only the trophies' ids, matched by their `Name`
 *   「{boss}({terrain}) {grade} 트로피」 (spec 11.2 "Trophy names from SchaleDB"). Their names are not kept.
 *
 * Lenient per entry: a tier, reward or name of another shape is left out. A file or list that cannot
 * be used at all gives a [ScheduleProblem] and leaves that part null, so the import keeps what it stored.
 */
internal object SchaleDbRewardParser {
    /** The [ScheduleProblem.source] of the rewards. */
    const val REWARDS = "rewards"

    fun parse(
        raidSeasons: JsonNode,
        files: SchaleDbFiles,
        bosses: List<SchaleDbBoss>,
    ): Pair<SchaleDbRewards, List<ScheduleProblem>> {
        val problems = mutableListOf<ScheduleProblem>()
        val onProblem = { message: String -> problems += ScheduleProblem(REWARDS, message) }

        /** A part that reads but gives nothing keeps the stored rows, as one that does not read. */
        fun <T : Any> T.orNone(
            empty: Boolean,
            message: String,
        ): T? = if (empty) null.also { onProblem(message) } else this
        val names =
            listOf(
                RewardKind.ITEM to files.items,
                RewardKind.EQUIPMENT to files.equipment,
                RewardKind.CURRENCY to files.currency,
            ).mapNotNull { (kind, file) ->
                // The items and equipment files already give their one ERROR line elsewhere.
                val root =
                    root(file, kind.code) {
                        if (kind == RewardKind.CURRENCY) problems += ScheduleProblem(REWARDS, it)
                    } ?: return@mapNotNull null
                val byId = names(root)
                byId.orNone(byId.isEmpty(), "${kind.code}: no entry with a usable Id and Name")?.let { kind to it }
            }.toMap()
        val trophies =
            root(files.furniture, "furniture", onProblem)
                ?.let { trophies(it, bosses) }
                ?.let { it.orNone(it.isEmpty(), "furniture: no boss trophy name matched") }
        val tiers =
            scoreTiers(raidSeasons, onProblem)
                ?.let { it.orNone(it.values.all(List<*>::isEmpty), "raids: no score tier in any season") }
        return SchaleDbRewards(tiers, names, trophies) to problems
    }

    /** The file's top-level JSON (an object, or a list for the currencies); null after [onProblem]. */
    private inline fun root(
        file: OptionalFile,
        name: String,
        onProblem: (String) -> Unit,
    ): JsonNode? {
        val bytes =
            when (file) {
                is OptionalFile.Read -> file.bytes
                is OptionalFile.Unavailable -> return null.also { onProblem("$name: ${file.reason}") }
            }
        val root =
            try {
                SchaleDbParser.mapper.readTree(bytes)
            } catch (e: JacksonException) {
                return null.also { onProblem("$name: not valid JSON (${e.originalMessage})") }
            }
        return root?.takeIf { it.isObject || it.isArray }
            ?: null.also { onProblem("$name: the top level is not an object or a list") }
    }

    /** `Id` to `Name` of each entry; an entry without a usable pair is left out. */
    private fun names(root: JsonNode): Map<Int, String> =
        root
            .values()
            .mapNotNull { entry ->
                val id = entry.get("Id")?.takeIf(::isId)?.intValue() ?: return@mapNotNull null
                val name = entry.name() ?: return@mapNotNull null
                id to name
            }.toMap()

    private fun scoreTiers(
        raidSeasons: JsonNode,
        onProblem: (String) -> Unit,
    ): Map<SeasonKey, List<SchaleDbScoreTier>>? {
        val tiers = linkedMapOf<SeasonKey, List<SchaleDbScoreTier>>()
        val unknown = mutableListOf<String>()
        for (region in Region.entries) {
            val slot = raidSeasons.get(region.schaleDbIndex)
            for (content in Content.entries) {
                val setsName = SETS.getValue(content)
                val sets = slot?.get(setsName)?.takeIf { it.isObject }
                if (sets == null) {
                    onProblem("raids: RaidSeasons[${region.schaleDbIndex}].$setsName is missing or not an object")
                    return null
                }
                for (season in slot?.get(content.schaleDb)?.values().orEmpty()) {
                    val id = season.get("SeasonId")?.takeIf(::isId)?.intValue() ?: continue
                    val set =
                        season.get("RewardSet")?.takeIf(::isId)?.let { sets.get(it.intValue().toString()) } ?: continue
                    val max = season.get("RewardSetMax")?.takeIf(::isId)?.intValue() ?: Int.MAX_VALUE
                    tiers[SeasonKey(region, content, id)] = set.values().take(max).mapNotNull { tier(it, unknown) }
                }
            }
        }
        if (unknown.isNotEmpty()) {
            val kinds = unknown.toSortedSet().joinToString()
            onProblem("raids: ${unknown.size} score rewards of an unknown kind left out ($kinds)")
        }
        return tiers
    }

    /** `[score, [[kind, id, amount], …]]`. */
    private fun tier(
        node: JsonNode,
        unknown: MutableList<String>,
    ): SchaleDbScoreTier? {
        if (!node.isArray || node.size() != 2) return null
        val score =
            node.get(0).takeIf { it.isIntegralNumber && it.canConvertToLong() && it.longValue() > 0 } ?: return null
        val rewards = node.get(1).takeIf { it.isArray } ?: return null
        return SchaleDbScoreTier(
            score.longValue(),
            rewards.values().mapNotNull { reward ->
                if (!reward.isArray || reward.size() != 3) return@mapNotNull null
                val kindName = reward.get(0).takeIf { it.isString }?.stringValue()
                val kind = kindName?.let(RewardKind::fromSchaleDb)
                if (kindName != null && kind == null) unknown += kindName
                val id = reward.get(1).takeIf(::isId)?.intValue()
                val amount = reward.get(2).takeIf(::isId)?.intValue()
                if (kind == null || id == null || amount == null) null else SchaleDbReward(kind, id, amount)
            },
        )
    }

    /** Every boss, terrain and grade whose trophy name is in the file exactly once. */
    private fun trophies(
        furniture: JsonNode,
        bosses: List<SchaleDbBoss>,
    ): List<SchaleDbTrophy> {
        val byName =
            furniture
                .values()
                .mapNotNull { entry ->
                    val id = entry.get("Id")?.takeIf(::isId)?.intValue() ?: return@mapNotNull null
                    entry.name()?.takeIf { it.endsWith(TROPHY) }?.let { it to id }
                }.groupBy({ it.first }, { it.second })
                .filterValues { it.size == 1 }
        return bosses.flatMap { boss ->
            Terrain.entries.flatMap { terrain ->
                RaidGrade.entries.mapNotNull { grade ->
                    byName["${boss.name}(${TERRAIN_WORDS.getValue(terrain)}) ${grade.trophyWord}$TROPHY"]
                        ?.single()
                        ?.let { SchaleDbTrophy(boss.externalId, terrain, grade, it) }
                }
            }
        }
    }

    private fun JsonNode.name(): String? =
        get("Name")
            ?.takeIf { it.isString }
            ?.stringValue()
            ?.trim()
            ?.takeIf { it.isNotEmpty() && it.length <= MAX_NAME }

    private fun isId(node: JsonNode): Boolean = node.isIntegralNumber && node.canConvertToInt() && node.intValue() > 0

    private val SETS = mapOf(Content.TOTAL_ASSAULT to "RewardSets", Content.GRAND_ASSAULT to "EliminateRewardSets")

    /** The terrain words of the trophy names (야전 = Outdoor, 시가전 = Street, 실내전 = Indoor). */
    private val TERRAIN_WORDS = mapOf(Terrain.STREET to "시가전", Terrain.OUTDOOR to "야전", Terrain.INDOOR to "실내전")

    private const val TROPHY = " 트로피"

    /** `reward_items.name`. */
    private const val MAX_NAME = 100
}
