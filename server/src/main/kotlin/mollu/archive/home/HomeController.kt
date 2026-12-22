package mollu.archive.home

import io.swagger.v3.oas.annotations.media.Schema
import io.swagger.v3.oas.annotations.responses.ApiResponse
import mollu.archive.assets.AssetPrefixes
import mollu.archive.assets.AssetTakedown
import mollu.archive.assets.AssetsProperties
import mollu.archive.assets.StoryPictureKind
import mollu.archive.jooq.tables.references.STUDENTS
import mollu.archive.schedule.ForecastState
import mollu.archive.schedule.MainStoryDetails
import mollu.archive.schedule.MainStoryHalf
import mollu.archive.schedule.MainStoryPictures
import mollu.archive.schedule.ScheduleEntries
import mollu.archive.schedule.ScheduleEntryInput
import mollu.archive.schedule.ScheduleNames
import mollu.archive.schedule.ScheduleRegion
import mollu.archive.schedule.TacticalChallengeDetails
import mollu.archive.schedule.UpdateNotices
import mollu.archive.schedule.entryView
import org.jooq.DSLContext
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Isolation
import org.springframework.transaction.annotation.Transactional
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RestController
import java.time.Duration
import java.time.Instant
import java.time.ZoneId
import io.swagger.v3.oas.annotations.media.Content as MediaContent

data class HomeResponse(
    /** The current Korean month's, by day then ID, base forms only (no costume forms). */
    val birthdays: List<HomeBirthday>,
    /** The latest three Korean notices of the confirmed schedule, newest first. */
    val updateNotes: List<HomeUpdateNote>,
    /** The latest three official update notices per server (plan 2026-12-22-home-update-news, 3.3). */
    val updateNews: HomeUpdateNews,
    /** The latest main story chapter per region (spec 8, 11.1 v1.210). */
    val mainStory: HomeMainStory,
    /** The predicted next 전술대항전 season; null when a confirmed one is entered or it cannot be worked out (spec 4.1). */
    val tacticalChallengeNext: HomeTacticalChallengeNext?,
)

data class HomeMainStory(
    val kr: HomeMainStoryChapter?,
    val jp: HomeMainStoryChapter?,
)

data class HomeMainStoryChapter(
    /** The 부, from 1 (spec 8 v1.219). */
    val part: Int,
    /** The volume label as entered ("Vol.4 카르바노그의 토끼 편"). */
    val volume: String,
    val chapter: Int,
    /** Null when the chapter is not split. */
    val half: MainStoryHalf?,
    val chapterTitle: String?,
    /** The Japanese originals of a provisional [volume] and [chapterTitle]; null when there are none. */
    val volumeOriginal: String?,
    val chapterTitleOriginal: String?,
    val startsAt: Instant,
    /** The picture of the entry's `pictureKey`; null when it has none, or it is not uploaded or taken down. */
    val pictureUrl: String?,
)

data class HomeTacticalChallengeNext(
    val season: Int,
    val startsAt: Instant,
    /** Always `forecast`. */
    val state: ForecastState,
)

data class HomeBirthday(
    val id: Int,
    val name: String,
    val month: Int,
    val day: Int,
    /** Null when the picture is missing or taken down, as a pickup student's. */
    val collectionUrl: String?,
    val imageUrl: String?,
)

data class HomeUpdateNews(
    val kr: List<HomeUpdateNewsItem>,
    val jp: List<HomeUpdateNewsItem>,
)

data class HomeUpdateNewsItem(
    /** The official notice title as it is (user decision 2026-12-22). */
    val title: String,
    /** `YYYY-MM-DD`. */
    val noticeDate: String,
    val sourceUrl: String,
)

data class HomeUpdateNote(
    val sourceUrl: String,
    /** `YYYY-MM-DD`. */
    val noticeDate: String,
    /** By start, as the admin schedule view shows them. */
    val entries: List<ScheduleEntryInput>,
    /** What these entries point at, as the admin schedule view resolves it. */
    val names: ScheduleNames,
)

/**
 * `GET /api/v1/home` (spec 8, home plan 7): the home's birthdays, game update notes, latest main
 * story chapters and predicted next 전술대항전 season. The open items come from `GET /forecast`.
 * Anyone may read it, signed in or not.
 */
@RestController
@RequestMapping("/api/v1")
class HomeController(
    private val home: HomeService,
) {
    @GetMapping("/home")
    @ApiResponse(
        responseCode = "200",
        description =
            "This Korean month's birthdays, the latest three Korean schedule notices, the latest three update " +
                "notices per server, the latest main story " +
                "chapter per region and the predicted next 전술대항전 season.",
        content = [MediaContent(schema = Schema(implementation = HomeResponse::class))],
    )
    fun home(): HomeResponse = home.home(Instant.now())
}

@Service
class HomeService(
    private val dsl: DSLContext,
    private val assets: AssetsProperties,
) {
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    fun home(now: Instant): HomeResponse {
        val entries = ScheduleEntries(dsl)
        val rows = entries.read()
        return HomeResponse(
            birthdays(now),
            updateNotes(entries, rows),
            updateNews(),
            mainStory(rows, now),
            tacticalChallengeNext(rows, now),
        )
    }

    /**
     * Home plan 4: the students born in the current Korean month, base forms only. A costume form
     * "이름(옷)" is left out (user 2026-12-18), also when the month has no base form of it.
     */
    private fun birthdays(now: Instant): List<HomeBirthday> {
        val month = now.atZone(KST).monthValue
        val takenDown =
            AssetTakedown.takenDownOf(
                dsl,
                listOf(AssetPrefixes.STUDENT_ICON, AssetPrefixes.STUDENT_COLLECTION),
            )
        return dsl
            .select(STUDENTS.ID, STUDENTS.NAME, STUDENTS.BIRTH_DAY, STUDENTS.IMAGE_KEY, STUDENTS.COLLECTION_KEY)
            .from(STUDENTS)
            .where(STUDENTS.BIRTH_MONTH.eq(month.toShort()))
            .orderBy(STUDENTS.ID)
            .fetch()
            .filterNot { COSTUME.matches(it.value2()!!) }
            .map {
                HomeBirthday(
                    id = it.value1()!!,
                    name = it.value2()!!,
                    month = month,
                    day = it.value3()!!.toInt(),
                    collectionUrl =
                        if (AssetPrefixes.STUDENT_COLLECTION in takenDown) null else assets.urlOf(it.value5()),
                    imageUrl = if (AssetPrefixes.STUDENT_ICON in takenDown) null else assets.urlOf(it.value4()),
                )
            }.sortedWith(compareBy({ it.day }, { it.id }))
    }

    /** Home plan 5.1: the latest three `kr` notices by notice date, each with its entries' names. */
    private fun updateNotes(
        entries: ScheduleEntries,
        rows: List<ScheduleEntries.Stored>,
    ): List<HomeUpdateNote> {
        // Read in notice date order (newest first), then address, then start.
        return rows
            .filter { it.region == ScheduleRegion.KR }
            .groupBy { it.sourceUrl }
            .values
            .take(NOTES)
            .map { rows ->
                HomeUpdateNote(
                    sourceUrl = rows.first().sourceUrl,
                    noticeDate = rows.first().noticeDate.toString(),
                    entries = rows.map { entryView(it.startsAt, it.endsAt, it.afterMaintenance, it.details) },
                    names = entries.names(rows.map { it.details }),
                )
            }
    }

    /** Plan 2026-12-22-home-update-news 3.3: per server the latest [NEWS] by notice date, then the later entered. */
    private fun updateNews(): HomeUpdateNews {
        val notices = UpdateNotices(dsl)

        fun of(region: ScheduleRegion) =
            notices.latest(region, NEWS).map { HomeUpdateNewsItem(it.title, it.noticeDate, it.sourceUrl) }
        return HomeUpdateNews(of(ScheduleRegion.KR), of(ScheduleRegion.JP))
    }

    /**
     * Spec 11.1 "Latest main story": per region the `main_story` entry with the latest start not after
     * [now], a tie going to the higher chapter; the picture of its `pictureKey`.
     */
    private fun mainStory(
        rows: List<ScheduleEntries.Stored>,
        now: Instant,
    ): HomeMainStory {
        val kind = StoryPictureKind.MAIN_CHAPTER
        val takenDown = kind.prefix in AssetTakedown.takenDownOf(dsl, listOf(kind.prefix))
        val pictures = if (takenDown) emptyMap() else MainStoryPictures.uploaded(dsl)

        fun latest(region: ScheduleRegion): HomeMainStoryChapter? =
            rows
                .filter {
                    it.region == region && it.details is MainStoryDetails &&
                        !it.startsAt.toInstant().isAfter(
                            now,
                        )
                }.maxWithOrNull(compareBy({ it.startsAt.toInstant() }, { (it.details as MainStoryDetails).chapter }))
                ?.let {
                    val details = it.details as MainStoryDetails
                    HomeMainStoryChapter(
                        part = details.part,
                        volume = details.volume,
                        chapter = details.chapter,
                        half = details.half,
                        chapterTitle = details.chapterTitle,
                        volumeOriginal = details.volumeOriginal,
                        chapterTitleOriginal = details.chapterTitleOriginal,
                        startsAt = it.startsAt.toInstant(),
                        pictureUrl = assets.urlOf(details.pictureKey?.let { key -> pictures[key] }),
                    )
                }
        return HomeMainStory(latest(ScheduleRegion.KR), latest(ScheduleRegion.JP))
    }

    /**
     * Spec 4.1: no prediction while a confirmed season starts after [now], or with fewer than two
     * confirmed seasons. Otherwise the last start plus the interval between the last two starts, the
     * season after the last; rolled forward by that interval (and one season each time) until it is
     * after [now], so it is never a past date (AI pick, 2026-12-18).
     */
    private fun tacticalChallengeNext(
        rows: List<ScheduleEntries.Stored>,
        now: Instant,
    ): HomeTacticalChallengeNext? {
        val seasons =
            rows
                .filter { it.region == ScheduleRegion.KR && it.details is TacticalChallengeDetails }
                .map { (it.details as TacticalChallengeDetails).season to it.startsAt.toInstant() }
                .sortedBy { it.second }
                .distinctBy { it.first }
        if (seasons.size < 2 || seasons.last().second.isAfter(now)) return null
        val (lastSeason, lastStart) = seasons.last()
        val interval = Duration.between(seasons[seasons.size - 2].second, lastStart)
        if (interval <= Duration.ZERO) return null
        val behind = Duration.between(lastStart + interval, now)
        val steps = if (behind.isNegative) 0L else behind.dividedBy(interval) + 1
        return HomeTacticalChallengeNext(
            season = lastSeason + 1 + steps.toInt(),
            startsAt = lastStart + interval.multipliedBy(1 + steps),
            state = ForecastState.FORECAST,
        )
    }

    companion object {
        private val KST: ZoneId = ZoneId.of("Asia/Seoul")
        private const val NOTES = 3
        private const val NEWS = 3
        private val COSTUME = Regex("""^(.+)\((.+)\)$""")
    }
}
