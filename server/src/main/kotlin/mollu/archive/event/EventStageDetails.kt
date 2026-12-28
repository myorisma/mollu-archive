package mollu.archive.event

import mollu.archive.assets.AssetPrefixes
import mollu.archive.assets.AssetTakedown
import mollu.archive.assets.AssetsProperties
import mollu.archive.assets.DetailPictureKind
import mollu.archive.basedata.BaseDataCode
import mollu.archive.basedata.BaseDataTables
import mollu.archive.basedata.BossAttackType
import mollu.archive.basedata.REWARD_PICTURE_KINDS
import mollu.archive.basedata.Terrain
import mollu.archive.basedata.detailPictureUrls
import mollu.archive.basedata.rewardNames
import mollu.archive.basedata.schaledb.EventStageArmor
import mollu.archive.basedata.schaledb.EventStageKind
import mollu.archive.jooq.tables.references.DETAIL_PICTURES
import mollu.archive.jooq.tables.references.ENEMY_STATS
import mollu.archive.jooq.tables.references.EVENT_STAGES
import mollu.archive.jooq.tables.references.EVENT_STAGE_ENEMIES
import mollu.archive.jooq.tables.references.EVENT_STAGE_RERUNS
import mollu.archive.jooq.tables.references.EVENT_STAGE_REWARDS
import mollu.archive.jooq.tables.references.GAME_EVENTS
import mollu.archive.jooq.tables.references.REWARD_GROUP_ITEMS
import mollu.archive.jooq.tables.references.STUDENTS
import mollu.archive.schedule.EventRunType
import org.jooq.DSLContext
import org.jooq.Field
import org.springframework.http.HttpStatus
import org.springframework.http.ProblemDetail
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Isolation
import org.springframework.transaction.annotation.Transactional
import org.springframework.web.ErrorResponseException
import java.math.BigDecimal
import java.math.RoundingMode
import java.time.Instant
import mollu.archive.basedata.RewardKind as ItemKind

/** What a reward or an entry cost is (SchaleDB reward `Type`); `group` is a random reward group. */
enum class RewardKind(
    override val code: String,
) : BaseDataCode {
    ITEM("item"),
    EQUIPMENT("equipment"),
    CURRENCY("currency"),
    FURNITURE("furniture"),
    CHARACTER("character"),
    GROUP("group"),
    ;

    companion object {
        fun fromCode(code: String): RewardKind? = entries.firstOrNull { it.code == code }
    }
}

/** When a stage reward is given: every clear, the first clear, or the first ★★★ clear. */
enum class StageRewardType(
    override val code: String,
) : BaseDataCode {
    DEFAULT("default"),
    FIRST_CLEAR("first_clear"),
    THREE_STAR("three_star"),
    ;

    companion object {
        fun fromCode(code: String): StageRewardType? = entries.firstOrNull { it.code == code }
    }
}

/** An enemy's size (SchaleDB `Size`). */
enum class EnemySize(
    override val code: String,
) : BaseDataCode {
    SMALL("small"),
    MEDIUM("medium"),
    LARGE("large"),
    ;

    companion object {
        fun fromCode(code: String): EnemySize? = entries.firstOrNull { it.code == code }
    }
}

/** `EntryCost`: AP is currency 5. */
data class StageEntryCostResponse(
    val kind: RewardKind,
    val itemId: Int,
    val amount: Int,
    /** As [StageRewardResponse.name]. */
    val name: String?,
)

/** One item of a random reward group (`groups.min.json`). */
data class RewardGroupItemResponse(
    val kind: RewardKind,
    val itemId: Int,
    /** Per 10,000; null when SchaleDB does not give it. */
    val chanceBp: Int?,
    val amountMin: Int,
    val amountMax: Int,
    /** As [StageRewardResponse.name]. */
    val name: String?,
    /** As [StageRewardResponse.imageUrl]. */
    val imageUrl: String?,
)

data class StageRewardResponse(
    val kind: RewardKind,
    /** The item's ID in its kind's file; for `group`, the group's ID. */
    val itemId: Int,
    val amount: Int,
    /** A ranged amount, both or neither. */
    val amountMin: Int?,
    val amountMax: Int?,
    /** Per 10,000; null for a sure reward. */
    val chanceBp: Int?,
    val rewardType: StageRewardType,
    /**
     * For `group` only: its items, in SchaleDB's order. Null on other kinds, and on a group whose items
     * are not known (the groups file never read): the screen then says only that a random reward exists.
     */
    val groupItems: List<RewardGroupItemResponse>?,
    /**
     * The Korean name (`reward_items`), or a student's name; null for a group, without a row, or, for
     * an item kind, while the names are taken down (`game_text_hidden` `rewards`; spec 11.1).
     */
    val name: String?,
    /**
     * The picture (`items/reward/<kind>/`), or a student's face icon; null for a group, until uploaded,
     * or while taken down.
     */
    val imageUrl: String?,
)

data class StageEnemyResponse(
    val enemyId: Int,
    /** The formation's index, from 0: a map stage has several. */
    val formation: Int,
    val level: Int,
    /** Null when unknown (no stats row, or a type we have no code for); the same for the other types. */
    val attackType: BossAttackType?,
    val armorType: EventStageArmor?,
    val size: EnemySize?,
    /** ★, from 1: the formation's for the enemy's rank. */
    val grade: Int,
    /**
     * At [level] ([statAt]), HP and attack with the [grade]'s rise ([withGrade]); null without stats or
     * with a growth other than the standard one.
     */
    val hp: Long?,
    val attack: Long?,
    val defense: Long?,
    /** The enemy's picture (`detail_pictures` kind `enemy`); null without one, or while taken down. */
    val iconUrl: String?,
    /**
     * The enemy's Korean name (`enemy_stats.name`; spec 11.1 "Exception: enemy names"); null without
     * one, or while `game_text_hidden` `enemy_names` is on.
     */
    val name: String?,
)

/** One run of a stage (spec 7 "Stage details"). */
data class StageRunResponse(
    val runType: EventRunType,
    val level: Int,
    val terrain: Terrain,
    val armorTypes: List<EventStageArmor>,
    val seconds: Int?,
    val turns: Int?,
    /** As [EventStageResponse.starSeconds]. */
    val starSeconds: Int?,
    /** Null when the stage lists none. */
    val entryCost: StageEntryCostResponse?,
    /** In SchaleDB's order. */
    val rewards: List<StageRewardResponse>,
    /** By formation, then place. */
    val enemies: List<StageEnemyResponse>,
)

data class EventStageDetailResponse(
    val stageId: Int,
    /**
     * The runs the stage is in, `first` then `rerun` (the 원본 / 복각 switch): as
     * [EventStageResponse.runs]. A rerun without its own values has the first run's.
     */
    val runs: List<StageRunResponse>,
)

/** The details of one event stage, read when it is opened (spec 7, 8). */
@Service
class EventStageService(
    private val dsl: DSLContext,
    private val assets: AssetsProperties,
) {
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    fun detail(
        eventId: Int,
        stageId: Int,
        now: Instant,
    ): EventStageDetailResponse {
        val s = EVENT_STAGES
        val stage =
            dsl
                .selectFrom(s)
                .where(s.STAGE_ID.eq(stageId), s.EVENT_ID.eq(eventId))
                .fetchOne()
                ?.takeIf { opened(eventId, now) }
                ?: throw notFound()
        EventStageKind.fromCode(stage.kind!!) ?: throw notFound()
        val field = stage.number == null && stage.stageLabel == null && stage.area != null
        val rerun = dsl.selectFrom(EVENT_STAGE_RERUNS).where(EVENT_STAGE_RERUNS.STAGE_ID.eq(stageId)).fetchOne()
        val costs =
            listOfNotNull(
                stage.entryCostKind?.let { it to stage.entryCostId!! },
                rerun?.entryCostKind?.let { it to rerun.entryCostId!! },
            )
        val (rewards, shown) = rewards(stageId, costs)
        val enemies = enemies(stageId)

        fun run(
            runType: EventRunType,
            level: Int,
            terrain: String,
            armor: Array<String?>,
            star: Array<Int?>?,
            seconds: Int?,
            turns: Int?,
            cost: Triple<String?, Int?, Int?>,
        ) = StageRunResponse(
            runType = runType,
            level = level,
            terrain = Terrain.fromCode(terrain) ?: throw notFound(),
            armorTypes = armor.mapNotNull { it?.let(EventStageArmor::fromCode) },
            seconds = seconds,
            turns = turns,
            // A 필드 stage has no ★ (90.8); a 퀘스트 has one too here.
            starSeconds = starPairSeconds(star?.toList()).takeUnless { field },
            entryCost =
                cost.first?.let(RewardKind::fromCode)?.let {
                    StageEntryCostResponse(it, cost.second!!, cost.third!!, shown.name(it.code, cost.second!!))
                },
            rewards = rewards[runType.code].orEmpty(),
            enemies = enemies[runType.code].orEmpty(),
        )

        // The stage's own values: its first run, or a rerun without values of its own.
        fun own(runType: EventRunType) =
            run(
                runType,
                stage.level!!,
                stage.terrain!!,
                stage.armorTypes!!,
                stage.starCondition,
                stage.challengeSeconds,
                stage.challengeTurns,
                Triple(stage.entryCostKind, stage.entryCostId, stage.entryCostAmount),
            )
        val first = if (stage.inFirst!!) own(EventRunType.FIRST) else null
        val second =
            when {
                !stage.inRerun!! -> {
                    null
                }

                rerun == null -> {
                    own(EventRunType.RERUN)
                }

                else -> {
                    run(
                        EventRunType.RERUN,
                        rerun.level!!,
                        rerun.terrain!!,
                        rerun.armorTypes!!,
                        rerun.starCondition,
                        rerun.challengeSeconds,
                        rerun.challengeTurns,
                        Triple(rerun.entryCostKind, rerun.entryCostId, rerun.entryCostAmount),
                    )
                }
            }
        return EventStageDetailResponse(stageId, listOfNotNull(first, second))
    }

    /**
     * The rewards by run type, groups with their items, and the names and pictures of those and of
     * the entry [costs] (kind code, id).
     */
    private fun rewards(
        stageId: Int,
        costs: List<Pair<String, Int>>,
    ): Pair<Map<String, List<StageRewardResponse>>, ShownRewards> {
        val r = EVENT_STAGE_REWARDS
        val rows =
            dsl
                .selectFrom(r)
                .where(r.STAGE_ID.eq(stageId))
                .orderBy(r.RUN_TYPE, r.POSITION)
                .fetch()
        val groupIds = rows.filter { it.kind == RewardKind.GROUP.code }.map { it.itemId!! }.toSet()
        val g = REWARD_GROUP_ITEMS
        val groupRows =
            dsl
                .selectFrom(g)
                .where(g.GROUP_ID.`in`(groupIds))
                .orderBy(g.GROUP_ID, g.POSITION)
                .fetch()
        val shown =
            shownRewards(rows.map { it.kind!! to it.itemId!! } + groupRows.map { it.kind!! to it.itemId!! } + costs)
        val groups =
            groupRows.groupBy({ it.groupId!! }) {
                RewardGroupItemResponse(
                    RewardKind.fromCode(it.kind!!)!!,
                    it.itemId!!,
                    it.chanceBp,
                    it.amountMin!!,
                    it.amountMax!!,
                    shown.name(it.kind!!, it.itemId!!),
                    shown.picture(it.kind!!, it.itemId!!),
                )
            }
        val byRun =
            rows.groupBy({ it.runType!! }) {
                val kind = RewardKind.fromCode(it.kind!!)!!
                StageRewardResponse(
                    kind = kind,
                    itemId = it.itemId!!,
                    amount = it.amount!!,
                    amountMin = it.amountMin,
                    amountMax = it.amountMax,
                    chanceBp = it.chanceBp,
                    rewardType = StageRewardType.fromCode(it.rewardType!!)!!,
                    groupItems = if (kind == RewardKind.GROUP) groups[it.itemId] else null,
                    name = shown.name(it.kind!!, it.itemId!!),
                    imageUrl = shown.picture(it.kind!!, it.itemId!!),
                )
            }
        return byRun to shown
    }

    /**
     * The names and pictures of rewards by (kind code, id): an item kind's as the boss page's (spec
     * 11.1), a student's its name and face icon as elsewhere on the site; a group has none.
     */
    private class ShownRewards(
        private val names: Map<Pair<ItemKind, Int>, String>,
        private val pictures: Map<Pair<String, String>, String>,
        private val students: Map<Int, Pair<String, String?>>,
    ) {
        fun name(
            kind: String,
            id: Int,
        ): String? =
            if (kind == RewardKind.CHARACTER.code) {
                students[id]?.first
            } else {
                ItemKind.fromCode(kind)?.let { names[it to id] }
            }

        fun picture(
            kind: String,
            id: Int,
        ): String? =
            if (kind == RewardKind.CHARACTER.code) {
                students[id]?.second
            } else {
                ItemKind.fromCode(kind)?.let { pictures[REWARD_PICTURE_KINDS.getValue(it).value to id.toString()] }
            }
    }

    private fun shownRewards(wanted: List<Pair<String, Int>>): ShownRewards {
        val items = wanted.mapNotNull { (kind, id) -> ItemKind.fromCode(kind)?.let { it to id } }
        return ShownRewards(
            rewardNames(dsl, items),
            detailPictureUrls(
                dsl,
                assets,
                items.map { (kind, id) -> REWARD_PICTURE_KINDS.getValue(kind).value to id.toString() },
            ),
            students(wanted.filter { it.first == RewardKind.CHARACTER.code }.map { it.second }),
        )
    }

    /** The name and face icon of each of [ids] that is a student; no icon while the icons are taken down. */
    private fun students(ids: List<Int>): Map<Int, Pair<String, String?>> {
        if (ids.isEmpty()) return emptyMap()
        val takenDown = AssetTakedown.isTakenDown(dsl, AssetPrefixes.STUDENT_ICON)
        return dsl
            .select(STUDENTS.ID, STUDENTS.NAME, STUDENTS.IMAGE_KEY)
            .from(STUDENTS)
            .where(STUDENTS.ID.`in`(ids))
            .fetch()
            .associate { it.value1()!! to (it.value2()!! to if (takenDown) null else assets.urlOf(it.value3())) }
    }

    /** The enemies by run type, with their types, stats at their level, pictures and names. */
    private fun enemies(stageId: Int): Map<String, List<StageEnemyResponse>> {
        val p = EVENT_STAGE_ENEMIES
        val e = ENEMY_STATS
        val rows =
            dsl
                .select(
                    p.RUN_TYPE,
                    p.FORMATION,
                    p.ENEMY_ID,
                    p.LEVEL,
                    p.GRADE,
                    e.ENEMY_ID,
                    e.STAT_LEVEL_UP_TYPE,
                    e.HP_LV1,
                    e.HP_LV100,
                    e.ATTACK_LV1,
                    e.ATTACK_LV100,
                    e.DEFENSE_LV1,
                    e.DEFENSE_LV100,
                    e.ATTACK_TYPE,
                    e.ARMOR_TYPE,
                    e.SIZE,
                    e.ATTACK_GRADE_BP,
                    e.HP_GRADE_BP,
                    e.ICON,
                    e.NAME,
                ).from(p)
                .leftJoin(e)
                .on(e.ENEMY_ID.eq(p.ENEMY_ID))
                .where(p.STAGE_ID.eq(stageId))
                .orderBy(p.RUN_TYPE, p.FORMATION, p.POSITION)
                .fetch()
        val icons = iconUrls(rows.mapNotNull { it[e.ICON] }.distinct())
        val namesHidden = BaseDataTables(dsl).enemyNamesHidden()
        return rows
            .groupBy({ it[p.RUN_TYPE]!! }) { row ->
                val level = row[p.LEVEL]!!
                val grade = row[p.GRADE]!!.toInt()
                // Only the standard growth is worked out; another (a drill's) is not.
                val stats = row[e.ENEMY_ID] != null && row[e.STAT_LEVEL_UP_TYPE] == null

                fun at(
                    lv1: Field<Long?>,
                    lv100: Field<Long?>,
                    rates: Field<Array<Int?>?>? = null,
                ) = if (stats) {
                    statAt(row[lv1]!!, row[lv100]!!, level).let { withGrade(it, rates?.let(row::get), grade) }
                } else {
                    null
                }
                StageEnemyResponse(
                    enemyId = row[p.ENEMY_ID]!!,
                    formation = row[p.FORMATION]!!.toInt(),
                    level = level,
                    attackType = row[e.ATTACK_TYPE]?.let(BossAttackType::fromCode),
                    armorType = row[e.ARMOR_TYPE]?.let(EventStageArmor::fromCode),
                    size = row[e.SIZE]?.let(EnemySize::fromCode),
                    grade = grade,
                    hp = at(e.HP_LV1, e.HP_LV100, e.HP_GRADE_BP),
                    attack = at(e.ATTACK_LV1, e.ATTACK_LV100, e.ATTACK_GRADE_BP),
                    defense = at(e.DEFENSE_LV1, e.DEFENSE_LV100),
                    iconUrl = row[e.ICON]?.let(icons::get),
                    name = if (namesHidden) null else row[e.NAME],
                )
            }
    }

    /** The shown URL of each icon code that has a filled row, none while the prefix is taken down. */
    private fun iconUrls(codes: List<String>): Map<String, String> {
        val kind = DetailPictureKind.ENEMY
        if (codes.isEmpty() || AssetTakedown.isTakenDown(dsl, kind.prefix)) return emptyMap()
        val d = DETAIL_PICTURES
        return dsl
            .select(d.CODE, d.STORAGE_KEY)
            .from(d)
            .where(d.KIND.eq(kind.value), d.CODE.`in`(codes), d.TAKEN_DOWN.isFalse, d.STORAGE_KEY.isNotNull)
            .fetch()
            .associate { it.value1()!! to assets.urlOf(it.value2())!! }
    }

    private fun opened(
        eventId: Int,
        now: Instant,
    ): Boolean =
        dsl
            .selectFrom(GAME_EVENTS)
            .where(GAME_EVENTS.EVENT_ID.eq(eventId))
            .fetch()
            .any { run -> listOfNotNull(run.jpStartsAt, run.globalStartsAt).any { it.toInstant() <= now } }

    private fun notFound() =
        ErrorResponseException(
            HttpStatus.NOT_FOUND,
            ProblemDetail.forStatusAndDetail(HttpStatus.NOT_FOUND, NOT_FOUND_DETAIL).apply {
                setProperty("code", "eventStageNotFound")
            },
            null,
        )

    private companion object {
        const val NOT_FOUND_DETAIL = "No such stage in this event, or the event has not opened."
    }
}

/**
 * A stat at [level] by the standard growth: the level's share of the way from level 1 to 100,
 * rounded to four places, then the value rounded half up. SchaleDB's enemy page gives 42,858 for
 * 5,000 to 754,670 at level 6, which plain `(level - 1) / 99` (42,863) does not.
 */
internal fun statAt(
    lv1: Long,
    lv100: Long,
    level: Int,
): Long {
    val share = BigDecimal(level - 1).divide(BigDecimal(LEVEL_SPAN), SHARE_PLACES, RoundingMode.HALF_UP)
    return lv1 + BigDecimal(lv100 - lv1).multiply(share).setScale(0, RoundingMode.HALF_UP).toLong()
}

/**
 * [value] at ★[grade]: raised by the sum of the first [grade] [rates] (per 10,000), rounded up. SchaleDB
 * gives 419,665 HP for 83,933 with a ★2 rise of 40,000, and 9,752 attack for 7,501 with 3,000.
 */
internal fun withGrade(
    value: Long,
    rates: Array<Int?>?,
    grade: Int,
): Long {
    val rise = rates?.take(grade)?.sumOf { it ?: 0 } ?: 0
    return Math.ceilDiv(value * (BP + rise), BP)
}

private const val BP = 10_000L
private const val LEVEL_SPAN = 99
private const val SHARE_PLACES = 4
