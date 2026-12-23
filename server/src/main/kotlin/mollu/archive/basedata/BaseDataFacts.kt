package mollu.archive.basedata

import mollu.archive.basedata.schaledb.SchaleDbBoss
import mollu.archive.basedata.schaledb.SchaleDbSeason
import mollu.archive.basedata.schaledb.SchaleDbStudent
import mollu.archive.basedata.schaledb.SeasonKey
import java.time.Instant

/**
 * The facts of one base data row (plan step 3, section 4). The same classes hold the imported
 * values (the `source` snapshot) and the effective values (imported values with the corrections
 * laid over them, the plain columns).
 *
 * The key is part of the facts but cannot be corrected. [entity] and [entityKey] are functions,
 * not properties, so that they do not end up in the JSON of the `source` snapshot.
 */
sealed interface BaseDataFacts {
    fun entity(): BaseDataEntity

    /** `base_data_corrections.entity_key`: "10000", "binah" or "jp/total_assault/98". */
    fun entityKey(): String
}

data class StudentFacts(
    val id: Int,
    val name: String,
    val role: Role,
    val attackType: AttackType,
    val defenseType: ArmorType,
    val tacticRole: TacticRole?,
    val releasedJp: Boolean,
    val releasedGlobal: Boolean,
    val imageSourceUrl: String?,
    /**
     * 1 or 2 for a student with two forms, else null (plan step 8, section 3.6). The source has no
     * such value, so only a correction sets it. The default lets a `source` snapshot written before
     * step 8 read back.
     */
    val formNo: Int? = null,
    /**
     * The student has a unique item (spec 6.2 `has_unique_item`). The defaults of this and
     * [linkedStudentId] let a `source` snapshot written before them read back.
     */
    val hasUniqueItem: Boolean = false,
    /** The student ID of the other form of a student with two forms, else null. */
    val linkedStudentId: Int? = null,
    /** How the student is recruited (`students.recruit_kind`); null when the source does not say. */
    val recruitKind: RecruitKind? = null,
    /** The initial ★ (`students.star_grade`, 1–3); null when the source does not say. */
    val starGrade: Int? = null,
    /** `students.position`; null when the source does not say. */
    val position: Position? = null,
) : BaseDataFacts {
    override fun entity(): BaseDataEntity = BaseDataEntity.STUDENT

    override fun entityKey(): String = id.toString()
}

/** [key] is `bosses.key`: the SchaleDB `PathName` when the boss was first inserted, fixed after that. */
data class BossFacts(
    val key: String,
    val name: String,
    val supportsTotalAssault: Boolean,
    val supportsGrandAssault: Boolean,
    val armorType: ArmorType,
    val subArmorType: ArmorType?,
    /** Distinct, in [Terrain] declaration order. */
    val terrains: List<Terrain>,
    val maxDifficultyJp: Difficulty?,
    val maxDifficultyGlobal: Difficulty?,
    /** Below Insane (spec 5 "공격 타입 (boss)"); null when unknown. */
    val attackType: BossAttackType? = null,
    /** From Insane up; null when unknown. */
    val attackTypeInsane: BossAttackType? = null,
    /** Battle time per difficulty in seconds, index 0 = Normal (spec 8); not correctable. */
    val battleSeconds: List<Int> = emptyList(),
) : BaseDataFacts {
    override fun entity(): BaseDataEntity = BaseDataEntity.BOSS

    override fun entityKey(): String = key
}

/** [bossKey] is `bosses.key`, already resolved from the SchaleDB `RaidId`. */
data class SeasonFacts(
    val key: SeasonKey,
    val seasonDisplay: String,
    val bossKey: String,
    val terrain: Terrain,
    val startsAt: Instant,
    val endsAt: Instant,
    /** Grand assault only, in [ArmorType] declaration order. Empty for total assault. */
    val armorTypes: Map<ArmorType, Difficulty>,
) : BaseDataFacts {
    override fun entity(): BaseDataEntity = BaseDataEntity.SEASON

    override fun entityKey(): String = key.toString()
}

fun SchaleDbStudent.toFacts(): StudentFacts =
    StudentFacts(
        id = id,
        name = name,
        role = role,
        attackType = attackType,
        defenseType = defenseType,
        tacticRole = tacticRole,
        releasedJp = releasedJp,
        releasedGlobal = releasedGlobal,
        imageSourceUrl = imageSourceUrl,
        hasUniqueItem = hasUniqueItem,
        linkedStudentId = linkedStudentId,
        recruitKind = recruitKind,
        starGrade = starGrade,
        position = position,
    )

/** [key] is the existing `bosses.key` of the matched row, or the `PathName` for a new boss. */
fun SchaleDbBoss.toFacts(key: String = pathName): BossFacts =
    BossFacts(
        key = key,
        name = name,
        supportsTotalAssault = supportsTotalAssault,
        supportsGrandAssault = supportsGrandAssault,
        armorType = armorType,
        subArmorType = subArmorType,
        terrains = terrains,
        maxDifficultyJp = maxDifficultyJp,
        maxDifficultyGlobal = maxDifficultyGlobal,
        attackType = attackType,
        attackTypeInsane = attackTypeInsane,
        battleSeconds = battleSeconds,
    )

/** [bossKey] is the `bosses.key` of the boss whose `external_id` is [SchaleDbSeason.raidId]. */
fun SchaleDbSeason.toFacts(bossKey: String): SeasonFacts =
    SeasonFacts(
        key = key(),
        seasonDisplay = seasonDisplay,
        bossKey = bossKey,
        terrain = terrain,
        startsAt = startsAt,
        endsAt = endsAt,
        armorTypes = armorTypes,
    )
