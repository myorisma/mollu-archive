package mollu.archive.story

import io.swagger.v3.oas.annotations.media.Schema
import io.swagger.v3.oas.annotations.responses.ApiResponse
import mollu.archive.assets.AssetTakedown
import mollu.archive.assets.AssetsProperties
import mollu.archive.assets.RaidPictureKind
import mollu.archive.assets.StoryPictureKind
import mollu.archive.jooq.tables.references.GAME_EVENTS
import mollu.archive.jooq.tables.references.RAID_PICTURES
import mollu.archive.schedule.ForecastService
import mollu.archive.schedule.ForecastState
import mollu.archive.schedule.MainStoryDetails
import mollu.archive.schedule.MainStoryHalf
import mollu.archive.schedule.MainStoryPictures
import mollu.archive.schedule.ScheduleDraftCheck
import mollu.archive.schedule.ScheduleEntries
import mollu.archive.schedule.ScheduleKind
import mollu.archive.schedule.ScheduleRegion
import org.jooq.DSLContext
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Isolation
import org.springframework.transaction.annotation.Transactional
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RestController
import java.time.Instant
import io.swagger.v3.oas.annotations.media.Content as MediaContent

data class MainStoryResponse(
    /** By 부, from 1. */
    val parts: List<MainStoryPartResponse>,
)

data class MainStoryPartResponse(
    val part: Int,
    /** The checked list's order, then the volumes not in it by earliest date in either server, then label. */
    val volumes: List<MainStoryVolumeResponse>,
)

data class MainStoryVolumeResponse(
    /** The label as entered ("Vol.4 카르바노그의 토끼 편"). */
    val volume: String,
    /** The Japanese original of a provisional [volume]; null when none, or once Korea has any chapter (91.1). */
    val volumeOriginal: String?,
    /** The list's banner; null when the volume has none there, or it is not uploaded or taken down. */
    val bannerUrl: String?,
    /** By number, 전반 before 후반. */
    val chapters: List<MainStoryChapterResponse>,
)

data class MainStoryChapterResponse(
    val chapter: Int,
    /** Null when the chapter is not split. */
    val half: MainStoryHalf?,
    val chapterTitle: String?,
    /** The Japanese original of [chapterTitle]; null when none, or once Korea has the chapter (91.1). */
    val chapterTitleOriginal: String?,
    /** The chapter key art (`stories/main-chapter/`); null when none, not uploaded or taken down. */
    val pictureUrl: String?,
    /** The entered start per server; null where the chapter is not entered. */
    val kr: MainStoryDateResponse?,
    val jp: MainStoryDateResponse?,
    /** The 미래시's Korean date of a chapter with no Korean entry; null when there is none. */
    val krForecast: MainStoryDateResponse?,
    /** The linked events that have opened on some server (links plan 5), by ID; empty when none. */
    val events: List<MainStoryEventResponse>,
    /** The half's Korean episodes, counted within the chapter; null when not split or not in the list yet. */
    val episodes: MainStoryEpisodesResponse?,
)

data class MainStoryEpisodesResponse(
    val from: Int,
    val to: Int,
)

data class MainStoryDateResponse(
    val startsAt: Instant,
)

data class MainStoryEventResponse(
    val eventId: Int,
    /** Null when the event has no name (shown by its number). */
    val name: String?,
)

/** A main story chapter an event links to (`GET /events/{eventId}`, links plan 5). */
data class EventMainStoryChapter(
    val part: Int,
    val volume: String,
    val chapter: Int,
)

/** The 메인 스토리 page (spec 8 "`GET /stories/main` from 2026-12-28"). Anyone may read it. */
@RestController
@RequestMapping("/api/v1")
class MainStoryController(
    private val stories: MainStoryService,
) {
    @GetMapping("/stories/main")
    @ApiResponse(
        responseCode = "200",
        description = "Every entered main story chapter, Korean and Japanese paired, in story order.",
        content = [MediaContent(schema = Schema(implementation = MainStoryResponse::class))],
    )
    fun main(): MainStoryResponse = stories.main(Instant.now())
}

@Service
class MainStoryService(
    private val dsl: DSLContext,
    private val assets: AssetsProperties,
    private val forecasts: ForecastService,
) {
    /** A row of the page: Korean and Japanese entries pair on all four (spec 6.2). */
    private data class Key(
        val part: Int,
        val volume: String,
        val chapter: Int,
        val half: MainStoryHalf?,
    )

    private data class Stored(
        val region: ScheduleRegion,
        val details: MainStoryDetails,
        val startsAt: Instant,
        val sourceUrl: String,
    ) {
        val key get() = Key(details.part, details.volume, details.chapter, details.half)
    }

    // Several statements: one snapshot.
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    fun main(
        now: Instant,
        volumes: List<MainStoryVolume> = MainStoryLists.VOLUMES,
        links: List<MainStoryEventLink> = MainStoryLists.EVENT_LINKS,
        episodes: List<MainStoryEpisodes> = MainStoryLists.EPISODES,
    ): MainStoryResponse {
        val forecast =
            forecasts
                .forecast(now)
                .items
                .filter { it.kind == ScheduleKind.MAIN_STORY && it.state == ForecastState.FORECAST }
                .mapNotNull { item ->
                    val s = item.mainStory ?: return@mapNotNull null
                    // A late forecast's day has passed: the page prints no past 「한국 예상」.
                    val start = item.startsAt?.takeUnless { item.late }
                    item.jpStartsAt?.let { (Key(s.part, s.volume, s.chapter, s.half) to it) to start }
                }.toMap()
        val takenDown =
            AssetTakedown.takenDownOf(
                dsl,
                listOf(RaidPictureKind.MAIN_VOLUME.prefix, StoryPictureKind.MAIN_CHAPTER.prefix),
            )
        val chapterArt =
            if (StoryPictureKind.MAIN_CHAPTER.prefix in takenDown) emptyMap() else MainStoryPictures.uploaded(dsl)
        val banners = if (RaidPictureKind.MAIN_VOLUME.prefix in takenDown) emptyMap() else banners()
        val events = openedEvents(links.map { it.eventId }, now)
        val episodesOf =
            episodes.associate {
                Key(it.part, it.volume, it.chapter, it.half) to MainStoryEpisodesResponse(it.from, it.to)
            }
        val listed = volumes.withIndex().associate { (i, v) -> (v.part to v.volume) to (i to v) }

        fun chapter(
            key: Key,
            rows: List<Stored>,
        ): MainStoryChapterResponse {
            val kr = rows.filter { it.region == ScheduleRegion.KR }.minByOrNull { it.startsAt }
            // An official date wins over a wiki one, however much earlier (spec 11.2).
            val jp =
                rows
                    .filter { it.region == ScheduleRegion.JP }
                    .minWithOrNull(compareBy({ ScheduleDraftCheck.isUnofficial(it.sourceUrl) }, { it.startsAt }))
            val both = listOfNotNull(kr, jp)
            return MainStoryChapterResponse(
                chapter = key.chapter,
                half = key.half,
                chapterTitle = both.firstNotNullOfOrNull { it.details.chapterTitle },
                chapterTitleOriginal = jp?.details?.chapterTitleOriginal?.takeIf { kr == null },
                // Only a chapter key art; an older volume key names none (plan 2).
                pictureUrl = assets.urlOf(both.firstNotNullOfOrNull { it.details.pictureKey?.let(chapterArt::get) }),
                kr = kr?.let { MainStoryDateResponse(it.startsAt) },
                jp = jp?.let { MainStoryDateResponse(it.startsAt) },
                // The forecast of the Japanese entry shown, so a later entry's never stands in for it.
                krForecast =
                    jp
                        ?.takeIf { kr == null }
                        ?.let { forecast[key to it.startsAt] }
                        ?.let(::MainStoryDateResponse),
                events =
                    links
                        .filter { it.part == key.part && it.volume == key.volume && it.chapter == key.chapter }
                        .map { it.eventId }
                        .filter { it in events }
                        .distinct()
                        .sorted()
                        .map { MainStoryEventResponse(it, events[it]) },
                episodes = episodesOf[key],
            )
        }

        class Volume(
            val part: Int,
            val place: Int,
            val earliest: Instant,
            val response: MainStoryVolumeResponse,
        )

        val all =
            entries().groupBy { it.details.part to it.details.volume }.map { (volumeKey, rows) ->
                val place = listed[volumeKey]
                Volume(
                    part = volumeKey.first,
                    place = place?.first ?: Int.MAX_VALUE,
                    earliest = rows.minOf { it.startsAt },
                    response =
                        MainStoryVolumeResponse(
                            volume = volumeKey.second,
                            volumeOriginal =
                                rows
                                    .takeIf { r -> r.none { it.region == ScheduleRegion.KR } }
                                    ?.firstNotNullOfOrNull { it.details.volumeOriginal },
                            bannerUrl = place?.second?.bannerSlug?.let { assets.urlOf(banners[it]) },
                            chapters =
                                rows
                                    .groupBy { it.key }
                                    .toSortedMap(compareBy({ it.chapter }, { it.half?.ordinal ?: -1 }))
                                    .map { (key, group) -> chapter(key, group) },
                        ),
                )
            }
        return MainStoryResponse(
            all
                .sortedWith(compareBy({ it.part }, { it.place }, { it.earliest }, { it.response.volume }))
                .groupBy({ it.part }, { it.response })
                .map { (part, vs) -> MainStoryPartResponse(part, vs) },
        )
    }

    /** The entered chapters [eventId] links to (links plan 5), in the list's order. */
    fun chaptersOf(
        eventId: Int,
        links: List<MainStoryEventLink> = MainStoryLists.EVENT_LINKS,
    ): List<EventMainStoryChapter> {
        val wanted = links.filter { it.eventId == eventId }
        if (wanted.isEmpty()) return emptyList()
        val entered = entries().map { Triple(it.details.part, it.details.volume, it.details.chapter) }.toSet()
        return wanted
            .filter { Triple(it.part, it.volume, it.chapter) in entered }
            .map { EventMainStoryChapter(it.part, it.volume, it.chapter) }
    }

    private fun entries(): List<Stored> =
        ScheduleEntries(dsl).read().mapNotNull { row ->
            (row.details as? MainStoryDetails)?.let { Stored(row.region, it, row.startsAt.toInstant(), row.sourceUrl) }
        }

    /** `main-volume` name to the stored file's key, for the rows not taken down. */
    private fun banners(): Map<String, String> =
        dsl
            .select(RAID_PICTURES.NAME, RAID_PICTURES.STORAGE_KEY)
            .from(RAID_PICTURES)
            .where(RAID_PICTURES.KIND.eq(RaidPictureKind.MAIN_VOLUME.value))
            .and(RAID_PICTURES.TAKEN_DOWN.isFalse)
            .and(RAID_PICTURES.STORAGE_KEY.isNotNull)
            .fetch()
            .associate { it.value1()!! to it.value2()!! }

    /** Those of [ids] with a run started on some server by [now] (11.1), to their name. */
    private fun openedEvents(
        ids: List<Int>,
        now: Instant,
    ): Map<Int, String?> =
        dsl
            .select(GAME_EVENTS.EVENT_ID, GAME_EVENTS.NAME, GAME_EVENTS.JP_STARTS_AT, GAME_EVENTS.GLOBAL_STARTS_AT)
            .from(GAME_EVENTS)
            .where(GAME_EVENTS.EVENT_ID.`in`(ids))
            .fetch()
            .groupBy { it.value1()!! }
            .filterValues { runs ->
                runs.any { r -> listOfNotNull(r.value3(), r.value4()).any { it.toInstant() <= now } }
            }.mapValues { (_, runs) -> runs.firstNotNullOfOrNull { it.value2() } }
}
