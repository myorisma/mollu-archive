package mollu.archive.basedata.schaledb

import mollu.archive.basedata.BossAttackType
import tools.jackson.core.JacksonException
import tools.jackson.databind.JsonNode

/**
 * Reads what the boss stats need (spec 11.2 "Enemy stats from SchaleDB"): from `enemies.min.json`
 * each raid enemy's `Rank`, `StatLevelUpType` and level 1 and 100 HP, attack and defense, and
 * from `raids.min.json` `Raid[].EnemyList` and `Raid[].EnemyExtraStats`; also each enemy's `BulletType`,
 * `ArmorType`, `Size` and `Transcendence`, and every other enemy of the file, as the event stages
 * list them (spec 7 "Stage details"). Nothing else: no `Name`,
 * no `Icon`. Lenient per entry: an enemy whose six stats are not all whole numbers from 0, a list
 * item or an extra stat of another shape is left out.
 */
internal object SchaleDbEnemyParser {
    /** The [ScheduleProblem.source] of an unusable enemies file. */
    const val ENEMIES = "enemies"

    /** The stats, or the one-line reason they cannot be used. */
    fun parse(
        file: OptionalFile,
        raids: JsonNode,
    ): Pair<SchaleDbEnemyStats?, ScheduleProblem?> {
        val root = readRoot(file) { return null to ScheduleProblem(ENEMIES, it) }
        val enemies =
            root.get("Enemies")?.takeIf { it.isObject }
                ?: return null to ScheduleProblem(ENEMIES, "enemies: Enemies is missing or not an object")
        // A raid Id listed twice is left out, as its bosses are ([SchaleDbParser] "duplicate Id").
        val raidList =
            raids
                .get("Raid")
                ?.takeIf { it.isArray }
                ?.values()
                .orEmpty()
                .groupBy { it.get("Id")?.takeIf(::isInt)?.intValue() }
                .filter { (id, list) -> id != null && list.size == 1 }
                .values
                .flatten()
        val raidEnemies = raidList.flatMap(::raidEnemies)
        // Every enemy: the event stages list far more than the raids. Only plain-number keys.
        val ids = enemies.propertyNames().mapNotNull { key -> key.toIntOrNull()?.takeIf { it > 0 && "$it" == key } }
        val read =
            ids.sorted().mapNotNull { id ->
                enemies.get(id.toString())?.takeIf { it.isObject }?.let { enemy(id, it) }
            }
        if (read.isEmpty()) {
            return null to ScheduleProblem(ENEMIES, "enemies: no enemy could be read")
        }
        val dropped = raidEnemies.map { it.enemyId }.toSet() - read.map { it.id }.toSet()
        return SchaleDbEnemyStats(read, raidEnemies, raidList.flatMap(::extraStats), dropped.size) to null
    }

    /** The file's top-level object; [onProblem] gets the reason there is none. */
    private inline fun readRoot(
        file: OptionalFile,
        onProblem: (String) -> Nothing,
    ): JsonNode {
        val bytes =
            when (file) {
                is OptionalFile.Read -> file.bytes
                is OptionalFile.Unavailable -> onProblem(file.reason)
            }
        val root =
            try {
                SchaleDbParser.mapper.readTree(bytes)
            } catch (e: JacksonException) {
                onProblem("enemies: not valid JSON (${e.originalMessage})")
            }
        return root?.takeIf { it.isObject } ?: onProblem("enemies: the top level is not a JSON object")
    }

    private fun enemy(
        id: Int,
        node: JsonNode,
    ): SchaleDbEnemy? {
        val stats = STATS.map { node.get(it)?.takeIf(::isStat)?.longValue() ?: return null }
        return SchaleDbEnemy(
            id = id,
            rank = node.text("Rank", MAX_RANK),
            statLevelUpType = node.text("StatLevelUpType", MAX_LEVEL_UP_TYPE),
            hpLv1 = stats[0],
            hpLv100 = stats[1],
            attackLv1 = stats[2],
            attackLv100 = stats[3],
            defenseLv1 = stats[4],
            defenseLv100 = stats[5],
            attackType = node.text("BulletType", MAX_RANK)?.let(BossAttackType::fromSchaleDb)?.code,
            armorType = node.text("ArmorType", MAX_RANK)?.let(EventStageArmor::fromSchaleDb)?.code,
            size = node.text("Size", MAX_RANK)?.lowercase()?.takeIf { it in SIZES },
            attackGradeBp = gradeRates(node, ATTACK_ROW),
            hpGradeBp = gradeRates(node, HP_ROW),
        )
    }

    /** `Transcendence[row]`: the per-10,000 rise each ★ adds, from ★1; null without five whole numbers. */
    private fun gradeRates(
        node: JsonNode,
        row: Int,
    ): List<Int>? =
        node
            .get("Transcendence")
            ?.get(row)
            ?.takeIf { it.isArray && it.size() == GRADES }
            ?.values()
            ?.map { v -> v.takeIf { isInt(it) && it.intValue() >= 0 }?.intValue() ?: return null }

    private fun raidEnemies(raid: JsonNode): List<SchaleDbRaidEnemy> {
        val raidId = raid.get("Id")?.takeIf(::isInt)?.intValue() ?: return emptyList()
        val lists = raid.get("EnemyList")?.takeIf { it.isArray } ?: return emptyList()
        return lists.values().flatMapIndexed { difficulty, list ->
            if (!list.isArray) return@flatMapIndexed emptyList()
            list.values().mapIndexedNotNull { position, id ->
                id
                    .takeIf(
                        ::isInt,
                    )?.intValue()
                    ?.takeIf { it > 0 }
                    ?.let { SchaleDbRaidEnemy(raidId, difficulty, position, it) }
            }
        }
    }

    private fun extraStats(raid: JsonNode): List<SchaleDbEnemyExtraStat> {
        val raidId = raid.get("Id")?.takeIf(::isInt)?.intValue() ?: return emptyList()
        val byEnemy = raid.get("EnemyExtraStats")?.takeIf { it.isObject } ?: return emptyList()
        return byEnemy.properties().flatMap { (key, list) ->
            // Only the plain number: "04" or "+4" beside "4" would give the same row key twice.
            val enemyId = key.toIntOrNull()?.takeIf { it > 0 && it.toString() == key } ?: return@flatMap emptyList()
            if (!list.isArray) return@flatMap emptyList()
            list.values().mapIndexedNotNull { position, entry ->
                val stat = entry.text("Stat", MAX_STAT) ?: return@mapIndexedNotNull null
                val amount =
                    entry.get("Amount")?.takeIf { it.isIntegralNumber && it.canConvertToLong() }?.longValue()
                        ?: return@mapIndexedNotNull null
                // Present but not small whole numbers (the columns are smallint): the entry is left out.
                val range =
                    entry.get("Difficulty")?.takeUnless { it.isNull }?.let { node ->
                        node.takeIf { it.isArray && it.size() == 2 && it.values().all(::isSmall) }
                            ?: return@mapIndexedNotNull null
                    }
                val stacks =
                    entry.get("LabelStacks")?.takeUnless { it.isNull }?.let { node ->
                        node.takeIf(::isSmall)?.intValue() ?: return@mapIndexedNotNull null
                    }
                SchaleDbEnemyExtraStat(
                    raidId = raidId,
                    enemyId = enemyId,
                    position = position,
                    stat = stat,
                    amount = amount,
                    difficultyFrom = range?.get(0)?.intValue(),
                    difficultyTo = range?.get(1)?.intValue(),
                    labelStacks = stacks,
                )
            }
        }
    }

    private fun JsonNode.text(
        name: String,
        maxLength: Int,
    ): String? =
        get(name)
            ?.takeIf { it.isString }
            ?.stringValue()
            ?.takeIf { it.isNotBlank() && it.length <= maxLength }

    private fun isStat(node: JsonNode): Boolean =
        node.isIntegralNumber && node.canConvertToLong() && node.longValue() >= 0

    private fun isInt(node: JsonNode): Boolean = node.isIntegralNumber && node.canConvertToInt()

    /** Fits a `smallint` column. */
    private fun isSmall(node: JsonNode): Boolean = isInt(node) && node.intValue() in Short.MIN_VALUE..Short.MAX_VALUE

    /** In the order of [SchaleDbEnemy]'s six stats. */
    private val STATS =
        listOf("MaxHP1", "MaxHP100", "AttackPower1", "AttackPower100", "DefensePower1", "DefensePower100")

    /** `enemy_stats.rank` (V83: DestructibleProjectile is 22), `stat_level_up_type`; `raid_enemy_extra_stats.stat`. */
    private const val MAX_RANK = 32
    private const val MAX_LEVEL_UP_TYPE = 32
    private const val MAX_STAT = 40

    /** `Transcendence` rows: attack, then HP (the third, healing, is not shown); five ★ each. */
    private const val ATTACK_ROW = 0
    private const val HP_ROW = 1
    private const val GRADES = 5

    /** `enemy_stats.size`: SchaleDB `Size` in lower case. */
    private val SIZES = setOf("small", "medium", "large")
}
