package mollu.archive.home

import io.swagger.v3.oas.annotations.media.Schema
import io.swagger.v3.oas.annotations.responses.ApiResponse
import mollu.archive.assets.AssetPrefixes
import mollu.archive.assets.AssetTakedown
import mollu.archive.assets.AssetsProperties
import mollu.archive.assets.StoryPictureKind
import mollu.archive.jooq.tables.references.STUDENTS
import mollu.archive.schedule.CampaignArea
import mollu.archive.schedule.CampaignDetails
import mollu.archive.schedule.ForecastCalculator
import mollu.archive.schedule.ForecastSource
import mollu.archive.schedule.ForecastState
import mollu.archive.schedule.MainStoryDetails
import mollu.archive.schedule.MainStoryHalf
import mollu.archive.schedule.MainStoryPictures
import mollu.archive.schedule.PickupDetails
import mollu.archive.schedule.ScheduleEntries
import mollu.archive.schedule.ScheduleEntryInput
import mollu.archive.schedule.ScheduleKind
import mollu.archive.schedule.ScheduleNames
import mollu.archive.schedule.ScheduleRegion
import mollu.archive.schedule.TacticalChallengeDetails
import mollu.archive.schedule.UpdateNoticeView
import mollu.archive.schedule.UpdateNotices
import mollu.archive.schedule.entryView
import org.jooq.DSLContext
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Isolation
import org.springframework.transaction.annotation.Transactional
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RestController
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
    /**
     * The predicted next 전술 대회 season, from the Japanese season's anchor (plan 2026-12-22 3.2);
     * null when a confirmed one is to start or it cannot be worked out.
     */
    val tacticalChallengeNext: HomeTacticalChallengeNext?,
    /** The official X and YouTube marks of 공식 링크 (spec 8, design standard 74.2). */
    val officialMarks: HomeOfficialMarks,
    /**
     * The 캠페인 panel (spec 4.1 v1.283): the running campaigns, ending soonest first, then those
     * that start next, together at the same time; empty when there are none.
     */
    val campaigns: List<HomeCampaign>,
)

data class HomeCampaign(
    /** One or more, in the notice's order. */
    val areas: List<CampaignArea>,
    /** 2 to 9. */
    val multiplier: Int,
    val startsAt: Instant,
    val endsAt: Instant,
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
    /**
     * The schedule entries saved under the same address and region, by start, as the admin
     * schedule view shows them (plan 5.1); empty for a notice without any and for every `jp` item.
     */
    val entries: List<ScheduleEntryInput>,
    /** What [entries] point at, as the admin schedule view resolves it. */
    val names: ScheduleNames,
    /** The faces of the students [entries] pick up, for the face chips (design 71.6). */
    val faces: List<HomeStudentFace>,
)

data class HomeStudentFace(
    val id: Int,
    /** Null when the icon is missing or taken down; the chip keeps its circle and the name. */
    val imageUrl: String?,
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
 * story chapters and predicted next 전술 대회 season. The open items come from `GET /forecast`.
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
                "chapter per region, the predicted next 전술 대회 season and the running and next campaigns.",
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
            updateNews(entries, rows),
            mainStory(rows, now),
            tacticalChallengeNext(now),
            officialMarks(dsl, assets),
            campaigns(rows, now),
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
        // Read in notice date order (newest first), then address, then start. Campaign rows are left
        // out: the field only finds the maintenance notice, and a campaign notice never is one.
        return rows
            .filter { it.region == ScheduleRegion.KR && it.details !is CampaignDetails }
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

    /**
     * Plan 2026-12-22-home-update-news 3.3: per server the latest [NEWS] by notice date, then the later
     * entered. Each Korean notice carries the schedule entries saved under its address (plan 5.1);
     * Japanese ones stay titles only.
     */
    private fun updateNews(
        entries: ScheduleEntries,
        rows: List<ScheduleEntries.Stored>,
    ): HomeUpdateNews {
        val notices = UpdateNotices(dsl)
        val kr =
            notices.latest(ScheduleRegion.KR, NEWS).map { notice ->
                updateNewsItem(
                    notice,
                    rows.filter { it.region == ScheduleRegion.KR && it.sourceUrl == notice.sourceUrl },
                    entries,
                )
            }
        val jp = notices.latest(ScheduleRegion.JP, NEWS).map { updateNewsItem(it, emptyList(), entries) }
        return HomeUpdateNews(kr, jp)
    }

    /** [notice] with [linked], its entries in start order (the order [ScheduleEntries.read] gives). */
    private fun updateNewsItem(
        notice: UpdateNoticeView,
        linked: List<ScheduleEntries.Stored>,
        entries: ScheduleEntries,
    ) = HomeUpdateNewsItem(
        title = notice.title,
        noticeDate = notice.noticeDate,
        sourceUrl = notice.sourceUrl,
        entries = linked.map { entryView(it.startsAt, it.endsAt, it.afterMaintenance, it.details) },
        names = entries.names(linked.map { it.details }),
        faces = faces(linked.flatMap { (it.details as? PickupDetails)?.studentIds.orEmpty() }.distinct()),
    )

    /** The icons of [ids], in that order, as the birthdays' (none while the icons are taken down). */
    private fun faces(ids: List<Int>): List<HomeStudentFace> {
        if (ids.isEmpty()) return emptyList()
        val takenDown = AssetPrefixes.STUDENT_ICON in AssetTakedown.takenDownOf(dsl, listOf(AssetPrefixes.STUDENT_ICON))
        val keys =
            dsl
                .select(STUDENTS.ID, STUDENTS.IMAGE_KEY)
                .from(STUDENTS)
                .where(STUDENTS.ID.`in`(ids))
                .fetch()
                .associate { it.value1()!! to it.value2() }
        return ids.filter { it in keys }.map { HomeStudentFace(it, if (takenDown) null else assets.urlOf(keys[it])) }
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
     * The 미래시's predicted next 전술 대회 season (plan 2026-12-22-tactical-challenge-jp-forecast
     * 3.2): from the Japanese season's anchor, never the interval of the Korean seasons. Null when
     * the 미래시 has none.
     */
    private fun tacticalChallengeNext(now: Instant): HomeTacticalChallengeNext? {
        val item =
            ForecastCalculator(ForecastSource(dsl).read(now))
                .calculate()
                .items
                .firstOrNull { it.kind == ScheduleKind.TACTICAL_CHALLENGE && it.state == ForecastState.FORECAST }
                ?: return null
        return HomeTacticalChallengeNext(
            season = (item.details as TacticalChallengeDetails).season,
            startsAt = item.span!!.start,
            state = ForecastState.FORECAST,
        )
    }

    /**
     * Spec 4.1 v1.283: the Korean campaigns running at [now] (start not after it, end after it),
     * ending soonest first, then every campaign of the next start, ending soonest first.
     */
    private fun campaigns(
        rows: List<ScheduleEntries.Stored>,
        now: Instant,
    ): List<HomeCampaign> {
        val all = rows.filter { it.region == ScheduleRegion.KR && it.details is CampaignDetails && it.endsAt != null }
        val running =
            all.filter { !it.startsAt.toInstant().isAfter(now) && it.endsAt!!.toInstant().isAfter(now) }
        val next = all.filter { it.startsAt.toInstant().isAfter(now) }.minOfOrNull { it.startsAt.toInstant() }
        val upcoming = all.filter { it.startsAt.toInstant() == next }
        val order = compareBy<ScheduleEntries.Stored>({ it.endsAt!!.toInstant() }, { it.startsAt.toInstant() })
        return (running.sortedWith(order) + upcoming.sortedWith(order)).map {
            val details = it.details as CampaignDetails
            HomeCampaign(details.areas, details.multiplier, it.startsAt.toInstant(), it.endsAt!!.toInstant())
        }
    }

    companion object {
        private val KST: ZoneId = ZoneId.of("Asia/Seoul")
        private const val NOTES = 3
        private const val NEWS = 3
        private val COSTUME = Regex("""^(.+)\((.+)\)$""")
    }
}
