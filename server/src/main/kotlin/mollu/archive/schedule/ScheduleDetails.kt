package mollu.archive.schedule

import com.fasterxml.jackson.annotation.JsonIgnore
import com.fasterxml.jackson.annotation.JsonInclude
import mollu.archive.assets.AssetPrefixes
import mollu.archive.assets.StoryPicture
import mollu.archive.basedata.ArmorType
import mollu.archive.basedata.BaseDataCode
import mollu.archive.basedata.BossAttackType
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

/**
 * `recollect` (리콜렉트·앙코르 모집, plan 4.8): one run of its own, never inside an event. Only
 * from notices: SchaleDB lists a run as a pickup.
 */
data class RecollectDetails(
    val mode: RecollectMode,
    /** The candidates: at least one, distinct, in the notice's order. */
    val studentIds: List<Int>,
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
    /**
     * The enemies' attack type, SchaleDB `TimeAttack[].BulletType` (spec 6.2 v1.214). Optional: null
     * when the source has none, and in rows written before it existed. Not written when null.
     */
    @field:JsonInclude(JsonInclude.Include.NON_NULL)
    val attackType: BossAttackType? = null,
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
    /**
     * The boss's attack type at the highest difficulty: the last value of SchaleDB's per-difficulty
     * `MultiFloorRaid[].BulletType` (spec 6.2 v1.214). Optional as [bossKey]. Not written when null.
     */
    @field:JsonInclude(JsonInclude.Include.NON_NULL)
    val attackType: BossAttackType? = null,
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
    /** The 부, from 1 (spec 6.2 v1.219). V50 gave the rows stored before it 1. */
    val part: Int,
    /**
     * The volume as the Korean game shows it ("Vol.0 총학생회 편", "Ex. 로어추적 편"; spec 6.2
     * v1.187): 1 to [MAX_VOLUME] characters on one line, trimmed. A Japan and a Korean chapter pair
     * only when it is written the same way.
     */
    val volume: String,
    val chapter: Int,
    /** When the notice splits the chapter; not written when null. */
    @field:JsonInclude(JsonInclude.Include.NON_NULL)
    val half: MainStoryHalf? = null,
    /** The chapter title copied from the notice, 1 to [MAX_CHAPTER_TITLE] characters on one line. */
    @field:JsonInclude(JsonInclude.Include.NON_NULL)
    val chapterTitle: String? = null,
    /** The Japanese original of [volume] when it is a provisional translation, as [volume]. */
    @field:JsonInclude(JsonInclude.Include.NON_NULL)
    val volumeOriginal: String? = null,
    /** The Japanese original of [chapterTitle], as [chapterTitle]. */
    @field:JsonInclude(JsonInclude.Include.NON_NULL)
    val chapterTitleOriginal: String? = null,
    /**
     * The chapter key art's key, `stories/main-chapter/<name>` (spec 11.1 "Main story chapter key
     * art"); rows saved before 2026-12-22 may hold a volume key, `stories/main-volume/<slug>`.
     */
    @field:JsonInclude(JsonInclude.Include.NON_NULL)
    val pictureKey: String? = null,
) : ScheduleDetails {
    init {
        require(part > 0) { "part must be positive" }
        require(isVolume(volume)) { "volume is not 1 to $MAX_VOLUME characters on one line, trimmed" }
        // 0 is a prologue, which has no number (main story plan 3).
        require(chapter >= 0) { "chapter must not be negative" }
        require(chapterTitle == null || isText(chapterTitle, MAX_CHAPTER_TITLE)) { "chapterTitle is not a title" }
        require(volumeOriginal == null || isVolume(volumeOriginal)) { "volumeOriginal is not a volume" }
        require(chapterTitleOriginal == null || isText(chapterTitleOriginal, MAX_CHAPTER_TITLE)) {
            "chapterTitleOriginal is not a title"
        }
        require(pictureKey == null || isPictureKey(pictureKey)) { "pictureKey is not a story picture key" }
    }

    /** Spec 6.2: a Japan and a Korean chapter pair when part, volume, chapter and half are equal. */
    fun pairsWith(other: MainStoryDetails): Boolean =
        part == other.part && volume == other.volume && chapter == other.chapter && half == other.half

    companion object {
        const val MAX_VOLUME = 40

        /** The volume of a prologue, whose one chapter is 0 (main story plan 3). */
        const val PROLOGUE = "프롤로그"
        const val MAX_CHAPTER_TITLE = 60

        /** Whether [volume] is a volume label; UTF-16 units, as the other labels count them. */
        fun isVolume(volume: String): Boolean = isText(volume, MAX_VOLUME)

        /** 1 to [max] characters on one line, trimmed. */
        fun isText(
            text: String,
            max: Int,
        ): Boolean = text.isNotBlank() && text == text.trim() && text.length <= max && text.none { it.isISOControl() }

        /**
         * A chapter key art key (V61 `story_pictures_name_check`), or an older volume key under
         * `stories/main-volume/` (V37 `raid_pictures_name_check`).
         */
        fun isPictureKey(key: String): Boolean =
            (
                key.startsWith(AssetPrefixes.STORY_MAIN_CHAPTER) &&
                    StoryPicture.NAME.matches(key.removePrefix(AssetPrefixes.STORY_MAIN_CHAPTER))
            ) ||
                (
                    key.startsWith(AssetPrefixes.MAIN_VOLUME) &&
                        PICTURE_NAME.matches(key.removePrefix(AssetPrefixes.MAIN_VOLUME))
                )

        private val PICTURE_NAME = Regex("[a-z0-9_-]{1,100}")
    }
}

/** A `main_story` entry's half, when the notice splits a chapter (spec 6.2 v1.219). */
enum class MainStoryHalf(
    override val code: String,
) : BaseDataCode {
    FIRST("first"),
    SECOND("second"),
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

/**
 * `tactical_challenge` (전술 대회, spec 6.2): a Korean season from a Korean notice, or a Japanese
 * season from a Japanese one, the basis of the Korean next-season prediction (plan
 * 2026-12-22-tactical-challenge-jp-forecast 3.1). [mapKey] is the season's map when the notice
 * names it; the terrain is read from its prefix, else it is the entered [terrain].
 */
data class TacticalChallengeDetails(
    /** The season number, from 1. */
    val season: Int,
    /** One of [MAP_KEYS]; null when the notice does not name the map. */
    val mapKey: String?,
    /** A `jp` entry only, optional: the content the season shipped with. Not written when null. */
    @field:JsonInclude(JsonInclude.Include.NON_NULL)
    val anchor: TacticalChallengeAnchor? = null,
    /**
     * Optional (spec 4.1 "전술 대회 terrain"): the terrain the notice states; with a [mapKey] it
     * must be the map's. Not written when null.
     */
    @field:JsonInclude(JsonInclude.Include.NON_NULL)
    val terrain: Terrain? = null,
) : ScheduleDetails {
    init {
        require(season > 0) { "season is not a positive number" }
        require(mapKey == null || mapKey in MAP_KEYS) { "mapKey is not one of the twelve maps" }
        require(anchor == null || anchor.holdsExactlyOne()) { "anchor does not name exactly one event or pickup" }
        require(terrain == null || mapKey == null || terrain == terrainOf(mapKey)) { "terrain is not the map's" }
    }

    /** The season's terrain: [mapKey]'s prefix, else the entered [terrain]; null with neither. */
    val seasonTerrain: Terrain?
        @JsonIgnore get() = mapKey?.let(::terrainOf) ?: terrain

    companion object {
        /** The terrain of a map key's prefix; null when [mapKey] is not one of [MAP_KEYS]. */
        fun terrainOf(mapKey: String): Terrain? = MAP_TERRAINS.entries.firstOrNull { mapKey.startsWith(it.key) }?.value

        private val MAP_TERRAINS =
            mapOf(
                "Indoor_" to Terrain.INDOOR,
                "Outdoor_" to Terrain.OUTDOOR,
                "Street_" to Terrain.STREET,
            )

        /** The in-game map pictures (design standard 52.6). */
        val MAP_KEYS: List<String> = MAP_TERRAINS.keys.flatMap { prefix -> (1..4).map { "${prefix}0$it" } }
    }
}

/**
 * A Japanese 전술 대회 season's anchor (plan 2026-12-22 3.1): the content released in the same
 * Japanese update, exactly one of [eventId] (a SchaleDB event ID; a rerun's own ID, 10000 + the
 * event ID, names the rerun) and [pickupStudents] (the students of one pickup). The Korean date of
 * that content is the predicted start of the next Korean season (3.2).
 */
data class TacticalChallengeAnchor(
    @field:JsonInclude(JsonInclude.Include.NON_NULL)
    val eventId: Int? = null,
    @field:JsonInclude(JsonInclude.Include.NON_NULL)
    val pickupStudents: List<Int>? = null,
) {
    /** Exactly one of the two, each well formed. */
    fun holdsExactlyOne(): Boolean =
        if (eventId != null) {
            pickupStudents == null && eventId > 0
        } else {
            pickupStudents != null && pickupStudents.isNotEmpty() && pickupStudents.all { it > 0 } &&
                pickupStudents.toSet().size == pickupStudents.size
        }
}

/**
 * `maintenance` (점검, home plan 3a): the window is the entry's period, so there is nothing else.
 * Confirmed only, from Korean notices; the home shows it, the 미래시 does not (spec 4.1).
 */
data object MaintenanceDetails : ScheduleDetails

/**
 * `campaign` (보상 캠페인, spec 4.1 v1.283): one period of one notice row. Confirmed only, from
 * Korean notices; the home shows it, the 미래시 does not.
 */
data class CampaignDetails(
    /** One or more, distinct, in the notice's order. */
    val areas: List<CampaignArea>,
    /** 2 to 9 ("3배" = 3). */
    val multiplier: Int,
) : ScheduleDetails {
    init {
        require(areas.isNotEmpty()) { "areas is empty" }
        require(areas.toSet().size == areas.size) { "areas repeats an area" }
        require(multiplier in MULTIPLIERS) { "multiplier is not from 2 to 9" }
    }

    companion object {
        val MULTIPLIERS = 2..9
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
