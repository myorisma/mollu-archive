package mollu.archive.schedule

import mollu.archive.basedata.ArmorType
import mollu.archive.basedata.BossAttackType
import mollu.archive.basedata.RecruitKind
import mollu.archive.basedata.Terrain
import mollu.archive.tactic.PortraitFace
import java.time.Instant
import java.time.LocalDate

// Response types of `GET /api/v1/forecast` (spec 8, plan section 5). Code values are written as
// their lowercase `code` (BaseDataCode).

data class ForecastResponse(
    /**
     * The end of the last import whose schedule part was applied; null before any (the screen then
     * hides its status line).
     */
    val lastImportAt: Instant?,
    /**
     * The first day of the Japan record (KST) while the empty period lasts (plan 4.3): the screen
     * says "일본 기록을 모으는 중". Null once it has ended, or before any record.
     */
    val collectingSince: LocalDate?,
    /** The kinds whose forecast is hidden (plan 4.5): "{종류}: 일정 확인 중" at the end of 다가오는 일정. */
    val hiddenKinds: List<ScheduleKind>,
    /**
     * The rows: `ongoing` (by kind tier, 기타 last; inside a kind tier, with an end,
     * ending soonest first, then without one, newest first),
     * and `upcoming` (late forecasts first, oldest first; then by start, a fallback line by its
     * `startsBy`). Nothing that has ended.
     */
    val items: List<ForecastItemResponse>,
)

data class ForecastItemResponse(
    val group: ForecastGroup,
    /** `ongoing` items are always `confirmed`; a fallback line is `forecast`. */
    val state: ForecastState,
    val kind: ScheduleKind,
    /** KST is how the screen shows it. Null for a fallback line. */
    val startsAt: Instant?,
    /** Null for an item without an end (a main story chapter, an event made permanent) and a fallback line. */
    val endsAt: Instant?,
    /** The confirmed start is the end of the maintenance ("점검 후"). */
    val afterMaintenance: Boolean,
    /** A forecast's Japan start it was worked out from. Null when confirmed and for a fallback line. */
    val jpStartsAt: Instant?,
    /**
     * A forecast whose estimated start has passed and that has not opened in Korea; or the open
     * 전술 대회 season without an entered end whose predicted next start has passed (the running
     * season, which the 미래시 marks "예상보다 늦어지고 있습니다").
     */
    val late: Boolean,
    /** `event` only. */
    val event: ForecastEventResponse?,
    /** `total_assault` and `grand_assault` only. */
    val assault: ForecastAssaultResponse?,
    /** `time_attack` only. */
    val timeAttack: ForecastTimeAttackResponse?,
    /** `multi_floor_raid` only. */
    val multiFloorRaid: ForecastMultiFloorRaidResponse?,
    /** `main_story` only. */
    val mainStory: ForecastMainStoryResponse?,
    /** `other` only: the service's short name. */
    val label: String?,
    /** A `pickup` row's students, or a `recollect` row's candidates in the notice's order; empty otherwise. */
    val students: List<ForecastStudentResponse>,
    /** An `event` row's pickups (plan 4.6), drawn inside the row; empty otherwise. */
    val pickups: List<ForecastPickupResponse>,
    /**
     * A fallback line (plan 4.3 "Items with no Japan date", one per kind: `time_attack` or
     * `pickup`): the latest Korean start of the items in it, "M월 D일까지". Its `startsAt`,
     * `endsAt` and `jpStartsAt` are null and `late` says the bound has passed. Null on any other row.
     */
    val startsBy: Instant?,
    /** A `time_attack` fallback line's drills, by ID; empty otherwise. */
    val timeAttacks: List<ForecastTimeAttackResponse>,
    /**
     * An `event` row's welfare (배포) students, given away in the event (spec 6.2
     * `welfare_event_id`, plan 4.3), with the run's `runType`; empty otherwise.
     */
    val welfareStudents: List<ForecastStudentResponse>,
    /** `tactical_challenge` only (design standard 52.6). */
    val tacticalChallenge: ForecastTacticalChallengeResponse? = null,
    /**
     * The official notice of the confirmed entry the row comes from (the home's maintenance line links
     * it, home update news plan H2); null for a forecast and a row from the import's records.
     */
    val sourceUrl: String? = null,
    /** `recollect` only (plan 4.8): the screen names the row from its mode. */
    val recollect: ForecastRecollectResponse? = null,
)

data class ForecastRecollectResponse(
    val mode: RecollectMode,
)

data class ForecastTacticalChallengeResponse(
    /** The season number of the entry. */
    val season: Int,
    /** One of the twelve map keys; null when the notice did not name the map. */
    val mapKey: String?,
    /** From [mapKey]'s prefix, else the entered terrain (spec 4.1 "전술 대회 terrain"); null with neither. */
    val terrain: Terrain?,
    /**
     * The card's background: the map of [mapKey], else `Arena_Map_Obscured`, else the lobby tile
     * `Contents_Image_Arena`, the first the store has; null when none is there or taken down.
     */
    val mapUrl: String?,
    /**
     * True when the row's `endsAt` is the predicted next season's start (예상), so the season has no
     * entered end and no confirmed next season (plan 2026-12-22 3.3). False otherwise.
     */
    val endForecast: Boolean = false,
)

data class ForecastEventResponse(
    /**
     * SchaleDB event ID, the same for every run of the event (a confirmed entry's rerun ID, 10000 +
     * the event ID, is read as this ID with `runType` `rerun`); null when a confirmed entry cannot tell.
     */
    val eventId: Int?,
    val runType: EventRunType,
    /** The SchaleDB Korean name; null when there is none (the screen shows "이벤트 {번호}"). */
    val name: String?,
    /** The in-game event banner; null when missing or taken down (spec 11.1). */
    val bannerUrl: String?,
    /** The round event picture; null when missing or taken down (spec 11.1). */
    val enterUrl: String?,
    /** The home's event main picture (WebP); null when missing or taken down (spec 11.1, home plan 2a). */
    val mainUrl: String?,
    /** The home's event title logo (transparent PNG); null when missing or taken down (spec 11.1). */
    val logoUrl: String?,
    /** The home's event key art from its Korean notice (WebP); null when missing or taken down (spec 11.1 v1.207). */
    val keyArtUrl: String?,
)

data class ForecastAssaultResponse(
    val bossKey: String,
    /** Null when the boss is not in the base data. */
    val bossName: String?,
    val terrain: Terrain,
    /** A grand assault's armor types that open; empty for a total assault. */
    val armorTypes: List<ArmorType>,
    /**
     * The boss's lobby picture (the banner, never the Insane art: the row is not a difficulty), the
     * My tactics card's (design standard 43.5 item 2); null when missing or taken down.
     */
    val portraitUrl: String? = null,
    /** The boss's lobby background for the season's terrain; null when missing or taken down. */
    val lobbyBgUrl: String? = null,
    /**
     * The face point and scale of [portraitUrl]'s picture, for placing it in the row's cropped
     * box (as the My tactics card); 50, 50 and 1 when it has none or there is no picture.
     */
    val portraitFace: PortraitFace = PortraitFace.CENTER,
    /** The Korean season number (spec 8); null for no chip. */
    val season: Int? = null,
    /**
     * The representative high-difficulty attack type (the boss's Insane value; spec 8 v1.214, design standard 64.2); null when
     * unknown.
     */
    val attackType: BossAttackType? = null,
)

data class ForecastTimeAttackResponse(
    /** Null when it cannot be told. */
    val timeAttackId: Int?,
    val dungeonType: DungeonType,
    val terrain: Terrain,
    /** One. */
    val armorTypes: List<ArmorType>,
    /** The Korean season number (spec 8); null for no chip and in a fallback line. */
    val season: Int? = null,
    /** The enemy picture of [dungeonType] (design standard 52.3); null when missing or taken down. */
    val artUrl: String? = null,
    /**
     * The one background every drill shares (spec 8, 11.1 v1.190); null when missing or taken down,
     * and the card draws the drill gradient.
     */
    val groundUrl: String? = null,
    /** The highest difficulty's rules without the terrain and armor rules; empty when unknown. */
    val rules: List<ForecastDrillRuleResponse> = emptyList(),
    /** The enemies' attack type, `normal` (spec 8 v1.214); null when unknown. */
    val attackType: BossAttackType? = null,
)

data class ForecastDrillRuleResponse(
    /** The rule's Korean name, the icon's label. */
    val name: String,
    /** The rule icon; null when missing or taken down. */
    val iconUrl: String?,
)

data class ForecastMultiFloorRaidResponse(
    /** Null when it cannot be told. */
    val multiFloorRaidId: Int?,
    /** Null when the source has none: the screen shows the kind alone. */
    val bossName: String?,
    val terrain: Terrain,
    /** One. */
    val armorTypes: List<ArmorType>,
    /**
     * The boss's picture key, the SchaleDB `PathName` before its first "_" ("set"); null when the
     * source has none. Not a `bosses.key`.
     */
    val bossKey: String? = null,
    /**
     * The boss's picture by [bossKey] and the one 제약해제결전 lobby background (design standard
     * 52.3), from the multi floor raid picture store; null when missing or taken down. The face
     * point is the boss art file's; 50, 50 and 1 without a picture.
     */
    val portraitUrl: String? = null,
    val lobbyBgUrl: String? = null,
    val portraitFace: PortraitFace = PortraitFace.CENTER,
    /** The Korean season number (spec 8); null for no chip. */
    val season: Int? = null,
    /** The highest difficulty's attack type, as stored (spec 8 v1.214); null when unknown. */
    val attackType: BossAttackType? = null,
)

data class ForecastMainStoryResponse(
    /** The 부, from 1 (spec 8 v1.219). */
    val part: Int,
    /** The volume label as entered ("Vol.0 총학생회 편", spec 6.2). */
    val volume: String,
    val chapter: Int,
    /** Null when the chapter is not split. */
    val half: MainStoryHalf?,
    val chapterTitle: String?,
    /** The Japanese originals of a provisional [volume] and [chapterTitle]; null when there are none. */
    val volumeOriginal: String?,
    val chapterTitleOriginal: String?,
)

data class ForecastStudentResponse(
    val id: Int,
    /** Null when the student is not in the base data. */
    val name: String?,
    val runType: PickupRunType,
    /** The upper-body picture (design standard 5.15); null when missing or taken down. */
    val collectionUrl: String?,
    /** The face icon, the portrait's fallback; null when missing or taken down. */
    val imageUrl: String?,
    /** How the student is recruited, the pickup band's kind (43.5 item 6); null when unknown. */
    val kind: RecruitKind? = null,
)

/** A pickup inside an event row. Its dates and state may differ from the event's (design standard 5.14). */
data class ForecastPickupResponse(
    val state: ForecastState,
    val startsAt: Instant,
    val endsAt: Instant?,
    val afterMaintenance: Boolean,
    val jpStartsAt: Instant?,
    val late: Boolean,
    val students: List<ForecastStudentResponse>,
)
