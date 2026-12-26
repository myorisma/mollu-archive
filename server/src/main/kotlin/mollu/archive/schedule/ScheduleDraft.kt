package mollu.archive.schedule

import com.fasterxml.jackson.annotation.JsonTypeInfo
import com.fasterxml.jackson.annotation.JsonTypeName
import io.swagger.v3.oas.annotations.media.Schema
import mollu.archive.basedata.ArmorType
import mollu.archive.basedata.BaseDataCode
import mollu.archive.basedata.Terrain
import mollu.archive.basedata.codeOf

// The draft of one notice's entries, as docs/operations/schedule-entry.md writes it (plan 5): the
// common fields and the kind's fields side by side in one entry. The server stores the kind's
// fields as the row's `details` (ScheduleDetails). The same shape describes the stored entries in
// the answers, so the screen reads one shape.
//
// Like the details, no Kotlin default values: a missing non-null field is refused and a missing
// nullable one reads as null. Times and dates are text, checked by ScheduleDraftCheck, so that a
// number or another spelling is refused rather than taken loosely.

/**
 * Marks the bodies the strict [ScheduleDraftJson.mapper] reads over HTTP (ScheduleJsonHttpConfig),
 * as TacticJsonBody does for the tactic API. Requests only: the answers and the error body keep
 * Boot's mapper.
 */
interface ScheduleJsonBody

/** `schedule_entries.region`: a Korean notice (confirmed) or a Japanese one (a forecast's basis). */
enum class ScheduleRegion(
    override val code: String,
) : BaseDataCode {
    KR("kr"),
    JP("jp"),
    ;

    companion object {
        fun fromCode(code: String): ScheduleRegion? = codeOf<ScheduleRegion>(code)
    }
}

/** The body of the preview and the save: one notice and its entries. */
data class ScheduleDraft(
    /** The notice that was read (the address prefix depends on [region]). */
    val sourceUrl: String,
    /** The day the notice was posted, `YYYY-MM-DD`. */
    @field:Schema(format = "date", example = "2026-01-01")
    val noticeDate: String,
    /** Null or missing: `kr`. */
    val region: ScheduleRegion?,
    val entries: List<ScheduleEntryInput>,
) : ScheduleJsonBody

/** One entry: the common fields, and the kind's fields by its `kind`. */
@JsonTypeInfo(use = JsonTypeInfo.Id.NAME, include = JsonTypeInfo.As.PROPERTY, property = "kind")
sealed interface ScheduleEntryInput {
    /** Korean time with its offset, `2026-01-02T15:00+09:00`. */
    @get:Schema(format = "date-time", example = "2026-01-02T15:00+09:00")
    val startsAt: String

    /**
     * As [startsAt]; null only for what has no end (a main story chapter, an event made permanent, a
     * 전술 대회 season that runs until the next one starts).
     */
    @get:Schema(format = "date-time")
    val endsAt: String?

    /** True when it starts as the maintenance ends; [startsAt] is then the planned end. Null: false. */
    val afterMaintenance: Boolean?

    @JsonTypeName("main_story")
    @Schema(name = "MainStoryEntry")
    data class MainStory(
        override val startsAt: String,
        override val endsAt: String?,
        override val afterMaintenance: Boolean?,
        /** The 부, from 1 (spec 6.2 v1.219). */
        val part: Int,
        /** The volume as the Korean game shows it, e.g. "Vol.0 총학생회 편" (spec 6.2). */
        val volume: String,
        val chapter: Int,
        /** When the notice splits the chapter. */
        val half: MainStoryHalf? = null,
        /** The chapter title as the notice writes it, 1 to 60 characters. */
        val chapterTitle: String? = null,
        /** The Japanese original of a provisional [volume]. */
        val volumeOriginal: String? = null,
        /** The Japanese original of a provisional [chapterTitle]. */
        val chapterTitleOriginal: String? = null,
        /** The chapter key art, `stories/main-chapter/<name>`, one that is uploaded and not taken down. */
        val pictureKey: String? = null,
    ) : ScheduleEntryInput

    @JsonTypeName("event")
    @Schema(name = "EventEntry")
    data class Event(
        override val startsAt: String,
        override val endsAt: String?,
        override val afterMaintenance: Boolean?,
        /** SchaleDB event ID; null when it cannot be told. */
        val eventId: Int?,
        val runType: EventRunType,
    ) : ScheduleEntryInput

    @JsonTypeName("time_attack")
    @Schema(name = "TimeAttackEntry")
    data class TimeAttack(
        override val startsAt: String,
        override val endsAt: String?,
        override val afterMaintenance: Boolean?,
        /** SchaleDB time attack ID; null when it cannot be told. */
        val timeAttackId: Int?,
        val dungeonType: DungeonType,
        val terrain: Terrain,
        /** Exactly one. */
        val armorTypes: List<ArmorType>,
    ) : ScheduleEntryInput

    @JsonTypeName("total_assault")
    @Schema(name = "TotalAssaultEntry")
    data class TotalAssault(
        override val startsAt: String,
        override val endsAt: String?,
        override val afterMaintenance: Boolean?,
        val bossKey: String,
        val terrain: Terrain,
    ) : ScheduleEntryInput

    @JsonTypeName("grand_assault")
    @Schema(name = "GrandAssaultEntry")
    data class GrandAssault(
        override val startsAt: String,
        override val endsAt: String?,
        override val afterMaintenance: Boolean?,
        val bossKey: String,
        val terrain: Terrain,
        /** The armor types that open: one or more, distinct. */
        val armorTypes: List<ArmorType>,
    ) : ScheduleEntryInput

    @JsonTypeName("multi_floor_raid")
    @Schema(name = "MultiFloorRaidEntry")
    data class MultiFloorRaid(
        override val startsAt: String,
        override val endsAt: String?,
        override val afterMaintenance: Boolean?,
        /** SchaleDB multi floor raid ID; null when it cannot be told. */
        val multiFloorRaidId: Int?,
        val terrain: Terrain,
        /** Exactly one. */
        val armorTypes: List<ArmorType>,
    ) : ScheduleEntryInput

    @JsonTypeName("pickup")
    @Schema(name = "PickupEntry")
    data class Pickup(
        override val startsAt: String,
        override val endsAt: String?,
        override val afterMaintenance: Boolean?,
        /** One or more, distinct. */
        val studentIds: List<Int>,
        val runType: PickupRunType,
        /**
         * Optional (plan 4.6): true puts it in the row of the event entry of this notice that
         * starts at the same time, false makes it its own row, null leaves it to the rule.
         */
        val eventBound: Boolean?,
    ) : ScheduleEntryInput

    @JsonTypeName("recollect")
    @Schema(name = "RecollectEntry")
    data class Recollect(
        override val startsAt: String,
        override val endsAt: String?,
        override val afterMaintenance: Boolean?,
        val mode: RecollectMode,
        /** The candidates the notice lists, in its order: one or more, distinct. */
        val studentIds: List<Int>,
    ) : ScheduleEntryInput

    @JsonTypeName("tactical_challenge")
    @Schema(name = "TacticalChallengeEntry")
    data class TacticalChallenge(
        override val startsAt: String,
        override val endsAt: String?,
        override val afterMaintenance: Boolean?,
        /** The season number, from 1. */
        val season: Int,
        /** Optional: the season's map, one of the twelve keys, only when the notice names it. */
        val mapKey: String?,
        /**
         * A `jp` entry only, optional: exactly one of `eventId` and `pickupStudents`, the content
         * of the same Japanese update (plan 2026-12-22 3.1). Refused on a `kr` entry.
         */
        val anchor: TacticalChallengeAnchor? = null,
        /** Optional: the terrain the notice states; with a [mapKey] it must be the map's. */
        val terrain: Terrain? = null,
    ) : ScheduleEntryInput

    @JsonTypeName("maintenance")
    @Schema(name = "MaintenanceEntry")
    data class Maintenance(
        override val startsAt: String,
        /** Required: a window has an end. */
        override val endsAt: String?,
        override val afterMaintenance: Boolean?,
    ) : ScheduleEntryInput

    @JsonTypeName("campaign")
    @Schema(name = "CampaignEntry")
    data class Campaign(
        override val startsAt: String,
        /** Required: a campaign period has an end. */
        override val endsAt: String?,
        override val afterMaintenance: Boolean?,
        /** One or more, distinct. */
        val areas: List<CampaignArea>,
        /** 2 to 9 ("3배" = 3). */
        val multiplier: Int,
    ) : ScheduleEntryInput

    @JsonTypeName("other")
    @Schema(name = "OtherEntry")
    data class Other(
        override val startsAt: String,
        override val endsAt: String?,
        override val afterMaintenance: Boolean?,
        /** A short name of our own, 40 characters or fewer, never the notice's wording. */
        val label: String,
    ) : ScheduleEntryInput

    companion object {
        /** An entry as the answers show it, from a stored row. */
        fun of(
            startsAt: String,
            endsAt: String?,
            afterMaintenance: Boolean,
            details: ScheduleDetails,
        ): ScheduleEntryInput =
            when (details) {
                is MainStoryDetails -> {
                    MainStory(
                        startsAt,
                        endsAt,
                        afterMaintenance,
                        details.part,
                        details.volume,
                        details.chapter,
                        details.half,
                        details.chapterTitle,
                        details.volumeOriginal,
                        details.chapterTitleOriginal,
                        details.pictureKey,
                    )
                }

                is EventDetails -> {
                    Event(startsAt, endsAt, afterMaintenance, details.eventId, details.runType)
                }

                is TimeAttackDetails -> {
                    TimeAttack(
                        startsAt,
                        endsAt,
                        afterMaintenance,
                        details.timeAttackId,
                        details.dungeonType,
                        details.terrain,
                        details.armorTypes,
                    )
                }

                is TotalAssaultDetails -> {
                    TotalAssault(startsAt, endsAt, afterMaintenance, details.bossKey, details.terrain)
                }

                is GrandAssaultDetails -> {
                    GrandAssault(
                        startsAt,
                        endsAt,
                        afterMaintenance,
                        details.bossKey,
                        details.terrain,
                        details.armorTypes,
                    )
                }

                is MultiFloorRaidDetails -> {
                    MultiFloorRaid(
                        startsAt,
                        endsAt,
                        afterMaintenance,
                        details.multiFloorRaidId,
                        details.terrain,
                        details.armorTypes,
                    )
                }

                is PickupDetails -> {
                    Pickup(
                        startsAt,
                        endsAt,
                        afterMaintenance,
                        details.studentIds,
                        details.runType,
                        details.eventBound,
                    )
                }

                is RecollectDetails -> {
                    Recollect(startsAt, endsAt, afterMaintenance, details.mode, details.studentIds)
                }

                is TacticalChallengeDetails -> {
                    TacticalChallenge(
                        startsAt,
                        endsAt,
                        afterMaintenance,
                        details.season,
                        details.mapKey,
                        details.anchor,
                        details.terrain,
                    )
                }

                MaintenanceDetails -> {
                    Maintenance(startsAt, endsAt, afterMaintenance)
                }

                is CampaignDetails -> {
                    Campaign(startsAt, endsAt, afterMaintenance, details.areas, details.multiplier)
                }

                is OtherDetails -> {
                    Other(startsAt, endsAt, afterMaintenance, details.label)
                }
            }
    }
}

/** The kind of [this] entry. */
val ScheduleEntryInput.kind: ScheduleKind
    get() =
        when (this) {
            is ScheduleEntryInput.MainStory -> ScheduleKind.MAIN_STORY
            is ScheduleEntryInput.Event -> ScheduleKind.EVENT
            is ScheduleEntryInput.TimeAttack -> ScheduleKind.TIME_ATTACK
            is ScheduleEntryInput.TotalAssault -> ScheduleKind.TOTAL_ASSAULT
            is ScheduleEntryInput.GrandAssault -> ScheduleKind.GRAND_ASSAULT
            is ScheduleEntryInput.MultiFloorRaid -> ScheduleKind.MULTI_FLOOR_RAID
            is ScheduleEntryInput.Pickup -> ScheduleKind.PICKUP
            is ScheduleEntryInput.Recollect -> ScheduleKind.RECOLLECT
            is ScheduleEntryInput.TacticalChallenge -> ScheduleKind.TACTICAL_CHALLENGE
            is ScheduleEntryInput.Maintenance -> ScheduleKind.MAINTENANCE
            is ScheduleEntryInput.Campaign -> ScheduleKind.CAMPAIGN
            is ScheduleEntryInput.Other -> ScheduleKind.OTHER
        }

/** The Japan base dates (plan 5): a date `YYYY-MM-DD` or null for each kind forecast from the record. */
data class BaselinesRequest(
    @field:Schema(format = "date")
    val timeAttack: String?,
    @field:Schema(format = "date")
    val multiFloorRaid: String?,
    @field:Schema(format = "date")
    val pickup: String?,
) : ScheduleJsonBody
