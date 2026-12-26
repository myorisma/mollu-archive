package mollu.archive.basedata.schaledb

import tools.jackson.core.JacksonException
import tools.jackson.databind.JsonNode
import tools.jackson.databind.node.ObjectNode

/**
 * The stage details of an `events.min.json` `Stages` row (spec 7 "Stage details", event story plan
 * 8.4): `EntryCost`, `Rewards` (with `ServerData.Global`), `Formations` and `VersionData.Rerun`, and
 * the items of the reward groups from `groups.min.json` (spec 11.2 "Random reward groups from
 * SchaleDB"). Only IDs, amounts, chances and levels: no names, no pictures. Lenient per entry: a
 * reward, a formation or an enemy place of another shape is left out.
 */
internal object SchaleDbStageDetails {
    /** The [ScheduleProblem.source] of an unusable groups file. */
    const val GROUPS = "reward_groups"

    /**
     * See [StageEntryCost]; null without a usable pair. Without the items (no file, or none in it) the ID
     * tells the kind: currencies are below [CURRENCY_ID_LIMIT] (AP is 5), the event items far above.
     */
    fun entryCost(
        row: JsonNode,
        itemIds: Set<Int>?,
    ): StageEntryCost? {
        val pair = row.get("EntryCost")?.takeIf { it.isArray && it.size() > 0 }?.get(0) ?: return null
        if (!pair.isArray || pair.size() != 2) return null
        val id = positive(pair.get(0)) ?: return null
        val amount = positive(pair.get(1)) ?: return null
        val item = if (itemIds.isNullOrEmpty()) id >= CURRENCY_ID_LIMIT else id in itemIds
        return StageEntryCost(if (item) "item" else "currency", id, amount)
    }

    /**
     * `ServerData.Global.Rewards` when present (the Korean server is Global), else `Rewards`, and how many
     * entries were left out (an unknown `Type` or `RewardType`, or another shape).
     */
    fun rewards(row: JsonNode): Pair<List<StageReward>, Int> {
        val list =
            row.at("/ServerData/Global/Rewards").takeIf { it.isArray }
                ?: row.get("Rewards")?.takeIf { it.isArray }
                ?: return emptyList<StageReward>() to 0
        val read = list.values().mapNotNull(::reward)
        return read to list.size() - read.size
    }

    private fun reward(node: JsonNode): StageReward? {
        val kind =
            node
                .get("Type")
                ?.takeIf { it.isString }
                ?.stringValue()
                ?.let(REWARD_KINDS::get) ?: return null
        val id = positive(node.get("Id")) ?: return null
        val amount =
            node
                .get("Amount")
                ?.takeIf(::isInt)
                ?.intValue()
                ?.takeIf { it >= 0 } ?: return null
        val rewardType =
            when (val type = node.get("RewardType")) {
                null -> "default"
                else -> REWARD_TYPES[type.takeIf { it.isString }?.stringValue()] ?: return null
            }
        val min = node.get("AmountMin")?.takeIf(::isInt)?.intValue()
        val max = node.get("AmountMax")?.takeIf(::isInt)?.intValue()
        val ranged = min != null && max != null && min in 0..max
        val chance =
            node.get("Chance")?.let { chanceBp(it) ?: return null }?.takeIf { it < BP }
        if (chance == 0) return null
        return StageReward(
            kind = kind,
            id = id,
            amount = amount,
            amountMin = min.takeIf { ranged },
            amountMax = max.takeIf { ranged },
            chanceBp = chance,
            rewardType = rewardType,
        )
    }

    /** Every enemy place of `Formations`, in order. */
    fun enemies(row: JsonNode): List<StageEnemyPlace> =
        row
            .get("Formations")
            ?.takeIf { it.isArray }
            ?.values()
            .orEmpty()
            .flatMapIndexed { formation, node ->
                if (!node.isObject) return@flatMapIndexed emptyList()
                val levels = byRank(node, LEVEL)
                val grades = byRank(node, GRADE)
                node
                    .get("EnemyList")
                    ?.takeIf { it.isArray }
                    ?.values()
                    .orEmpty()
                    .mapIndexedNotNull { position, id ->
                        positive(id)?.let { StageEnemyPlace(formation, position, it, levels, grades) }
                    }
            }

    /** The formation's `{prefix}{Rank}` whole numbers from 1, by rank. */
    private fun byRank(
        formation: JsonNode,
        prefix: String,
    ): Map<String, Int> =
        formation
            .properties()
            .filter { (key, value) -> key.startsWith(prefix) && key.length > prefix.length && isInt(value) }
            .associate { (key, value) -> key.removePrefix(prefix) to value.intValue() }
            .filterValues { it > 0 }

    /**
     * The row as the rerun has it: `VersionData.Rerun`'s fields put over the row's. Its own rewards
     * take the place of the Global ones. Null when the rerun changes nothing.
     */
    fun rerunRow(row: JsonNode): JsonNode? {
        val rerun = row.at("/VersionData/Rerun").takeIf { it.isObject && !it.isEmpty } ?: return null
        val merged = (row.deepCopy() as ObjectNode)
        merged.remove("VersionData")
        if (rerun.has("Rewards")) merged.remove("ServerData")
        for ((key, value) in rerun.properties()) merged.set(key, value)
        return merged
    }

    /**
     * The items of every group, by group ID, or the one-line reason there are none; the import keeps
     * those a stored reward names. `ItemsGlobal` when present, else `Items`; an item of another shape is
     * left out, a group with none is too.
     */
    fun groups(file: OptionalFile): Pair<Map<Int, List<RewardGroupItem>>?, ScheduleProblem?> {
        val bytes =
            when (file) {
                is OptionalFile.Read -> file.bytes
                is OptionalFile.Unavailable -> return null to ScheduleProblem(GROUPS, file.reason)
            }
        val root =
            try {
                SchaleDbParser.mapper.readTree(bytes)
            } catch (e: JacksonException) {
                return null to ScheduleProblem(GROUPS, "groups: not valid JSON (${e.originalMessage})")
            }
        if (root == null || !root.isObject) {
            return null to ScheduleProblem(GROUPS, "groups: the top level is not a JSON object")
        }
        val read =
            root.properties().mapNotNull { (key, group) ->
                val id = key.toIntOrNull()?.takeIf { it > 0 && it.toString() == key } ?: return@mapNotNull null
                if (!group.isObject) return@mapNotNull null
                val list =
                    (group.get("ItemsGlobal") ?: group.get("Items"))?.takeIf { it.isArray } ?: return@mapNotNull null
                // SchaleDB gives a Recursive group's chances as 0: not known.
                val recursive = group.get("Recursive")?.takeIf { it.isBoolean }?.booleanValue() == true
                val items = list.values().mapIndexedNotNull { position, node -> groupItem(position, node, recursive) }
                items.takeIf { it.isNotEmpty() }?.let { id to it }
            }
        if (read.isEmpty()) return null to ScheduleProblem(GROUPS, "groups: no group could be read")
        return read.toMap() to null
    }

    private fun groupItem(
        position: Int,
        node: JsonNode,
        recursive: Boolean,
    ): RewardGroupItem? {
        val kind =
            node
                .get("Type")
                ?.takeIf { it.isString }
                ?.stringValue()
                ?.let(REWARD_KINDS::get)
                ?.takeIf { it in GROUP_ITEM_KINDS } ?: return null
        val id = positive(node.get("Id")) ?: return null
        val min =
            node
                .get("AmountMin")
                ?.takeIf(::isInt)
                ?.intValue()
                ?.takeIf { it >= 0 } ?: return null
        val max =
            node
                .get("AmountMax")
                ?.takeIf(::isInt)
                ?.intValue()
                ?.takeIf { it >= min } ?: return null
        val chance = node.get("Chance")?.let(::chanceBp) ?: return null
        return RewardGroupItem(position, kind, id, chance.takeUnless { recursive }, min, max)
    }

    /** A `Chance` fraction from 0 to 1 per 10,000, rounded; null when it is not one. */
    private fun chanceBp(node: JsonNode): Int? =
        node
            .takeIf { it.isNumber }
            ?.doubleValue()
            ?.takeIf { it in 0.0..1.0 }
            ?.let { Math.round(it * BP).toInt() }

    private fun positive(node: JsonNode?): Int? = node?.takeIf(::isInt)?.intValue()?.takeIf { it > 0 }

    private fun isInt(node: JsonNode): Boolean = node.isIntegralNumber && node.canConvertToInt()

    private const val LEVEL = "Level"
    private const val GRADE = "Grade"

    /** Below it an entry cost's ID is a currency when the items are not known; the event items start at 80000. */
    private const val CURRENCY_ID_LIMIT = 1000
    private const val BP = 10_000

    /** SchaleDB reward `Type` to `event_stage_rewards.kind`. */
    private val REWARD_KINDS =
        mapOf(
            "Item" to "item",
            "Equipment" to "equipment",
            "Currency" to "currency",
            "Furniture" to "furniture",
            "Character" to "character",
            "GachaGroup" to "group",
        )

    /** `reward_group_items.kind`. */
    private val GROUP_ITEM_KINDS = setOf("item", "equipment", "currency", "furniture")

    private val REWARD_TYPES = mapOf("FirstClear" to "first_clear", "ThreeStar" to "three_star")
}

/** One item of a reward group (`reward_group_items`). */
data class RewardGroupItem(
    val position: Int,
    val kind: String,
    val id: Int,
    /** Per 10,000; null when SchaleDB does not give it (a Recursive group). */
    val chanceBp: Int?,
    val amountMin: Int,
    val amountMax: Int,
)
