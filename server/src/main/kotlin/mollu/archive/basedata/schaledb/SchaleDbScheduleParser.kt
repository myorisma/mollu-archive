package mollu.archive.basedata.schaledb

import mollu.archive.basedata.ArmorType
import mollu.archive.basedata.BaseDataCode
import mollu.archive.basedata.BossAttackType
import mollu.archive.basedata.Region
import mollu.archive.basedata.Terrain
import mollu.archive.schedule.DungeonType
import mollu.archive.schedule.EventIds
import mollu.archive.schedule.EventRunType
import mollu.archive.schedule.MultiFloorRaidDetails
import mollu.archive.schedule.SCHALEDB_NO_END
import mollu.archive.schedule.ScheduleDetails
import mollu.archive.schedule.TimeAttackDetails
import mollu.archive.schedule.openEnd
import tools.jackson.core.JacksonException
import tools.jackson.databind.JsonNode
import tools.jackson.databind.json.JsonMapper
import java.time.Instant

/**
 * A start and an end, start before end. The end is null for no end: SchaleDB writes that as a close
 * on or after 2099-01-01 00:00 UTC ([SCHALEDB_NO_END]).
 */
data class Period(
    val startsAt: Instant,
    val endsAt: Instant?,
)

/** `event/runType`, the key of a `game_events` row. */
data class EventRunKey(
    val eventId: Int,
    val runType: EventRunType,
) {
    override fun toString(): String = "$eventId/${runType.code}"
}

/** One run of one event (`events.min.json`). A region the run has not reached is null. */
data class SchaleDbEventRun(
    val eventId: Int,
    val runType: EventRunType,
    val jp: Period?,
    val global: Period?,
) {
    fun key(): EventRunKey = EventRunKey(eventId, runType)
}

/**
 * `localization.min.json` `EventName`: the names by event ID. [unreadable] holds the IDs whose
 * name is there but is not a usable text (not text, empty, too long): their stored name is kept.
 */
data class EventNames(
    val names: Map<Int, String>,
    val unreadable: Set<Int>,
)

/** One `CurrentGacha` entry: the students of one pickup period, in SchaleDB's order. */
data class SchaleDbPickup(
    val region: Region,
    val studentIds: List<Int>,
    val period: Period,
)

/** One open time attack or multi floor raid of `CurrentRaid`, with its facts from `raids.min.json`. */
data class SchaleDbOpenRaid(
    val region: Region,
    /** `CurrentRaid[].raid`: the time attack or multi floor raid ID. */
    val sourceId: Int,
    val period: Period,
    val details: ScheduleDetails,
)

/**
 * What the future schedule could not read (plan Q10). Each one is an ERROR line, so that the alert
 * mail goes out, while everything else is applied. [source] says which part:
 * `events`, `eventNames`, or `<kind>/<region>` (`pickup/jp`, `time_attack/global`, ...).
 */
data class ScheduleProblem(
    val source: String,
    val message: String,
)

/** The future schedule's part of one set of SchaleDB files. */
data class SchaleDbSchedule(
    /** Null when the events file could not be read at all (a [problems] entry says why). */
    val events: ParseResult<EventRunKey, SchaleDbEventRun>?,
    /** Null when the names could not be read (a [problems] entry says why). */
    val eventNames: EventNames?,
    val pickups: List<SchaleDbPickup>,
    val openRaids: List<SchaleDbOpenRaid>,
    /**
     * The time attacks SchaleDB has made public only in Japan, by ID (plan 4.1, 4.3). Null when the
     * list could not be read (a [problems] entry says why); then the stored set is kept.
     */
    val jpOnlyTimeAttacks: List<TimeAttackDetails>?,
    val problems: List<ScheduleProblem>,
    /**
     * The boss name and picture key of every multi floor raid SchaleDB lists, by ID, open or not:
     * the import fills them into stored rows written before the fields existed. Empty when the
     * list is missing.
     */
    val multiFloorRaidBosses: Map<Int, MultiFloorRaidBoss> = emptyMap(),
    /**
     * Every listed time attack's attack type, by ID, open or not: the import fills it into stored
     * rows written before the field existed. A drill without a readable value is left out.
     */
    val timeAttackAttackTypes: Map<Int, BossAttackType> = emptyMap(),
    /**
     * Every drill's rules (spec 6.2 v1.185), by ID: its highest difficulty's, without the terrain
     * and armor rules, in SchaleDB order. Null when the rule list could not be read (a [problems]
     * entry says why); then the stored rules are kept. A drill with a rule the list lacks is left out.
     */
    val timeAttackRules: Map<Int, List<DrillRule>>? = emptyMap(),
    /**
     * Welfare (배포) students to the event that gives them, by student ID: the earliest opening
     * event (its first run in Japan) whose currency names the student among its bonus students
     * (`items.min.json` `EventBonus.Jp`). Null when it cannot be told (a [problems] entry says why,
     * unless the events file is the one missing); then the stored values are kept.
     */
    val welfareEvents: Map<Int, Int>? = null,
    /** Drills whose rules did not read (a [problems] entry says why): their stored rules are kept. */
    val timeAttackRulesUnread: Set<Int> = emptySet(),
    /**
     * The event currencies of `items.min.json` (spec 6.2 `event_currencies`), by item ID. Null when
     * the file cannot be read or no item has a bonus list (a [problems] entry says why); then the
     * stored rows are kept.
     */
    val eventCurrencies: List<SchaleDbEventCurrency>? = null,
    /**
     * The 퀘스트 and 챌린지 of `events.min.json` `Stages` (spec 7 and 11.1, `event_stages`). Null when
     * the events file or its `Stages` cannot be read, or no row reads (a [problems] entry says why);
     * then the stored rows are kept.
     */
    val eventStages: SchaleDbEventStages? = null,
)

/**
 * [stages] by stage ID; [unread] the rows whose shape did not read, by ID, with the field that did
 * not. Unread rows are kept as stored.
 */
data class SchaleDbEventStages(
    val stages: List<SchaleDbEventStage>,
    val unread: Map<Int, String>,
    /** Some stage gave a reward: else the field likely changed, and the stored rewards stay (a problem says so). */
    val rewardsRead: Boolean = true,
    /** Some stage gave an enemy, as [rewardsRead]. */
    val enemiesRead: Boolean = true,
)

/** One `Stages` row of `Difficulty` 1 (퀘스트) or 2 (챌린지). */
data class SchaleDbEventStage(
    val stageId: Int,
    /** The base event ID ([EventIds.eventIdOf]). */
    val eventId: Int,
    val kind: EventStageKind,
    /** `Stage` when it is a whole number; null for a label such as "EX" ([stageLabel]) or a field row ([area]). */
    val number: Int?,
    /** `Name`; null when it is not a usable text. The import writes it only while allowed (11.1). */
    val name: String?,
    val level: Int,
    val terrain: Terrain,
    val armorTypes: List<EventStageArmor>,
    /** `StarCondition` as it is; null when it is not a list of whole numbers. The API reads the 챌린지 ★ time from it. */
    val starCondition: List<Int>?,
    /** `ChallengeCondition` `Time` and `Turns`; null when absent. */
    val challengeSeconds: Int?,
    val challengeTurns: Int?,
    /** `Stage` as read when it is not a whole number: [EX_STAGE_LABEL] shows as 「Ex」, another is only stored. */
    val stageLabel: String? = null,
    /** `Area` of a field row (`Field`, no `Stage`). How it shows is not picked yet. */
    val area: Int? = null,
    /** `ArmorTypes` names we have no [EventStageArmor] for, as read. */
    val otherArmor: List<String> = emptyList(),
    /** `EntryCost`'s pair; null when the stage lists none or it does not read. */
    val entryCost: StageEntryCost? = null,
    /** `Rewards` (`ServerData.Global.Rewards` in its place when present); one that does not read is left out. */
    val rewards: List<StageReward> = emptyList(),
    /** Every `Formations[].EnemyList` place; a formation or place that does not read is left out. */
    val enemies: List<StageEnemyPlace> = emptyList(),
    /** The rerun's values with `VersionData.Rerun` applied; null when it has none or it does not read. */
    val rerun: SchaleDbEventStage? = null,
    /** `Versions` has `Original`: the stage is in the first run. Without `Versions`, the first run only. */
    val inFirst: Boolean = true,
    /** `Versions` has `Rerun`: the stage is in the rerun, with [rerun]'s values or, without it, its own. */
    val inRerun: Boolean = false,
    /** `Rewards` entries left out: an unknown `Type` or `RewardType`, or another shape. */
    val skippedRewards: Int = 0,
    /** The `VersionData.Rerun` field that did not read: the stored rerun of the stage stays. */
    val rerunUnread: String? = null,
)

/** `EntryCost` `[id, amount]`; [kind] `item` when the ID is an item of `items.min.json`, else `currency`. */
data class StageEntryCost(
    val kind: String,
    val id: Int,
    val amount: Int,
)

/** One `Rewards` entry (`event_stage_rewards`). */
data class StageReward(
    /** `Type` in lower case; `group` for `GachaGroup`. */
    val kind: String,
    val id: Int,
    val amount: Int,
    val amountMin: Int?,
    val amountMax: Int?,
    /** `Chance` per 10,000; null for a sure reward. */
    val chanceBp: Int?,
    /** `default`, `first_clear` or `three_star`. */
    val rewardType: String,
)

/** One `Formations[formation].EnemyList[position]`, with the formation's `Level{Rank}` and `Grade{Rank}` by rank. */
data class StageEnemyPlace(
    val formation: Int,
    val position: Int,
    val enemyId: Int,
    /** `LevelMinion` as `Minion` and so on. */
    val levels: Map<String, Int>,
    /** `GradeMinion` as `Minion` and so on: the enemy's ★, from 1. */
    val grades: Map<String, Int> = emptyMap(),
) {
    /** The level for the enemy's [rank], `LevelMinion` when the formation has none for it; null for an unknown rank. */
    fun levelFor(rank: String?): Int? = rank?.let { levels[it] ?: levels[MINION] }

    /** The grade for the enemy's [rank], as [levelFor]; 1 when the formation gives none, null past ★5. */
    fun gradeFor(rank: String?): Int? = rank?.let { grades[it] ?: grades[MINION] ?: 1 }?.takeIf { it <= MAX_GRADE }

    private companion object {
        const val MINION = "Minion"

        /** `event_stage_enemies.grade` is ★1 to ★5. */
        const val MAX_GRADE = 5
    }
}

/** `event_stages.kind`: SchaleDB `Difficulty` 1 is 퀘스트, 2 챌린지 (domain page event-bonuses). */
enum class EventStageKind(
    override val code: String,
    val difficulty: Int,
) : BaseDataCode {
    QUEST("quest", 1),
    CHALLENGE("challenge", 2),
    ;

    companion object {
        fun fromCode(code: String): EventStageKind? = entries.firstOrNull { it.code == code }
    }
}

/** SchaleDB `Stage` of the Ex stage, shown as 「Ex」 (90.8). */
const val EX_STAGE_LABEL = "EX"

/**
 * A stage enemy's armour: the [ArmorType]s and SchaleDB `Normal` (일반, gray).
 */
enum class EventStageArmor(
    override val code: String,
    val schaleDb: String,
) : BaseDataCode {
    LIGHT("light", "LightArmor"),
    HEAVY("heavy", "HeavyArmor"),
    SPECIAL("special", "Unarmed"),
    ELASTIC("elastic", "ElasticArmor"),
    COMPOSITE("composite", "CompositeArmor"),
    NORMAL("normal", "Normal"),
    ;

    companion object {
        fun fromCode(code: String): EventStageArmor? = entries.firstOrNull { it.code == code }

        fun fromSchaleDb(value: String): EventStageArmor? = entries.firstOrNull { it.schaleDb == value }
    }
}

/** An item with an integer `EventId` and a non-empty `EventBonus` (spec 6.2 `event_currencies`). */
data class SchaleDbEventCurrency(
    val itemId: Int,
    val eventId: Int,
    /** `Name`; null when it is not a usable text. The import writes it only while allowed (11.1). */
    val name: String?,
    val bonuses: List<EventBonus>,
)

/**
 * One student of one bonus list (`event_bonus_students`): [list] `first` is `EventBonus`, `rerun`
 * `EventBonusRerun`; [bonusBp] is SchaleDB's value as it is.
 */
data class EventBonus(
    val list: EventRunType,
    val region: Region,
    val studentId: Int,
    val bonusBp: Int,
)

/** One drill rule: its Korean name and its icon key (`timeattackgeas_icon_...`). */
data class DrillRule(
    val name: String,
    val icon: String,
)

/** `time_attack_rules.rules` as JSON: `[{"name": ..., "icon": ...}]`. */
object DrillRules {
    private val mapper = JsonMapper.builder().build()

    fun write(rules: List<DrillRule>): String = mapper.writeValueAsString(rules)

    /** Null when the stored value does not read (the row is then written again, or shows no rules). */
    fun read(json: String): List<DrillRule>? =
        try {
            mapper.readTree(json).values().map { DrillRule(it.get("name").stringValue(), it.get("icon").stringValue()) }
        } catch (_: RuntimeException) {
            null
        }
}

/**
 * A multi floor raid's optional fields the import fills into stored rows ([MultiFloorRaidDetails.bossName],
 * [MultiFloorRaidDetails.bossKey], [MultiFloorRaidDetails.attackType]).
 */
data class MultiFloorRaidBoss(
    val bossName: String?,
    val bossKey: String?,
    val attackType: BossAttackType? = null,
)

/**
 * Reads the future schedule (plan docs/plans/2026-11-29-future-schedule.md, 3.1 and 3.3) from the
 * already read `config` and `raids` trees and the two optional files.
 *
 * - Only IDs, codes, periods and the event names are read. Rule and description texts are not.
 * - Nothing here fails the run. A whole part that cannot be read (a file, a list, the current
 *   pickups of a region) is a [ScheduleProblem]; one bad event run fails alone, as base data items
 *   do.
 * - The current pickups of a region must not be empty (there is always one open; none means the
 *   shape changed). No open time attack or multi floor raid is normal.
 * - The Japan-only time attacks are all or nothing: one entry that cannot be read makes the whole
 *   list a problem, so that a drill is never dropped from the stored set by a misread.
 */
internal object SchaleDbScheduleParser {
    private const val MAX_EVENT_NAME = 100
    private const val MAX_QUOTED = 40

    private val runKeys =
        listOf(
            "Original" to EventRunType.FIRST,
            "Rerun" to EventRunType.RERUN,
            "Permanent" to EventRunType.PERMANENT,
        )

    fun parse(
        config: JsonNode,
        raids: JsonNode,
        events: OptionalFile,
        localization: OptionalFile,
        items: OptionalFile,
        welfareStudents: Set<Int>,
    ): SchaleDbSchedule {
        val problems = mutableListOf<ScheduleProblem>()
        val parsedEvents = parseEvents(events, problems)
        val names = parseNames(localization, problems)
        val pickups = mutableListOf<SchaleDbPickup>()
        val openRaids = mutableListOf<SchaleDbOpenRaid>()
        val lookups = RaidLookups(raids)
        for (region in Region.entries) {
            // checkRegions has made sure the slot is there and is this region.
            val slot = config.get("Regions").get(region.schaleDbIndex)
            pickups += parsePickups(region, slot, problems)
            openRaids += parseOpenRaids(region, slot, lookups, problems)
        }
        val jpOnly = parseJpOnlyTimeAttacks(raids, lookups, problems)
        val rules = parseTimeAttackRules(raids, problems)
        return SchaleDbSchedule(
            parsedEvents,
            names,
            pickups,
            openRaids,
            jpOnly,
            problems,
            lookups.multiFloorRaidBosses(),
            lookups.timeAttackAttackTypes(),
            rules?.first,
            parseWelfareEvents(items, welfareStudents, parsedEvents, problems),
            rules?.second.orEmpty(),
            parseEventCurrencies(items, problems),
            parseEventStages(events, items, problems),
        )
    }

    /**
     * See [SchaleDbSchedule.eventStages]. Reads `Id`, `EventId`, `Difficulty`, `Stage` (a number
     * or a label such as "EX"), `Area` (a field row), `Name`, `Level`, `Terrain`, `ArmorTypes`,
     * `StarCondition` and `ChallengeCondition`, and the details of [SchaleDbStageDetails]: `EntryCost`
     * (its kind from the item IDs of [items]), `Rewards`, `Formations` and `VersionData.Rerun`.
     * Rows of another `Difficulty` are left out; a 퀘스트 or 챌린지 row that does not read is
     * [SchaleDbEventStages.unread], and one problem line names each with its field. A name over
     * [MAX_STAGE_NAME] is a problem line too. A missing events file is the events part's problem alone.
     */
    private fun parseEventStages(
        file: OptionalFile,
        items: OptionalFile,
        problems: MutableList<ScheduleProblem>,
    ): SchaleDbEventStages? {
        // A file that cannot be had or read is already the events problem; without `Stages` there is
        // nothing to read. Either way the stored stages stay.
        if (file is OptionalFile.Unavailable) return null
        val root = readObject(file, "events") { return null }
        val rows = root.get("Stages") ?: return null
        if (!rows.isObject) {
            problems += ScheduleProblem(EVENT_STAGE, "events: Stages is not an object")
            return null
        }
        // Without the items file an entry cost's kind goes by its ID ([SchaleDbStageDetails.entryCost]).
        val itemIds =
            (items as? OptionalFile.Read)?.let { file ->
                readObject(file, "items") { return@let null }.propertyNames().mapNotNull { it.toIntOrNull() }.toSet()
            }
        val stages = mutableListOf<ReadStage>()
        val unread = mutableMapOf<Int, String>()
        for (row in rows.values()) {
            val id =
                row
                    .get("Id")
                    ?.takeIf(::isInt)
                    ?.intValue()
                    ?.takeIf { it > 0 } ?: continue
            val kind =
                EventStageKind.entries.firstOrNull { kind ->
                    row.get("Difficulty")?.takeIf(::isInt)?.intValue() == kind.difficulty
                } ?: continue
            eventStage(id, kind, row, itemIds) { field -> unread[id] = field }?.let { stages += it }
        }
        if (unread.isNotEmpty()) {
            val list = unread.entries.sortedBy { it.key }.joinToString { (id, field) -> "$id ($field)" }
            problems += ScheduleProblem(EVENT_STAGE, "events: ${unread.size} stage rows not read: $list")
        }
        stages.filter { it.longName }.forEach {
            val id = it.stage.stageId
            problems += ScheduleProblem(EVENT_STAGE, "events: stage $id has a name over $MAX_STAGE_NAME characters")
        }
        // The API shows a number, the Ex label or a field area; another label is stored but not shown.
        stages
            .map {
                it.stage
            }.filter { it.number == null && it.stageLabel != null && it.stageLabel != EX_STAGE_LABEL }
            .forEach {
                problems +=
                    ScheduleProblem(
                        EVENT_STAGE,
                        "events: stage ${it.stageId} has a Stage label we do not show: ${it.stageLabel}",
                    )
            }
        if (stages.isEmpty()) {
            problems += ScheduleProblem(EVENT_STAGE, "events: no 퀘스트 or 챌린지 row could be read")
            return null
        }
        val read = stages.map { it.stage }.distinctBy { it.stageId }.sortedBy { it.stageId }
        val runs = read + read.mapNotNull { it.rerun }
        read.filter { it.rerunUnread != null }.forEach {
            problems +=
                ScheduleProblem(
                    EVENT_STAGE,
                    "events: stage ${it.stageId}'s rerun not read (${it.rerunUnread}): its stored rerun stays",
                )
        }
        val skipped = runs.sumOf { it.skippedRewards }
        if (skipped > 0) {
            problems += ScheduleProblem(EVENT_STAGE, "events: $skipped stage rewards left out (unknown Type or shape)")
        }
        // None at all: the field likely changed name; the stored ones stay.
        val rewardsRead = runs.any { it.rewards.isNotEmpty() }
        val enemiesRead = runs.any { it.enemies.isNotEmpty() }
        if (!rewardsRead) problems += ScheduleProblem(EVENT_STAGE, "events: no stage gives a reward: the stored stay")
        if (!enemiesRead) problems += ScheduleProblem(EVENT_STAGE, "events: no stage gives an enemy: the stored stay")
        return SchaleDbEventStages(read, unread, rewardsRead, enemiesRead)
    }

    /** A read row, and whether its `Name` was over [MAX_STAGE_NAME] (then [SchaleDbEventStage.name] is null). */
    private class ReadStage(
        val stage: SchaleDbEventStage,
        val longName: Boolean,
    )

    /** One 퀘스트 or 챌린지 row, or null after [unread] gets the field that does not read. */
    private fun eventStage(
        id: Int,
        kind: EventStageKind,
        row: JsonNode,
        itemIds: Set<Int>?,
        unread: (String) -> Unit,
    ): ReadStage? {
        fun miss(field: String): ReadStage? {
            unread(field)
            return null
        }

        fun positive(field: String) =
            row
                .get(field)
                ?.takeIf(::isInt)
                ?.intValue()
                ?.takeIf { it > 0 }
        val eventId = positive("EventId") ?: return miss("EventId")
        val number = positive("Stage")
        val stageLabel =
            row
                .get("Stage")
                ?.takeIf { it.isString }
                ?.stringValue()
                ?.takeIf { it.isNotBlank() && it.length <= MAX_STAGE_LABEL }
        val area = positive("Area")
        if (number == null && stageLabel == null && area == null) return miss("Stage")
        val level = positive("Level") ?: return miss("Level")
        val terrain =
            row.get("Terrain")?.takeIf { it.isString }?.let { Terrain.fromSchaleDb(it.stringValue()) }
                ?: return miss("Terrain")
        val armorNames =
            row
                .get("ArmorTypes")
                ?.takeIf { it.isArray }
                ?.values()
                ?.map { node -> node.takeIf { it.isString }?.stringValue() ?: return miss("ArmorTypes") }
                ?: return miss("ArmorTypes")
        // `other_armor` keeps names of at most [MAX_STAGE_LABEL] characters.
        if (armorNames.any { it.length > MAX_STAGE_LABEL }) return miss("ArmorTypes")
        val armorTypes = armorNames.mapNotNull(EventStageArmor::fromSchaleDb)
        val otherArmor = armorNames.filter { EventStageArmor.fromSchaleDb(it) == null }
        val star =
            row.get("StarCondition")?.takeIf { it.isArray }?.values()?.toList()?.takeIf { list ->
                list.all(::isInt)
            }
        val goals =
            row
                .get("ChallengeCondition")
                ?.takeIf { it.isArray }
                ?.values()
                .orEmpty()

        fun goal(name: String) =
            goals
                .firstNotNullOfOrNull { pair ->
                    val key =
                        pair
                            .takeIf { it.isArray }
                            ?.get(0)
                            ?.takeIf { it.isString }
                            ?.stringValue()
                    pair
                        .takeIf { key == name }
                        ?.get(1)
                        ?.takeIf(::isInt)
                        ?.intValue()
                }?.takeIf { it > 0 }
        val name =
            row
                .get("Name")
                ?.takeIf { it.isString }
                ?.stringValue()
                ?.takeIf { it.isNotBlank() }
        // Without Versions, the first run only.
        val versions =
            row.get("Versions")?.let { node ->
                node
                    .takeIf { it.isArray }
                    ?.values()
                    ?.mapNotNull { v -> v.takeIf { it.isString }?.stringValue() }
                    ?.takeIf { ORIGINAL in it || RERUN in it }
                    ?: return miss("Versions")
            } ?: listOf(ORIGINAL)
        val (rewards, skippedRewards) = SchaleDbStageDetails.rewards(row)
        val stage =
            SchaleDbEventStage(
                stageId = id,
                eventId = EventIds.eventIdOf(eventId),
                kind = kind,
                number = number,
                name = name?.takeIf { it.length <= MAX_STAGE_NAME },
                level = level,
                terrain = terrain,
                armorTypes = armorTypes.distinct(),
                starCondition = star?.map { it.intValue() },
                challengeSeconds = goal("Time"),
                challengeTurns = goal("Turns"),
                stageLabel = stageLabel.takeIf { number == null },
                area = area.takeIf { number == null && stageLabel == null },
                otherArmor = otherArmor.distinct(),
                entryCost = SchaleDbStageDetails.entryCost(row, itemIds),
                rewards = rewards,
                enemies = SchaleDbStageDetails.enemies(row),
                inFirst = ORIGINAL in versions,
                inRerun = RERUN in versions,
                skippedRewards = skippedRewards,
            )
        // A rerun that does not read leaves the first run read and the stored rerun as it is.
        var rerunUnread: String? = null
        val rerun =
            SchaleDbStageDetails.rerunRow(row)?.let { rerunRow ->
                eventStage(id, kind, rerunRow, itemIds) { field -> rerunUnread = field }?.stage
            }
        return ReadStage(
            stage.copy(rerun = rerun, rerunUnread = rerunUnread),
            longName = name != null && name.length > MAX_STAGE_NAME,
        )
    }

    /**
     * See [SchaleDbSchedule.eventCurrencies]. Reads `EventBonus.Global`, `EventBonus.Jp`,
     * `EventBonusRerun.Jp` and `Name`, nothing else. Lenient per item and per pair: another shape
     * gives nothing; a student listed twice in one list keeps its first value.
     */
    private fun parseEventCurrencies(
        file: OptionalFile,
        problems: MutableList<ScheduleProblem>,
    ): List<SchaleDbEventCurrency>? {
        val root =
            readObject(file, "items") {
                problems += ScheduleProblem(EVENT_CURRENCY, it)
                return null
            }
        val lists =
            listOf(
                Triple("EventBonus", "Global", EventRunType.FIRST to Region.GLOBAL),
                Triple("EventBonus", "Jp", EventRunType.FIRST to Region.JP),
                Triple("EventBonusRerun", "Jp", EventRunType.RERUN to Region.JP),
            )
        val currencies =
            root.values().mapNotNull { item ->
                val id =
                    item
                        .get("Id")
                        ?.takeIf(::isInt)
                        ?.intValue()
                        ?.takeIf { it > 0 } ?: return@mapNotNull null
                val eventId =
                    item
                        .get("EventId")
                        ?.takeIf(::isInt)
                        ?.intValue()
                        ?.takeIf { it > 0 }
                if (eventId == null) return@mapNotNull null
                val bonuses =
                    lists.flatMap { (field, region, key) ->
                        val pairs = item.get(field)?.get(region)?.takeIf { it.isArray } ?: return@flatMap emptyList()
                        pairs
                            .values()
                            .mapNotNull { pair ->
                                val student =
                                    pair
                                        .get(0)
                                        ?.takeIf(::isInt)
                                        ?.intValue()
                                        ?.takeIf { it > 0 }
                                val bp =
                                    pair
                                        .get(1)
                                        ?.takeIf(::isInt)
                                        ?.intValue()
                                        ?.takeIf { it > 0 }
                                if (pair.isArray && student != null && bp != null) {
                                    EventBonus(key.first, key.second, student, bp)
                                } else {
                                    null
                                }
                            }.distinctBy { it.studentId }
                    }
                if (bonuses.none { it.list == EventRunType.FIRST }) return@mapNotNull null
                val name =
                    item
                        .get("Name")
                        ?.takeIf { it.isString }
                        ?.stringValue()
                        ?.takeIf { it.isNotBlank() && it.length <= MAX_CURRENCY_NAME }
                SchaleDbEventCurrency(id, eventId, name, bonuses)
            }
        if (currencies.isEmpty()) {
            problems += ScheduleProblem(EVENT_CURRENCY, "items: no item has an EventId and an EventBonus list")
            return null
        }
        return currencies.distinctBy { it.itemId }.sortedBy { it.itemId }
    }

    /**
     * Every drill's rules (spec 6.2 v1.185): the last list of its `Rules` (the highest difficulty),
     * each rule's `Name` and `Icon` from `TimeAttackRules`, without the terrain and armor rules.
     * Null when `TimeAttackRules` cannot be read; a drill whose rules do not all read is left out.
     */
    private fun parseTimeAttackRules(
        raids: JsonNode,
        problems: MutableList<ScheduleProblem>,
    ): Pair<Map<Int, List<DrillRule>>, Set<Int>>? {
        val list = raids.get("TimeAttackRules")?.takeIf { it.isArray }
        if (list == null) {
            problems += ScheduleProblem(TIME_ATTACK_RULES, "raids: TimeAttackRules is missing or not a list")
            return null
        }
        val known =
            list
                // Rule IDs are past the Int range (2570956929): read them as Long.
                .filter { it.isObject && it.get("Id")?.let(::isLong) == true }
                .associateBy { it.get("Id").longValue() }
        val drills = raids.get("TimeAttack")?.takeIf { it.isArray }
        if (drills == null) {
            problems += ScheduleProblem(TIME_ATTACK_RULES, "raids: TimeAttack is missing or not a list")
            return null
        }
        val found = sortedMapOf<Int, List<DrillRule>>()
        val unread = sortedSetOf<Int>()
        drills.forEach { drill ->
            val id = drill.get("Id")?.takeIf(::isInt)?.intValue() ?: return@forEach
            try {
                val levels = drill.get("Rules")?.takeIf { it.isArray } ?: throw EntryException("Rules is not a list")
                found[id] =
                    levels.lastOrNull()?.values().orEmpty().mapNotNull { ref ->
                        val ruleId = ref.get("Id")?.takeIf(::isLong)?.longValue()
                        val rule = ruleId?.let { known[it] } ?: throw EntryException("a rule is not listed")
                        val name = rule.get("Name")?.takeIf { it.isString }?.stringValue()
                        val icon = rule.get("Icon")?.takeIf { it.isString }?.stringValue()
                        if (name.isNullOrBlank() || name.length > MAX_RULE_NAME || icon == null ||
                            !RULE_ICON.matches(icon)
                        ) {
                            throw EntryException("rule $ruleId has no usable Name and Icon")
                        }
                        DrillRule(name, icon).takeUnless { LEFT_OUT_RULES.any { icon.startsWith(it) } }
                    }
            } catch (e: EntryException) {
                unread += id
                problems += ScheduleProblem(TIME_ATTACK_RULES, "raids: TimeAttack $id: ${e.message}")
            }
        }
        return found to unread
    }

    // -----------------------------------------------------------------------------------------
    // Events
    // -----------------------------------------------------------------------------------------

    private fun parseEvents(
        file: OptionalFile,
        problems: MutableList<ScheduleProblem>,
    ): ParseResult<EventRunKey, SchaleDbEventRun>? {
        fun problem(message: String): ParseResult<EventRunKey, SchaleDbEventRun>? {
            problems += ScheduleProblem(EVENTS, message)
            return null
        }
        val root = readObject(file, "events") { return problem(it) }
        val list =
            root.get("Events")?.takeIf { it.isArray } ?: return problem("events: Events is missing or not a list")

        val items = linkedMapOf<EventRunKey, SchaleDbEventRun>()
        val failed = linkedMapOf<EventRunKey, String>()
        val unkeyed = mutableListOf<String>()
        val seenIds = mutableSetOf<Int>()
        val repeatedIds = mutableSetOf<Int>()
        list.forEachIndexed { index, entry ->
            val id =
                entry
                    .takeIf { it.isObject }
                    ?.get("Id")
                    ?.takeIf(::isInt)
                    ?.intValue()
                    ?.takeIf { it > 0 }
            if (id == null) {
                unkeyed += "Events[$index]: not an object with a positive whole number Id"
                return@forEachIndexed
            }
            if (!seenIds.add(id)) repeatedIds += id
            for ((name, runType) in runKeys) {
                val node = entry.get(name)?.takeUnless { it.isNull } ?: continue
                val key = EventRunKey(id, runType)
                try {
                    if (!node.isObject) throw EntryException("$name is not an object")
                    val jp = node.period(name, "Jp")
                    val global = node.period(name, "Global")
                    // A run only China has reached is not ours.
                    if (jp != null || global != null) items[key] = SchaleDbEventRun(id, runType, jp, global)
                } catch (e: EntryException) {
                    failed[key] = e.message
                }
            }
        }
        // An ID given twice: we cannot tell which entry is right, so all its runs fail.
        (items.keys + failed.keys).filter { it.eventId in repeatedIds }.forEach { failed[it] = "duplicate Id" }
        failed.keys.forEach(items::remove)
        if (items.isEmpty()) return problem("events: no event could be read")
        return ParseResult(items.values.toList(), failed, unkeyed)
    }

    /** `EventOpenJp` and `EventCloseJp`: both or neither, open before close. */
    private fun JsonNode.period(
        run: String,
        region: String,
    ): Period? {
        val openName = "EventOpen$region"
        val closeName = "EventClose$region"
        val open = get(openName)?.takeUnless { it.isNull }
        val close = get(closeName)?.takeUnless { it.isNull }
        if (open == null && close == null) return null
        if (open == null || close == null) throw EntryException("$run has only one of $openName and $closeName")
        val start = instant(open, "$run.$openName")
        val end = instant(close, "$run.$closeName")
        if (!start.isBefore(end)) throw EntryException("$run.$openName is not before $closeName")
        return Period(start, openEnd(end))
    }

    /** See [SchaleDbSchedule.welfareEvents]. Lenient per item: an item of another shape gives nothing. */
    private fun parseWelfareEvents(
        file: OptionalFile,
        welfareStudents: Set<Int>,
        events: ParseResult<EventRunKey, SchaleDbEventRun>?,
        problems: MutableList<ScheduleProblem>,
    ): Map<Int, Int>? {
        if (events == null) return null
        val root =
            readObject(file, "items") {
                problems += ScheduleProblem(WELFARE_STUDENT, it)
                return null
            }
        val opens =
            events.items
                .filter { it.runType == EventRunType.FIRST && it.jp != null }
                .associate { it.eventId to it.jp!!.startsAt }
        val listing = mutableMapOf<Int, MutableSet<Int>>()
        var currencies = 0
        for (item in root.values()) {
            val eventId = item.get("EventId")?.takeIf(::isInt)?.intValue() ?: continue
            val bonus = item.get("EventBonus")?.get("Jp")?.takeIf { it.isArray } ?: continue
            currencies++
            for (pair in bonus.values()) {
                val student =
                    pair
                        .takeIf { it.isArray }
                        ?.get(0)
                        ?.takeIf(::isInt)
                        ?.intValue() ?: continue
                if (student in welfareStudents) listing.getOrPut(student) { mutableSetOf() } += eventId
            }
        }
        // A file with no event currency at all is not SchaleDB's items list as we know it: clearing
        // every student's event on it would be wrong, so the stored values are kept.
        if (currencies == 0) {
            problems += ScheduleProblem(WELFARE_STUDENT, "items: no item has an EventId and an EventBonus.Jp list")
            return null
        }
        return listing
            .mapNotNull { (student, ids) ->
                ids
                    .filter { it in opens }
                    .minWithOrNull(compareBy({ opens[it] }, { it }))
                    ?.let { student to it }
            }.toMap()
    }

    private fun parseNames(
        file: OptionalFile,
        problems: MutableList<ScheduleProblem>,
    ): EventNames? {
        fun problem(message: String): EventNames? {
            problems += ScheduleProblem(EVENT_NAMES, message)
            return null
        }
        val root = readObject(file, "localization") { return problem(it) }
        val names =
            root.get("EventName")?.takeIf { it.isObject }
                ?: return problem("localization: EventName is missing or not an object")
        val read = linkedMapOf<Int, String>()
        val unreadable = mutableSetOf<Int>()
        for ((key, value) in names.properties()) {
            // Only plain event IDs; anything else in the map is not an event we keep.
            val id = key.takeIf { it.isNotEmpty() && it.length <= 9 && it.all(Char::isDigit) }?.toInt() ?: continue
            val text = value.takeIf { it.isString }?.stringValue()
            if (text == null || text.isBlank() || text.length > MAX_EVENT_NAME) unreadable += id else read[id] = text
        }
        return EventNames(read, unreadable)
    }

    // -----------------------------------------------------------------------------------------
    // What is open now (config.Regions[])
    // -----------------------------------------------------------------------------------------

    private fun parsePickups(
        region: Region,
        slot: JsonNode,
        problems: MutableList<ScheduleProblem>,
    ): List<SchaleDbPickup> {
        val source = "pickup/${region.code}"
        val label = "config: Regions[${region.schaleDbIndex}].CurrentGacha"
        val list = slot.get("CurrentGacha")?.takeIf { it.isArray }
        if (list == null) {
            problems += ScheduleProblem(source, "$label is missing or not a list")
            return emptyList()
        }
        if (list.size() == 0) {
            problems += ScheduleProblem(source, "$label is empty: no pickup is open")
            return emptyList()
        }
        return list.mapIndexedNotNull { index, entry ->
            try {
                if (!entry.isObject) throw EntryException("not an object")
                val characters =
                    entry.get("characters")?.takeIf { it.isArray }
                        ?: throw EntryException("characters is missing or not a list")
                val ids =
                    characters.values().map { node ->
                        node.takeIf(::isInt)?.intValue()?.takeIf { it > 0 }
                            ?: throw EntryException("characters has a value that is not a positive whole number")
                    }
                if (ids.isEmpty()) throw EntryException("characters is empty")
                SchaleDbPickup(region, ids.distinct(), entry.openPeriod())
            } catch (e: EntryException) {
                problems += ScheduleProblem(source, "$label[$index]: ${e.message}")
                null
            }
        }
    }

    private fun parseOpenRaids(
        region: Region,
        slot: JsonNode,
        lookups: RaidLookups,
        problems: MutableList<ScheduleProblem>,
    ): List<SchaleDbOpenRaid> {
        val label = "config: Regions[${region.schaleDbIndex}].CurrentRaid"
        val list = slot.get("CurrentRaid")?.takeIf { it.isArray }
        if (list == null) {
            for (kind in listOf(TIME_ATTACK, MULTI_FLOOR_RAID)) {
                problems += ScheduleProblem("$kind/${region.code}", "$label is missing or not a list")
            }
            return emptyList()
        }
        return list.mapIndexedNotNull { index, entry ->
            val type =
                entry
                    .takeIf { it.isObject }
                    ?.get("type")
                    ?.takeIf { it.isString }
                    ?.stringValue()
            val kind =
                when (type) {
                    "TimeAttack" -> TIME_ATTACK
                    "MultiFloorRaid" -> MULTI_FLOOR_RAID
                    null -> null
                    else -> return@mapIndexedNotNull null // another raid type (WorldRaid, ...): not recorded
                }
            if (kind == null) {
                problems +=
                    ScheduleProblem("current_raid/${region.code}", "$label[$index]: not an object with a type text")
                return@mapIndexedNotNull null
            }
            try {
                val id =
                    entry.get("raid")?.takeIf(::isInt)?.intValue() ?: throw EntryException("raid is not a whole number")
                val details = if (kind == TIME_ATTACK) lookups.timeAttack(id) else lookups.multiFloorRaid(id)
                SchaleDbOpenRaid(region, id, entry.openPeriod(), details)
            } catch (e: EntryException) {
                problems += ScheduleProblem("$kind/${region.code}", "$label[$index]: ${e.message}")
                null
            }
        }
    }

    /**
     * The `TimeAttack` entries of `raids.min.json` whose `IsReleased` says Japan and not Global
     * (plan 4.1, 4.3), by ID. Every entry's `Id` and `IsReleased` must read; null otherwise.
     */
    private fun parseJpOnlyTimeAttacks(
        raids: JsonNode,
        lookups: RaidLookups,
        problems: MutableList<ScheduleProblem>,
    ): List<TimeAttackDetails>? {
        val label = "raids: TimeAttack"
        val list = raids.get("TimeAttack")?.takeIf { it.isArray }
        if (list == null) {
            problems += ScheduleProblem(JP_ONLY_TIME_ATTACK, "$label is missing or not a list")
            return null
        }
        val found = linkedMapOf<Int, TimeAttackDetails>()
        val seen = mutableSetOf<Int>()
        list.forEachIndexed { index, entry ->
            try {
                if (!entry.isObject) throw EntryException("not an object")
                val id =
                    entry
                        .get("Id")
                        ?.takeIf(::isInt)
                        ?.intValue()
                        ?.takeIf { it > 0 }
                        ?: throw EntryException("Id is not a positive whole number")
                if (!seen.add(id)) throw EntryException("Id $id is given twice")
                val released =
                    entry.get("IsReleased")?.takeIf { it.isArray }
                        ?: throw EntryException("IsReleased is missing or not a list")

                fun slot(region: Region): Boolean {
                    val node = released.get(region.schaleDbIndex)
                    if (node == null || !node.isBoolean) {
                        throw EntryException("IsReleased[${region.schaleDbIndex}] is not true or false")
                    }
                    return node.booleanValue()
                }
                if (slot(Region.JP) && !slot(Region.GLOBAL)) found[id] = lookups.timeAttack(id)
            } catch (e: EntryException) {
                problems += ScheduleProblem(JP_ONLY_TIME_ATTACK, "$label[$index]: ${e.message}")
                return null
            }
        }
        return found.values.sortedBy { it.timeAttackId }
    }

    /** `start` and `end` of a `Current*` entry. */
    private fun JsonNode.openPeriod(): Period {
        val start = instant(get("start") ?: throw EntryException("start is missing"), "start")
        val end = instant(get("end") ?: throw EntryException("end is missing"), "end")
        if (!start.isBefore(end)) throw EntryException("start is not before end")
        return Period(start, openEnd(end))
    }

    /**
     * The facts of time attacks and multi floor raids by ID, from `raids.min.json` (plan 3.1). Only
     * the ID, kind, terrain, armor type and the boss name are read.
     */
    private class RaidLookups(
        private val raids: JsonNode,
    ) {
        private val timeAttacks by lazy { byId("TimeAttack") }
        private val multiFloorRaids by lazy { byId("MultiFloorRaid") }

        fun timeAttack(id: Int): TimeAttackDetails {
            val node = find(timeAttacks, "TimeAttack", id)
            return TimeAttackDetails(
                timeAttackId = id,
                dungeonType = node.code("DungeonType", "TimeAttack", id, DungeonType::fromSchaleDb),
                terrain = node.code("Terrain", "TimeAttack", id, Terrain::fromSchaleDb),
                armorTypes = listOf(node.code("ArmorType", "TimeAttack", id, ArmorType::fromSchaleDb)),
                attackType =
                    node.get("BulletType")?.takeUnless { it.isNull }?.let {
                        node.code("BulletType", "TimeAttack", id, BossAttackType::fromSchaleDb)
                    },
            )
        }

        fun multiFloorRaid(id: Int): MultiFloorRaidDetails {
            val node = find(multiFloorRaids, "MultiFloorRaid", id)
            val terrainNode = node.get("Terrain")
            // A list of one in the files seen (2026-11-27 build); a plain text is taken as well.
            val terrainTexts =
                when {
                    terrainNode == null || terrainNode.isNull -> emptyList()
                    terrainNode.isString -> listOf(terrainNode.stringValue())
                    terrainNode.isArray -> terrainNode.values().map { if (it.isString) it.stringValue() else "" }
                    else -> listOf("")
                }.distinct()
            if (terrainTexts.size != 1) throw EntryException("MultiFloorRaid $id: Terrain is not exactly one terrain")
            val terrain =
                Terrain.fromSchaleDb(terrainTexts.single())
                    ?: throw EntryException("MultiFloorRaid $id: unknown Terrain ${quote(terrainTexts.single())}")
            val boss = boss(node)
            return MultiFloorRaidDetails(
                multiFloorRaidId = id,
                terrain = terrain,
                armorTypes = listOf(node.code("ArmorType", "MultiFloorRaid", id, ArmorType::fromSchaleDb)),
                bossName = boss.bossName,
                bossKey = boss.bossKey,
                attackType = highestAttackType(node, id),
            )
        }

        /**
         * The last value of the per-difficulty `BulletType` list, the highest difficulty (spec 6.2
         * v1.214); null when the list is missing. An empty list or an unknown last value fails the entry.
         */
        private fun highestAttackType(
            node: JsonNode,
            id: Int,
        ): BossAttackType? {
            val list = node.get("BulletType")?.takeUnless { it.isNull } ?: return null
            val last =
                list
                    .takeIf { it.isArray }
                    ?.lastOrNull()
                    ?.takeIf { it.isString }
                    ?.stringValue()
                    ?: throw EntryException("MultiFloorRaid $id: BulletType is not a list of text values")
            return BossAttackType.fromSchaleDb(last)
                ?: throw EntryException("MultiFloorRaid $id: unknown BulletType ${quote(last)}")
        }

        /** Every listed multi floor raid's boss name and key, by ID; empty when the list is missing. */
        fun multiFloorRaidBosses(): Map<Int, MultiFloorRaidBoss> =
            multiFloorRaids.orEmpty().mapValues { (id, node) ->
                val attackType =
                    try {
                        highestAttackType(node, id)
                    } catch (_: EntryException) {
                        null
                    }
                boss(node).copy(attackType = attackType)
            }

        /** Every listed time attack's readable `BulletType`, by ID. */
        fun timeAttackAttackTypes(): Map<Int, BossAttackType> =
            timeAttacks
                .orEmpty()
                .mapNotNull { (id, node) ->
                    node
                        .get("BulletType")
                        ?.takeIf { it.isString }
                        ?.let { BossAttackType.fromSchaleDb(it.stringValue()) }
                        ?.let { id to it }
                }.toMap()

        private fun boss(node: JsonNode): MultiFloorRaidBoss {
            val name =
                node
                    .get("Name")
                    ?.takeIf { it.isString }
                    ?.stringValue()
                    ?.takeIf { it.isNotBlank() && it.length <= MultiFloorRaidDetails.MAX_BOSS_NAME }
            // "set_lightarmor" → "set"; anything else is no key, and the row keeps the gradient.
            val bossKey =
                node
                    .get("PathName")
                    ?.takeIf { it.isString }
                    ?.stringValue()
                    ?.substringBefore('_')
                    ?.takeIf { MultiFloorRaidDetails.BOSS_KEY.matches(it) }
            return MultiFloorRaidBoss(name, bossKey)
        }

        /** Null when the list is missing; entries without a whole number `Id` are left out. */
        private fun byId(list: String): Map<Int, JsonNode>? =
            raids.get(list)?.takeIf { it.isArray }?.let { nodes ->
                nodes
                    .filter { node ->
                        node.isObject && node.get("Id")?.let { isInt(it) } == true
                    }.associateBy { it.get("Id").intValue() }
            }

        private fun find(
            table: Map<Int, JsonNode>?,
            list: String,
            id: Int,
        ): JsonNode {
            if (table == null) throw EntryException("raids: $list is missing or not a list")
            return table[id] ?: throw EntryException("raids: no $list with Id $id")
        }

        private fun <E> JsonNode.code(
            field: String,
            list: String,
            id: Int,
            fromSchaleDb: (String) -> E?,
        ): E {
            val value =
                get(field)?.takeIf { it.isString }?.stringValue()
                    ?: throw EntryException("$list $id: $field is missing or not text")
            return fromSchaleDb(value) ?: throw EntryException("$list $id: unknown $field ${quote(value)}")
        }
    }

    // -----------------------------------------------------------------------------------------
    // Helpers
    // -----------------------------------------------------------------------------------------

    private class EntryException(
        override val message: String,
    ) : RuntimeException(message)

    /** The top-level object of an optional file, or [onProblem] with the reason. */
    private inline fun readObject(
        file: OptionalFile,
        name: String,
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
                onProblem("$name: not valid JSON (${e.originalMessage})")
            }
        if (root == null || !root.isObject) onProblem("$name: the top level is not a JSON object")
        return root
    }

    private fun instant(
        node: JsonNode,
        name: String,
    ): Instant {
        if (!node.isIntegralNumber || !node.canConvertToLong()) throw EntryException("$name is not a whole number")
        return Instant.ofEpochSecond(node.longValue())
    }

    private fun isInt(node: JsonNode): Boolean = node.isIntegralNumber && node.canConvertToInt()

    private fun isLong(node: JsonNode): Boolean = node.isIntegralNumber && node.canConvertToLong()

    private fun quote(value: String): String = "\"${value.take(MAX_QUOTED)}\""

    const val EVENTS = "events"
    const val EVENT_NAMES = "eventNames"
    const val WELFARE_STUDENT = "welfare_student"
    const val EVENT_CURRENCY = "event_currency"
    private const val MAX_CURRENCY_NAME = 100
    const val EVENT_STAGE = "event_stage"
    private const val MAX_STAGE_NAME = 100

    /** `Versions` entries. */
    private const val ORIGINAL = "Original"
    private const val RERUN = "Rerun"

    /** `event_stages.stage_label` is varchar(16). */
    private const val MAX_STAGE_LABEL = 16
    const val JP_ONLY_TIME_ATTACK = "time_attack/jp_only"
    const val TIME_ATTACK_RULES = "time_attack/rules"
    private const val MAX_RULE_NAME = 100
    private val RULE_ICON = Regex("[a-z0-9_]{1,100}")

    /** The terrain and armor rules, which the card shows as chips instead (spec 8). */
    private val LEFT_OUT_RULES = listOf("timeattackgeas_icon_terrain_", "timeattackgeas_icon_armortype_")
    private const val TIME_ATTACK = "time_attack"
    private const val MULTI_FLOOR_RAID = "multi_floor_raid"
}
