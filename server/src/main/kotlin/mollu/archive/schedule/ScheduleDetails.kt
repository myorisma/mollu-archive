package mollu.archive.schedule

import mollu.archive.basedata.ArmorType
import mollu.archive.basedata.Terrain

// The kind-specific fields of a schedule row, the `details` jsonb (plan 3.1, 3.2). Only
// ScheduleJson reads and writes them.
//
// - No Kotlin default values: a missing non-null field is rejected, and a missing nullable one
//   reads as null. A nullable field is an "optional field" of plan 3.2: adding one needs no
//   migration, because rows written before it read it as null.
// - Renaming, removing or retyping a field makes the strict mapper reject the stored rows, so such
//   a change comes with a Flyway migration that rewrites the jsonb (plan 3.2).
// - Three kinds are recorded so far. The details of the other kinds come with the input check of
//   the confirmed schedule.

/** The details of one kind. */
sealed interface ScheduleDetails

/** `pickup`: the students of one pickup period, all with the same [runType]. */
data class PickupDetails(
    /** At least one, distinct, in SchaleDB's order. */
    val studentIds: List<Int>,
    val runType: PickupRunType,
) : ScheduleDetails {
    init {
        require(studentIds.isNotEmpty()) { "studentIds is empty" }
        require(studentIds.all { it > 0 }) { "studentIds has an ID that is not positive" }
        require(studentIds.toSet().size == studentIds.size) { "studentIds repeats an ID" }
    }
}

/** `time_attack` (종합전술시험). */
data class TimeAttackDetails(
    /** SchaleDB `TimeAttack[].Id`; null when it cannot be told. */
    val timeAttackId: Int?,
    val dungeonType: DungeonType,
    val terrain: Terrain,
    /** Exactly one: the armor type of the enemies. */
    val armorTypes: List<ArmorType>,
) : ScheduleDetails {
    init {
        require(armorTypes.size == 1) { "armorTypes must hold exactly one armor type" }
    }
}

/** `multi_floor_raid` (제약해제결전). */
data class MultiFloorRaidDetails(
    /** SchaleDB `MultiFloorRaid[].Id`; null when it cannot be told. */
    val multiFloorRaidId: Int?,
    val terrain: Terrain,
    /** Exactly one. */
    val armorTypes: List<ArmorType>,
    /**
     * The boss name as SchaleDB's Korean data names it (a "pointing name" like a boss's, plan
     * 3.1). Optional: null when the source has none.
     */
    val bossName: String?,
) : ScheduleDetails {
    init {
        require(armorTypes.size == 1) { "armorTypes must hold exactly one armor type" }
        require(bossName == null || (bossName.isNotBlank() && bossName.length <= MAX_BOSS_NAME)) {
            "bossName is empty or longer than $MAX_BOSS_NAME characters"
        }
    }

    companion object {
        const val MAX_BOSS_NAME = 100
    }
}
