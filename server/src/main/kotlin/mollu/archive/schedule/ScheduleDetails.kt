package mollu.archive.schedule

import com.fasterxml.jackson.annotation.JsonInclude
import mollu.archive.basedata.ArmorType
import mollu.archive.basedata.Terrain

// The kind-specific fields of a schedule row, the `details` jsonb (plan 3.1, 3.2). Only
// ScheduleJson reads and writes them.
//
// - No Kotlin default values other than null: a missing non-null field is rejected, and a missing
//   nullable one reads as null. A nullable field is an "optional field" of plan 3.2: adding one
//   needs no migration, because rows written before it read it as null.
// - Renaming, removing or retyping a field makes the strict mapper reject the stored rows, so such
//   a change comes with a Flyway migration that rewrites the jsonb (plan 3.2).
// - The daily record holds three kinds (pickup, time attack, multi floor raid); the confirmed
//   schedule may hold all eight (plan 3.1).

/** The details of one kind. */
sealed interface ScheduleDetails

/** `pickup`: the students of one pickup period, all with the same [runType]. */
data class PickupDetails(
    /** At least one, distinct, in SchaleDB's order. */
    val studentIds: List<Int>,
    val runType: PickupRunType,
    /**
     * A confirmed entry only, optional (plan 4.6): true draws it in the row of the event entry of
     * the same notice that starts at the same time, false makes it its own row, null applies the
     * record rule. Not written when null, so the record's rows keep their shape.
     */
    @field:JsonInclude(JsonInclude.Include.NON_NULL)
    val eventBound: Boolean? = null,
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
    /**
     * The boss's picture key: the SchaleDB `PathName` before its first "_" ("set" of
     * "set_lightarmor"), the key its pictures are found by (design standard 43.5 item 2). Not a
     * `bosses.key`: a 제약해제결전 boss is never a 총력전 or 대결전 boss. Optional: null when the
     * source has none, and in rows written before it existed.
     */
    val bossKey: String? = null,
) : ScheduleDetails {
    init {
        require(armorTypes.size == 1) { "armorTypes must hold exactly one armor type" }
        require(bossName == null || (bossName.isNotBlank() && bossName.length <= MAX_BOSS_NAME)) {
            "bossName is empty or longer than $MAX_BOSS_NAME characters"
        }
        require(bossKey == null || BOSS_KEY.matches(bossKey)) { "bossKey is not 1 to 32 lowercase letters or digits" }
    }

    companion object {
        const val MAX_BOSS_NAME = 100

        /** A picture key: lowercase letters and digits, as the asset keys are written. */
        val BOSS_KEY = Regex("[a-z0-9]{1,32}")
    }
}

/** `main_story`: one chapter of the main story. */
data class MainStoryDetails(
    val volume: Int,
    val chapter: Int,
) : ScheduleDetails {
    init {
        require(volume > 0 && chapter > 0) { "volume and chapter must be positive" }
    }
}

/** `event` (이벤트 스토리): one run of one event. */
data class EventDetails(
    /**
     * SchaleDB event ID; null when it cannot be told. SchaleDB's list of open events names a rerun
     * 10000 + the event ID, so an entry may carry that form.
     */
    val eventId: Int?,
    val runType: EventRunType,
) : ScheduleDetails {
    init {
        require(eventId == null || eventId > 0) { "eventId is not positive" }
    }
}

/** `total_assault` (총력전). */
data class TotalAssaultDetails(
    val bossKey: String,
    val terrain: Terrain,
) : ScheduleDetails {
    init {
        require(bossKey.isNotBlank()) { "bossKey is empty" }
    }
}

/** `grand_assault` (대결전). */
data class GrandAssaultDetails(
    val bossKey: String,
    val terrain: Terrain,
    /** The armor types that open: at least one, distinct. */
    val armorTypes: List<ArmorType>,
) : ScheduleDetails {
    init {
        require(bossKey.isNotBlank()) { "bossKey is empty" }
        require(armorTypes.isNotEmpty()) { "armorTypes is empty" }
        require(armorTypes.toSet().size == armorTypes.size) { "armorTypes repeats a type" }
    }
}

/** `other` (기타): confirmed only, never forecast. */
data class OtherDetails(
    /** A short name the service makes up, not the notice's wording (plan 3.1). */
    val label: String,
) : ScheduleDetails {
    init {
        require(label.isNotBlank() && label.length <= MAX_LABEL) {
            "label is empty or longer than $MAX_LABEL characters"
        }
    }

    companion object {
        const val MAX_LABEL = 40
    }
}
