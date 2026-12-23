package mollu.archive.home

import mollu.archive.schedule.MainStoryHalf
import mollu.archive.schedule.kind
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

/**
 * `GET /api/v1/home` against the test database (spec 8, home plan 4, 5.1, 7): the birthdays of the
 * current Korean month (base forms only), the latest three Korean notices with their entries and
 * names, the latest main story chapter per region and the predicted next 전술 대회 season. Made-up
 * students and notices only.
 */
@SpringBootTest
@AutoConfigureMockMvc
class HomeApiTest {
    @Autowired
    lateinit var dsl: DSLContext

    @Autowired
    lateinit var home: HomeService

    @Autowired
    lateinit var mockMvc: MockMvc

    @BeforeEach
    fun data() {
        dsl.execute(
            "truncate table schedule_entries, update_notices, game_events, operation_flags, raid_pictures, " +
                "story_pictures, students restart identity cascade",
        )
    }

    @Test
    fun `the birthdays are the current Korean month's base forms, by day`() {
        student(10001, "시험학생가", 12, 20, keys = true)
        student(10002, "시험학생나", 12, 3)
        // A costume form "이름(옷)" is left out (user 2026-12-18): 나 only.
        student(10003, "시험학생나(수영복)", 12, 3)
        // Only costume forms that month: nobody for 다.
        student(10005, "시험학생다(교복)", 12, 31)
        student(10004, "시험학생다(체육복)", 12, 31)
        student(10006, "시험학생라", 1, 1)
        student(10007, "시험학생마", null, null)

        // 2026-11-30T15:00Z is 12-01 00:00 in Korea: December.
        val december = home.home(Instant.parse("2026-11-30T15:00:00Z")).birthdays
        assertEquals(
            listOf(
                listOf(10002, "시험학생나", 12, 3),
                listOf(10001, "시험학생가", 12, 20),
            ),
            december.map { listOf(it.id, it.name, it.month, it.day) },
        )
        assertEquals("/images/students/collection/10001-0123456789ab.webp", december[1].collectionUrl)
        assertEquals("/images/students/icon/10001-0123456789ab.webp", december[1].imageUrl)
        assertEquals(null, december[0].imageUrl)

        // One minute before, still November in Korea: nobody.
        assertEquals(emptyList(), home.home(Instant.parse("2026-11-30T14:59:00Z")).birthdays)
        // 2026-12-31T15:00Z is January in Korea.
        assertEquals(listOf(10006), home.home(Instant.parse("2026-12-31T15:00:00Z")).birthdays.map { it.id })
    }

    @Test
    fun `the update notes are the latest three Korean notices, each with its entries and names`() {
        student(10001, "시험학생가", null, null)
        // Four Korean notices and a Japanese one; the oldest Korean one is left out.
        notice("thread=1", "2026-12-01", "maintenance", "{}")
        notice("thread=2", "2026-12-08", "pickup", """{"studentIds": [10001, 19999], "runType": "first"}""")
        notice("thread=2", "2026-12-08", "maintenance", "{}", start = "2026-12-09T03:00", end = "2026-12-09T08:00")
        notice("thread=3", "2026-12-10", "other", """{"label": "출석 이벤트"}""")
        notice("thread=4", "2026-12-12", "tactical_challenge", """{"season": 12, "mapKey": null}""")
        notice("thread=5", "2026-12-14", "pickup", """{"studentIds": [10001], "runType": "first"}""", region = "jp")

        val notes = home.home(Instant.parse("2026-12-15T03:00:00Z")).updateNotes
        assertEquals(listOf("2026-12-12", "2026-12-10", "2026-12-08"), notes.map { it.noticeDate })
        assertEquals(listOf("$NOTICE?thread=4", "$NOTICE?thread=3", "$NOTICE?thread=2"), notes.map { it.sourceUrl })
        // By start: the maintenance window first, then the pickup.
        val pickupNotice = notes[2]
        assertEquals(listOf("maintenance", "pickup"), pickupNotice.entries.map { it.kind.code })
        assertEquals("2026-12-09T03:00+09:00", pickupNotice.entries[0].startsAt)
        assertEquals("2026-12-09T08:00+09:00", pickupNotice.entries[0].endsAt)
        // Names: the student the notice points at; an ID with no row is left out.
        assertEquals(listOf(10001 to "시험학생가"), pickupNotice.names.students.map { it.id to it.name })
        assertEquals(emptyList(), notes[0].names.students)
    }

    /** A campaign notice is never the maintenance notice, so its rows do not take a place. */
    @Test
    fun `campaign rows do not count in the update notes`() {
        notice("thread=1", "2026-12-08", "maintenance", "{}", start = "2026-12-09T03:00", end = "2026-12-09T08:00")
        // Three newer notices that hold only campaigns.
        val bounty = """{"areas": ["bounty"], "multiplier": 2}"""
        notice("thread=2", "2026-12-10", "campaign", bounty)
        notice("thread=3", "2026-12-11", "campaign", bounty)
        notice("thread=4", "2026-12-12", "campaign", bounty)
        // An older mixed notice keeps its other entries.
        notice("thread=5", "2026-11-30", "other", """{"label": "출석 이벤트"}""")
        notice("thread=5", "2026-11-30", "campaign", bounty)

        val notes = home.home(Instant.parse("2026-12-15T03:00:00Z")).updateNotes
        assertEquals(listOf("$NOTICE?thread=1", "$NOTICE?thread=5"), notes.map { it.sourceUrl })
        assertEquals(listOf("other"), notes[1].entries.map { it.kind.code })
    }

    @Test
    fun `the main story is each region's latest started chapter, with its chapter key art only`() {
        val now = Instant.parse("2026-12-15T03:00:00Z")
        assertEquals(listOf(null, null), home.home(now).mainStory.let { listOf(it.kr, it.jp) })

        // Korea: chapter 2 and 3 start together (the tie goes to 3); chapter 4 has not started.
        val key = """, "pictureKey": "stories/main-chapter/kr-p2-vol4-test-c3-first""""
        mainStory("thread=1", "Vol.4 카르바노그의 토끼 편", 1, "2026-12-01T11:00")
        mainStory(
            "thread=2",
            "Vol.4 카르바노그의 토끼 편",
            3,
            "2026-12-10T11:00",
            more = """, "half": "first", "chapterTitle": "가짜 제목"$key""",
        )
        mainStory("thread=2", "Vol.4 카르바노그의 토끼 편", 2, "2026-12-10T11:00", more = key)
        // Japan's latest has an older volume key: no picture (spec 11.1, design standard 71.4).
        mainStory(
            "thread=5",
            "Vol.9 시험 편",
            2,
            "2026-11-02T11:00",
            region = "jp",
            more =
                """, "volumeOriginal": "テスト編", "chapterTitleOriginal": "仮の題"""" +
                    """, "pictureKey": "stories/main-volume/vol-4"""",
        )
        mainStory("thread=3", "Vol.4 카르바노그의 토끼 편", 4, "2026-12-20T11:00", more = key)
        // Japan: no picture key, with the originals.
        mainStory(
            "thread=4",
            "Vol.9 시험 편",
            1,
            "2026-11-01T11:00",
            region = "jp",
            more = """, "volumeOriginal": "テスト編", "chapterTitleOriginal": "仮の題"""",
        )
        dsl.execute(
            "insert into raid_pictures (kind, name, storage_key, source_url, copied_from, created_at, updated_at) " +
                "values ('main-volume', 'vol-4', 'stories/main-volume/vol-4-0123456789ab.webp', 'upload', 'upload', now(), now())",
        )
        dsl.execute(
            "insert into story_pictures (name, kind, storage_key, source_url, created_at, updated_at) values " +
                "('kr-p2-vol4-test-c3-first', 'main_chapter', " +
                "'stories/main-chapter/kr-p2-vol4-test-c3-first-0123456789ab.webp', 'https://example.com/n', now(), now())",
        )

        val story = home.home(now).mainStory
        val kr = story.kr!!
        assertEquals(
            listOf<Any?>(2, "Vol.4 카르바노그의 토끼 편", 3, MainStoryHalf.FIRST, "가짜 제목", null, null),
            listOf(
                kr.part,
                kr.volume,
                kr.chapter,
                kr.half,
                kr.chapterTitle,
                kr.volumeOriginal,
                kr.chapterTitleOriginal,
            ),
        )
        assertEquals(Instant.parse("2026-12-10T02:00:00Z"), kr.startsAt)
        assertEquals("/images/stories/main-chapter/kr-p2-vol4-test-c3-first-0123456789ab.webp", kr.pictureUrl)
        val jp = story.jp!!
        assertEquals(
            listOf<Any?>("Vol.9 시험 편", 2, null, "テスト編", "仮の題", null),
            listOf(jp.volume, jp.chapter, jp.half, jp.volumeOriginal, jp.chapterTitleOriginal, jp.pictureUrl),
        )

        // Taken down: the lines stay, the picture goes.
        dsl.execute(
            "insert into operation_flags (flag, scope, note, set_at) values " +
                "('assets_taken_down', 'stories/main-chapter/', 'test', now())",
        )
        val down = home.home(now).mainStory.kr!!
        assertEquals(3, down.chapter)
        assertNull(down.pictureUrl)
    }

    @Test
    fun `the next 전술 대회 season is the 미래시's prediction from the Japanese season's anchor`() {
        val now = Instant.parse("2026-12-15T03:00:00Z")
        // Event 300 opens in Korea on 12-20 (the global schedule).
        dsl.execute(
            "insert into game_events (event_id, run_type, jp_starts_at, jp_ends_at, global_starts_at, " +
                "global_ends_at, name, created_at, updated_at) values (300, 'first', " +
                "timestamptz '2026-09-01T02:00:00Z', timestamptz '2026-09-15T02:00:00Z', " +
                "timestamptz '2026-12-20T02:00:00Z', timestamptz '2027-01-03T02:00:00Z', null, now(), now())",
        )
        // The last two Korean seasons are 10 and 11: no interval rule any more.
        tactical("thread=1", 10, "2026-03-24T11:00")
        tactical("thread=2", 11, "2026-09-08T11:00")
        assertNull(home.home(now).tacticalChallengeNext)

        notice(
            "thread=3",
            "2026-09-01",
            "tactical_challenge",
            """{"season": 20, "mapKey": null, "anchor": {"eventId": 300}}""",
            start = "2026-09-01T11:00",
            end = null,
            region = "jp",
        )
        val next = home.home(now).tacticalChallengeNext!!
        assertEquals(12, next.season)
        assertEquals(Instant.parse("2026-12-20T02:00:00Z"), next.startsAt)
        assertEquals("forecast", next.state.code)
        // At its start it is dropped, not rolled on.
        assertNull(home.home(Instant.parse("2026-12-20T02:00:00Z")).tacticalChallengeNext)

        // A confirmed season that has not started: no prediction.
        tactical("thread=4", 12, "2026-12-16T11:00")
        assertNull(home.home(now).tacticalChallengeNext)
    }

    @Test
    fun `the update news is the latest three notices per server, by notice date then the newest entered`() {
        // Korea: four notices, two on the same day (the later entered goes first); the oldest is left out.
        updateNotice("kr", "$NOTICE?thread=1", "2026-12-01", "가장 오래된 공지")
        updateNotice("kr", "$NOTICE?thread=2", "2026-12-08", "먼저 넣은 같은 날 공지")
        updateNotice("kr", "$NOTICE?thread=3", "2026-12-08", "나중에 넣은 같은 날 공지")
        updateNotice("kr", "$NOTICE?thread=4", "2026-12-12", "최신 공지")
        // Japan: one notice only.
        updateNotice("jp", "$JP_NEWS/1", "2026-12-10", "テストのお知らせ")

        mockMvc.get("/api/v1/home").andExpect {
            status { isOk() }
            jsonPath("$.updateNews.kr.length()") { value(3) }
            jsonPath("$.updateNews.kr[0].title") { value("최신 공지") }
            jsonPath("$.updateNews.kr[1].title") { value("나중에 넣은 같은 날 공지") }
            jsonPath("$.updateNews.kr[2].title") { value("먼저 넣은 같은 날 공지") }
            jsonPath("$.updateNews.kr[0].noticeDate") { value("2026-12-12") }
            jsonPath("$.updateNews.kr[0].sourceUrl") { value("$NOTICE?thread=4") }
            jsonPath("$.updateNews.jp.length()") { value(1) }
            jsonPath("$.updateNews.jp[0].title") { value("テストのお知らせ") }
            jsonPath("$.updateNews.jp[0].sourceUrl") { value("$JP_NEWS/1") }
            // The old notes stay for the maintenance line (plan 3.3).
            jsonPath("$.updateNotes") { isArray() }
        }
    }

    @Test
    fun `a Korean update notice carries the entries and names saved under the same address and region`() {
        student(10001, "시험학생가", null, null, keys = true)
        student(10002, "시험학생나", null, null)
        notice("thread=7", "2026-12-08", "pickup", """{"studentIds": [10001, 10002], "runType": "first"}""")
        notice("thread=7", "2026-12-08", "maintenance", "{}", start = "2026-12-09T03:00", end = "2026-12-09T08:00")
        // The same address saved as a Japanese draft: not this Korean notice's.
        notice("thread=7", "2026-12-08", "other", """{"label": "일본 쪽"}""", region = "jp")
        // A Japanese notice with entries under its own address: still title only.
        notice("thread=9", "2026-12-08", "other", """{"label": "예측용"}""", region = "jp")
        updateNotice("kr", "$NOTICE?thread=7", "2026-12-08", "항목 있는 공지")
        // An address one "/" apart from the entries': a plain notice.
        updateNotice("kr", "$NOTICE?thread=7/", "2026-12-07", "주소가 다른 공지")
        updateNotice("jp", "$NOTICE?thread=9", "2026-12-08", "テスト")

        val news = home.home(Instant.parse("2026-12-15T03:00:00Z")).updateNews
        val linked = news.kr[0]
        // By start, as the admin schedule view: the maintenance window first.
        assertEquals(listOf("maintenance", "pickup"), linked.entries.map { it.kind.code })
        assertEquals("2026-12-09T03:00+09:00", linked.entries[0].startsAt)
        assertEquals(listOf(10001 to "시험학생가", 10002 to "시험학생나"), linked.names.students.map { it.id to it.name })
        // The pickup faces: the icon when there is one, else null.
        assertEquals(
            listOf(10001 to "/images/students/icon/10001-0123456789ab.webp", 10002 to null),
            linked.faces.map { it.id to it.imageUrl },
        )
        assertEquals(emptyList(), news.kr[1].entries)
        assertEquals(emptyList(), news.kr[1].faces)
        assertEquals(emptyList(), news.jp[0].entries)
        assertEquals(emptyList(), news.jp[0].names.students)

        mockMvc.get("/api/v1/home").andExpect {
            jsonPath("$.updateNews.kr[0].entries.length()") { value(2) }
            jsonPath("$.updateNews.kr[0].names.students.length()") { value(2) }
            jsonPath("$.updateNews.kr[1].entries") { isEmpty() }
            jsonPath("$.updateNews.jp[0].entries") { isEmpty() }
        }
    }

    @Test
    fun `a server with no update notice has an empty list`() {
        mockMvc.get("/api/v1/home").andExpect {
            jsonPath("$.updateNews.kr") { isEmpty() }
            jsonPath("$.updateNews.jp") { isEmpty() }
        }
        updateNotice("jp", "$JP_NEWS/2", "2026-12-10", "テスト")
        mockMvc.get("/api/v1/home").andExpect {
            jsonPath("$.updateNews.kr") { isEmpty() }
            jsonPath("$.updateNews.jp.length()") { value(1) }
        }
    }

    /** Spec 4.1 v1.283: the running campaigns, ending soonest first, then the next to start. */
    @Test
    fun `the campaigns are the running ones, ending soonest first, then the next to start`() {
        val now = Instant.parse("2026-12-23T03:00:00Z")
        assertEquals(emptyList(), home.home(now).campaigns)

        campaign("thread=1", """["commission"]""", 3, "2026-12-01T04:00", "2026-12-08T03:59")
        campaign("thread=1", """["bounty", "scrimmage"]""", 2, "2026-12-22T04:00", "2026-12-29T03:59")
        campaign("thread=1", """["mission_normal"]""", 3, "2026-12-23T04:00", "2026-12-26T03:59")
        // Two start together next; a later one is left out.
        campaign("thread=2", """["mission_hard"]""", 2, "2026-12-27T04:00", "2026-12-30T03:59")
        campaign("thread=2", """["account_exp"]""", 2, "2026-12-27T04:00", "2026-12-28T03:59")
        campaign("thread=2", """["schedule"]""", 2, "2027-01-05T04:00", "2027-01-12T03:59")

        val campaigns = home.home(now).campaigns
        assertEquals(
            listOf(
                listOf("mission_normal") to 3,
                listOf("bounty", "scrimmage") to 2,
                listOf("account_exp") to 2,
                listOf("mission_hard") to 2,
            ),
            campaigns.map { c -> c.areas.map { it.code } to c.multiplier },
        )
        assertEquals(Instant.parse("2026-12-22T19:00:00Z"), campaigns[0].startsAt)
        assertEquals(Instant.parse("2026-12-25T18:59:00Z"), campaigns[0].endsAt)

        // At its end time a campaign is gone (12-29 03:59 Korean time ends the bounty one).
        val atEnd = home.home(Instant.parse("2026-12-28T18:59:00Z")).campaigns
        assertEquals(listOf(listOf("mission_hard"), listOf("schedule")), atEnd.map { c -> c.areas.map { it.code } })
        // Nothing running and nothing to come: empty.
        assertEquals(emptyList(), home.home(Instant.parse("2027-02-01T00:00:00Z")).campaigns)
    }

    @Test
    fun `anyone may read the home, signed in or not`() {
        mockMvc.get("/api/v1/home").andExpect {
            status { isOk() }
            jsonPath("$.birthdays") { isArray() }
            jsonPath("$.updateNotes") { isArray() }
            jsonPath("$.tacticalChallenge") { doesNotExist() }
            jsonPath("$.mainStory") { exists() }
            jsonPath("$.campaigns") { isArray() }
        }
    }

    /** Each insert later than the one before, so the same notice date goes to the later entered. */
    private fun updateNotice(
        region: String,
        url: String,
        date: String,
        title: String,
    ) {
        dsl.execute(
            "insert into update_notices (source_url, region, notice_date, title, created_at, updated_at) " +
                "values (?, ?, cast(? as date), ?, clock_timestamp(), clock_timestamp())",
            url,
            region,
            date,
            title,
        )
    }

    private fun mainStory(
        thread: String,
        volume: String,
        chapter: Int,
        start: String,
        region: String = "kr",
        more: String = "",
    ) = notice(
        thread,
        "2026-12-01",
        "main_story",
        """{"part": 2, "volume": "$volume", "chapter": $chapter$more}""",
        start = start,
        region = region,
    )

    private fun campaign(
        thread: String,
        areas: String,
        multiplier: Int,
        start: String,
        end: String,
    ) = notice(thread, "2026-11-27", "campaign", """{"areas": $areas, "multiplier": $multiplier}""", start, end)

    private fun tactical(
        thread: String,
        season: Int,
        start: String,
    ) = notice(
        thread,
        "2026-11-01",
        "tactical_challenge",
        """{"season": $season, "mapKey": null}""",
        start = start,
        end = null,
    )

    private fun student(
        id: Int,
        name: String,
        month: Int?,
        day: Int?,
        keys: Boolean = false,
    ) {
        dsl.execute(
            "insert into students (id, origin, name, role, attack_type, defense_type, released_jp, released_global, " +
                "image_key, collection_key, birth_month, birth_day, created_at, updated_at) " +
                "values (?, 'schaledb', ?, 'striker', 'explosion', 'light', true, true, ?, ?, ?, ?, now(), now())",
            id,
            name,
            if (keys) "students/icon/$id-0123456789ab.webp" else null,
            if (keys) "students/collection/$id-0123456789ab.webp" else null,
            month?.toShort(),
            day?.toShort(),
        )
    }

    private fun notice(
        thread: String,
        date: String,
        kind: String,
        details: String,
        start: String = "2026-12-20T11:00",
        end: String? = "2026-12-27T11:00",
        region: String = "kr",
    ) {
        dsl.execute(
            "insert into schedule_entries (source_url, notice_date, region, kind, starts_at, ends_at, " +
                "after_maintenance, details, created_at) values (?, cast(? as date), ?, ?, cast(? as timestamptz), cast(? as timestamptz), false, cast(? as jsonb), now())",
            "$NOTICE?$thread",
            date,
            region,
            kind,
            LocalDateTime.parse(start).atOffset(ZoneOffset.ofHours(9)).toString(),
            end?.let { LocalDateTime.parse(it).atOffset(ZoneOffset.ofHours(9)).toString() },
            details,
        )
    }

    companion object {
        private const val NOTICE = "https://forum.nexon.com/bluearchive/board_view"
        private const val JP_NEWS = "https://bluearchive.jp/news/newsJump"
    }
}
