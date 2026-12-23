package mollu.archive.recruitment

import mollu.archive.basedata.BaseDataCli
import mollu.archive.basedata.BaseDataCommand
import mollu.archive.basedata.ImportResult
import mollu.archive.jooq.tables.references.RECRUITMENT_BANNERS
import mollu.archive.schedule.EventIds
import mollu.archive.tactic.TacticDbTest
import mollu.archive.tactic.TacticTestData.SPECIAL_20001
import mollu.archive.tactic.TacticTestData.STRIKER_10001
import mollu.archive.tactic.TacticTestData.STRIKER_9001
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import org.springframework.beans.factory.annotation.Autowired
import java.nio.file.Path
import java.time.OffsetDateTime
import kotlin.io.path.writeText
import kotlin.test.assertEquals

/**
 * The one-off event fill (old rule and banner pictures plan 4.3a): a checked file row's event reaches
 * the loaded banner where it has none, never over a set one, only when the event exists, and a run
 * again changes nothing. Made-up notices and events only.
 */
class RecruitmentEventFillTest : TacticDbTest() {
    @Autowired
    lateinit var banners: RecruitmentBanners

    @Autowired
    lateinit var fill: RecruitmentEventFill

    @TempDir
    lateinit var folder: Path

    @BeforeEach
    fun empty() {
        dsl.execute("truncate recruitment_periods restart identity cascade")
        dsl.execute("truncate game_events")
        for ((id, runType) in listOf(801 to "first", 801 to "rerun", 802 to "first", 803 to "first", 900 to "first")) {
            dsl.execute(
                "insert into game_events (event_id, run_type, global_starts_at, global_ends_at, name, " +
                    "created_at, updated_at) values ($id, '$runType', now(), now() + interval '1 day', " +
                    "'시험 이벤트', now(), now())",
            )
        }
    }

    private fun row(
        student: Int,
        event: Int? = null,
        eventChecked: Boolean = false,
        source: String = "https://example.com/notice/1",
        rerun: Boolean = false,
    ) = RecruitmentBannerRow(
        source = source,
        start = OffsetDateTime.parse("2026-11-18T11:00+09:00"),
        end = OffsetDateTime.parse("2026-12-02T10:59+09:00"),
        type = BannerType.PICKUP,
        rerun = rerun,
        event = event,
        students = listOf(student),
        eventChecked = eventChecked,
    )

    /** Loads [rows] as the import does, with no event, as every loaded banner is today. */
    private fun load(vararg rows: RecruitmentBannerRow) {
        banners.import(rows.map { it.copy(event = null).toInput() })
    }

    private fun eventOf(student: Int): Int? =
        dsl
            .select(RECRUITMENT_BANNERS.EVENT_ID)
            .from(RECRUITMENT_BANNERS)
            .where(RECRUITMENT_BANNERS.PICKUP_STUDENT_ID.eq(student))
            .fetchSingle()
            .value1()

    @Test
    fun `a checked row fills its loaded banner, a checked row with no event leaves it empty`() {
        load(row(STRIKER_9001), row(SPECIAL_20001), row(STRIKER_10001, source = "https://example.com/2"))

        val counts =
            fill.fill(
                listOf(
                    row(STRIKER_9001, event = 801, eventChecked = true),
                    // Checked: the notice names no event.
                    row(SPECIAL_20001, event = null, eventChecked = true),
                    // Not checked yet: left as it is.
                    row(STRIKER_10001, event = 802, source = "https://example.com/2"),
                ),
            )

        assertEquals(RecruitmentEventFill.Counts(filled = 1), counts)
        assertEquals(801, eventOf(STRIKER_9001))
        assertEquals(null, eventOf(SPECIAL_20001))
        assertEquals(null, eventOf(STRIKER_10001))
    }

    @Test
    fun `a rerun banner gets its run's own ID, 10000 + the event ID`() {
        load(row(STRIKER_9001, rerun = true))

        fill.fill(
            listOf(row(STRIKER_9001, event = EventIds.RERUN_ID_OFFSET + 801, eventChecked = true, rerun = true)),
        )

        assertEquals(10801, eventOf(STRIKER_9001))
        assertEquals(801, EventIds.eventIdOf(eventOf(STRIKER_9001)!!))
    }

    @Test
    fun `an event not in the event list stays out, and a row with no loaded banner is counted`() {
        load(row(STRIKER_9001))

        val counts =
            fill.fill(
                listOf(
                    row(STRIKER_9001, event = 4242, eventChecked = true),
                    // Another notice, and another student of a loaded notice: neither is loaded.
                    row(STRIKER_9001, event = 803, eventChecked = true, source = "https://example.com/3"),
                    row(SPECIAL_20001, event = 803, eventChecked = true),
                ),
            )

        assertEquals(RecruitmentEventFill.Counts(unknownEvent = 1, notFound = 2), counts)
        assertEquals(null, eventOf(STRIKER_9001))
    }

    @Test
    fun `a run again changes nothing and a set event is never overwritten`() {
        load(row(STRIKER_9001), row(SPECIAL_20001))
        val rows =
            listOf(
                row(STRIKER_9001, event = 801, eventChecked = true),
                row(SPECIAL_20001, event = 802, eventChecked = true),
            )
        assertEquals(RecruitmentEventFill.Counts(filled = 2), fill.fill(rows))
        // The admin corrects one banner's event by hand.
        dsl.execute("update recruitment_banners set event_id = 900 where pickup_student_id = $SPECIAL_20001")

        val again = fill.fill(rows)

        assertEquals(RecruitmentEventFill.Counts(unchanged = 1, conflict = 1), again)
        assertEquals(801, eventOf(STRIKER_9001))
        assertEquals(900, eventOf(SPECIAL_20001))
    }

    @Test
    fun `the command reads the file with the eventChecked marker, and refuses an unreadable one`() {
        load(row(STRIKER_9001))
        val file = folder.resolve("banners.json")
        file.writeText(
            """{"reviewed": true, "banners": [{"source": "https://example.com/notice/1",
               "start": "2026-11-18T11:00+09:00", "end": "2026-12-02T10:59+09:00", "type": "pickup",
               "rerun": false, "event": 801, "eventChecked": true, "students": [$STRIKER_9001]}]}""",
        )

        assertEquals(0, fill.run(file.toUri().toString()))
        assertEquals(801, eventOf(STRIKER_9001))
        assertEquals(ImportResult.EXIT_FAILED, fill.run(folder.resolve("missing.json").toUri().toString()))
        assertEquals(BaseDataCommand.FILL_RECRUITMENT_EVENTS, BaseDataCli.parse(arrayOf("fill-recruitment-events")))
    }
}
