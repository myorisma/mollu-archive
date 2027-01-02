package mollu.archive.ost

import io.swagger.v3.oas.annotations.media.Schema
import mollu.archive.schedule.ScheduleJsonBody
import mollu.archive.tactic.document.CodeValue
import java.time.Instant

// OST menu entry (spec 11.1 "OST menu", 11.2 MO2; plan 2026-12-26-ost-menu 8, 13). The bodies are read by
// the strict schedule mapper (ScheduleJsonBody): unknown fields, missing non-null fields and loose
// coercion are refused. Dates are text, checked by OstDrafts.

/** Where a video is posted: an official channel or MO2, the one unofficial channel allowed (spec 11.2). */
enum class OstChannel(
    override val code: String,
) : CodeValue {
    OFFICIAL("official"),
    MO2("mo2"),
}

/** What a video is: the track itself, or its 1-hour loop, which the daily pick never draws (plan 6). */
enum class OstVideoKind(
    override val code: String,
) : CodeValue {
    TRACK("track"),
    LOOP("loop"),
}

/** The lobby BGM a video plays: 07:00 to 19:00 the day one, 19:00 to 07:00 the night one (plan 7). */
enum class OstBgm(
    override val code: String,
) : CodeValue {
    DAY("day"),
    NIGHT("night"),
}

/** The body of `POST /admin/ost/preview` and `PUT /admin/ost`: one album or one group of songs. */
data class OstDraft(
    /** Our own short name, the draft's key: 1 to 40 of `a-z`, `0-9` and single hyphens, such as `4th-anniv`. */
    val name: String,
    /** Null: a group of songs, such as the character songs, with no names or links. */
    val album: OstAlbumInput?,
    /** In list order, 1 to 100. A save matches the stored tracks by this order. */
    val tracks: List<OstTrackInput>,
) : ScheduleJsonBody

/** An album, or a Korean and a Japanese album that match, as one entry (plan answer 7). */
data class OstAlbumInput(
    /** The Korean album's name; null when only Japan has it. */
    val krName: String?,
    /** The Japanese album's name; null when only Korea has it. */
    val jpName: String?,
    /** The Korean album's links; only with [krName]. */
    val kr: OstLinksInput? = null,
    /** The Japanese album's links; only with [jpName]. */
    val jp: OstLinksInput? = null,
)

/** One country's links (plan answer 8), each `https://` or null when not known. */
data class OstLinksInput(
    val spotify: String?,
    val youtube: String?,
    val allServices: String?,
)

data class OstTrackInput(
    /** 1 to 200 characters. */
    val title: String,
    /** The other country's spelling, where it differs. */
    val otherTitle: String? = null,
    val artist: String? = null,
    /** The number on the Korean album; null where it does not have the track. Only in an album draft. */
    val krNumber: Int? = null,
    /** The number on the Japanese album, as [krNumber]. An album's track has at least one of the two. */
    val jpNumber: Int? = null,
    /** A character song's student. */
    val studentId: Int? = null,
    /** 0 to 5. A track without a playable video is left out of the daily pick (plan 6). */
    val videos: List<OstVideoInput>,
)

data class OstVideoInput(
    /** The 11-character video ID of the YouTube address. */
    val youtubeId: String,
    val channel: OstChannel,
    val kind: OstVideoKind,
    /** A `track` video only; the day one is official (spec 11.2). */
    val bgm: OstBgm? = null,
    /** Whether it played in Korea when checked by hand. */
    val playsInKorea: Boolean,
    /** The day it was checked, `YYYY-MM-DD`. */
    @field:Schema(format = "date", example = "2027-01-03")
    val checkedOn: String,
)

/** The body of the hide and show writes. */
data class OstHiddenRequest(
    val hidden: Boolean,
) : ScheduleJsonBody

data class OstLinksView(
    val spotify: String?,
    val youtube: String?,
    val allServices: String?,
)

data class OstAlbumView(
    val krName: String?,
    val jpName: String?,
    /** Null when no Korean link is known. */
    val kr: OstLinksView?,
    /** Null when no Japanese link is known. */
    val jp: OstLinksView?,
)

data class OstVideoView(
    val id: Long,
    val youtubeId: String,
    val channel: OstChannel,
    val kind: OstVideoKind,
    val bgm: OstBgm?,
    val playsInKorea: Boolean,
    @field:Schema(format = "date")
    val checkedOn: String,
    val hidden: Boolean,
)

data class OstTrackView(
    val id: Long,
    val position: Int,
    val title: String,
    val otherTitle: String?,
    val artist: String?,
    val krNumber: Int?,
    val jpNumber: Int?,
    val studentId: Int?,
    val hidden: Boolean,
    val videos: List<OstVideoView>,
)

/** One saved draft as the admin screen shows it, tracks in list order. */
data class OstGroupView(
    val name: String,
    /** Null for a group of songs. */
    val album: OstAlbumView?,
    val hidden: Boolean,
    val savedAt: Instant,
    val tracks: List<OstTrackView>,
)

data class OstSaveResponse(
    val group: OstGroupView,
    /** Whether a draft of the same name was stored before; its hidden marks and daily rows are kept. */
    val replaced: Boolean,
)

data class OstListResponse(
    /** By name. */
    val groups: List<OstGroupView>,
    /** All of MO2's videos hidden at once (plan 8). */
    val mo2Hidden: Boolean,
)
