package mollu.archive.basedata.schaledb

import mollu.archive.basedata.ArmorType
import mollu.archive.basedata.AttackType
import mollu.archive.basedata.BossAttackType
import mollu.archive.basedata.BossSkillKind
import mollu.archive.basedata.Content
import mollu.archive.basedata.Difficulty
import mollu.archive.basedata.Position
import mollu.archive.basedata.RaidGrade
import mollu.archive.basedata.RecruitKind
import mollu.archive.basedata.Region
import mollu.archive.basedata.RewardKind
import mollu.archive.basedata.Role
import mollu.archive.basedata.StudentDetail
import mollu.archive.basedata.TacticRole
import mollu.archive.basedata.Terrain
import java.time.Instant
import java.time.MonthDay

/**
 * The SchaleDB files of one run, as they were received. The first three are needed: without one
 * the run fails. The future schedule's two ([events], [localization]) are not: the run goes on
 * without them and logs an ERROR (plan 2026-11-29-future-schedule, Q10).
 */
class SchaleDbFiles(
    val config: ByteArray,
    val students: ByteArray,
    val raids: ByteArray,
    val events: OptionalFile,
    val localization: OptionalFile,
    /**
     * `items.min.json`: the event currencies' `EventId` and `EventBonus.Jp`, and the gifts
     * (`Category` `Favor`) for the favourite gifts.
     */
    val items: OptionalFile,
    /** `equipment.min.json`: the equipment tiers of the student detail (Step 12 plan A4.2). */
    val equipment: OptionalFile,
    /** `enemies.min.json`: the enemy stats behind the boss stats (spec 11.2 "Enemy stats from SchaleDB"). */
    val enemies: OptionalFile,
    /** `groups.min.json`: the items of the event stages' random rewards (spec 11.2 "Random reward groups"). */
    val groups: OptionalFile,
    /** `currency.min.json`: the currency names of the rewards (spec 11.2 "Currency names from SchaleDB"). */
    val currency: OptionalFile,
    /** `furniture.min.json`: the trophies' ids (spec 11.2 "Trophy names from SchaleDB"). */
    val furniture: OptionalFile,
)

/** A file the run can do without. */
sealed interface OptionalFile {
    class Read(
        val bytes: ByteArray,
    ) : OptionalFile

    /** It could not be had; [reason] is one line, as for a [SchaleDbSourceException]. */
    class Unavailable(
        val reason: String,
    ) : OptionalFile
}

/**
 * What the parser read for one entity.
 *
 * - [items]: entries that passed every check.
 * - [failedKeys]: entries whose key was read but which failed a check (a required field is
 *   missing, an unknown code, a wrong number or text shape), with the reason. These are not
 *   "missing" from the source: the import keeps their rows as they are.
 * - [unkeyedFailures]: entries whose key could not be read at all, as reasons.
 */
data class ParseResult<K, T>(
    val items: List<T>,
    val failedKeys: Map<K, String>,
    val unkeyedFailures: List<String>,
)

/** Everything read from one set of SchaleDB files. */
data class SchaleDbData(
    /** `config.build`, for `import_runs.source_version`. Null when the file has none. */
    val sourceVersion: String?,
    /** Keyed by student ID. */
    val students: ParseResult<Int, SchaleDbStudent>,
    /** Keyed by SchaleDB `Raid.Id` (`bosses.external_id`). */
    val bosses: ParseResult<Int, SchaleDbBoss>,
    val seasons: ParseResult<SeasonKey, SchaleDbSeason>,
    /** The future schedule's part ([SchaleDbScheduleParser]). */
    val schedule: SchaleDbSchedule,
    /**
     * Why `equipment.min.json` could not be used; null when it was. The import then keeps the
     * stored equipment tiers and names; [schedule] carries it as a problem (an ERROR line).
     */
    val equipmentProblem: String? = null,
    /** `items.min.json` gave gifts, so [SchaleDbStudentDetail.detail] has the favourite gifts. */
    val giftsRead: Boolean = true,
    /** `localization.min.json` gave the club names, so the import writes them; else the stored ones stay. */
    val clubsRead: Boolean = true,
    /** `raids.min.json` gave usable `RaidSkills`, so the import writes the boss skills; else the stored ones stay. */
    val bossSkillsRead: Boolean = true,
    /**
     * The raid enemies' stats ([SchaleDbEnemyParser]); null when `enemies.min.json` could not be
     * used, and the stored ones stay ([schedule] carries it as a problem, an ERROR line).
     */
    val enemyStats: SchaleDbEnemyStats? = null,
    /**
     * The items of the groups the event stages list, by group ID ([SchaleDbStageDetails.groups]); null when
     * `groups.min.json` could not be used, and the stored ones stay ([schedule] carries it as a problem).
     */
    val rewardGroups: Map<Int, List<RewardGroupItem>>? = null,
    /** The boss page's score rewards, reward item names and trophies ([SchaleDbRewardParser]). */
    val rewards: SchaleDbRewards = SchaleDbRewards(null, emptyMap(), null),
    /** The 제약해제결전 raids by ID ([SchaleDbFloorDrillParser]); null when the list could not be read. */
    val multiFloorRaids: FloorDrillList<SchaleDbMultiFloorRaid>? = null,
    /** The 종합전술시험 단계 by drill ID ([SchaleDbFloorDrillParser]); null when the lists could not be read. */
    val drillSteps: FloorDrillList<List<SchaleDbDrillStep>>? = null,
)

/**
 * What the boss page's rewards are made of (spec 4.1 "점수 보상", "Reward pictures and 순위 보상"). A
 * part is null (or a kind absent from [names]) when its file or list could not be used; the import
 * then keeps what it stored.
 */
data class SchaleDbRewards(
    /** Each season's score tiers, lowest score first; a season without a reward set has none. */
    val scoreTiers: Map<SeasonKey, List<SchaleDbScoreTier>>?,
    /** The Korean name of each item, equipment and currency, by kind and id. Never furniture. */
    val names: Map<RewardKind, Map<Int, String>>,
    val trophies: List<SchaleDbTrophy>?,
)

/** One score tier: the score, then its rewards in SchaleDB's order. */
data class SchaleDbScoreTier(
    val score: Long,
    val rewards: List<SchaleDbReward>,
)

data class SchaleDbReward(
    val kind: RewardKind,
    val id: Int,
    val amount: Int,
)

/** The furniture id of one boss's trophy of one terrain and grade. [raidId] is `Raid.Id`. */
data class SchaleDbTrophy(
    val raidId: Int,
    val terrain: Terrain,
    val grade: RaidGrade,
    val furnitureId: Int,
)

/** What the boss stats are computed from (spec 11.2 "Enemy stats from SchaleDB"). */
data class SchaleDbEnemyStats(
    /** Every enemy of the file whose stats read, by ID. */
    val enemies: List<SchaleDbEnemy>,
    val raidEnemies: List<SchaleDbRaidEnemy>,
    val extraStats: List<SchaleDbEnemyExtraStat>,
    /** Enemies a raid lists that the file lacks or whose stats could not be read; their links stay. */
    val droppedEnemies: Int = 0,
)

/** One enemy's stats at level 1 and 100, as SchaleDB gives them, and its name. No icon. */
data class SchaleDbEnemy(
    val id: Int,
    /** `Rank`: `Boss`, `Summoned`, …; null when absent. */
    val rank: String?,
    /** `StatLevelUpType`; null when absent (the standard growth). */
    val statLevelUpType: String?,
    val hpLv1: Long,
    val hpLv100: Long,
    val attackLv1: Long,
    val attackLv100: Long,
    val defenseLv1: Long,
    val defenseLv100: Long,
    /** The other stats and 그로기 ([SchaleDbEnemyDetails]); null when one of them cannot be read. */
    val details: SchaleDbEnemyDetails? = null,
    /** `Name`, game text (spec 11.1 "Exception: enemy names"); null when absent. */
    val name: String? = null,
    /** `BulletType` as a [mollu.archive.basedata.BossAttackType] code; null when absent or unknown. */
    val attackType: String? = null,
    /** `ArmorType` as an [EventStageArmor] code; null when absent or unknown. */
    val armorType: String? = null,
    /** `Size` in lower case (small, medium, large); null when absent or another. */
    val size: String? = null,
    /** `Transcendence`'s attack row: per ★ from ★1, the per-10,000 rise it adds; null when absent. */
    val attackGradeBp: List<Int>? = null,
    /** The HP row, as [attackGradeBp]. */
    val hpGradeBp: List<Int>? = null,
    /** `Icon` in lower case, the code of its picture (spec 11.2 "The Icon name"); null when absent or unusable. */
    val icon: String? = null,
)

/**
 * An enemy's other stats (boss info plan 4), the Global override applied and a missing key given
 * [SchaleDbEnemyParser]'s default. Rates and the damage taken per 10,000, [groggyTime] in ms.
 */
data class SchaleDbEnemyDetails(
    val healPowerLv1: Long,
    val healPowerLv100: Long,
    val defensePenetrationLv1: Long,
    val defensePenetrationLv100: Long,
    val accuracy: Long,
    val dodge: Long,
    val critical: Long,
    val criticalResist: Long,
    val criticalDamageRate: Long,
    val criticalDamageResistRate: Long,
    val stability: Long,
    val range: Long,
    val damagedRatio: Long,
    val oppressionPower: Long,
    val oppressionResist: Long,
    val groggyGauge: Long,
    val groggyTime: Long,
)

/** `Raid[].EnemyList[difficulty][position]`; [raidId] is `Raid.Id`, difficulty 0 Normal. */
data class SchaleDbRaidEnemy(
    val raidId: Int,
    val difficulty: Int,
    val position: Int,
    val enemyId: Int,
    /** Only for one Boss enemy per terrain of the raid on this difficulty ([SchaleDbEnemyParser]). */
    val terrain: Terrain? = null,
)

/** `Raid[].EnemyExtraStats[enemyId][position]`, as given: not applied to the stats. */
data class SchaleDbEnemyExtraStat(
    val raidId: Int,
    val enemyId: Int,
    val position: Int,
    val stat: String,
    val amount: Long,
    val difficultyFrom: Int?,
    val difficultyTo: Int?,
    val labelStacks: Int?,
)

/**
 * Normalized facts of one student. No original game texts other than the name,
 * [SchaleDbStudent.officialLine] and the text of [SchaleDbStudent.detail].
 */
data class SchaleDbStudent(
    val id: Int,
    val name: String,
    val role: Role,
    val attackType: AttackType,
    val defenseType: ArmorType,
    val tacticRole: TacticRole?,
    val releasedJp: Boolean,
    val releasedGlobal: Boolean,
    val imageSourceUrl: String,
    /**
     * `DevName`, for the student aliases only (spec 14.62: two forms of one student share the
     * part before a trailing `_01`/`_02`). Null when absent or not text.
     */
    val devName: String? = null,
    /**
     * `SearchTags` (nicknames), for the student aliases only (spec 6.2 `student_aliases`). Texts
     * that are blank, too long or not text are left out; they never fail the student.
     */
    val searchTags: List<String> = emptyList(),
    /**
     * The `Id`s of `Skills.Ex.ExtraSkills[]` whose `Type` is `Ex`, in source order, for the EX step
     * tag seeds only (spec 6.2 "EX 단계 태그"). Empty when there are none; an item that is not
     * such an entry is left out and never fails the student.
     */
    val exSeedIds: List<String> = emptyList(),
    /** `Gear` is there and released in Japan (spec 6.2 `has_unique_item`). */
    val hasUniqueItem: Boolean = false,
    /**
     * `LinkedCharacterId`: the other form of a student with two forms (spec 6.2
     * `linked_student_id`). Null when absent, not a whole number or the student itself.
     */
    val linkedStudentId: Int? = null,
    /** `IsLimited` at the global slot (design standard 43.5 item 6); null when absent or unknown. */
    val recruitKind: RecruitKind? = null,
    /** `StarGrade`, the initial ★ (1–3, spec 6.2 `star_grade`); null when absent or out of range. */
    val starGrade: Int? = null,
    /** `Position` (spec 6.2 `position`); null when absent or unknown. */
    val position: Position? = null,
    /**
     * `CharacterSSRNew`, the recruit line, for the 명함 only (spec 11.1 "Exception: the 명함 recruit
     * line"): the one game text kept besides the name. Never in the facts, so never in `source`.
     * Null when absent, blank, too long or not text.
     */
    val officialLine: String? = null,
    /**
     * `BirthDay` "M/D", for the home's 이번 달 생일 only (spec 6.2, home plan 4). Never in the facts.
     * Null when absent, not text or not a real month and day.
     */
    val birthday: MonthDay? = null,
    /** The student detail's fields (Step 12 plan A4.1); null only in tests that build a student by hand. */
    val detail: SchaleDbStudentDetail? = null,
)

/**
 * The student detail's part of one student (Step 12 plan A4.1, A4.3): the typed columns and the
 * `detail` blocks. Read leniently: a field that is missing or of another shape is null (or empty)
 * and never fails the student. The terrain numbers are SchaleDB's 0–5 ([mollu.archive.basedata.TerrainAptitude]).
 */
data class SchaleDbStudentDetail(
    val school: String?,
    val club: String?,
    val weaponType: String?,
    val streetAdaptation: Int?,
    val outdoorAdaptation: Int?,
    val indoorAdaptation: Int?,
    /** `FavorAlts`, the costume ids, in SchaleDB's order. */
    val favorAlts: List<Int>,
    /** `FamilyName` (`students.family_name`); null when missing or blank, as `DevName` is read. */
    val familyName: String?,
    val detail: StudentDetail,
)

/**
 * Normalized facts of one boss (`Raid[]`). [pathName] becomes `bosses.key` when the boss is first
 * inserted; after that the key does not change and the boss is matched by [externalId].
 */
data class SchaleDbBoss(
    val externalId: Int,
    val pathName: String,
    val name: String,
    /** Released in Japan or global. */
    val supportsTotalAssault: Boolean,
    /** Appears in the Japan or global `EliminateSeasons`. */
    val supportsGrandAssault: Boolean,
    val armorType: ArmorType,
    val subArmorType: ArmorType?,
    /** Distinct, in [Terrain] declaration order. */
    val terrains: List<Terrain>,
    /** Null when the boss is not released in Japan. */
    val maxDifficultyJp: Difficulty?,
    /** Null when the boss is not released in the global service. */
    val maxDifficultyGlobal: Difficulty?,
    /** `BulletType`, below Insane; null when the source has none. */
    val attackType: BossAttackType? = null,
    /** `BulletTypeInsane`, from Insane up; null when the source has none. */
    val attackTypeInsane: BossAttackType? = null,
    /** `BattleDuration`: seconds per difficulty, index 0 = Normal; empty when none or unreadable. */
    val battleSeconds: List<Int> = emptyList(),
    /** `RaidSkillList` → `RaidSkills`, in SchaleDB's order (spec 11.1 "Exception: boss skill text"). */
    val skills: List<BossSkillText> = emptyList(),
)

/** A boss skill's `Name` and `Desc` (marks named, as a student skill's); game text, spec 11.1. */
data class BossSkillText(
    val name: String,
    /** The highest difficulty's text. */
    val description: String,
    /** `SkillType`; null when absent or unknown. */
    val kind: BossSkillKind? = null,
    /** The text on each difficulty that has the skill, by difficulty index (0 = Normal). */
    val descriptions: Map<Int, String> = emptyMap(),
    /** `Icon` in lower case, the code of its `detail_pictures` row (V84); null when absent or unusable. */
    val icon: String? = null,
)

/** `region/content/external_id`, which is also the season key of a correction. */
data class SeasonKey(
    val region: Region,
    val content: Content,
    val externalId: Int,
) {
    override fun toString(): String = "${region.code}/${content.code}/$externalId"
}

/**
 * Normalized facts of one season. The boss is still the SchaleDB [raidId]: the import turns it
 * into a boss key through `bosses.external_id`, and fails the season when no boss matches.
 */
data class SchaleDbSeason(
    val region: Region,
    val content: Content,
    /** `SeasonId`. Unique only together with [region] and [content]. */
    val externalId: Int,
    /** `SeasonDisplay` as text: "94" or "BETA". Not unique. */
    val seasonDisplay: String,
    val raidId: Int,
    val terrain: Terrain,
    val startsAt: Instant,
    val endsAt: Instant,
    /**
     * Grand assault only: the armor types of the season and how far each is open
     * (`OpenDifficulty`), in [ArmorType] declaration order. Empty for total assault.
     */
    val armorTypes: Map<ArmorType, Difficulty>,
) {
    fun key(): SeasonKey = SeasonKey(region, content, externalId)
}

/** A file cannot be read as a whole: the run fails and no data is written. */
class SchaleDbFileException(
    message: String,
    cause: Throwable? = null,
) : RuntimeException(message, cause)
