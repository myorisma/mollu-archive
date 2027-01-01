package mollu.archive.basedata.schaledb

import mollu.archive.basedata.ArmorType
import mollu.archive.basedata.BossAttackType
import mollu.archive.basedata.Terrain
import mollu.archive.schedule.MultiFloorRaidDetails
import tools.jackson.databind.JsonNode

/** One 제약해제결전 raid ID (`MultiFloorRaid[]`) as the boss page shows it (design standard 88.15). */
data class SchaleDbMultiFloorRaid(
    val id: Int,
    /** `PathName` before its first "_": the page's key. */
    val bossKey: String,
    val name: String,
    val armorType: ArmorType,
    val terrain: Terrain,
    val sections: List<SchaleDbFloorSection>,
)

/** One 구간: floors [fromFloor] to [toFloor]. */
data class SchaleDbFloorSection(
    val fromFloor: Int,
    val toFloor: Int,
    val minLevel: Int,
    val maxLevel: Int,
    val attackType: BossAttackType,
    /** `RaidSkillList` of the 구간 → `RaidSkills`, in SchaleDB's order; an unknown ID is left out. */
    val skills: List<BossSkillText>,
)

/** One 단계 of a drill (`TimeAttack[]`), [step] from 1. */
data class SchaleDbDrillStep(
    val step: Int,
    val level: Int,
    val battleSeconds: Int,
    /** Without the terrain and armor rules, in SchaleDB's order. */
    val rules: List<SchaleDbDrillRule>,
)

data class SchaleDbDrillRule(
    val name: String,
    val icon: String,
    val description: String,
)

/** What was read: [items] by ID, and the IDs that did not read (their stored rows stay). */
data class FloorDrillList<T>(
    val items: Map<Int, T>,
    val unread: Set<Int>,
)

/**
 * Reads the 제약해제결전 구간 and the 종합전술시험 단계 from `raids.min.json` (plan
 * 2026-12-28-boss-pages-floor-drill, section 3). A list that is missing is null, and the import
 * keeps what it stored (the schedule part already reports the list). So is a list with an entry
 * without a usable `Id`, or one that gives nothing: a problem line, nothing deleted. An entry that
 * does not read (a repeated `Id` too) is a problem line and is kept as stored; one out on neither
 * server (`IsReleased`) is left out, as the page shows only what is out (spec 11.1).
 * [clean] turns a SchaleDB text into ours (the marks named, the formatting tags dropped).
 */
internal object SchaleDbFloorDrillParser {
    const val MULTI_FLOOR_RAIDS = "multi_floor_raid/sections"
    const val DRILL_STEPS = "time_attack/steps"
    private const val MAX_NAME = 100
    private const val MAX_TEXT = 2000
    private val RULE_ICON = Regex("[a-z0-9_]{1,100}")

    /** The terrain and armor rules, which the facts show instead (design standard 88.15). */
    private val LEFT_OUT_RULES = listOf("timeattackgeas_icon_terrain_", "timeattackgeas_icon_armortype_")

    fun multiFloorRaids(
        raids: JsonNode,
        skills: Map<String, BossSkillText>,
        clean: (String) -> String,
        problems: MutableList<ScheduleProblem>,
    ): FloorDrillList<SchaleDbMultiFloorRaid>? {
        val list = raids.get("MultiFloorRaid")?.takeIf { it.isArray }
        if (list == null) {
            problems += ScheduleProblem(MULTI_FLOOR_RAIDS, "raids: MultiFloorRaid is missing")
            return null
        }
        return readEach(list, MULTI_FLOOR_RAIDS, problems) { id, node ->
            val stem = node.text("PathName").substringBefore('_')
            if (!MultiFloorRaidDetails.BOSS_KEY.matches(stem)) fail("PathName has no usable key")
            val terrain =
                node
                    .get("Terrain")
                    ?.let { if (it.isArray && it.size() == 1) it.get(0) else it }
                    ?.takeIf { it.isString }
                    ?.let { Terrain.fromSchaleDb(it.stringValue()) } ?: fail("Terrain is not one terrain")
            val starts = node.ints("DifficultyStartFloor")
            starts.forEachIndexed { k, from -> if (from < 1) fail("DifficultyStartFloor[$k] is below 1") }
            val floors = node.list("RaidFloors").map { it.get("Level")?.level() ?: fail("a floor has no usable Level") }
            val bullets = node.list("BulletType")
            val skillLists = node.list("RaidSkillList")
            // A start past the last floor (125 today) has no floors: it is skipped.
            val sections =
                starts.withIndex().filter { (_, from) -> from <= floors.size }.map { (k, from) ->
                    val to = (starts.getOrNull(k + 1)?.minus(1) ?: floors.size).coerceAtMost(floors.size)
                    if (to < from) fail("DifficultyStartFloor is not in order")
                    val levels = floors.subList(from - 1, to)
                    SchaleDbFloorSection(
                        fromFloor = from,
                        toFloor = to,
                        minLevel = levels.min(),
                        maxLevel = levels.max(),
                        attackType =
                            bullets.getOrNull(k)?.takeIf { it.isString }?.let {
                                BossAttackType.fromSchaleDb(it.stringValue())
                            } ?: fail("BulletType[$k] is not an attack type"),
                        // A 구간 with no list of its own is not known to have none: it fails the raid.
                        skills =
                            sectionSkills(
                                id,
                                skillLists.getOrNull(k)?.takeIf { it.isArray } ?: fail("RaidSkillList[$k] is no list"),
                                skills,
                                clean,
                                problems,
                            ),
                    )
                }
            if (sections.isEmpty()) fail("no 구간 has floors")
            SchaleDbMultiFloorRaid(
                id = id,
                bossKey = stem,
                name = node.text("Name"),
                armorType = ArmorType.fromSchaleDb(node.text("ArmorType")) ?: fail("unknown ArmorType"),
                terrain = terrain,
                sections = sections,
            )
        }
    }

    fun drillSteps(
        raids: JsonNode,
        clean: (String) -> String,
        problems: MutableList<ScheduleProblem>,
    ): FloorDrillList<List<SchaleDbDrillStep>>? {
        val known =
            raids
                .get("TimeAttackRules")
                ?.takeIf { it.isArray }
                ?.values()
                // Rule IDs are past the Int range: read them as Long.
                ?.filter {
                    it.isObject &&
                        it.get("Id")?.let { id -> id.isIntegralNumber && id.canConvertToLong() } == true
                }?.associateBy { it.get("Id").longValue() }
                ?: return null
        val list = raids.get("TimeAttack")?.takeIf { it.isArray } ?: return null
        return readEach(list, DRILL_STEPS, problems) { _, node ->
            val levels = node.ints("Level")
            if (levels.isEmpty()) fail("there is no 단계")
            val seconds = node.ints("BattleDuration")
            val rules = node.list("Rules")
            if (seconds.size != levels.size || rules.size != levels.size) {
                fail("Level, BattleDuration and Rules do not give one value per 단계")
            }
            levels.indices.map { i ->
                SchaleDbDrillStep(
                    step = i + 1,
                    level = levels[i].takeIf { it in 1..Short.MAX_VALUE } ?: fail("Level[$i] is not a usable level"),
                    battleSeconds = seconds[i].takeIf { it > 0 } ?: fail("BattleDuration[$i] is not positive"),
                    rules =
                        (rules[i].takeIf { it.isArray } ?: fail("Rules[$i] is not a list")).values().mapNotNull { ref ->
                            // An Id past the Long range would wrap round to another rule.
                            val id = ref.get("Id")?.takeIf { it.isIntegralNumber && it.canConvertToLong() }
                            val ruleId = id?.longValue()
                            val rule = ruleId?.let { known[it] } ?: fail("a rule is not listed")
                            val icon = rule.text("Icon")
                            if (!RULE_ICON.matches(icon)) fail("rule $ruleId has no usable Icon")
                            if (LEFT_OUT_RULES.any { icon.startsWith(it) }) return@mapNotNull null
                            val text = clean(rule.text("Desc", MAX_TEXT))
                            SchaleDbDrillRule(rule.text("Name"), icon, text)
                        },
                )
            }
        }
    }

    /** Each entry by its `Id`; null, after a problem line, for a list that is not to be trusted. */
    private fun <T> readEach(
        list: JsonNode,
        source: String,
        problems: MutableList<ScheduleProblem>,
        read: (Int, JsonNode) -> T,
    ): FloorDrillList<T>? {
        val items = sortedMapOf<Int, T>()
        val unread = sortedSetOf<Int>()
        val seen = mutableSetOf<Int>()
        for (node in list.values()) {
            val id = node.takeIf { it.isObject }?.get("Id")?.positiveInt()
            if (id == null) {
                problems += ScheduleProblem(source, "raids: an entry has no usable Id")
                return null
            }
            if (!seen.add(id)) {
                // Which copy is right cannot be told: neither is written.
                if (unread.add(id)) problems += ScheduleProblem(source, "raids: $id: Id repeats")
                items.remove(id)
                continue
            }
            try {
                if (!node.released()) continue
                items[id] = read(id, node)
            } catch (e: Unreadable) {
                unread += id
                problems += ScheduleProblem(source, "raids: $id: ${e.message}")
            }
        }
        if (items.isEmpty()) {
            problems += ScheduleProblem(source, "raids: no entry reads")
            return null
        }
        return FloorDrillList(items, unread)
    }

    /** `IsReleased` for Japan or Global (slots 0 and 1; China is not read). */
    private fun JsonNode.released(): Boolean {
        val slots = list("IsReleased").take(2)
        if (slots.size < 2 || slots.any { !it.isBoolean }) fail("IsReleased is not a list of true or false")
        return slots.any { it.booleanValue() }
    }

    /** A 구간's skills; one unknown or too long is left out with a problem line, the raid still read. */
    private fun sectionSkills(
        id: Int,
        list: JsonNode,
        skills: Map<String, BossSkillText>,
        clean: (String) -> String,
        problems: MutableList<ScheduleProblem>,
    ): List<BossSkillText> =
        list.values().mapNotNull { ref ->
            val key = if (ref.isString) ref.stringValue() else ref.toString()
            val skill = skills[key]
            val text = skill?.let { clean(it.description) }
            val why =
                when {
                    text == null -> "unknown"
                    text.length > MAX_TEXT -> "over $MAX_TEXT characters"
                    else -> null
                }
            if (why != null) problems += ScheduleProblem(MULTI_FLOOR_RAIDS, "raids: $id: skill $key is left out: $why")
            if (why == null) skill?.copy(description = text!!, descriptions = emptyMap()) else null
        }

    /** A level the smallint columns hold. */
    private fun JsonNode.level(): Int? = positiveInt()?.takeIf { it <= Short.MAX_VALUE }

    private class Unreadable(
        override val message: String,
    ) : RuntimeException(message)

    private fun fail(message: String): Nothing = throw Unreadable(message)

    private fun JsonNode.positiveInt(): Int? =
        takeIf { it.isIntegralNumber && it.canConvertToInt() }?.intValue()?.takeIf { it > 0 }

    private fun JsonNode.list(field: String): List<JsonNode> =
        get(field)?.takeIf { it.isArray }?.values()?.toList() ?: fail("$field is not a list")

    private fun JsonNode.ints(field: String): List<Int> =
        list(field).map {
            it.takeIf { n -> n.isIntegralNumber && n.canConvertToInt() }?.intValue()
                ?: fail("$field has a value that is not a whole number")
        }

    private fun JsonNode.text(
        field: String,
        max: Int = MAX_NAME,
    ): String =
        get(field)
            ?.takeIf { it.isString }
            ?.stringValue()
            ?.trim()
            ?.takeIf { it.isNotEmpty() && it.length <= max } ?: fail("$field is missing or not a usable text")
}
