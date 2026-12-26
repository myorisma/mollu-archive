package mollu.archive.basedata

import mollu.archive.basedata.schaledb.DrillRules
import mollu.archive.basedata.schaledb.EventRunKey
import mollu.archive.basedata.schaledb.EventStageArmor
import mollu.archive.basedata.schaledb.Period
import mollu.archive.basedata.schaledb.RewardGroupItem
import mollu.archive.basedata.schaledb.SchaleDbData
import mollu.archive.basedata.schaledb.SchaleDbEventRun
import mollu.archive.basedata.schaledb.SchaleDbEventStage
import mollu.archive.basedata.schaledb.SchaleDbEventStages
import mollu.archive.basedata.schaledb.SchaleDbPickup
import mollu.archive.basedata.schaledb.ScheduleProblem
import mollu.archive.jooq.tables.records.EventStagesRecord
import mollu.archive.jooq.tables.references.ENEMY_STATS
import mollu.archive.jooq.tables.references.EVENT_BONUS_STUDENTS
import mollu.archive.jooq.tables.references.EVENT_CURRENCIES
import mollu.archive.jooq.tables.references.EVENT_STAGES
import mollu.archive.jooq.tables.references.EVENT_STAGE_ENEMIES
import mollu.archive.jooq.tables.references.EVENT_STAGE_RERUNS
import mollu.archive.jooq.tables.references.EVENT_STAGE_REWARDS
import mollu.archive.jooq.tables.references.GAME_EVENTS
import mollu.archive.jooq.tables.references.JP_ONLY_TIME_ATTACKS
import mollu.archive.jooq.tables.references.OPERATION_FLAGS
import mollu.archive.jooq.tables.references.REWARD_GROUP_ITEMS
import mollu.archive.jooq.tables.references.SCHEDULE_ENTRIES
import mollu.archive.jooq.tables.references.SCHEDULE_OBSERVATIONS
import mollu.archive.jooq.tables.references.STUDENTS
import mollu.archive.jooq.tables.references.TIME_ATTACK_RULES
import mollu.archive.schedule.EventRunType
import mollu.archive.schedule.MultiFloorRaidDetails
import mollu.archive.schedule.NewObservation
import mollu.archive.schedule.PickupDetails
import mollu.archive.schedule.PickupRunType
import mollu.archive.schedule.ScheduleDetails
import mollu.archive.schedule.ScheduleJson
import mollu.archive.schedule.ScheduleKind
import mollu.archive.schedule.ScheduleObservations
import mollu.archive.schedule.StoredObservation
import mollu.archive.schedule.TimeAttackDetails
import mollu.archive.schedule.UnreadableDetailsException
import org.jooq.DSLContext
import org.jooq.JSON
import org.jooq.Table
import org.jooq.TableField
import org.slf4j.LoggerFactory
import java.time.OffsetDateTime

/** Added, changed, unchanged, failed and removed rows of one schedule table. */
data class ScheduleCounts(
    val added: Int = 0,
    val changed: Int = 0,
    val unchanged: Int = 0,
    val failed: Int = 0,
    /** Only `jp_only_time_attacks` and `time_attack_rules` remove rows: a drill that left the list. */
    val removed: Int = 0,
)

/** One schedule item not written; its row keeps its previous state. */
data class ScheduleFailure(
    /** `gameEvent`, `eventName` or `eventStageEnemy` (with no key). */
    val entity: String,
    /** `<event ID>/<run type>` or the event ID; null when not even the ID could be read. */
    val key: String?,
    val message: String,
)

/**
 * `import_runs.details.schedule`: what the run did with the future schedule (plan
 * 2026-11-29-future-schedule). Kept apart from the five counts of `import_runs`, like the
 * gimmicks. Each list holds at most [ImportReport.MAX_LIST] entries.
 */
data class ScheduleImportDetails(
    val gameEvents: ScheduleCounts,
    val observations: ScheduleCounts,
    /** `jp_only_time_attacks`; all zero when the list could not be read. */
    val jpOnlyTimeAttacks: ScheduleCounts,
    val failures: List<ScheduleFailure>,
    /** Parts that could not be read at all: each is also an ERROR line (plan Q10). */
    val problems: List<ScheduleProblem>,
    /** `time_attack_rules`; all zero when the rule list could not be read. */
    val timeAttackRules: ScheduleCounts = ScheduleCounts(),
    /** `students.welfare_event_id`; all zero when the items file could not be read. */
    val welfareStudents: ScheduleCounts = ScheduleCounts(),
    /** `event_currencies` (a changed bonus list counts as changed); all zero when the items file could not be read. */
    val eventCurrencies: ScheduleCounts = ScheduleCounts(),
    /** `event_stages`; all zero when the stages could not be read. */
    val eventStages: ScheduleCounts = ScheduleCounts(),
) {
    /** True when the run exits 2 because of the schedule. */
    val needsAttention: Boolean get() = failures.isNotEmpty() || problems.isNotEmpty()

    companion object {
        val NONE =
            ScheduleImportDetails(ScheduleCounts(), ScheduleCounts(), ScheduleCounts(), emptyList(), emptyList())
    }
}

/**
 * The future schedule's part of the import (plan 2026-11-29-future-schedule, 3.3):
 * `game_events` follows the events file, what is open now is added to
 * `schedule_observations` (and a stored multi floor raid row, observed or entered, gets the boss
 * name and key it lacks), and `jp_only_time_attacks` follows SchaleDB's Japan-only drills. It runs in its own transaction (T3) after the base data (T2), so the
 * record is kept on a day the base data is thrown away.
 * It never throws for bad source data, which the [SchaleDbData.schedule] problems and failures
 * report instead.
 *
 * What it reads besides the fetched schedule files: the events and names files, config, and the
 * raids file's time attacks and multi floor raids, all from this run's files (it does not read the
 * bosses table). For a pickup's run type, `students.released_global` from the database only:
 * [releasedGlobalBefore] as read in T2 before the base data wrote anything, and the table as it is
 * now, which is this run's students when T2 committed and the stored ones when it rolled back.
 */
internal class ScheduleImportRun(
    private val dsl: DSLContext,
    private val data: SchaleDbData,
    private val now: OffsetDateTime,
    /** `students.released_global` before this run, by student ID ([releasedGlobal] read in T2). */
    private val releasedGlobalBefore: Map<Int, Boolean>,
) {
    private val observations = ScheduleObservations(dsl)

    /** `students.released_global` now: after T2's commit, or as before when T2 rolled back. */
    private val releasedGlobalNow: Map<Int, Boolean> = releasedGlobal(dsl)

    private val failures = mutableListOf<ScheduleFailure>()

    fun execute(): ScheduleImportDetails {
        val schedule = data.schedule
        val gameEvents = importEvents()
        var added = 0
        var unchanged = 0
        for (region in Region.entries) {
            val stored = observations.read(region)
            val seen =
                schedule.pickups.filter { it.region == region }.flatMap { pickupObservations(it, stored) } +
                    schedule.openRaids.filter { it.region == region }.map {
                        NewObservation(
                            region,
                            it.sourceId.toString(),
                            it.period.startsAt.utc(),
                            it.period.endsAt?.utc(),
                            it.details,
                        )
                    }
            for (observation in seen) {
                if (observations.insertIfAbsent(observation, now)) added++ else unchanged++
            }
        }
        fillRaidBosses(
            SCHEDULE_OBSERVATIONS,
            SCHEDULE_OBSERVATIONS.ID,
            SCHEDULE_OBSERVATIONS.KIND,
            SCHEDULE_OBSERVATIONS.DETAILS,
        )
        fillRaidBosses(SCHEDULE_ENTRIES, SCHEDULE_ENTRIES.ID, SCHEDULE_ENTRIES.KIND, SCHEDULE_ENTRIES.DETAILS)
        return ScheduleImportDetails(
            gameEvents = gameEvents,
            observations = ScheduleCounts(added = added, unchanged = unchanged),
            jpOnlyTimeAttacks = importJpOnlyTimeAttacks(),
            welfareStudents = importWelfareStudents(),
            timeAttackRules = importTimeAttackRules(),
            eventCurrencies = importEventCurrencies(),
            eventStages = importEventStages(),
            // After the imports above: the event stages add their own failure lines.
            failures = failures.take(ImportReport.MAX_LIST),
            problems = schedule.problems.take(ImportReport.MAX_LIST),
        )
    }

    /**
     * Makes `event_currencies` and `event_bonus_students` SchaleDB's (spec 6.2): new and changed
     * currencies are written, a currency gone from the source is deleted, and every bonus row is
     * replaced. A bonus student we do not have is skipped with a WARN line. Without a readable list
     * the rows stay. While `game_text_hidden` `currencies` is on (11.1), no name is written and the
     * stored names are cleared, whether or not the list read.
     */
    private fun importEventCurrencies(): ScheduleCounts {
        val c = EVENT_CURRENCIES
        val b = EVENT_BONUS_STUDENTS
        val hidden =
            dsl.fetchExists(
                OPERATION_FLAGS,
                OPERATION_FLAGS.FLAG.eq(GAME_TEXT_HIDDEN).and(OPERATION_FLAGS.SCOPE.eq(CURRENCIES_SCOPE)),
            )
        if (hidden) {
            dsl
                .update(c)
                .setNull(c.NAME)
                .where(c.NAME.isNotNull)
                .execute()
        }
        val read = data.schedule.eventCurrencies ?: return ScheduleCounts()

        val kept = read.associate { cur -> cur.itemId to cur.bonuses.filter { it.studentId in releasedGlobalNow } }
        val unknown = read.flatMap { it.bonuses }.map { it.studentId }.filter { it !in releasedGlobalNow }
        if (unknown.isNotEmpty()) {
            log.warn(
                "Event currencies: bonus students we do not have are skipped: {}",
                unknown.distinct().sorted().take(ImportReport.MAX_LIST),
            )
        }
        val storedBonuses =
            dsl.selectFrom(b).fetch().groupBy({ it.itemId!! }) {
                "${it.list} ${it.region} ${it.studentId} ${it.bonusBp}"
            }
        val stored = dsl.selectFrom(c).fetch().associateBy { it.itemId!! }
        var counts = ScheduleCounts()
        for (currency in read) {
            val name = currency.name.takeUnless { hidden }
            val row = stored[currency.itemId]
            val bonuses =
                kept.getValue(currency.itemId).map { "${it.list.code} ${it.region.code} ${it.studentId} ${it.bonusBp}" }
            counts =
                when {
                    row == null -> {
                        dsl
                            .insertInto(c)
                            .set(c.ITEM_ID, currency.itemId)
                            .set(c.EVENT_ID, currency.eventId)
                            .set(c.NAME, name)
                            .set(c.UPDATED_AT, now)
                            .execute()
                        counts.copy(added = counts.added + 1)
                    }

                    row.eventId != currency.eventId || row.name != name ||
                        storedBonuses[currency.itemId].orEmpty().toSet() != bonuses.toSet() -> {
                        dsl
                            .update(c)
                            .set(c.EVENT_ID, currency.eventId)
                            .set(c.NAME, name)
                            .set(c.UPDATED_AT, now)
                            .where(c.ITEM_ID.eq(currency.itemId))
                            .execute()
                        counts.copy(changed = counts.changed + 1)
                    }

                    else -> {
                        counts.copy(unchanged = counts.unchanged + 1)
                    }
                }
        }
        val gone = stored.keys - read.map { it.itemId }.toSet()
        if (gone.isNotEmpty()) dsl.deleteFrom(c).where(c.ITEM_ID.`in`(gone)).execute()
        dsl.deleteFrom(b).execute()
        // 5 binds a row: chunks keep each statement far under PostgreSQL's 32,767 binds.
        val pairs = kept.flatMap { (itemId, bonuses) -> bonuses.map { itemId to it } }
        for (chunk in pairs.chunked(BONUS_ROWS_PER_INSERT)) {
            val insert = dsl.insertInto(b, b.ITEM_ID, b.LIST, b.REGION, b.STUDENT_ID, b.BONUS_BP)
            for ((itemId, bonus) in chunk) {
                insert.values(itemId, bonus.list.code, bonus.region.code, bonus.studentId, bonus.bonusBp)
            }
            insert.execute()
        }
        return counts.copy(removed = gone.size)
    }

    /**
     * Makes `event_stages` SchaleDB's 퀘스트 and 챌린지 (spec 7, 11.1): new and changed rows are
     * written and a row gone from the source deleted; a row that did not read keeps its stored
     * state. Without readable stages the rows stay. While `game_text_hidden` `event_stages` is on,
     * no name is written and the stored names are cleared, whether or not the stages read.
     *
     * The details of each read stage (V83: rerun, rewards, enemies) are replaced with it; a stage that
     * did not read keeps its own. An enemy's level goes by its rank in `enemy_stats` as it is now.
     * The reward groups are replaced when `groups.min.json` read, also without readable stages.
     */
    private fun importEventStages(): ScheduleCounts {
        val s = EVENT_STAGES
        val hidden =
            dsl.fetchExists(
                OPERATION_FLAGS,
                OPERATION_FLAGS.FLAG.eq(GAME_TEXT_HIDDEN).and(OPERATION_FLAGS.SCOPE.eq(EVENT_STAGES_SCOPE)),
            )
        if (hidden) {
            dsl
                .update(s)
                .setNull(s.NAME)
                .where(s.NAME.isNotNull)
                .execute()
        }
        val read = data.schedule.eventStages
        if (read == null) {
            data.rewardGroups?.let(::replaceRewardGroups)
            return ScheduleCounts()
        }
        val stored = dsl.selectFrom(s).fetch().associateBy { it.stageId!! }
        var counts = ScheduleCounts()
        for (stage in read.stages) {
            val row = stored[stage.stageId]
            val record =
                dsl.newRecord(s).apply {
                    stageId = stage.stageId
                    eventId = stage.eventId
                    kind = stage.kind.code
                    number = stage.number
                    name = stage.name.takeUnless { hidden }
                    level = stage.level
                    terrain = stage.terrain.code
                    armorTypes = stage.armorTypes.map<EventStageArmor, String?> { it.code }.toTypedArray()
                    starCondition = stage.starCondition?.map<Int, Int?> { it }?.toTypedArray()
                    challengeSeconds = stage.challengeSeconds
                    challengeTurns = stage.challengeTurns
                    stageLabel = stage.stageLabel
                    area = stage.area
                    otherArmor = stage.otherArmor.map<String, String?> { it }.toTypedArray()
                    entryCostKind = stage.entryCost?.kind
                    entryCostId = stage.entryCost?.id
                    entryCostAmount = stage.entryCost?.amount
                    inFirst = stage.inFirst
                    // A rerun that did not read keeps the stored fact; a new stage has no rerun until one is stored.
                    inRerun = if (stage.rerunUnread == null) stage.inRerun else row?.inRerun ?: false
                }
            counts =
                when {
                    row == null -> {
                        record.updatedAt = now
                        dsl.executeInsert(record)
                        counts.copy(added = counts.added + 1)
                    }

                    record.facts() != row.facts() -> {
                        record.updatedAt = now
                        dsl.executeUpdate(record)
                        counts.copy(changed = counts.changed + 1)
                    }

                    else -> {
                        counts.copy(unchanged = counts.unchanged + 1)
                    }
                }
        }
        val gone = stored.keys - read.stages.map { it.stageId }.toSet() - read.unread.keys
        if (gone.isNotEmpty()) dsl.deleteFrom(s).where(s.STAGE_ID.`in`(gone)).execute()
        replaceStageDetails(read)
        data.rewardGroups?.let(::replaceRewardGroups)
        return counts.copy(failed = read.unread.size, removed = gone.size)
    }

    /**
     * The reruns, rewards and enemies of the read stages (V83), each table's rows of those stages
     * replaced: the rerun's only when it read, the rewards and the enemies only when some stage gave any.
     */
    private fun replaceStageDetails(read: SchaleDbEventStages) {
        val stages = read.stages
        val rerun = EVENT_STAGE_RERUNS
        val reward = EVENT_STAGE_REWARDS
        val enemy = EVENT_STAGE_ENEMIES
        val first = EventRunType.FIRST.code
        val again = EventRunType.RERUN.code
        val rerunRead = stages.filter { it.rerunUnread == null }.map { it.stageId }
        for (chunk in stages.map { it.stageId }.chunked(DETAIL_ROWS_PER_INSERT)) {
            if (read.rewardsRead) {
                dsl
                    .deleteFrom(
                        reward,
                    ).where(reward.STAGE_ID.`in`(chunk), reward.RUN_TYPE.eq(first))
                    .execute()
            }
            if (read.enemiesRead) {
                dsl
                    .deleteFrom(
                        enemy,
                    ).where(enemy.STAGE_ID.`in`(chunk), enemy.RUN_TYPE.eq(first))
                    .execute()
            }
        }
        for (chunk in rerunRead.chunked(DETAIL_ROWS_PER_INSERT)) {
            dsl.deleteFrom(rerun).where(rerun.STAGE_ID.`in`(chunk)).execute()
            if (read.rewardsRead) {
                dsl
                    .deleteFrom(
                        reward,
                    ).where(reward.STAGE_ID.`in`(chunk), reward.RUN_TYPE.eq(again))
                    .execute()
            }
            if (read.enemiesRead) {
                dsl
                    .deleteFrom(
                        enemy,
                    ).where(enemy.STAGE_ID.`in`(chunk), enemy.RUN_TYPE.eq(again))
                    .execute()
            }
        }
        for (stage in stages) {
            val r = stage.rerun?.takeIf { stage.inRerun && stage.rerunUnread == null } ?: continue
            dsl
                .insertInto(rerun)
                .set(rerun.STAGE_ID, stage.stageId)
                .set(rerun.LEVEL, r.level)
                .set(rerun.TERRAIN, r.terrain.code)
                .set(rerun.ARMOR_TYPES, r.armorTypes.map<EventStageArmor, String?> { it.code }.toTypedArray())
                .set(rerun.OTHER_ARMOR, r.otherArmor.map<String, String?> { it }.toTypedArray())
                .set(rerun.STAR_CONDITION, r.starCondition?.map<Int, Int?> { it }?.toTypedArray())
                .set(rerun.CHALLENGE_SECONDS, r.challengeSeconds)
                .set(rerun.CHALLENGE_TURNS, r.challengeTurns)
                .set(rerun.ENTRY_COST_KIND, r.entryCost?.kind)
                .set(rerun.ENTRY_COST_ID, r.entryCost?.id)
                .set(rerun.ENTRY_COST_AMOUNT, r.entryCost?.amount)
                .execute()
        }
        // Each run a stage is in: its run type code and its values (the rerun's own, or the stage's).
        val runs =
            stages.flatMap { stage ->
                listOfNotNull(
                    Triple(stage.stageId, first, stage).takeIf { stage.inFirst },
                    Triple(stage.stageId, again, stage.rerun ?: stage).takeIf {
                        stage.inRerun && stage.rerunUnread == null
                    },
                )
            }
        if (read.rewardsRead) insertRewards(runs)
        if (read.enemiesRead) insertEnemies(runs)
    }

    private fun insertRewards(runs: List<Triple<Int, String, SchaleDbEventStage>>) {
        val reward = EVENT_STAGE_REWARDS
        val rewards = runs.flatMap { (id, run, stage) -> stage.rewards.mapIndexed { i, r -> Triple(id, run, i) to r } }
        for (chunk in rewards.chunked(DETAIL_ROWS_PER_INSERT)) {
            val insert =
                dsl.insertInto(
                    reward,
                    reward.STAGE_ID,
                    reward.RUN_TYPE,
                    reward.POSITION,
                    reward.KIND,
                    reward.ITEM_ID,
                    reward.AMOUNT,
                    reward.AMOUNT_MIN,
                    reward.AMOUNT_MAX,
                    reward.CHANCE_BP,
                    reward.REWARD_TYPE,
                )
            for ((key, r) in chunk) {
                val (id, run, position) = key
                insert.values(
                    id,
                    run,
                    position.toShort(),
                    r.kind,
                    r.id,
                    r.amount,
                    r.amountMin,
                    r.amountMax,
                    r.chanceBp,
                    r.rewardType,
                )
            }
            insert.execute()
        }
    }

    /**
     * The rank picks the formation's level and grade: this run's enemies when the base data committed,
     * else the stored. A place whose enemy has no stored rank, or a grade past ★5, is left out, with one
     * failure line.
     */
    private fun insertEnemies(runs: List<Triple<Int, String, SchaleDbEventStage>>) {
        val enemy = EVENT_STAGE_ENEMIES
        val ranks =
            dsl
                .select(ENEMY_STATS.ENEMY_ID, ENEMY_STATS.RANK)
                .from(ENEMY_STATS)
                .fetchMap(ENEMY_STATS.ENEMY_ID, ENEMY_STATS.RANK)
        val unranked = sortedSetOf<Int>()
        val places =
            runs.flatMap { (id, run, stage) ->
                stage.enemies.mapNotNull { place ->
                    val rank = ranks[place.enemyId]
                    val level = place.levelFor(rank)
                    val grade = place.gradeFor(rank)
                    if (level == null || grade == null) {
                        unranked += place.enemyId
                        return@mapNotNull null
                    }
                    Triple(id, run, place) to (level to grade)
                }
            }
        if (unranked.isNotEmpty()) {
            val ids = unranked.take(ImportReport.MAX_LIST)
            val message = "${unranked.size} enemies with no stored rank, or no usable level or grade, left out: $ids"
            failures += ScheduleFailure(STAGE_ENEMY, null, message)
        }
        for (chunk in places.chunked(DETAIL_ROWS_PER_INSERT)) {
            val insert =
                dsl.insertInto(
                    enemy,
                    enemy.STAGE_ID,
                    enemy.RUN_TYPE,
                    enemy.FORMATION,
                    enemy.POSITION,
                    enemy.ENEMY_ID,
                    enemy.LEVEL,
                    enemy.GRADE,
                )
            for ((key, value) in chunk) {
                val (id, run, place) = key
                val (level, grade) = value
                insert.values(
                    id,
                    run,
                    place.formation.toShort(),
                    place.position.toShort(),
                    place.enemyId,
                    level,
                    grade.toShort(),
                )
            }
            insert.execute()
        }
    }

    /**
     * `reward_group_items`: the groups of [groups] replaced, those no stored reward names deleted, and
     * only the named ones written. A group the file lacks stays while a reward names it.
     */
    private fun replaceRewardGroups(groups: Map<Int, List<RewardGroupItem>>) {
        val g = REWARD_GROUP_ITEMS
        val r = EVENT_STAGE_REWARDS
        val named =
            dsl
                .selectDistinct(r.ITEM_ID)
                .from(r)
                .where(r.KIND.eq(GROUP_KIND))
                .fetchSet(r.ITEM_ID)
        dsl.deleteFrom(g).where(g.GROUP_ID.`in`(groups.keys).or(g.GROUP_ID.notIn(named))).execute()
        val rows = groups.filterKeys { it in named }.flatMap { (id, items) -> items.map { id to it } }
        for (chunk in rows.chunked(DETAIL_ROWS_PER_INSERT)) {
            val insert =
                dsl.insertInto(g, g.GROUP_ID, g.POSITION, g.KIND, g.ITEM_ID, g.CHANCE_BP, g.AMOUNT_MIN, g.AMOUNT_MAX)
            for ((id, item) in chunk) {
                val position = item.position.toShort()
                insert.values(id, position, item.kind, item.id, item.chanceBp, item.amountMin, item.amountMax)
            }
            insert.execute()
        }
    }

    /** A stage row's values without its time, arrays as lists so that they compare by content. */
    private fun EventStagesRecord.facts(): List<Any?> =
        listOf(
            eventId,
            kind,
            number,
            name,
            level,
            terrain,
            armorTypes?.toList(),
            starCondition?.toList(),
            challengeSeconds,
            challengeTurns,
            stageLabel,
            area,
            otherArmor?.toList(),
            entryCostKind,
            entryCostId,
            entryCostAmount,
            inFirst,
            inRerun,
        )

    /**
     * Makes `time_attack_rules` the drill rules SchaleDB gives (spec 6.2 v1.185): new drills are
     * added, changed rules written, and a drill no longer listed removed. Without a readable rule
     * list the rows stay as they are.
     */
    private fun importTimeAttackRules(): ScheduleCounts {
        val list = data.schedule.timeAttackRules ?: return ScheduleCounts()
        val t = TIME_ATTACK_RULES
        val stored = dsl.selectFrom(t).fetch().associateBy { it.timeAttackId!! }
        var counts = ScheduleCounts()
        for ((id, rules) in list) {
            val row = stored[id]
            val json = JSON.valueOf(DrillRules.write(rules))
            counts =
                when {
                    row == null -> {
                        dsl
                            .insertInto(t)
                            .set(t.TIME_ATTACK_ID, id)
                            .set(t.RULES, json)
                            .set(t.CREATED_AT, now)
                            .set(t.UPDATED_AT, now)
                            .execute()
                        counts.copy(added = counts.added + 1)
                    }

                    DrillRules.read(row.rules!!.data()) != rules -> {
                        dsl
                            .update(t)
                            .set(t.RULES, json)
                            .set(t.UPDATED_AT, now)
                            .where(t.TIME_ATTACK_ID.eq(id))
                            .execute()
                        counts.copy(changed = counts.changed + 1)
                    }

                    else -> {
                        counts.copy(unchanged = counts.unchanged + 1)
                    }
                }
        }
        // A drill whose rules did not read keeps its stored row.
        val gone = stored.keys - list.keys - data.schedule.timeAttackRulesUnread
        if (gone.isNotEmpty()) dsl.deleteFrom(t).where(t.TIME_ATTACK_ID.`in`(gone)).execute()
        return counts.copy(removed = gone.size)
    }

    /**
     * Fills the optional fields a stored row lacks (written before the fields existed) from
     * SchaleDB's lists, by the row's raid or drill ID: a multi floor raid's boss name, key and
     * attack type, a time attack's attack type. Only when null: a stored value is kept, and periods
     * and everything else never change.
     */
    private fun fillRaidBosses(
        table: Table<*>,
        id: TableField<*, Long?>,
        kind: TableField<*, String?>,
        details: TableField<*, JSON?>,
    ) {
        val bosses = data.schedule.multiFloorRaidBosses
        val drillAttackTypes = data.schedule.timeAttackAttackTypes
        dsl
            .select(id, kind, details)
            .from(table)
            .where(kind.`in`(ScheduleKind.MULTI_FLOOR_RAID.code, ScheduleKind.TIME_ATTACK.code))
            .fetch()
            .forEach { row ->
                val rowKind = ScheduleKind.fromCode(row.value2()!!) ?: return@forEach
                val stored =
                    try {
                        ScheduleJson.read(rowKind, row.value3()!!.data())
                    } catch (_: UnreadableDetailsException) {
                        return@forEach
                    }
                val filled =
                    when (stored) {
                        is MultiFloorRaidDetails -> {
                            val boss = stored.multiFloorRaidId?.let { bosses[it] } ?: return@forEach
                            stored.copy(
                                bossName = stored.bossName ?: boss.bossName,
                                bossKey = stored.bossKey ?: boss.bossKey,
                                attackType = stored.attackType ?: boss.attackType,
                            )
                        }

                        is TimeAttackDetails -> {
                            stored.copy(
                                attackType =
                                    stored.attackType ?: stored.timeAttackId?.let { drillAttackTypes[it] },
                            )
                        }

                        else -> {
                            return@forEach
                        }
                    }
                if (filled == stored) return@forEach
                dsl
                    .update(table)
                    .set(details, JSON.valueOf(ScheduleJson.write(filled)))
                    .where(id.eq(row.value1()))
                    .execute()
            }
    }

    // -----------------------------------------------------------------------------------------
    // game_events
    // -----------------------------------------------------------------------------------------

    private fun importEvents(): ScheduleCounts {
        val events = data.schedule.events ?: return ScheduleCounts()
        val names = data.schedule.eventNames
        events.failedKeys.forEach { (key, reason) -> failures += ScheduleFailure(GAME_EVENT, key.toString(), reason) }
        events.unkeyedFailures.forEach { failures += ScheduleFailure(GAME_EVENT, null, it) }
        names?.unreadable?.intersect(events.items.map { it.eventId }.toSet())?.sorted()?.forEach {
            failures +=
                ScheduleFailure(EVENT_NAME, it.toString(), "the name is not a usable text; the stored name is kept")
        }

        val existing =
            dsl.selectFrom(GAME_EVENTS).fetch().associateBy {
                EventRunKey(it.eventId!!, EventRunType.fromCode(it.runType!!)!!)
            }
        var counts = ScheduleCounts(failed = events.failedKeys.size + events.unkeyedFailures.size)
        for (item in events.items) {
            val row = existing[item.key()]
            // Without readable names the stored name stays; an event the names do not list has none.
            val name =
                if (names == null || item.eventId in names.unreadable) row?.name else names.names[item.eventId]
            val wanted = EventRow(item, name)
            if (row == null) {
                insertEvent(wanted)
                counts = counts.copy(added = counts.added + 1)
            } else if (EventRow.of(row) != wanted) {
                updateEvent(wanted)
                counts = counts.copy(changed = counts.changed + 1)
            } else {
                counts = counts.copy(unchanged = counts.unchanged + 1)
            }
        }
        return counts
    }

    /** The written columns of one `game_events` row, to compare and to write. */
    private data class EventRow(
        val eventId: Int,
        val runType: EventRunType,
        val jpStartsAt: OffsetDateTime?,
        val jpEndsAt: OffsetDateTime?,
        val globalStartsAt: OffsetDateTime?,
        val globalEndsAt: OffsetDateTime?,
        val name: String?,
    ) {
        constructor(item: SchaleDbEventRun, name: String?) : this(
            item.eventId,
            item.runType,
            item.jp?.startsAt?.utc(),
            item.jp?.endsAt?.utc(),
            item.global?.startsAt?.utc(),
            item.global?.endsAt?.utc(),
            name,
        )

        companion object {
            fun of(row: mollu.archive.jooq.tables.records.GameEventsRecord) =
                EventRow(
                    row.eventId!!,
                    EventRunType.fromCode(row.runType!!)!!,
                    row.jpStartsAt?.toInstant()?.utc(),
                    row.jpEndsAt?.toInstant()?.utc(),
                    row.globalStartsAt?.toInstant()?.utc(),
                    row.globalEndsAt?.toInstant()?.utc(),
                    row.name,
                )
        }
    }

    private fun insertEvent(row: EventRow) {
        dsl
            .insertInto(GAME_EVENTS)
            .set(GAME_EVENTS.EVENT_ID, row.eventId)
            .set(GAME_EVENTS.RUN_TYPE, row.runType.code)
            .set(GAME_EVENTS.JP_STARTS_AT, row.jpStartsAt)
            .set(GAME_EVENTS.JP_ENDS_AT, row.jpEndsAt)
            .set(GAME_EVENTS.GLOBAL_STARTS_AT, row.globalStartsAt)
            .set(GAME_EVENTS.GLOBAL_ENDS_AT, row.globalEndsAt)
            .set(GAME_EVENTS.NAME, row.name)
            .set(GAME_EVENTS.CREATED_AT, now)
            .set(GAME_EVENTS.UPDATED_AT, now)
            .execute()
    }

    private fun updateEvent(row: EventRow) {
        dsl
            .update(GAME_EVENTS)
            .set(GAME_EVENTS.JP_STARTS_AT, row.jpStartsAt)
            .set(GAME_EVENTS.JP_ENDS_AT, row.jpEndsAt)
            .set(GAME_EVENTS.GLOBAL_STARTS_AT, row.globalStartsAt)
            .set(GAME_EVENTS.GLOBAL_ENDS_AT, row.globalEndsAt)
            .set(GAME_EVENTS.NAME, row.name)
            .set(GAME_EVENTS.UPDATED_AT, now)
            .where(GAME_EVENTS.EVENT_ID.eq(row.eventId), GAME_EVENTS.RUN_TYPE.eq(row.runType.code))
            .execute()
    }

    // -----------------------------------------------------------------------------------------
    // jp_only_time_attacks
    // -----------------------------------------------------------------------------------------

    /**
     * Makes the stored set the list SchaleDB gives (plan 4.1, 4.3): new drills are added, changed
     * facts are written, and a drill no longer Japan-only (out on Global, or gone) is removed.
     * Without a readable list the rows stay as they are.
     */
    private fun importJpOnlyTimeAttacks(): ScheduleCounts {
        val list = data.schedule.jpOnlyTimeAttacks ?: return ScheduleCounts()
        val stored = dsl.selectFrom(JP_ONLY_TIME_ATTACKS).fetch().associateBy { it.timeAttackId!! }
        var counts = ScheduleCounts()
        for (drill in list) {
            val id = drill.timeAttackId!!
            val row = stored[id]
            val json = JSON.valueOf(ScheduleJson.write(drill))
            when {
                row == null -> {
                    dsl
                        .insertInto(JP_ONLY_TIME_ATTACKS)
                        .set(JP_ONLY_TIME_ATTACKS.TIME_ATTACK_ID, id)
                        .set(JP_ONLY_TIME_ATTACKS.DETAILS, json)
                        .set(JP_ONLY_TIME_ATTACKS.CREATED_AT, now)
                        .set(JP_ONLY_TIME_ATTACKS.UPDATED_AT, now)
                        .execute()
                    counts = counts.copy(added = counts.added + 1)
                }

                storedDetails(row.details!!.data()) != drill -> {
                    dsl
                        .update(JP_ONLY_TIME_ATTACKS)
                        .set(JP_ONLY_TIME_ATTACKS.DETAILS, json)
                        .set(JP_ONLY_TIME_ATTACKS.UPDATED_AT, now)
                        .where(JP_ONLY_TIME_ATTACKS.TIME_ATTACK_ID.eq(id))
                        .execute()
                    counts = counts.copy(changed = counts.changed + 1)
                }

                else -> {
                    counts = counts.copy(unchanged = counts.unchanged + 1)
                }
            }
        }
        val gone = stored.keys - list.map { it.timeAttackId!! }.toSet()
        if (gone.isNotEmpty()) {
            dsl.deleteFrom(JP_ONLY_TIME_ATTACKS).where(JP_ONLY_TIME_ATTACKS.TIME_ATTACK_ID.`in`(gone)).execute()
        }
        return counts.copy(removed = gone.size)
    }

    /**
     * `students.welfare_event_id` follows [SchaleDbSchedule.welfareEvents] (spec 6.2); kept as it is
     * when that is null. A student no longer named is emptied.
     */
    private fun importWelfareStudents(): ScheduleCounts {
        val read = data.schedule.welfareEvents ?: return ScheduleCounts()
        val stored =
            dsl
                .select(STUDENTS.ID, STUDENTS.WELFARE_EVENT_ID)
                .from(STUDENTS)
                .where(STUDENTS.WELFARE_EVENT_ID.isNotNull)
                .fetch()
                .associate { it.value1()!! to it.value2()!! }
        var counts = ScheduleCounts()
        for ((student, event) in read) {
            val before = stored[student]
            if (before == event) {
                counts = counts.copy(unchanged = counts.unchanged + 1)
                continue
            }
            val written =
                dsl
                    .update(STUDENTS)
                    .set(STUDENTS.WELFARE_EVENT_ID, event)
                    .where(STUDENTS.ID.eq(student))
                    .execute()
            if (written == 0) continue
            counts =
                if (before == null) counts.copy(added = counts.added + 1) else counts.copy(changed = counts.changed + 1)
        }
        val gone = stored.keys - read.keys
        if (gone.isNotEmpty()) {
            dsl
                .update(STUDENTS)
                .setNull(STUDENTS.WELFARE_EVENT_ID)
                .where(STUDENTS.ID.`in`(gone))
                .execute()
        }
        return counts.copy(removed = gone.size)
    }

    /** A stored row's details, or null when they do not read (the row is then written again). */
    private fun storedDetails(json: String): ScheduleDetails? =
        try {
            ScheduleJson.read(ScheduleKind.TIME_ATTACK, json)
        } catch (_: UnreadableDetailsException) {
            null
        }

    // -----------------------------------------------------------------------------------------
    // Pickups
    // -----------------------------------------------------------------------------------------

    /**
     * One observation per run type among the pickup's students: a
     * SchaleDB entry can hold a new student next to a rerun one, and plan 3.1 gives a pickup one
     * `runType`. Each student's run type, in this order:
     *
     * 1. the run type it already has in a recorded pickup of this region with the same start, so
     *    that importing again lands on the same rows;
     * 2. `rerun` when a recorded pickup of this region with an earlier start has the student;
     * 3. otherwise, in Japan: `first` while the student is not released in the global service yet
     *    (Japan is about 104 days ahead, so such a student is within its first months); in the
     *    global service: `first` when the student was not released there before this run.
     */
    private fun pickupObservations(
        pickup: SchaleDbPickup,
        stored: List<StoredObservation>,
    ): List<NewObservation> {
        val recorded =
            stored.mapNotNull { row -> (row.details as? PickupDetails)?.let { row.startsAt.toInstant() to it } }
        val start = pickup.period.startsAt
        val byRunType =
            pickup.studentIds.groupBy { student ->
                recorded.firstOrNull { (at, details) -> at == start && student in details.studentIds }?.second?.runType
                    ?: if (recorded.any { (at, details) -> at.isBefore(start) && student in details.studentIds }) {
                        PickupRunType.RERUN
                    } else {
                        firstOrRerun(pickup.region, student)
                    }
            }
        return byRunType.map { (runType, students) -> observation(pickup.region, students, pickup.period, runType) }
    }

    private fun firstOrRerun(
        region: Region,
        student: Int,
    ): PickupRunType {
        val first =
            when (region) {
                // A student not in the table (yet) is new.
                Region.JP -> releasedGlobalNow[student] ?: false

                Region.GLOBAL -> releasedGlobalBefore[student] ?: false
            }.not()
        return if (first) PickupRunType.FIRST else PickupRunType.RERUN
    }

    private fun observation(
        region: Region,
        students: List<Int>,
        period: Period,
        runType: PickupRunType,
    ) = NewObservation(
        region = region,
        sourceId = students.sorted().joinToString("-"),
        startsAt = period.startsAt.utc(),
        endsAt = period.endsAt?.utc(),
        details = PickupDetails(students, runType),
    )

    companion object {
        private val log = LoggerFactory.getLogger(ScheduleImportRun::class.java)
        private const val BONUS_ROWS_PER_INSERT = 1000

        /** At most 10 binds a row in the V83 detail tables. */
        private const val DETAIL_ROWS_PER_INSERT = 1000

        /** [ScheduleFailure.entity] of the event stage enemies left out. */
        const val STAGE_ENEMY = "eventStageEnemy"

        /** `event_stage_rewards.kind` of a random reward group. */
        private const val GROUP_KIND = "group"

        private const val GAME_EVENT = "gameEvent"
        private const val EVENT_NAME = "eventName"

        /** `students.released_global` by student ID. */
        fun releasedGlobal(dsl: DSLContext): Map<Int, Boolean> =
            dsl
                .select(STUDENTS.ID, STUDENTS.RELEASED_GLOBAL)
                .from(STUDENTS)
                .fetch()
                .associate { it.value1()!! to it.value2()!! }
    }
}
