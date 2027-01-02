package mollu.archive.story

import mollu.archive.assets.RaidPictureHashes
import mollu.archive.schedule.MainStoryDetails
import mollu.archive.schedule.MainStoryHalf
import org.jooq.DSLContext
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.get
import java.time.Instant
import java.time.LocalDateTime
import java.time.ZoneOffset
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** `GET /api/v1/stories/main` (spec 8 "`GET /stories/main` from 2026-12-28"), made-up volumes and notices only. */
@SpringBootTest
@AutoConfigureMockMvc
class MainStoryApiTest {
    @Autowired
    lateinit var dsl: DSLContext

    @Autowired
    lateinit var stories: MainStoryService

    @Autowired
    lateinit var mockMvc: MockMvc

    private val now = Instant.parse("2026-12-15T03:00:00Z")

    @BeforeEach
    fun data() {
        dsl.execute(
            "truncate table schedule_entries, schedule_observations, forecast_baselines, import_runs, game_events, " +
                "operation_flags, raid_pictures, story_pictures restart identity cascade",
        )
    }

    @Test
    fun `a Korean and a Japanese entry of the same chapter are one row with both dates`() {
        entry("kr", "thread=1", 2, "Vol.1 시험 편", 1, "2026-10-01T11:00", more = """, "chapterTitle": "가짜 제목"""")
        entry("jp", "1", 2, "Vol.1 시험 편", 1, "2026-07-01T11:00", more = """, "chapterTitleOriginal": "仮の題"""")
        // The same chapter split on one server only does not pair (spec 6.2).
        entry("kr", "thread=2", 2, "Vol.1 시험 편", 2, "2026-11-01T11:00", half = "first")
        entry("jp", "2", 2, "Vol.1 시험 편", 2, "2026-08-01T11:00")

        val chapters =
            stories
                .main(now)
                .parts
                .single()
                .volumes
                .single()
                .chapters
        assertEquals(listOf(1 to null, 2 to null, 2 to MainStoryHalf.FIRST), chapters.map { it.chapter to it.half })
        val first = chapters[0]
        assertEquals(kst("2026-10-01T11:00"), first.kr?.startsAt)
        assertEquals(kst("2026-07-01T11:00"), first.jp?.startsAt)
        assertEquals("가짜 제목", first.chapterTitle)
        assertNull(first.chapterTitleOriginal)
        assertNull(first.krForecast)
        assertNull(chapters[1].kr)
        assertNull(chapters[2].jp)
    }

    @Test
    fun `a Japan-only chapter carries the 미래시's Korean forecast, the earliest entry's`() {
        // One pair gives the lag: 44 days 5 hours.
        entry("kr", "thread=1", 2, "Vol.1 시험 편", 1, "2026-08-14T16:00")
        entry("jp", "1", 2, "Vol.1 시험 편", 1, "2026-07-01T11:00")
        // Chapter 2 entered twice in Japan: the earlier start is the chapter's, for both dates.
        entry("jp", "3", 2, "Vol.1 시험 편", 2, "2026-12-12T11:00")
        entry("jp", "2", 2, "Vol.1 시험 편", 2, "2026-12-10T11:00")

        val chapter =
            stories
                .main(now)
                .parts
                .single()
                .volumes
                .single()
                .chapters[1]
        assertNull(chapter.kr)
        assertEquals(kst("2026-12-10T11:00"), chapter.jp?.startsAt)
        assertEquals(kst("2027-01-23T16:00"), chapter.krForecast?.startsAt)
    }

    @Test
    fun `a forecast whose day has passed is left out`() {
        entry("kr", "thread=1", 2, "Vol.1 시험 편", 1, "2026-08-14T16:00")
        entry("jp", "1", 2, "Vol.1 시험 편", 1, "2026-07-01T11:00")
        // Forecast for 2026-12-08 16:00, a week before now: the 미래시 still shows it, late.
        entry("jp", "2", 2, "Vol.1 시험 편", 2, "2026-10-25T11:00")

        val chapter =
            stories
                .main(now)
                .parts
                .single()
                .volumes
                .single()
                .chapters[1]
        assertEquals(kst("2026-10-25T11:00"), chapter.jp?.startsAt)
        assertNull(chapter.krForecast)
    }

    @Test
    fun `the forecast is the shown Japanese entry's, not a later entry's`() {
        entry("kr", "thread=1", 2, "Vol.1 시험 편", 1, "2026-08-14T16:00")
        entry("jp", "1", 2, "Vol.1 시험 편", 1, "2026-07-01T11:00")
        // The earlier entry's forecast (2026-12-08) has passed; the later one's (2027-01-23) has not.
        entry("jp", "2", 2, "Vol.1 시험 편", 2, "2026-10-25T11:00")
        entry("jp", "3", 2, "Vol.1 시험 편", 2, "2026-12-10T11:00")

        val chapter =
            stories
                .main(now)
                .parts
                .single()
                .volumes
                .single()
                .chapters[1]
        assertEquals(kst("2026-10-25T11:00"), chapter.jp?.startsAt)
        assertNull(chapter.krForecast)
    }

    @Test
    fun `the Korean entry's title and key art win over the Japanese`() {
        val kr = """, "chapterTitle": "한국 제목", "pictureKey": "stories/main-chapter/kr-p2-vol1-test-c1""""
        val jp = """, "chapterTitle": "일본 제목", "pictureKey": "stories/main-chapter/jp-p2-vol1-test-c1""""
        entry("jp", "1", 2, "Vol.1 시험 편", 1, "2026-07-01T11:00", more = jp)
        entry("kr", "thread=1", 2, "Vol.1 시험 편", 1, "2026-10-01T11:00", more = kr)
        chapterPicture("kr-p2-vol1-test-c1")
        chapterPicture("jp-p2-vol1-test-c1")

        val chapter =
            stories
                .main(now)
                .parts
                .single()
                .volumes
                .single()
                .chapters
                .single()
        assertEquals("한국 제목", chapter.chapterTitle)
        assertEquals("/images/stories/main-chapter/kr-p2-vol1-test-c1-0123456789ab.webp", chapter.pictureUrl)
    }

    /** Design 91.1: a chapter's original only until Korea has it; a volume's only until Korea has any chapter. */
    @Test
    fun `the Japanese originals go once Korea has the chapter`() {
        val originals = """, "volumeOriginal": "テスト編", "chapterTitleOriginal": "仮の題""""
        entry("jp", "1", 2, "Vol.1 시험 편", 1, "2026-07-01T11:00", more = originals)
        entry("kr", "thread=1", 2, "Vol.1 시험 편", 1, "2026-10-01T11:00", more = originals)
        entry("jp", "2", 2, "Vol.1 시험 편", 2, "2026-08-01T11:00", more = originals)
        entry("jp", "3", 2, "Vol.2 시험 편", 1, "2026-09-01T11:00", more = originals)

        val (released, japanOnly) =
            stories
                .main(now)
                .parts
                .single()
                .volumes
        assertNull(released.volumeOriginal)
        assertEquals(listOf(null, "仮の題"), released.chapters.map { it.chapterTitleOriginal })
        assertEquals("テスト編", japanOnly.volumeOriginal)
        assertEquals("仮の題", japanOnly.chapters.single().chapterTitleOriginal)
    }

    @Test
    fun `listed volumes follow the list, the rest of a part by earliest date then label`() {
        entry("kr", "thread=1", 1, "Vol.2 둘째 편", 1, "2026-01-01T11:00")
        entry("kr", "thread=2", 1, "Vol.1 첫째 편", 1, "2026-02-01T11:00")
        entry("kr", "thread=3", 1, "Ex. 외전 편", 1, "2025-12-01T11:00")
        // Not listed: after the listed ones of its part, by the earlier of either server's dates.
        entry("kr", "thread=4", 1, "Vol.4 넷째 편", 1, "2026-06-01T11:00")
        entry("jp", "4", 1, "Vol.3 셋째 편", 1, "2026-03-01T11:00")
        entry("kr", "thread=5", 1, "Vol.3 셋째 편", 1, "2026-09-01T11:00")
        // A part not in the list at all: by earliest date, a tie by label.
        entry("kr", "thread=6", 2, "나 편", 1, "2026-05-01T11:00")
        entry("kr", "thread=7", 2, "가 편", 1, "2026-05-01T11:00")
        entry("kr", "thread=8", 2, "다 편", 1, "2026-04-01T11:00")
        val volumes =
            listOf(
                MainStoryVolume(1, "Vol.1 첫째 편", null),
                MainStoryVolume(1, "Vol.2 둘째 편", null),
                MainStoryVolume(1, "Ex. 외전 편", null),
            )

        val parts = stories.main(now, volumes).parts
        assertEquals(listOf(1, 2), parts.map { it.part })
        assertEquals(
            listOf("Vol.1 첫째 편", "Vol.2 둘째 편", "Ex. 외전 편", "Vol.3 셋째 편", "Vol.4 넷째 편"),
            parts[0].volumes.map { it.volume },
        )
        assertEquals(listOf("다 편", "가 편", "나 편"), parts[1].volumes.map { it.volume })
    }

    @Test
    fun `chapters go by number, then 전반 before 후반`() {
        entry("kr", "thread=1", 2, "Vol.1 시험 편", 2, "2026-03-01T11:00")
        entry("kr", "thread=2", 2, "Vol.1 시험 편", 1, "2026-02-01T11:00", half = "second")
        entry("kr", "thread=3", 2, "Vol.1 시험 편", 1, "2026-01-01T11:00", half = "first")
        assertEquals(
            listOf(1 to MainStoryHalf.FIRST, 1 to MainStoryHalf.SECOND, 2 to null),
            stories
                .main(now)
                .parts[0]
                .volumes[0]
                .chapters
                .map { it.chapter to it.half },
        )
    }

    @Test
    fun `the banner comes from the list's slug, the key art from the chapter key only`() {
        entry(
            "kr",
            "thread=1",
            2,
            "Vol.1 시험 편",
            1,
            "2026-10-01T11:00",
            more = """, "pictureKey": "stories/main-chapter/kr-p2-vol1-test-c1"""",
        )
        // An older volume key names no key art (plan 2).
        entry(
            "kr",
            "thread=2",
            2,
            "Vol.1 시험 편",
            2,
            "2026-11-01T11:00",
            more = """, "pictureKey": "stories/main-volume/part2-vol-1"""",
        )
        entry("kr", "thread=3", 2, "Vol.9 없는 편", 1, "2026-11-02T11:00")
        dsl.execute(
            "insert into raid_pictures (kind, name, storage_key, source_url, copied_from, created_at, updated_at) " +
                "values ('main-volume', 'part2-vol-1', 'stories/main-volume/part2-vol-1-0123456789ab.webp', " +
                "'upload', 'upload', now(), now())",
        )
        chapterPicture("kr-p2-vol1-test-c1")
        val volumes = listOf(MainStoryVolume(2, "Vol.1 시험 편", "part2-vol-1"))

        val (listed, unlisted) =
            stories
                .main(now, volumes)
                .parts
                .single()
                .volumes
        assertEquals("/images/stories/main-volume/part2-vol-1-0123456789ab.webp", listed.bannerUrl)
        assertEquals(
            listOf("/images/stories/main-chapter/kr-p2-vol1-test-c1-0123456789ab.webp", null),
            listed.chapters.map { it.pictureUrl },
        )
        assertNull(unlisted.bannerUrl)

        // Taken down, one prefix at a time: the rows stay, only that prefix's pictures go.
        takeDown("stories/main-volume/")
        val noBanner = firstVolume(volumes)
        assertNull(noBanner.bannerUrl)
        assertEquals(listed.chapters.map { it.pictureUrl }, noBanner.chapters.map { it.pictureUrl })
        dsl.execute("truncate table operation_flags")
        takeDown("stories/main-chapter/")
        val noArt = firstVolume(volumes)
        assertEquals(listed.bannerUrl, noArt.bannerUrl)
        assertEquals(listOf(null, null), noArt.chapters.map { it.pictureUrl })
    }

    @Test
    fun `a chapter lists its opened linked events, and the event lists only entered chapters`() {
        entry("kr", "thread=1", 2, "Ex. 시험 편", 1, "2026-10-01T11:00", half = "first")
        entry("kr", "thread=2", 2, "Ex. 시험 편", 1, "2026-10-15T11:00", half = "second")
        entry("kr", "thread=3", 2, "Ex. 시험 편", 2, "2026-11-01T11:00")
        event(901, "2026-07-01T11:00", "시험 이벤트")
        event(902, "2026-08-01T11:00", null)
        // Not opened on any server yet: no link.
        event(903, "2027-03-01T11:00", "아직 이벤트")
        val links =
            listOf(
                MainStoryEventLink(901, 2, "Ex. 시험 편", 1),
                MainStoryEventLink(902, 2, "Ex. 시험 편", 2),
                MainStoryEventLink(903, 2, "Ex. 시험 편", 2),
                // A chapter not entered: no link either way.
                MainStoryEventLink(904, 2, "Ex. 시험 편", 3),
            )

        val chapters =
            stories
                .main(now, links = links)
                .parts[0]
                .volumes[0]
                .chapters
        assertEquals(
            listOf(
                listOf(901 to "시험 이벤트"),
                listOf(901 to "시험 이벤트"),
                listOf(902 to null),
            ),
            chapters.map { c -> c.events.map { it.eventId to it.name } },
        )
        assertEquals(listOf(EventMainStoryChapter(2, "Ex. 시험 편", 1)), stories.chaptersOf(901, links))
        assertEquals(emptyList(), stories.chaptersOf(904, links))
    }

    @Test
    fun `anyone may read it, and the fields are named as spec 8 does`() {
        entry("jp", "1", 2, "Vol.1 시험 편", 1, "2026-07-01T11:00")
        mockMvc.get("/api/v1/stories/main").andExpect {
            status { isOk() }
            jsonPath("$.parts[0].part") { value(2) }
            jsonPath("$.parts[0].volumes[0].volume") { value("Vol.1 시험 편") }
            jsonPath("$.parts[0].volumes[0].chapters[0].chapter") { value(1) }
            jsonPath("$.parts[0].volumes[0].chapters[0].jp.startsAt") { exists() }
            jsonPath("$.parts[0].volumes[0].chapters[0].events") { isArray() }
            // Spec 8 "From 2027-01-02": the page marks no date, so the flag is gone.
            jsonPath("$.parts[0].volumes[0].chapters[0].jpDateUnofficial") { doesNotExist() }
        }
    }

    /** Spec 8 "From 2027-01-02": a listed half carries its episodes in the JSON (the real list's 2부 line). */
    @Test
    fun `a listed half sends its episodes as from and to`() {
        entry("kr", "thread=1", 2, "Vol.2 오디세이아 편", 1, "2026-12-08T11:00", half = "first")
        mockMvc.get("/api/v1/stories/main").andExpect {
            status { isOk() }
            jsonPath("$.parts[0].volumes[0].chapters[0].half") { value("first") }
            jsonPath("$.parts[0].volumes[0].chapters[0].episodes.from") { value(1) }
            jsonPath("$.parts[0].volumes[0].chapters[0].episodes.to") { value(8) }
        }
    }

    /** Spec 8 "From 2027-01-02": a Namu Wiki date is still shown, with no mark. */
    @Test
    fun `a Japanese date from Namu Wiki is shown`() {
        entry("jp", "1", 1, "Vol.1 시험 편", 1, "2021-02-04T11:00", url = "https://namu.wiki/w/test")

        val chapter = firstVolume(emptyList()).chapters.single()
        assertEquals(kst("2021-02-04T11:00"), chapter.jp?.startsAt)
    }

    /** Spec 8 "From 2027-01-02" `episodes`: from the list, counted within the chapter; null otherwise. */
    @Test
    fun `a listed half has its episodes, an unsplit chapter and an unlisted half have none`() {
        entry("kr", "thread=1", 1, "Vol.1 시험 편", 1, "2021-01-01T11:00", half = "first")
        entry("kr", "thread=2", 1, "Vol.1 시험 편", 1, "2021-02-01T11:00", half = "second")
        entry("kr", "thread=3", 1, "Vol.1 시험 편", 2, "2021-03-01T11:00")
        entry("kr", "thread=4", 1, "Vol.1 시험 편", 3, "2021-04-01T11:00", half = "first")
        entry("kr", "thread=5", 1, "Vol.1 시험 편", 3, "2021-05-01T11:00", half = "second")
        val episodes =
            listOf(
                MainStoryEpisodes(1, "Vol.1 시험 편", 1, MainStoryHalf.FIRST, 1, 7),
                MainStoryEpisodes(1, "Vol.1 시험 편", 1, MainStoryHalf.SECOND, 8, 15),
                // Chapter 3 has a line for its 전반 only; another volume's line never matches.
                MainStoryEpisodes(1, "Vol.1 시험 편", 3, MainStoryHalf.FIRST, 1, 5),
                MainStoryEpisodes(1, "Vol.2 시험 편", 2, MainStoryHalf.FIRST, 1, 3),
            )

        val chapters =
            stories
                .main(now, episodes = episodes)
                .parts
                .single()
                .volumes
                .single()
                .chapters
        assertEquals(
            listOf(1 to 7, 8 to 15, null, 1 to 5, null),
            chapters.map { c -> c.episodes?.let { it.from to it.to } },
        )
    }

    /** The real list (research "Main story chapters" 5): ends in order, 후반 going on where 전반 ended. */
    @Test
    fun `the episode list names listed volumes and counts on within each chapter`() {
        val list = MainStoryLists.EPISODES
        assertEquals(list.size, list.map { listOf(it.part, it.volume, it.chapter, it.half) }.distinct().size)
        for (e in list) {
            assertTrue(e.chapter > 0 && e.from in 1..e.to, "$e")
            assertTrue(MainStoryLists.VOLUMES.any { it.part == e.part && it.volume == e.volume }, "$e")
        }
        for (halves in list.groupBy { Triple(it.part, it.volume, it.chapter) }.values) {
            val first = halves.singleOrNull { it.half == MainStoryHalf.FIRST }
            val second = halves.singleOrNull { it.half == MainStoryHalf.SECOND }
            if (first != null) assertEquals(1, first.from, "$first")
            if (first != null && second != null) assertEquals(first.to + 1, second.from, "$second")
        }
    }

    @Test
    fun `an official Japanese date wins over an earlier wiki date of the same chapter`() {
        entry("jp", "1", 1, "Vol.1 시험 편", 1, "2021-02-04T11:00", url = "https://namu.wiki/w/test")
        entry("jp", "2", 1, "Vol.1 시험 편", 1, "2021-03-04T11:00")

        val chapter = firstVolume(emptyList()).chapters.single()
        assertEquals(kst("2021-03-04T11:00"), chapter.jp?.startsAt)
    }

    /** Spec 8 v1.410: a prologue is the volume 「프롤로그」 with chapter 0, first in its 부 by the list. */
    @Test
    fun `a prologue is chapter 0 and comes first in its part, with its key art`() {
        entry("kr", "thread=1", 2, "Vol.0 총학생회 편", 1, "2026-01-01T11:00")
        entry(
            "kr",
            "thread=2",
            2,
            "프롤로그",
            0,
            "2026-02-01T11:00",
            more = """, "pictureKey": "stories/main-chapter/kr-p2-prologue-c0"""",
        )
        chapterPicture("kr-p2-prologue-c0")

        val volumes =
            stories
                .main(now)
                .parts
                .single()
                .volumes
        assertEquals(listOf("프롤로그", "Vol.0 총학생회 편"), volumes.map { it.volume })
        val prologue = volumes[0].chapters.single()
        assertEquals(0, prologue.chapter)
        assertEquals("/images/stories/main-chapter/kr-p2-prologue-c0-0123456789ab.webp", prologue.pictureUrl)
    }

    /** The checked lists (plan 2, links plan 3). */
    @Test
    fun `the checked lists name pinned banners, volume labels and no pair twice`() {
        val volumes = MainStoryLists.VOLUMES
        assertEquals(volumes.size, volumes.map { it.part to it.volume }.distinct().size)
        for (v in volumes) {
            assertTrue(v.part > 0 && MainStoryDetails.isVolume(v.volume), "$v")
            assertTrue(v.bannerSlug == null || v.bannerSlug in RaidPictureHashes.MAIN_VOLUME, "$v")
        }
        val links = MainStoryLists.EVENT_LINKS
        assertEquals(links.size, links.distinct().size)
        for (l in links) {
            assertTrue(l.eventId in 1..9999 && l.part > 0 && l.chapter > 0, "$l")
            // A label the volume list does not hold never matches an entry.
            assertTrue(volumes.any { it.part == l.part && it.volume == l.volume }, "$l")
        }
    }

    /** The order the user confirmed on 2026-12-28 (spec 8 v1.410), labels letter for letter. */
    @Test
    fun `the volume list is the game menu's order`() {
        assertEquals(
            listOf(
                1 to "프롤로그",
                1 to "Vol.1 대책위원회 편",
                1 to "Vol.2 태엽감는 꽃의 파반느 편",
                1 to "Vol.3 에덴조약 편",
                1 to "Vol.4 카르바노그의 토끼 편",
                1 to "Vol.5 백화요란 편",
                1 to "Vol.6 흘러간 시간들의 오라토리오 편",
                1 to "최종편",
                1 to "Ex. 데카그라마톤 편",
                2 to "프롤로그",
                2 to "Vol.0 총학생회 편",
                2 to "Vol.1 불꽃과 그림자 편",
                2 to "Vol.2 오디세이아 편",
                2 to "Ex. 로어추적 편",
            ),
            MainStoryLists.VOLUMES.map { it.part to it.volume },
        )
    }

    /** The seven linked banners (plan 2026-12-28 section 2); in 2부 the slug runs one number ahead. */
    @Test
    fun `the linked banners go with their volumes by name, the rest have none`() {
        assertEquals(
            mapOf(
                (1 to "Vol.4 카르바노그의 토끼 편") to "vol-4",
                (1 to "Vol.5 백화요란 편") to "vol-5",
                (1 to "Vol.6 흘러간 시간들의 오라토리오 편") to "vol-6",
                (2 to "프롤로그") to "part2-prologue",
                (2 to "Vol.0 총학생회 편") to "part2-vol-1",
                (2 to "Vol.1 불꽃과 그림자 편") to "part2-vol-2",
                (2 to "Vol.2 오디세이아 편") to "part2-vol-3",
            ),
            MainStoryLists.VOLUMES
                .filter { it.bannerSlug != null }
                .associate { (it.part to it.volume) to it.bannerSlug },
        )
    }

    private fun entry(
        region: String,
        thread: String,
        part: Int,
        volume: String,
        chapter: Int,
        start: String,
        half: String? = null,
        more: String = "",
        url: String = if (region == "kr") "$NOTICE?$thread" else "$JP_NEWS/$thread",
    ) {
        val halfField = half?.let { """, "half": "$it"""" } ?: ""
        dsl.execute(
            "insert into schedule_entries (source_url, notice_date, region, kind, starts_at, ends_at, " +
                "after_maintenance, details, created_at) values (?, cast(? as date), ?, 'main_story', " +
                "cast(? as timestamptz), null, false, cast(? as jsonb), now())",
            url,
            LocalDateTime.parse(start).toLocalDate().toString(),
            region,
            LocalDateTime.parse(start).atOffset(ZoneOffset.ofHours(9)).toString(),
            """{"part": $part, "volume": "$volume", "chapter": $chapter$halfField$more}""",
        )
    }

    private fun event(
        id: Int,
        jp: String,
        name: String?,
    ) {
        dsl.execute(
            "insert into game_events (event_id, run_type, jp_starts_at, jp_ends_at, global_starts_at, " +
                "global_ends_at, name, created_at, updated_at) values (?, 'first', cast(? as timestamptz), " +
                "cast(? as timestamptz) + interval '14 days', null, null, ?, now(), now())",
            id,
            LocalDateTime.parse(jp).atOffset(ZoneOffset.ofHours(9)).toString(),
            LocalDateTime.parse(jp).atOffset(ZoneOffset.ofHours(9)).toString(),
            name,
        )
    }

    private fun firstVolume(volumes: List<MainStoryVolume>) =
        stories
            .main(now, volumes)
            .parts
            .single()
            .volumes[0]

    private fun chapterPicture(name: String) {
        dsl.execute(
            "insert into story_pictures (name, kind, storage_key, source_url, created_at, updated_at) values " +
                "(?, 'main_chapter', ?, 'https://example.com/n', now(), now())",
            name,
            "stories/main-chapter/$name-0123456789ab.webp",
        )
    }

    private fun takeDown(prefix: String) {
        dsl.execute(
            "insert into operation_flags (flag, scope, note, set_at) values ('assets_taken_down', ?, 'test', now())",
            prefix,
        )
    }

    private fun kst(local: String): Instant = LocalDateTime.parse(local).atOffset(ZoneOffset.ofHours(9)).toInstant()

    companion object {
        private const val NOTICE = "https://forum.nexon.com/bluearchive/board_view"
        private const val JP_NEWS = "https://bluearchive.jp/news/newsJump"
    }
}
