package mollu.archive.schedule

import io.swagger.v3.oas.annotations.media.Schema
import io.swagger.v3.oas.annotations.responses.ApiResponse
import mollu.archive.assets.AssetPrefixes
import mollu.archive.assets.AssetTakedown
import mollu.archive.assets.AssetsProperties
import mollu.archive.jooq.tables.references.BOSSES
import mollu.archive.jooq.tables.references.EVENT_PICTURES
import mollu.archive.jooq.tables.references.STUDENTS
import org.jooq.DSLContext
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Isolation
import org.springframework.transaction.annotation.Transactional
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RestController
import java.time.Instant
import io.swagger.v3.oas.annotations.media.Content as MediaContent

/** `GET /api/v1/forecast` (spec 8): the 미래시. Anyone may read it, signed in or not. */
@RestController
@RequestMapping("/api/v1")
class ForecastController(
    private val forecasts: ForecastService,
) {
    @GetMapping("/forecast")
    @ApiResponse(
        responseCode = "200",
        description = "What is open in Korea now and what comes next, grouped at request time in KST.",
        content = [MediaContent(schema = Schema(implementation = ForecastResponse::class))],
    )
    fun forecast(): ForecastResponse = forecasts.forecast(Instant.now())
}

/** Reads the schedule, works the forecast out ([ForecastCalculator]) and adds names and pictures. */
@Service
class ForecastService(
    private val dsl: DSLContext,
    private val assets: AssetsProperties,
) {
    // Many statements: one snapshot, so an import that commits in between cannot mix two days.
    // Read-only REPEATABLE READ never fails to serialize.
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    fun forecast(now: Instant): ForecastResponse {
        val source = ForecastSource(dsl)
        val result = ForecastCalculator(source.read(now)).calculate()
        val pictures = Pictures(source.eventNames())
        return ForecastResponse(
            lastImportAt = source.lastImportAt(),
            collectingSince = result.collectingSince,
            hiddenKinds = result.hiddenKinds,
            items = result.items.map { pictures.item(it) },
        )
    }

    /** Names and picture addresses for the response, each table read once. */
    private inner class Pictures(
        private val eventNames: Map<Int, String?>,
    ) {
        private val takenDown =
            AssetTakedown.takenDownOf(
                dsl,
                listOf(AssetPrefixes.STUDENT_ICON, AssetPrefixes.STUDENT_COLLECTION, EVENT_BANNER, EVENT_ENTER),
            )

        private val students =
            dsl
                .select(STUDENTS.ID, STUDENTS.NAME, STUDENTS.IMAGE_KEY, STUDENTS.COLLECTION_KEY)
                .from(STUDENTS)
                .fetch()
                .associateBy { it.value1()!! }

        private val bossNames =
            dsl
                .select(BOSSES.KEY, BOSSES.NAME)
                .from(BOSSES)
                .fetch()
                .associate { it.value1()!! to it.value2()!! }

        /** `(event ID, kind)` to the storage key, for the rows not taken down. */
        private val eventPictures =
            dsl
                .select(EVENT_PICTURES.EVENT_ID, EVENT_PICTURES.KIND, EVENT_PICTURES.STORAGE_KEY)
                .from(EVENT_PICTURES)
                .where(EVENT_PICTURES.TAKEN_DOWN.isFalse.and(EVENT_PICTURES.STORAGE_KEY.isNotNull))
                .fetch()
                .associate { (it.value1()!! to it.value2()!!) to it.value3()!! }

        fun item(item: ForecastItem): ForecastItemResponse {
            val details = item.details
            return ForecastItemResponse(
                group = item.group,
                state = item.state,
                kind = item.kind,
                startsAt = item.span?.start,
                endsAt = item.span?.end,
                afterMaintenance = item.afterMaintenance,
                jpStartsAt = item.jpStart,
                late = item.late,
                event = (details as? EventDetails)?.let { event(it) },
                assault =
                    when (details) {
                        is TotalAssaultDetails -> {
                            ForecastAssaultResponse(
                                details.bossKey,
                                bossNames[details.bossKey],
                                details.terrain,
                                emptyList(),
                            )
                        }

                        is GrandAssaultDetails -> {
                            ForecastAssaultResponse(
                                details.bossKey,
                                bossNames[details.bossKey],
                                details.terrain,
                                details.armorTypes,
                            )
                        }

                        else -> {
                            null
                        }
                    },
                timeAttack =
                    (details as? TimeAttackDetails)?.let {
                        ForecastTimeAttackResponse(it.timeAttackId, it.dungeonType, it.terrain, it.armorTypes)
                    },
                multiFloorRaid =
                    (details as? MultiFloorRaidDetails)?.let {
                        ForecastMultiFloorRaidResponse(it.multiFloorRaidId, it.bossName, it.terrain, it.armorTypes)
                    },
                mainStory = (details as? MainStoryDetails)?.let { ForecastMainStoryResponse(it.volume, it.chapter) },
                label = (details as? OtherDetails)?.label,
                students = item.students.map { student(it) },
                pickups =
                    item.pickups.map { p ->
                        ForecastPickupResponse(
                            state = p.state,
                            startsAt = p.span.start,
                            endsAt = p.span.end,
                            afterMaintenance = p.afterMaintenance,
                            jpStartsAt = p.jpStart,
                            late = p.late,
                            students = p.students.map { student(it) },
                        )
                    },
            )
        }

        private fun event(details: EventDetails): ForecastEventResponse {
            val id = details.eventId
            val pictureId = id?.let { pictureEventId(it) }
            return ForecastEventResponse(
                eventId = id,
                runType = details.runType,
                name = id?.let { eventNames[it] ?: eventNames[pictureId] },
                bannerUrl = pictureId?.let { picture(it, BANNER, EVENT_BANNER) },
                enterUrl = pictureId?.let { picture(it, ENTER, EVENT_ENTER) },
            )
        }

        private fun picture(
            eventId: Int,
            kind: String,
            prefix: String,
        ): String? = if (prefix in takenDown) null else assets.urlOf(eventPictures[eventId to kind])

        private fun student(student: PickupStudent): ForecastStudentResponse {
            val row = students[student.studentId]
            return ForecastStudentResponse(
                id = student.studentId,
                name = row?.value2(),
                runType = student.runType,
                collectionUrl =
                    if (AssetPrefixes.STUDENT_COLLECTION in takenDown) null else assets.urlOf(row?.value4()),
                imageUrl = if (AssetPrefixes.STUDENT_ICON in takenDown) null else assets.urlOf(row?.value3()),
            )
        }
    }

    companion object {
        /** The event picture prefixes (spec 11.1 "미래시 event pictures"). */
        const val EVENT_BANNER = "events/banner/"
        const val EVENT_ENTER = "events/enter/"

        /** `event_pictures.kind`. */
        private const val BANNER = "banner"
        private const val ENTER = "enter"

        /**
         * A rerun's own ID is 10000 + the event ID (plan section 5); its pictures are the event's.
         * The import never stores such an ID (`game_events` keeps a rerun as the event ID with run
         * type `rerun`). It reaches us only through a confirmed entry's `eventId`, written from
         * SchaleDB's list of open events, which names a rerun this way (10844 for event 844).
         */
        private const val RERUN_ID_OFFSET = 10000

        /** The event ID `event_pictures` keeps [eventId]'s pictures under: 10844 → 844. */
        fun pictureEventId(eventId: Int): Int = if (eventId > RERUN_ID_OFFSET) eventId - RERUN_ID_OFFSET else eventId
    }
}
