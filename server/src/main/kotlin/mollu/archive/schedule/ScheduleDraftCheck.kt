package mollu.archive.schedule

import mollu.archive.basedata.ArmorType
import mollu.archive.jooq.tables.references.BOSSES
import mollu.archive.jooq.tables.references.GAME_EVENTS
import mollu.archive.jooq.tables.references.SCHEDULE_OBSERVATIONS
import mollu.archive.jooq.tables.references.STUDENTS
import org.jooq.DSLContext
import java.time.LocalDate
import java.time.OffsetDateTime
import java.time.format.DateTimeFormatter
import java.time.format.DateTimeParseException

private val MINUTES: DateTimeFormatter = DateTimeFormatter.ofPattern("uuuu-MM-dd'T'HH:mmxxx")

/**
 * A stored time as the answers write it: in Korean time, to the minute as the notices write it,
 * `2026-01-02T15:00+09:00`; with the seconds only when it has them.
 */
fun kstText(time: OffsetDateTime): String {
    val korean = time.atZoneSameInstant(KST).toOffsetDateTime()
    val format = if (korean.second == 0 && korean.nano == 0) MINUTES else DateTimeFormatter.ISO_OFFSET_DATE_TIME
    return korean.format(format)
}

/** One entry that passed the check, as it is stored. */
data class CheckedEntry(
    val kind: ScheduleKind,
    val startsAt: OffsetDateTime,
    val endsAt: OffsetDateTime?,
    val afterMaintenance: Boolean,
    val details: ScheduleDetails,
)

/** A draft that passed the check: only these values are stored, never the pasted text (plan 5). */
data class CheckedNotice(
    val sourceUrl: String,
    val noticeDate: LocalDate,
    val region: ScheduleRegion,
    val entries: List<CheckedEntry>,
)

/**
 * The check of a confirmed schedule draft (plan 5, docs/operations/schedule-entry.md), after the
 * strict mapper has read its shape. Every refused field is reported, each with its JSON Pointer,
 * so the admin fixes the draft once.
 *
 * - The notice: the address prefix of its region (`kr` the Korean forum, `jp` the Japanese news
 *   page; a `jp` draft of main story chapters only may name a [UNOFFICIAL_SOURCE_PREFIX] page), its
 *   date, one to [MAX_ENTRIES] entries.
 * - A `jp` entry only of the kinds SchaleDB has no Japan date for: main story, time attack, multi
 *   floor raid, pickup, 리콜렉트·앙코르 (plan 4.8); and 전술 대회, which alone may carry an `anchor`.
 * - Times in Korean time (`+09:00`), the end after the start; only a main story chapter, an event
 *   made permanent, a 전술 대회 season and the other kind may have no end.
 * - Students, bosses and events that exist; a boss that has that content.
 * - A time attack or multi floor raid ID that the record has seen must have the record's kind,
 *   terrain and armor type (the input format: "the check is whether kind, terrain and defense
 *   type are the same"). An ID the record has not seen is taken as it is.
 * - `eventBound: true` needs exactly one event entry in the draft with the same start (plan 4.6).
 */
class ScheduleDraftCheck(
    private val dsl: DSLContext,
) {
    fun check(draft: ScheduleDraft): CheckedNotice {
        val errors = mutableListOf<ScheduleError>()

        fun refuse(
            reason: ScheduleReason,
            path: String,
        ) {
            errors += ScheduleError(reason, path)
        }

        val region = draft.region ?: ScheduleRegion.KR
        // A Japanese main story date no official notice gives may name its wiki page (plan 3 "Unofficial dates").
        val wiki =
            region == ScheduleRegion.JP &&
                draft.entries.all { it is ScheduleEntryInput.MainStory } &&
                isUnofficial(draft.sourceUrl) &&
                draft.sourceUrl.length <= MAX_SOURCE_URL &&
                draft.sourceUrl.none { it.isWhitespace() || it.isISOControl() }
        if (!wiki && !isSourceUrl(draft.sourceUrl, region)) refuse(ScheduleReason.INVALID_SOURCE_URL, "/sourceUrl")
        val noticeDate = parseDate(draft.noticeDate)
        if (noticeDate == null) refuse(ScheduleReason.INVALID_DATE, "/noticeDate")
        if (draft.entries.isEmpty()) refuse(ScheduleReason.NO_ENTRIES, "/entries")
        if (draft.entries.size > MAX_ENTRIES) refuse(ScheduleReason.TOO_MANY, "/entries")

        val known = lookups(draft.entries)
        val starts = draft.entries.map { parseTime(it.startsAt) }
        val checked =
            draft.entries.mapIndexedNotNull { index, entry ->
                val at = "/entries/$index"
                val before = errors.size
                if (region == ScheduleRegion.JP && entry.kind !in JP_KINDS) {
                    refuse(ScheduleReason.KIND_NOT_FOR_REGION, "$at/kind")
                }
                val startsAt = starts[index]
                if (startsAt == null) refuse(ScheduleReason.INVALID_TIME, "$at/startsAt")
                val endsAt =
                    entry.endsAt?.let { text ->
                        parseTime(text).also { if (it == null) refuse(ScheduleReason.INVALID_TIME, "$at/endsAt") }
                    }
                if (entry.endsAt == null && !mayHaveNoEnd(entry)) refuse(ScheduleReason.END_REQUIRED, "$at/endsAt")
                if (startsAt != null && endsAt != null && !endsAt.isAfter(startsAt)) {
                    refuse(ScheduleReason.END_NOT_AFTER_START, "$at/endsAt")
                }
                checkFields(entry, at, region, known, starts, startsAt, ::refuse)
                if (errors.size > before || startsAt == null) return@mapIndexedNotNull null
                CheckedEntry(entry.kind, startsAt, endsAt, entry.afterMaintenance ?: false, details(entry, known))
            }

        if (errors.isNotEmpty()) throw ScheduleException(ScheduleProblemCode.SCHEDULE_REJECTED, errors)
        return CheckedNotice(draft.sourceUrl, noticeDate!!, region, checked)
    }

    private fun checkFields(
        entry: ScheduleEntryInput,
        at: String,
        region: ScheduleRegion,
        known: Known,
        starts: List<OffsetDateTime?>,
        startsAt: OffsetDateTime?,
        refuse: (ScheduleReason, String) -> Unit,
    ) {
        when (entry) {
            is ScheduleEntryInput.MainStory -> {
                if (entry.part !in 1..MAX_CHAPTER_NUMBER) refuse(ScheduleReason.NUMBER_OUT_OF_RANGE, "$at/part")
                if (!MainStoryDetails.isVolume(entry.volume)) refuse(ScheduleReason.INVALID_TEXT, "$at/volume")
                // 0 is a prologue and only a prologue (main story plan 3), so a typo cannot drop the number.
                if (entry.chapter !in 0..MAX_CHAPTER_NUMBER ||
                    (entry.chapter == 0) != (entry.volume == MainStoryDetails.PROLOGUE)
                ) {
                    refuse(ScheduleReason.NUMBER_OUT_OF_RANGE, "$at/chapter")
                }
                val title = MainStoryDetails.MAX_CHAPTER_TITLE
                if (entry.chapterTitle?.let { MainStoryDetails.isText(it, title) } == false) {
                    refuse(ScheduleReason.INVALID_TEXT, "$at/chapterTitle")
                }
                if (entry.volumeOriginal?.let(MainStoryDetails::isVolume) == false) {
                    refuse(ScheduleReason.INVALID_TEXT, "$at/volumeOriginal")
                }
                if (entry.chapterTitleOriginal?.let { MainStoryDetails.isText(it, title) } == false) {
                    refuse(ScheduleReason.INVALID_TEXT, "$at/chapterTitleOriginal")
                }
                if (entry.pictureKey != null && entry.pictureKey !in known.chapterPictures) {
                    refuse(ScheduleReason.UNKNOWN_PICTURE, "$at/pictureKey")
                }
            }

            is ScheduleEntryInput.Event -> {
                val id = entry.eventId
                if (id != null && checkEventId(id, "$at/eventId", known, refuse)) {
                    // A rerun's own ID (10000 + the event ID) names a rerun only.
                    if (id in EventIds.RERUN_IDS && entry.runType != EventRunType.RERUN) {
                        refuse(ScheduleReason.RERUN_ID_NOT_RERUN, "$at/runType")
                    }
                }
            }

            is ScheduleEntryInput.TimeAttack -> {
                val id = entry.timeAttackId
                if (id != null && id <= 0) refuse(ScheduleReason.NUMBER_OUT_OF_RANGE, "$at/timeAttackId")
                if (entry.armorTypes.size != 1) refuse(ScheduleReason.INVALID_VALUE, "$at/armorTypes")
                val seen = id?.let { known.timeAttacks[it] }
                if (seen != null &&
                    (
                        seen.dungeonType != entry.dungeonType || seen.terrain != entry.terrain ||
                            seen.armorTypes != entry.armorTypes
                    )
                ) {
                    refuse(ScheduleReason.DETAILS_MISMATCH, "$at/timeAttackId")
                }
            }

            is ScheduleEntryInput.TotalAssault -> {
                checkBoss(entry.bossKey, ScheduleKind.TOTAL_ASSAULT, "$at/bossKey", known, refuse)
            }

            is ScheduleEntryInput.GrandAssault -> {
                checkBoss(entry.bossKey, ScheduleKind.GRAND_ASSAULT, "$at/bossKey", known, refuse)
                checkArmorTypes(entry.armorTypes, "$at/armorTypes", refuse)
            }

            is ScheduleEntryInput.MultiFloorRaid -> {
                val id = entry.multiFloorRaidId
                if (id != null && id <= 0) refuse(ScheduleReason.NUMBER_OUT_OF_RANGE, "$at/multiFloorRaidId")
                if (entry.armorTypes.size != 1) refuse(ScheduleReason.INVALID_VALUE, "$at/armorTypes")
                val seen = id?.let { known.multiFloorRaids[it] }
                if (seen != null && (seen.terrain != entry.terrain || seen.armorTypes != entry.armorTypes)) {
                    refuse(ScheduleReason.DETAILS_MISMATCH, "$at/multiFloorRaidId")
                }
            }

            is ScheduleEntryInput.Pickup -> {
                checkStudents(entry.studentIds, "$at/studentIds", known, refuse)
                if (entry.eventBound == true && startsAt != null) {
                    val events =
                        known.entries.indices.count { other ->
                            known.entries[other] is ScheduleEntryInput.Event && starts[other]?.isEqual(startsAt) == true
                        }
                    if (events != 1) refuse(ScheduleReason.NO_EVENT_TO_BIND, "$at/eventBound")
                }
            }

            is ScheduleEntryInput.Recollect -> {
                checkStudents(entry.studentIds, "$at/studentIds", known, refuse)
            }

            is ScheduleEntryInput.TacticalChallenge -> {
                if (entry.season <= 0) refuse(ScheduleReason.INVALID_VALUE, "$at/season")
                if (entry.mapKey != null && entry.mapKey !in TacticalChallengeDetails.MAP_KEYS) {
                    refuse(ScheduleReason.INVALID_VALUE, "$at/mapKey")
                } else if (entry.mapKey != null && entry.terrain != null &&
                    entry.terrain != TacticalChallengeDetails.terrainOf(entry.mapKey)
                ) {
                    refuse(ScheduleReason.INVALID_VALUE, "$at/terrain")
                }
                val anchor = entry.anchor
                when {
                    anchor == null -> {}

                    // Only a Japanese season is the basis of a prediction (plan 2026-12-22 3.1).
                    region == ScheduleRegion.KR -> {
                        refuse(ScheduleReason.ANCHOR_NOT_FOR_REGION, "$at/anchor")
                    }

                    (anchor.eventId == null) == (anchor.pickupStudents == null) -> {
                        refuse(ScheduleReason.INVALID_VALUE, "$at/anchor")
                    }

                    anchor.eventId != null -> {
                        checkEventId(anchor.eventId, "$at/anchor/eventId", known, refuse)
                    }

                    else -> {
                        checkStudents(anchor.pickupStudents!!, "$at/anchor/pickupStudents", known, refuse)
                    }
                }
            }

            // The period is the whole window; its end is required by [mayHaveNoEnd].
            is ScheduleEntryInput.Maintenance -> {}

            is ScheduleEntryInput.Campaign -> {
                if (entry.areas.isEmpty()) refuse(ScheduleReason.INVALID_VALUE, "$at/areas")
                val seen = mutableSetOf<CampaignArea>()
                entry.areas.forEachIndexed { i, area ->
                    if (!seen.add(area)) refuse(ScheduleReason.DUPLICATE_ID, "$at/areas/$i")
                }
                if (entry.multiplier !in CampaignDetails.MULTIPLIERS) {
                    refuse(ScheduleReason.NUMBER_OUT_OF_RANGE, "$at/multiplier")
                }
            }

            is ScheduleEntryInput.Other -> {
                val label = entry.label
                val ok =
                    label.isNotBlank() &&
                        label == label.trim() &&
                        // UTF-16 units, as OtherDetails counts them.
                        label.length <= OtherDetails.MAX_LABEL &&
                        label.none { it.isISOControl() }
                if (!ok) refuse(ScheduleReason.INVALID_TEXT, "$at/label")
            }
        }
    }

    /** One or more students, at most [MAX_STUDENTS], distinct and known. */
    private fun checkStudents(
        ids: List<Int>,
        path: String,
        known: Known,
        refuse: (ScheduleReason, String) -> Unit,
    ) {
        if (ids.isEmpty()) refuse(ScheduleReason.INVALID_VALUE, path)
        if (ids.size > MAX_STUDENTS) refuse(ScheduleReason.TOO_MANY, path)
        val seen = mutableSetOf<Int>()
        ids.forEachIndexed { i, id ->
            when {
                id <= 0 -> refuse(ScheduleReason.NUMBER_OUT_OF_RANGE, "$path/$i")
                !seen.add(id) -> refuse(ScheduleReason.DUPLICATE_ID, "$path/$i")
                id !in known.students -> refuse(ScheduleReason.UNKNOWN_STUDENT, "$path/$i")
            }
        }
    }

    /** An event's own ID or a rerun's own ID of a known event; false when refused. */
    private fun checkEventId(
        id: Int,
        path: String,
        known: Known,
        refuse: (ScheduleReason, String) -> Unit,
    ): Boolean {
        if (id !in EventIds.EVENT_IDS && id !in EventIds.RERUN_IDS) {
            refuse(ScheduleReason.NUMBER_OUT_OF_RANGE, path)
            return false
        }
        if (EventIds.eventIdOf(id) !in known.events) refuse(ScheduleReason.UNKNOWN_EVENT, path)
        return true
    }

    private fun checkBoss(
        key: String,
        kind: ScheduleKind,
        path: String,
        known: Known,
        refuse: (ScheduleReason, String) -> Unit,
    ) {
        val boss = known.bosses[key]
        when {
            boss == null -> {
                refuse(ScheduleReason.UNKNOWN_BOSS, path)
            }

            kind == ScheduleKind.TOTAL_ASSAULT && !boss.totalAssault -> {
                refuse(
                    ScheduleReason.CONTENT_NOT_FOR_BOSS,
                    path,
                )
            }

            kind == ScheduleKind.GRAND_ASSAULT && !boss.grandAssault -> {
                refuse(
                    ScheduleReason.CONTENT_NOT_FOR_BOSS,
                    path,
                )
            }
        }
    }

    private fun checkArmorTypes(
        types: List<ArmorType>,
        path: String,
        refuse: (ScheduleReason, String) -> Unit,
    ) {
        if (types.isEmpty()) refuse(ScheduleReason.INVALID_VALUE, path)
        val seen = mutableSetOf<ArmorType>()
        types.forEachIndexed { i, type -> if (!seen.add(type)) refuse(ScheduleReason.DUPLICATE_ID, "$path/$i") }
    }

    /** The details to store. A multi floor raid the record has seen takes the record's boss name. */
    private fun details(
        entry: ScheduleEntryInput,
        known: Known,
    ): ScheduleDetails =
        when (entry) {
            is ScheduleEntryInput.MainStory -> {
                MainStoryDetails(
                    entry.part,
                    entry.volume,
                    entry.chapter,
                    entry.half,
                    entry.chapterTitle,
                    entry.volumeOriginal,
                    entry.chapterTitleOriginal,
                    entry.pictureKey,
                )
            }

            is ScheduleEntryInput.Event -> {
                EventDetails(entry.eventId, entry.runType)
            }

            is ScheduleEntryInput.TimeAttack -> {
                TimeAttackDetails(
                    entry.timeAttackId,
                    entry.dungeonType,
                    entry.terrain,
                    entry.armorTypes,
                    entry.timeAttackId?.let { known.timeAttacks[it] }?.attackType,
                )
            }

            is ScheduleEntryInput.TotalAssault -> {
                TotalAssaultDetails(entry.bossKey, entry.terrain)
            }

            is ScheduleEntryInput.GrandAssault -> {
                GrandAssaultDetails(entry.bossKey, entry.terrain, entry.armorTypes)
            }

            is ScheduleEntryInput.MultiFloorRaid -> {
                val recorded = entry.multiFloorRaidId?.let { known.multiFloorRaids[it] }
                MultiFloorRaidDetails(
                    entry.multiFloorRaidId,
                    entry.terrain,
                    entry.armorTypes,
                    recorded?.bossName,
                    recorded?.bossKey,
                    recorded?.attackType,
                )
            }

            is ScheduleEntryInput.Pickup -> {
                PickupDetails(entry.studentIds, entry.runType, entry.eventBound)
            }

            is ScheduleEntryInput.Recollect -> {
                RecollectDetails(entry.mode, entry.studentIds)
            }

            is ScheduleEntryInput.TacticalChallenge -> {
                TacticalChallengeDetails(entry.season, entry.mapKey, entry.anchor, entry.terrain)
            }

            is ScheduleEntryInput.Maintenance -> {
                MaintenanceDetails
            }

            is ScheduleEntryInput.Campaign -> {
                CampaignDetails(entry.areas, entry.multiplier)
            }

            is ScheduleEntryInput.Other -> {
                OtherDetails(entry.label)
            }
        }

    private data class Boss(
        val totalAssault: Boolean,
        val grandAssault: Boolean,
    )

    /** What the draft points at, read in one go. */
    private class Known(
        val entries: List<ScheduleEntryInput>,
        val students: Set<Int>,
        val bosses: Map<String, Boss>,
        val events: Set<Int>,
        val timeAttacks: Map<Int, TimeAttackDetails>,
        val multiFloorRaids: Map<Int, MultiFloorRaidDetails>,
        /** The uploaded, not taken down main story chapter key art's keys (spec 11.1). */
        val chapterPictures: Set<String>,
    )

    private fun lookups(entries: List<ScheduleEntryInput>): Known {
        val anchors = entries.filterIsInstance<ScheduleEntryInput.TacticalChallenge>().mapNotNull { it.anchor }
        val studentIds =
            (
                entries.filterIsInstance<ScheduleEntryInput.Pickup>().flatMap { it.studentIds } +
                    entries.filterIsInstance<ScheduleEntryInput.Recollect>().flatMap { it.studentIds } +
                    anchors.flatMap { it.pickupStudents.orEmpty() }
            ).toSet()
        val bossKeys =
            entries
                .mapNotNull {
                    when (it) {
                        is ScheduleEntryInput.TotalAssault -> it.bossKey
                        is ScheduleEntryInput.GrandAssault -> it.bossKey
                        else -> null
                    }
                }.toSet()
        val eventIds =
            (
                entries.filterIsInstance<ScheduleEntryInput.Event>().mapNotNull { it.eventId } +
                    anchors.mapNotNull { it.eventId }
            ).filter { it in EventIds.EVENT_IDS || it in EventIds.RERUN_IDS }
                .map(EventIds::eventIdOf)
                .toSet()
        val timeAttackIds = entries.filterIsInstance<ScheduleEntryInput.TimeAttack>().mapNotNull { it.timeAttackId }
        val raidIds = entries.filterIsInstance<ScheduleEntryInput.MultiFloorRaid>().mapNotNull { it.multiFloorRaidId }
        return Known(
            entries = entries,
            students =
                if (studentIds.isEmpty()) {
                    emptySet()
                } else {
                    dsl
                        .select(STUDENTS.ID)
                        .from(STUDENTS)
                        .where(STUDENTS.ID.`in`(studentIds))
                        .fetchSet(STUDENTS.ID)
                        .filterNotNull()
                        .toSet()
                },
            bosses =
                if (bossKeys.isEmpty()) {
                    emptyMap()
                } else {
                    dsl
                        .select(BOSSES.KEY, BOSSES.SUPPORTS_TOTAL_ASSAULT, BOSSES.SUPPORTS_GRAND_ASSAULT)
                        .from(BOSSES)
                        .where(BOSSES.KEY.`in`(bossKeys))
                        .fetch()
                        .associate { it.value1()!! to Boss(it.value2()!!, it.value3()!!) }
                },
            events =
                if (eventIds.isEmpty()) {
                    emptySet()
                } else {
                    dsl
                        .selectDistinct(GAME_EVENTS.EVENT_ID)
                        .from(GAME_EVENTS)
                        .where(GAME_EVENTS.EVENT_ID.`in`(eventIds))
                        .fetchSet(GAME_EVENTS.EVENT_ID)
                        .filterNotNull()
                        .toSet()
                },
            timeAttacks = recorded(ScheduleKind.TIME_ATTACK, timeAttackIds),
            multiFloorRaids = recorded(ScheduleKind.MULTI_FLOOR_RAID, raidIds),
            chapterPictures =
                if (entries.none { it is ScheduleEntryInput.MainStory && it.pictureKey != null }) {
                    emptySet()
                } else {
                    MainStoryPictures.uploaded(dsl).keys
                },
        )
    }

    /**
     * The details the record last saw for each of [ids] of [kind], from either region. A row the
     * strict mapper does not read is passed over.
     */
    @Suppress("UNCHECKED_CAST")
    private fun <T : ScheduleDetails> recorded(
        kind: ScheduleKind,
        ids: List<Int>,
    ): Map<Int, T> {
        if (ids.isEmpty()) return emptyMap()
        val found = mutableMapOf<Int, T>()
        dsl
            .select(SCHEDULE_OBSERVATIONS.SOURCE_ID, SCHEDULE_OBSERVATIONS.DETAILS)
            .from(SCHEDULE_OBSERVATIONS)
            .where(SCHEDULE_OBSERVATIONS.KIND.eq(kind.code))
            .and(SCHEDULE_OBSERVATIONS.SOURCE_ID.`in`(ids.map(Int::toString)))
            .orderBy(SCHEDULE_OBSERVATIONS.OBSERVED_AT.desc(), SCHEDULE_OBSERVATIONS.ID.desc())
            .fetch()
            .forEach { row ->
                val id = row.value1()!!.toInt()
                if (id in found) return@forEach
                val details =
                    try {
                        ScheduleJson.read(kind, row.value2()!!.data())
                    } catch (_: UnreadableDetailsException) {
                        return@forEach
                    }
                found[id] = details as T
            }
        return found
    }

    companion object {
        /** A notice's entries; a notice has 4 to 8 (plan 3.2), a Japan backfill some dozens. */
        const val MAX_ENTRIES = 200

        /** A main story chapter number. */
        const val MAX_CHAPTER_NUMBER = 999

        /** Students of one pickup entry. */
        const val MAX_STUDENTS = 20

        /** `schedule_entries.source_url` is a varchar(500). */
        const val MAX_SOURCE_URL = 500

        /**
         * The notice address prefix per region (plan 5). When the Japanese publisher changes in
         * 2027-01, the `jp` prefix becomes the address the user gives (plan 9).
         */
        val SOURCE_URL_PREFIX: Map<ScheduleRegion, String> =
            mapOf(
                ScheduleRegion.KR to "https://forum.nexon.com/bluearchive/",
                ScheduleRegion.JP to "https://bluearchive.jp/news",
            )

        /**
         * The kinds a `jp` entry may have: those SchaleDB has no Japan date for (plan 4.4, 5; 리콜렉트
         * and 앙코르, 4.8), and
         * 전술 대회, the basis of the Korean next-season prediction (plan 2026-12-22 3.1).
         */
        val JP_KINDS: Set<ScheduleKind> =
            setOf(
                ScheduleKind.MAIN_STORY,
                ScheduleKind.TIME_ATTACK,
                ScheduleKind.MULTI_FLOOR_RAID,
                ScheduleKind.PICKUP,
                ScheduleKind.RECOLLECT,
                ScheduleKind.TACTICAL_CHALLENGE,
            )

        /** Main story plan 3: a Japanese main story date from here is not official; nothing else marks it. */
        const val UNOFFICIAL_SOURCE_PREFIX = "https://namu.wiki/w/"

        fun isUnofficial(url: String): Boolean = url.startsWith(UNOFFICIAL_SOURCE_PREFIX)

        fun isSourceUrl(
            url: String,
            region: ScheduleRegion,
        ): Boolean =
            url.length <= MAX_SOURCE_URL &&
                url.startsWith(SOURCE_URL_PREFIX.getValue(region)) &&
                url.none { it.isWhitespace() || it.isISOControl() }

        /** `YYYY-MM-DD`, a real day. */
        fun parseDate(text: String): LocalDate? =
            try {
                LocalDate.parse(text, DateTimeFormatter.ISO_LOCAL_DATE)
            } catch (_: DateTimeParseException) {
                null
            }

        /** An ISO time with the offset `+09:00`; null for any other text or offset. */
        fun parseTime(text: String): OffsetDateTime? =
            try {
                OffsetDateTime.parse(text, DateTimeFormatter.ISO_OFFSET_DATE_TIME).takeIf { it.offset == KST }
            } catch (_: DateTimeParseException) {
                null
            }

        /** What may have no end (plan 3.1: a main story chapter "and so on"). */
        private fun mayHaveNoEnd(entry: ScheduleEntryInput): Boolean =
            when (entry) {
                is ScheduleEntryInput.MainStory -> true

                is ScheduleEntryInput.Event -> entry.runType == EventRunType.PERMANENT

                is ScheduleEntryInput.Other -> true

                // A season runs until the next one starts (plan 2026-12-22 3.3, user decision).
                is ScheduleEntryInput.TacticalChallenge -> true

                else -> false
            }
    }
}
