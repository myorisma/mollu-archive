package mollu.archive.home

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

/**
 * `GET /api/v1/home` against the test database (spec 8, home plan 4, 5.1, 7): the birthdays of the
 * current Korean month, one per character, and the latest three Korean notices with their entries
 * and names. Made-up students and notices only.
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
        dsl.execute("truncate table schedule_entries, operation_flags, students restart identity cascade")
    }

    @Test
    fun `the birthdays are the current Korean month's, by day, one per character`() {
        student(10001, "시험학생가", 12, 20, keys = true)
        student(10002, "시험학생나", 12, 3)
        // A costume form of 나: the base student stands for the character.
        student(10003, "시험학생나(수영복)", 12, 3)
        // Only costume forms: the lowest ID stands for the character.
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
                listOf(10004, "시험학생다(체육복)", 12, 31),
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

    @Test
    fun `anyone may read the home, signed in or not`() {
        mockMvc.get("/api/v1/home").andExpect {
            status { isOk() }
            jsonPath("$.birthdays") { isArray() }
            jsonPath("$.updateNotes") { isArray() }
            jsonPath("$.tacticalChallenge") { doesNotExist() }
        }
    }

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
        end: String = "2026-12-27T11:00",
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
            LocalDateTime.parse(end).atOffset(ZoneOffset.ofHours(9)).toString(),
            details,
        )
    }

    companion object {
        private const val NOTICE = "https://forum.nexon.com/bluearchive/board_view"
    }
}
