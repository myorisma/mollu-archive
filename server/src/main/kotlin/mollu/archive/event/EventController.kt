package mollu.archive.event

import io.swagger.v3.oas.annotations.media.Schema
import io.swagger.v3.oas.annotations.responses.ApiResponse
import mollu.archive.assets.AssetPrefixes
import mollu.archive.assets.AssetTakedown
import mollu.archive.assets.AssetsProperties
import mollu.archive.assets.EventPictureHashes
import mollu.archive.assets.EventPictureKind
import mollu.archive.assets.RaidPictureKind
import mollu.archive.basedata.BaseDataCode
import mollu.archive.basedata.EVENT_STAGES_SCOPE
import mollu.archive.basedata.GAME_TEXT_HIDDEN
import mollu.archive.basedata.Region
import mollu.archive.basedata.Terrain
import mollu.archive.basedata.schaledb.EX_STAGE_LABEL
import mollu.archive.basedata.schaledb.EventStageArmor
import mollu.archive.basedata.schaledb.EventStageKind
import mollu.archive.jooq.tables.records.GameEventsRecord
import mollu.archive.jooq.tables.references.EVENT_BONUS_STUDENTS
import mollu.archive.jooq.tables.references.EVENT_CURRENCIES
import mollu.archive.jooq.tables.references.EVENT_PICTURES
import mollu.archive.jooq.tables.references.EVENT_STAGES
import mollu.archive.jooq.tables.references.EVENT_STAGE_RERUNS
import mollu.archive.jooq.tables.references.GAME_EVENTS
import mollu.archive.jooq.tables.references.OPERATION_FLAGS
import mollu.archive.jooq.tables.references.RAID_PICTURES
import mollu.archive.jooq.tables.references.STUDENTS
import mollu.archive.schedule.EventRunType
import mollu.archive.schedule.ForecastService
import mollu.archive.story.EventMainStoryChapter
import mollu.archive.story.MainStoryService
import org.jooq.DSLContext
import org.springframework.http.HttpStatus
import org.springframework.http.ProblemDetail
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Isolation
import org.springframework.transaction.annotation.Transactional
import org.springframework.web.ErrorResponseException
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PathVariable
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RestController
import java.time.Instant
import java.time.OffsetDateTime
import io.swagger.v3.oas.annotations.media.Content as MediaContent

/** The 이벤트 스토리 (spec 8, S-events; design standard 90). Anyone may read it, signed in or not. */
@RestController
@RequestMapping("/api/v1")
class EventController(
    private val events: EventService,
    private val stages: EventStageService,
) {
    @GetMapping("/events")
    @ApiResponse(
        responseCode = "200",
        description = "Every event opened on some server, with all its runs, newest Korean start first.",
        content = [MediaContent(schema = Schema(implementation = EventListResponse::class))],
    )
    fun list(): EventListResponse = events.list(Instant.now())

    @GetMapping("/events/{eventId}")
    @ApiResponse(
        responseCode = "200",
        description = "One event: the list item plus its currencies' bonus students, its pickups and its stages.",
        content = [MediaContent(schema = Schema(implementation = EventDetailResponse::class))],
    )
    @ApiResponse(
        responseCode = "404",
        description = "`code`: `eventNotFound`.",
        content = [
            MediaContent(
                mediaType = "application/problem+json",
                schema = Schema(implementation = ProblemDetail::class),
            ),
        ],
    )
    fun detail(
        @PathVariable eventId: Int,
    ): EventDetailResponse = events.detail(eventId, Instant.now())

    @GetMapping("/events/{eventId}/stages/{stageId}")
    @ApiResponse(
        responseCode = "200",
        description = "One stage's details: per run, its entry cost, rewards and enemies (spec 7 \"Stage details\").",
        content = [MediaContent(schema = Schema(implementation = EventStageDetailResponse::class))],
    )
    @ApiResponse(
        responseCode = "404",
        description = "`code`: `eventStageNotFound`.",
        content = [
            MediaContent(
                mediaType = "application/problem+json",
                schema = Schema(implementation = ProblemDetail::class),
            ),
        ],
    )
    fun stage(
        @PathVariable eventId: Int,
        @PathVariable stageId: Int,
    ): EventStageDetailResponse = stages.detail(eventId, stageId, Instant.now())
}

data class EventPeriodResponse(
    val startsAt: Instant,
    /** Null for no end. */
    val endsAt: Instant?,
)

/** One run of the event (`game_events`); a region it has not reached is null. */
data class EventRunResponse(
    val runType: EventRunType,
    val global: EventPeriodResponse?,
    val jp: EventPeriodResponse?,
)

data class EventItemResponse(
    /** The base event ID, never SchaleDB's 10000 + ID of a rerun. */
    val eventId: Int,
    /** Null when the event has no name (shown by its number, as on the 미래시). */
    val name: String?,
    /** First, rerun, permanent. */
    val runs: List<EventRunResponse>,
    /** The pictures as on the 미래시 (11.1); null when missing or taken down. */
    val bannerUrl: String?,
    val enterUrl: String?,
    val keyArtUrl: String?,
    /** With [keyArtUrl]: the point kept in view when the list card frames it (90.1), 0–100 from the top. */
    val keyArtFocusY: Int?,
)

data class EventListResponse(
    val events: List<EventItemResponse>,
)

data class EventBonusStudentResponse(
    val studentId: Int,
    /** SchaleDB's value as it is; `bonusBp / 100` is the %. */
    val bonusBp: Int,
)

data class EventCurrencyResponse(
    val itemId: Int,
    /** Null while the names are taken down (11.1): the screen shows "재화 {order}". */
    val name: String?,
    /** The place in item ID order among the event's currencies, from 1. */
    val order: Int,
    /**
     * The list used: `global` when the item has one, else `jp`, without students not out in Korea once a
     * run has started in Korea (before that they stay; the student list's `releasedGlobal` marks them).
     */
    val region: Region,
    /** `rerun` (EventBonusRerun) once a rerun has started in Korea and the item has a rerun list, else `first`. */
    val list: EventRunType,
    /** Bonus high to low, then student ID. */
    val students: List<EventBonusStudentResponse>,
    /**
     * `items/currency/<item ID>.webp` (11.1 "Currency pictures"; banner WebP plan 6.2, converted by
     * `mollu currency-webp`), a fixed key with no row: a file not
     * uploaded yet answers 404 and the screen draws its square. Null while the prefix is taken down or
     * while the event has no Korean run.
     */
    val pictureUrl: String?,
)

data class EventDetailResponse(
    val eventId: Int,
    val name: String?,
    val runs: List<EventRunResponse>,
    val bannerUrl: String?,
    val enterUrl: String?,
    val keyArtUrl: String?,
    /** In item ID order; empty when the event has no bonus list. */
    val currencies: List<EventCurrencyResponse>,
    /** One item per run that has pickups (spec 7), first, rerun, permanent; empty when none. */
    val pickups: List<EventPickupResponse>,
    /** The event's Korean runs the base data lacks ([EventOlderRuns]), oldest first; empty for other events. */
    val olderRuns: List<EventOlderRunResponse>,
    /** 퀘스트 then 챌린지: numbered, Ex, then field stages (spec 7); empty when the event has no stage data. */
    val stages: List<EventStageResponse>,
    /**
     * The rerun's stages differ from the first run's (the 원본 / 복각 switch, design 90.9): some stage is
     * in only one run, or has its own rerun values. False when no stage is in a rerun.
     */
    val rerunDiffers: Boolean,
    /** The entered main story chapters the event's story goes with (links plan 5); empty when none. */
    val mainStoryChapters: List<EventMainStoryChapter>,
    /**
     * The 보물찾기 treasure pictures (spec 8, 11.1), one item per size with a recorded picture, by width then
     * height; empty when the event has none. The web joins each to its preset by the size.
     */
    val treasures: List<EventTreasureResponse>,
)

data class EventTreasureResponse(
    val width: Int,
    val height: Int,
    /** The picture on the board; null while not filled or while the prefix is taken down. */
    val boardUrl: String?,
    /** The small picture for lists; null while not filled or while the prefix is taken down. */
    val iconUrl: String?,
)

/** What a stage's number box reads in place of its number (spec 7, 90.8): 「Ex」 or 「필드」. */
enum class EventStageMark(
    override val code: String,
) : BaseDataCode {
    EX("ex"),
    FIELD("field"),
}

/** One 퀘스트 or 챌린지 (spec 7, 11.1 "Exception: event stage names"). */
data class EventStageResponse(
    /** SchaleDB's stage Id, the row's key. */
    val stageId: Int,
    val kind: EventStageKind,
    /** The Ex stage (`Stage` "EX") or a 필드 탐색 map stage (`Area`); null for a numbered stage. */
    val mark: EventStageMark?,
    /**
     * The order, from 1: `Stage`; an Ex stage takes the highest `Stage` of its kind + 1, a field stage
     * its place among the event's field stages in the file.
     */
    val number: Int,
    /**
     * Null while the names are taken down (`game_text_hidden` `event_stages`): the screen shows
     * "퀘스트 {number}", "챌린지 Ex" or "필드 {number}".
     */
    val name: String?,
    val level: Int,
    val terrain: Terrain,
    /**
     * The enemies' armour types, in SchaleDB's order; empty when the stage lists none. An armour name we
     * have no code for is left out (90.8), the stage stays.
     */
    val armorTypes: List<EventStageArmor>,
    /** The goal (`ChallengeCondition`): seconds and turns; both null when the stage has none. */
    val seconds: Int?,
    val turns: Int?,
    /** The 챌린지 ★ time (spec 7): the stored `StarCondition` `[seconds, 1]`; null on a 퀘스트 and on any other pair. */
    val starSeconds: Int?,
    /** The runs the stage is in (SchaleDB `Versions`): `first`, `rerun` or both, in that order. */
    val runs: List<EventRunType>,
    /**
     * The rerun's own row values (spec 7 "Stage details"; the rows on 복각, design 90.9); null when the stage is
     * in one run only or its rerun differs in none of them.
     */
    val rerun: EventStageRerunResponse?,
)

/** A stage's row values in its rerun, under the same rules as [EventStageResponse]. */
data class EventStageRerunResponse(
    val level: Int,
    val terrain: Terrain,
    val armorTypes: List<EventStageArmor>,
    val seconds: Int?,
    val turns: Int?,
    val starSeconds: Int?,
)

/** [EventStageResponse.starSeconds] from the kind and the stored `star_condition`. */
internal fun starSecondsOf(
    kind: EventStageKind,
    starCondition: List<Int?>?,
): Int? = starCondition?.takeIf { kind == EventStageKind.CHALLENGE }?.let(::starPairSeconds)

/** [EventStageResponse.runs] from `event_stages.in_first` and `in_rerun`. */
internal fun runsOf(
    inFirst: Boolean,
    inRerun: Boolean,
): List<EventRunType> = listOfNotNull(EventRunType.FIRST.takeIf { inFirst }, EventRunType.RERUN.takeIf { inRerun })

/** The seconds of a stored `star_condition` `[seconds, 1]`; null for any other pair. */
internal fun starPairSeconds(starCondition: List<Int?>?): Int? =
    starCondition
        ?.takeIf { it.size == 2 && it[1] == 1 }
        ?.first()
        ?.takeIf { it > 0 }

@Service
class EventService(
    private val dsl: DSLContext,
    private val assets: AssetsProperties,
    forecasts: ForecastService,
    private val mainStory: MainStoryService,
) {
    private val pickups = EventPickups(dsl, forecasts)

    // Several statements: one snapshot, so an import that commits in between cannot mix two runs.
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    fun list(now: Instant): EventListResponse {
        val pictures = Pictures()
        return EventListResponse(
            opened(dsl.selectFrom(GAME_EVENTS).fetch(), now)
                .sortedWith(
                    // By the latest Korean start that has come; not started in Korea yet counts as the newest.
                    compareByDescending<List<GameEventsRecord>> { runs ->
                        runs
                            .mapNotNull { it.globalStartsAt?.takeIf { start -> start.toInstant() <= now } }
                            .maxOrNull() ?: OffsetDateTime.MAX
                    }.thenByDescending { runs -> runs.mapNotNull { it.jpStartsAt }.maxOrNull() }
                        .thenByDescending { it.first().eventId },
                ).map { pictures.item(it) },
        )
    }

    /** One event's runs if one has started on some server by [now], else null (also the screen's address). */
    fun openedRuns(
        eventId: Int,
        now: Instant,
    ): List<GameEventsRecord>? =
        opened(dsl.selectFrom(GAME_EVENTS).where(GAME_EVENTS.EVENT_ID.eq(eventId)).fetch(), now).singleOrNull()

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    fun detail(
        eventId: Int,
        now: Instant,
    ): EventDetailResponse {
        val runs =
            openedRuns(eventId, now)
                ?: throw ErrorResponseException(
                    HttpStatus.NOT_FOUND,
                    ProblemDetail.forStatusAndDetail(HttpStatus.NOT_FOUND, NOT_FOUND_DETAIL).apply {
                        setProperty("code", "eventNotFound")
                    },
                    null,
                )
        val item = Pictures().item(runs)
        // Only currencies of events with a Korean run (11.1 "Currency pictures").
        val pictures =
            runs.any { it.globalStartsAt != null } && !AssetTakedown.isTakenDown(dsl, AssetPrefixes.ITEM_CURRENCY)
        // The rerun list only once a rerun has started in Korea; a Japan-only rerun keeps the first lists.
        val rerun =
            runs.any { run ->
                run.runType == EventRunType.RERUN.code && run.globalStartsAt?.let { it.toInstant() <= now } == true
            }
        // Before any Korean run (the 「예상」 lists) the Jp list keeps the students still to come.
        val startedInKorea = runs.any { run -> run.globalStartsAt?.let { it.toInstant() <= now } == true }
        val releasedGlobal =
            dsl
                .select(STUDENTS.ID)
                .from(STUDENTS)
                .where(STUDENTS.RELEASED_GLOBAL.isTrue)
                .fetch(STUDENTS.ID)
                .toSet()
        val bonuses =
            dsl
                .select(EVENT_BONUS_STUDENTS.asterisk())
                .from(EVENT_BONUS_STUDENTS)
                .join(EVENT_CURRENCIES)
                .on(EVENT_CURRENCIES.ITEM_ID.eq(EVENT_BONUS_STUDENTS.ITEM_ID))
                .where(EVENT_CURRENCIES.EVENT_ID.eq(eventId))
                .fetchInto(EVENT_BONUS_STUDENTS)
                .groupBy { it.itemId!! }
        val currencies =
            dsl
                .selectFrom(EVENT_CURRENCIES)
                .where(EVENT_CURRENCIES.EVENT_ID.eq(eventId))
                .orderBy(EVENT_CURRENCIES.ITEM_ID)
                .fetch()
                .mapIndexed { index, currency ->
                    val rows = bonuses[currency.itemId].orEmpty()
                    val list =
                        if (rerun && rows.any { it.list == EventRunType.RERUN.code }) {
                            EventRunType.RERUN
                        } else {
                            EventRunType.FIRST
                        }
                    val inList = rows.filter { it.list == list.code }
                    val global = inList.filter { it.region == Region.GLOBAL.code }
                    val (region, students) =
                        if (global.isNotEmpty()) {
                            Region.GLOBAL to global
                        } else {
                            Region.JP to
                                inList.filter {
                                    it.region == Region.JP.code && (!startedInKorea || it.studentId in releasedGlobal)
                                }
                        }
                    EventCurrencyResponse(
                        itemId = currency.itemId!!,
                        name = currency.name,
                        order = index + 1,
                        region = region,
                        list = list,
                        students =
                            students
                                .sortedWith(compareBy({ -it.bonusBp!! }, { it.studentId }))
                                .map { EventBonusStudentResponse(it.studentId!!, it.bonusBp!!) },
                        pictureUrl =
                            assets.urlOf("${AssetPrefixes.ITEM_CURRENCY}${currency.itemId}.webp").takeIf { pictures },
                    )
                }
        val (eventPickups, olderRuns) = pickups.of(eventId, runs, now)
        return EventDetailResponse(
            item.eventId,
            item.name,
            item.runs,
            item.bannerUrl,
            item.enterUrl,
            item.keyArtUrl,
            currencies,
            eventPickups,
            olderRuns,
            stages(eventId),
            rerunDiffers(eventId),
            mainStory.chaptersOf(eventId),
            treasures(eventId),
        )
    }

    /** [EventDetailResponse.treasures], from the `treasure` rows named `<eventId>-<w>x<h>-<board|icon>`. */
    private fun treasures(eventId: Int): List<EventTreasureResponse> {
        val served = !AssetTakedown.isTakenDown(dsl, RaidPictureKind.TREASURE.prefix)
        return dsl
            .select(RAID_PICTURES.NAME, RAID_PICTURES.STORAGE_KEY)
            .from(RAID_PICTURES)
            .where(RAID_PICTURES.KIND.eq(RaidPictureKind.TREASURE.value))
            .and(RAID_PICTURES.NAME.startsWith("$eventId-"))
            .and(RAID_PICTURES.TAKEN_DOWN.isFalse)
            .and(RAID_PICTURES.STORAGE_KEY.isNotNull)
            .fetch()
            .mapNotNull { (name, key) ->
                RaidPictureKind.TREASURE_NAME
                    .matchEntire(name!!)
                    ?.destructured
                    ?.let { (_, w, h, which) -> Triple(w.toInt() to h.toInt(), which, key!!) }
            }.groupBy({ it.first }, { it.second to it.third })
            .map { (size, files) ->
                val keys = files.toMap()
                EventTreasureResponse(
                    size.first,
                    size.second,
                    assets.urlOf(keys["board"]).takeIf { served },
                    assets.urlOf(keys["icon"]).takeIf { served },
                )
            }.sortedWith(compareBy({ it.width }, { it.height }))
    }

    /** [EventDetailResponse.rerunDiffers]. */
    private fun rerunDiffers(eventId: Int): Boolean {
        val s = EVENT_STAGES
        val rows =
            dsl
                .select(s.STAGE_ID, s.IN_FIRST, s.IN_RERUN)
                .from(s)
                .where(s.EVENT_ID.eq(eventId))
                .fetch()
        if (rows.none { it[s.IN_RERUN]!! }) return false
        return rows.any { it[s.IN_FIRST] != it[s.IN_RERUN] } ||
            dsl.fetchExists(EVENT_STAGE_RERUNS, EVENT_STAGE_RERUNS.STAGE_ID.`in`(rows.map { it[s.STAGE_ID] }))
    }

    /** The stored stages; no names while `game_text_hidden` `event_stages` is on, before the import clears them. */
    private fun stages(eventId: Int): List<EventStageResponse> {
        val s = EVENT_STAGES
        val hidden =
            dsl.fetchExists(
                OPERATION_FLAGS,
                OPERATION_FLAGS.FLAG.eq(GAME_TEXT_HIDDEN).and(OPERATION_FLAGS.SCOPE.eq(EVENT_STAGES_SCOPE)),
            )
        val reruns =
            dsl
                .select(EVENT_STAGE_RERUNS.asterisk())
                .from(EVENT_STAGE_RERUNS)
                .join(s)
                .on(s.STAGE_ID.eq(EVENT_STAGE_RERUNS.STAGE_ID))
                .where(s.EVENT_ID.eq(eventId))
                .fetchInto(EVENT_STAGE_RERUNS)
                .associateBy { it.stageId!! }
        return dsl
            .selectFrom(s)
            .where(s.EVENT_ID.eq(eventId))
            .fetch()
            .groupBy { it.kind }
            .values
            .flatMap { rows ->
                val (numbered, others) = rows.partition { it.number != null }
                val top = numbered.maxOfOrNull { it.number!! } ?: 0
                val ex = others.filter { it.stageLabel == EX_STAGE_LABEL }.sortedBy { it.stageId }
                val field = others.filter { it.stageLabel == null && it.area != null }.sortedBy { it.stageId }
                numbered.map { it to (null to it.number!!) } +
                    ex.mapIndexed { i, row -> row to (EventStageMark.EX to top + 1 + i) } +
                    field.mapIndexed { i, row -> row to (EventStageMark.FIELD to i + 1) }
            }.mapNotNull { (row, place) ->
                val kind = EventStageKind.fromCode(row.kind!!) ?: return@mapNotNull null
                val field = place.first == EventStageMark.FIELD

                fun values(
                    level: Int,
                    terrain: String,
                    armor: Array<String?>,
                    seconds: Int?,
                    turns: Int?,
                    star: Array<Int?>?,
                ): EventStageRerunResponse? =
                    EventStageRerunResponse(
                        level = level,
                        terrain = Terrain.fromCode(terrain) ?: return null,
                        armorTypes = armor.mapNotNull { it?.let(EventStageArmor::fromCode) },
                        seconds = seconds,
                        turns = turns,
                        // A 필드 stage has no ★ (90.8).
                        starSeconds = starSecondsOf(kind, star?.toList()).takeUnless { field },
                    )
                val own =
                    values(
                        row.level!!,
                        row.terrain!!,
                        row.armorTypes!!,
                        row.challengeSeconds,
                        row.challengeTurns,
                        row.starCondition,
                    ) ?: return@mapNotNull null
                val rerun =
                    reruns[row.stageId]
                        ?.takeIf { row.inFirst!! && row.inRerun!! }
                        ?.let {
                            values(
                                it.level!!,
                                it.terrain!!,
                                it.armorTypes!!,
                                it.challengeSeconds,
                                it.challengeTurns,
                                it.starCondition,
                            )
                        }?.takeUnless { it == own }
                EventStageResponse(
                    stageId = row.stageId!!,
                    kind = kind,
                    mark = place.first,
                    number = place.second,
                    name = row.name.takeUnless { hidden },
                    level = own.level,
                    terrain = own.terrain,
                    armorTypes = own.armorTypes,
                    seconds = own.seconds,
                    turns = own.turns,
                    starSeconds = own.starSeconds,
                    runs = runsOf(row.inFirst!!, row.inRerun!!),
                    rerun = rerun,
                )
                // Numbered, then Ex, then the field stages, each by number.
            }.sortedWith(compareBy({ it.kind.ordinal }, { it.mark?.ordinal ?: -1 }, { it.number }))
    }

    /** The rows by event, only events with a run started on some server by [now] (11.1). */
    private fun opened(
        rows: List<GameEventsRecord>,
        now: Instant,
    ): List<List<GameEventsRecord>> =
        rows
            .groupBy { it.eventId!! }
            .values
            .filter { runs ->
                runs.any { run -> listOfNotNull(run.jpStartsAt, run.globalStartsAt).any { it.toInstant() <= now } }
            }.map { runs -> runs.sortedBy { EventRunType.fromCode(it.runType!!)!!.ordinal } }

    /** The event pictures, read once; as the 미래시 serves them. */
    private inner class Pictures {
        private val takenDown = AssetTakedown.takenDownOf(dsl, EventPictureKind.entries.map { it.prefix })

        /** `(event ID, kind)` to the storage key, for the rows not taken down. */
        private val keys =
            dsl
                .select(EVENT_PICTURES.EVENT_ID, EVENT_PICTURES.KIND, EVENT_PICTURES.STORAGE_KEY)
                .from(EVENT_PICTURES)
                .where(EVENT_PICTURES.TAKEN_DOWN.isFalse.and(EVENT_PICTURES.STORAGE_KEY.isNotNull))
                .fetch()
                .associate { (it.value1()!! to it.value2()!!) to it.value3()!! }

        private fun url(
            eventId: Int,
            kind: EventPictureKind,
        ): String? = if (kind.prefix in takenDown) null else assets.urlOf(keys[eventId to kind.value])

        fun item(runs: List<GameEventsRecord>): EventItemResponse {
            val id = runs.first().eventId!!
            val keyArtUrl = url(id, EventPictureKind.KEY_ART)
            return EventItemResponse(
                eventId = id,
                name = runs.firstNotNullOfOrNull { it.name },
                runs =
                    runs.map {
                        EventRunResponse(
                            EventRunType.fromCode(it.runType!!)!!,
                            period(it, Region.GLOBAL, it.globalStartsAt, it.globalEndsAt),
                            period(it, Region.JP, it.jpStartsAt, it.jpEndsAt),
                        )
                    },
                bannerUrl = url(id, EventPictureKind.BANNER),
                enterUrl = url(id, EventPictureKind.ENTER),
                keyArtUrl = keyArtUrl,
                keyArtFocusY = keyArtUrl?.let { EventPictureHashes.KEY_ART[id]?.focusY ?: 100 },
            )
        }
    }

    /**
     * A region's period of [run]; a stored far-off close reads as no end, and an end the source leaves
     * out comes from [EventReviewedEnds].
     */
    private fun period(
        run: GameEventsRecord,
        region: Region,
        start: OffsetDateTime?,
        end: OffsetDateTime?,
    ) = start?.let {
        val endsAt = EventReviewedEnds.endOf(run.eventId!!, run.runType!!, region, end?.toInstant())
        EventPeriodResponse(it.toInstant(), endsAt)
    }

    private companion object {
        const val NOT_FOUND_DETAIL = "No such event, or it has not opened."
    }
}
