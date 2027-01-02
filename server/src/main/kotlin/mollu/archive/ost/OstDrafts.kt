package mollu.archive.ost

import mollu.archive.coupon.Coupons
import mollu.archive.jooq.tables.records.OstGroupsRecord
import mollu.archive.jooq.tables.references.OPERATION_FLAGS
import mollu.archive.jooq.tables.references.OST_GROUPS
import mollu.archive.jooq.tables.references.OST_TRACKS
import mollu.archive.jooq.tables.references.OST_VIDEOS
import mollu.archive.jooq.tables.references.STUDENTS
import mollu.archive.schedule.MainStoryDetails
import mollu.archive.schedule.ScheduleDraftCheck
import mollu.archive.schedule.ScheduleError
import mollu.archive.schedule.ScheduleException
import mollu.archive.schedule.ScheduleProblemCode
import mollu.archive.schedule.ScheduleReason
import mollu.archive.tactic.document.codeValueOf
import org.jooq.Condition
import org.jooq.DSLContext
import org.jooq.impl.DSL
import java.time.Instant
import java.time.ZoneOffset

/**
 * The OST entry (plan 2026-12-26-ost-menu 8): a draft is one album or one group of songs under our own
 * short name. A save of the same name updates it in place: the group by name, its tracks by list
 * position and their videos by video ID, so the hidden marks and the daily rows stay. Tracks past the
 * new list's end and videos the draft no longer names go; their past daily rows stay, with no track.
 */
class OstDrafts(
    private val dsl: DSLContext,
) {
    /** The admin writes, one at a time: the BGM check and the save see the same table. */
    fun lock() {
        dsl.execute("select pg_advisory_xact_lock($LOCK_KEY)")
    }

    /** Every refused field at once, each with its JSON Pointer; nothing is read from the draft loosely. */
    fun check(draft: OstDraft) {
        val errors = mutableListOf<ScheduleError>()

        fun refuse(
            reason: ScheduleReason,
            path: String,
        ) {
            errors += ScheduleError(reason, path)
        }

        fun text(
            value: String?,
            path: String,
        ) {
            if (value != null && !MainStoryDetails.isText(value, MAX_TEXT)) refuse(ScheduleReason.INVALID_TEXT, path)
        }

        if (draft.name.length > MAX_NAME || !NAME.matches(draft.name)) refuse(ScheduleReason.INVALID_VALUE, "/name")
        val album = draft.album
        if (album != null) {
            text(album.krName, "/album/krName")
            text(album.jpName, "/album/jpName")
            if (album.krName == null && album.jpName == null) refuse(ScheduleReason.INVALID_VALUE, "/album")
            val sides = listOf(Triple("kr", album.krName, album.kr), Triple("jp", album.jpName, album.jp))
            for ((side, name, links) in sides) {
                if (links == null) continue
                if (name == null) refuse(ScheduleReason.INVALID_VALUE, "/album/$side")
                val urls =
                    listOf("spotify" to links.spotify, "youtube" to links.youtube, "allServices" to links.allServices)
                for ((field, url) in urls) {
                    if (url != null && !Coupons.isHttps(url)) {
                        refuse(ScheduleReason.INVALID_SOURCE_URL, "/album/$side/$field")
                    }
                }
            }
        }
        if (draft.tracks.isEmpty()) refuse(ScheduleReason.NO_ENTRIES, "/tracks")
        if (draft.tracks.size > MAX_TRACKS) refuse(ScheduleReason.TOO_MANY, "/tracks")

        val studentIds = draft.tracks.mapNotNull { it.studentId }
        val students =
            if (studentIds.isEmpty()) {
                emptySet()
            } else {
                dsl.select(STUDENTS.ID).from(STUDENTS).where(STUDENTS.ID.`in`(studentIds)).fetchSet(STUDENTS.ID)
            }
        val otherBgm =
            dsl
                .select(OST_VIDEOS.BGM)
                .from(OST_VIDEOS)
                .join(OST_TRACKS)
                .on(OST_TRACKS.ID.eq(OST_VIDEOS.TRACK_ID))
                .join(OST_GROUPS)
                .on(OST_GROUPS.ID.eq(OST_TRACKS.GROUP_ID))
                .where(OST_VIDEOS.BGM.isNotNull)
                .and(OST_GROUPS.NAME.ne(draft.name))
                .fetchSet(OST_VIDEOS.BGM)
        val numbers = mapOf("kr" to mutableSetOf<Int>(), "jp" to mutableSetOf())
        val bgm = mutableSetOf<OstBgm>()
        draft.tracks.forEachIndexed { i, track ->
            val at = "/tracks/$i"
            if (!MainStoryDetails.isText(track.title, MAX_TEXT)) refuse(ScheduleReason.INVALID_TEXT, "$at/title")
            text(track.otherTitle, "$at/otherTitle")
            text(track.artist, "$at/artist")
            val sides = listOf(Triple("kr", track.krNumber, album?.krName), Triple("jp", track.jpNumber, album?.jpName))
            for ((side, number, sideName) in sides) {
                val path = "$at/${side}Number"
                when {
                    number == null -> {}
                    sideName == null -> refuse(ScheduleReason.INVALID_VALUE, path)
                    number !in 1..MAX_NUMBER -> refuse(ScheduleReason.NUMBER_OUT_OF_RANGE, path)
                    !numbers.getValue(side).add(number) -> refuse(ScheduleReason.DUPLICATE_ID, path)
                }
            }
            if (album != null && track.krNumber == null && track.jpNumber == null) {
                refuse(ScheduleReason.INVALID_VALUE, "$at/krNumber")
            }
            if (track.studentId != null && track.studentId !in students) {
                refuse(ScheduleReason.UNKNOWN_STUDENT, "$at/studentId")
            }
            if (track.videos.size > MAX_VIDEOS) refuse(ScheduleReason.TOO_MANY, "$at/videos")
            val ids = mutableSetOf<String>()
            track.videos.forEachIndexed { j, video ->
                val vat = "$at/videos/$j"
                when {
                    !YOUTUBE_ID.matches(video.youtubeId) -> refuse(ScheduleReason.INVALID_VALUE, "$vat/youtubeId")
                    !ids.add(video.youtubeId) -> refuse(ScheduleReason.DUPLICATE_ID, "$vat/youtubeId")
                }
                when {
                    video.bgm == null -> {}

                    video.kind != OstVideoKind.TRACK -> refuse(ScheduleReason.INVALID_VALUE, "$vat/bgm")

                    // Of the lobby BGM only the night video may be MO2's (spec 11.2).
                    video.bgm == OstBgm.DAY && video.channel != OstChannel.OFFICIAL -> {
                        refuse(ScheduleReason.INVALID_VALUE, "$vat/bgm")
                    }

                    video.bgm.code in otherBgm || !bgm.add(video.bgm) -> refuse(ScheduleReason.BGM_TAKEN, "$vat/bgm")
                }
                if (ScheduleDraftCheck.parseDate(video.checkedOn) == null) {
                    refuse(ScheduleReason.INVALID_DATE, "$vat/checkedOn")
                }
            }
        }
        if (errors.isNotEmpty()) throw ScheduleException(ScheduleProblemCode.OST_REJECTED, errors)
    }

    /** Stores a checked [draft]; whether one of the same name was stored before. */
    fun save(
        draft: OstDraft,
        now: Instant,
    ): Boolean {
        val album = draft.album
        val stored = dsl.selectFrom(OST_GROUPS).where(OST_GROUPS.NAME.eq(draft.name)).fetchOne()
        val group = stored ?: dsl.newRecord(OST_GROUPS).apply { name = draft.name }
        group.apply {
            this.album = album != null
            krName = album?.krName
            jpName = album?.jpName
            krSpotifyUrl = album?.kr?.spotify
            krYoutubeUrl = album?.kr?.youtube
            krAllServicesUrl = album?.kr?.allServices
            jpSpotifyUrl = album?.jp?.spotify
            jpYoutubeUrl = album?.jp?.youtube
            jpAllServicesUrl = album?.jp?.allServices
            savedAt = now.atOffset(ZoneOffset.UTC)
        }.store()
        val gid = group.id!!

        val tracks = OST_TRACKS.GROUP_ID.eq(gid)
        // The BGM marks are set again below; clearing them first keeps the unique index from seeing a
        // move inside the draft as a second day or night video.
        dsl
            .update(OST_VIDEOS)
            .setNull(OST_VIDEOS.BGM)
            .where(OST_VIDEOS.TRACK_ID.`in`(dsl.select(OST_TRACKS.ID).from(OST_TRACKS).where(tracks)))
            .execute()
        dsl.deleteFrom(OST_TRACKS).where(tracks).and(OST_TRACKS.POSITION.gt(draft.tracks.size)).execute()
        // shortcut: tracks are matched by position. A track inserted mid-list shifts the later tracks'
        // hidden marks and daily rows onto their neighbours; fix such a list by hand (hide again).
        val byPosition = dsl.selectFrom(OST_TRACKS).where(tracks).fetch().associateBy { it.position!! }
        draft.tracks.forEachIndexed { i, input ->
            val track =
                byPosition[i + 1] ?: dsl.newRecord(OST_TRACKS).apply {
                    groupId = gid
                    position = i + 1
                }
            track.apply {
                title = input.title
                otherTitle = input.otherTitle
                artist = input.artist
                krNumber = input.krNumber
                jpNumber = input.jpNumber
                studentId = input.studentId
            }.store()
            val trackId = track.id!!
            dsl
                .deleteFrom(OST_VIDEOS)
                .where(OST_VIDEOS.TRACK_ID.eq(trackId))
                .and(OST_VIDEOS.YOUTUBE_ID.notIn(input.videos.map { it.youtubeId }))
                .execute()
            for (video in input.videos) {
                val checkedOn = ScheduleDraftCheck.parseDate(video.checkedOn)!!
                dsl
                    .insertInto(OST_VIDEOS)
                    .set(OST_VIDEOS.TRACK_ID, trackId)
                    .set(OST_VIDEOS.YOUTUBE_ID, video.youtubeId)
                    .set(OST_VIDEOS.CHANNEL, video.channel.code)
                    .set(OST_VIDEOS.KIND, video.kind.code)
                    .set(OST_VIDEOS.BGM, video.bgm?.code)
                    .set(OST_VIDEOS.PLAYS_IN_KOREA, video.playsInKorea)
                    .set(OST_VIDEOS.CHECKED_ON, checkedOn)
                    .onConflict(OST_VIDEOS.TRACK_ID, OST_VIDEOS.YOUTUBE_ID)
                    .doUpdate()
                    .set(OST_VIDEOS.CHANNEL, video.channel.code)
                    .set(OST_VIDEOS.KIND, video.kind.code)
                    .set(OST_VIDEOS.BGM, video.bgm?.code)
                    .set(OST_VIDEOS.PLAYS_IN_KOREA, video.playsInKorea)
                    .set(OST_VIDEOS.CHECKED_ON, checkedOn)
                    .execute()
            }
        }
        return stored != null
    }

    /** The saved draft of [name]; null when there is none. */
    fun group(name: String): OstGroupView? = views(OST_GROUPS.NAME.eq(name)).firstOrNull()

    /** Every saved draft, by name. */
    fun groups(): List<OstGroupView> = views(DSL.noCondition())

    /** Deletes the draft of [name] with its tracks and videos; false when there is none. */
    fun delete(name: String): Boolean = dsl.deleteFrom(OST_GROUPS).where(OST_GROUPS.NAME.eq(name)).execute() > 0

    fun hideGroup(
        name: String,
        hidden: Boolean,
    ) = found(dsl.update(OST_GROUPS).set(OST_GROUPS.HIDDEN, hidden).where(OST_GROUPS.NAME.eq(name)).execute())

    fun hideTrack(
        id: Long,
        hidden: Boolean,
    ) = found(dsl.update(OST_TRACKS).set(OST_TRACKS.HIDDEN, hidden).where(OST_TRACKS.ID.eq(id)).execute())

    fun hideVideo(
        id: Long,
        hidden: Boolean,
    ) = found(dsl.update(OST_VIDEOS).set(OST_VIDEOS.HIDDEN, hidden).where(OST_VIDEOS.ID.eq(id)).execute())

    fun mo2Hidden(): Boolean = dsl.fetchExists(OPERATION_FLAGS, OPERATION_FLAGS.FLAG.eq(MO2_HIDDEN_FLAG))

    /** All of MO2's videos hidden, or shown again, at once; the videos' own marks are untouched. */
    fun hideMo2(
        hidden: Boolean,
        now: Instant,
    ) {
        if (hidden) {
            dsl
                .insertInto(OPERATION_FLAGS)
                .set(OPERATION_FLAGS.FLAG, MO2_HIDDEN_FLAG)
                .set(OPERATION_FLAGS.SCOPE, "")
                .set(OPERATION_FLAGS.SET_AT, now.atOffset(ZoneOffset.UTC))
                .onConflictDoNothing()
                .execute()
        } else {
            dsl.deleteFrom(OPERATION_FLAGS).where(OPERATION_FLAGS.FLAG.eq(MO2_HIDDEN_FLAG)).execute()
        }
    }

    private fun found(rows: Int) {
        if (rows == 0) throw ScheduleException(ScheduleProblemCode.OST_NOT_FOUND)
    }

    private fun views(which: Condition): List<OstGroupView> {
        val groups = dsl.selectFrom(OST_GROUPS).where(which).orderBy(OST_GROUPS.NAME).fetch()
        if (groups.isEmpty()) return emptyList()
        val tracks =
            dsl
                .selectFrom(OST_TRACKS)
                .where(OST_TRACKS.GROUP_ID.`in`(groups.map { it.id }))
                .orderBy(OST_TRACKS.POSITION)
                .fetch()
        val videos =
            dsl
                .selectFrom(OST_VIDEOS)
                .where(OST_VIDEOS.TRACK_ID.`in`(tracks.map { it.id }))
                .orderBy(OST_VIDEOS.ID)
                .fetch()
                .groupBy { it.trackId!! }
        val byGroup = tracks.groupBy { it.groupId!! }
        return groups.map { group ->
            OstGroupView(
                name = group.name!!,
                album = albumView(group),
                hidden = group.hidden!!,
                savedAt = group.savedAt!!.toInstant(),
                tracks =
                    byGroup[group.id].orEmpty().map { track ->
                        OstTrackView(
                            id = track.id!!,
                            position = track.position!!,
                            title = track.title!!,
                            otherTitle = track.otherTitle,
                            artist = track.artist,
                            krNumber = track.krNumber,
                            jpNumber = track.jpNumber,
                            studentId = track.studentId,
                            hidden = track.hidden!!,
                            videos =
                                videos[track.id].orEmpty().map {
                                    OstVideoView(
                                        id = it.id!!,
                                        youtubeId = it.youtubeId!!,
                                        channel = codeValueOf<OstChannel>(it.channel!!)!!,
                                        kind = codeValueOf<OstVideoKind>(it.kind!!)!!,
                                        bgm = it.bgm?.let { code -> codeValueOf<OstBgm>(code)!! },
                                        playsInKorea = it.playsInKorea!!,
                                        checkedOn = it.checkedOn!!.toString(),
                                        hidden = it.hidden!!,
                                    )
                                },
                        )
                    },
            )
        }
    }

    private fun albumView(group: OstGroupsRecord): OstAlbumView? {
        if (!group.album!!) return null

        fun links(
            spotify: String?,
            youtube: String?,
            allServices: String?,
        ) = if (spotify == null && youtube == null && allServices == null) {
            null
        } else {
            OstLinksView(spotify, youtube, allServices)
        }
        return OstAlbumView(
            group.krName,
            group.jpName,
            links(group.krSpotifyUrl, group.krYoutubeUrl, group.krAllServicesUrl),
            links(group.jpSpotifyUrl, group.jpYoutubeUrl, group.jpAllServicesUrl),
        )
    }

    companion object {
        /** Per schema, as Coupons.LOCK_KEY, so parallel test runs never wait for each other. */
        const val LOCK_KEY = "hashtext('mollu.ost:' || current_schema())"

        /** The operation_flags row that hides all of MO2's videos (V103). */
        const val MO2_HIDDEN_FLAG = "ost_mo2_hidden"

        /** `ost_groups.name` is a varchar(40) (V103 `ost_groups_name_check`). */
        private const val MAX_NAME = 40
        private val NAME = Regex("^[a-z0-9]+(-[a-z0-9]+)*$")

        /** Names, titles and artists are varchar(200). */
        private const val MAX_TEXT = 200

        /** Generous caps (AI pick): the longest album read has 39 tracks. */
        private const val MAX_TRACKS = 100
        private const val MAX_VIDEOS = 5
        private const val MAX_NUMBER = 999

        /** The ID of a YouTube address (V103 `ost_videos_youtube_id_check`). */
        private val YOUTUBE_ID = Regex("^[A-Za-z0-9_-]{11}$")
    }
}
