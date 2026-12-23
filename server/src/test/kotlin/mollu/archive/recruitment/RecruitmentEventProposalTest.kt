package mollu.archive.recruitment

import jakarta.servlet.http.Cookie
import mollu.archive.account.Role
import mollu.archive.tactic.TacticDbTest
import mollu.archive.tactic.TacticTestData.STRIKER_10001
import mollu.archive.tactic.TacticTestData.STRIKER_9001
import org.assertj.core.api.Assertions.assertThat
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.test.web.servlet.get
import java.nio.file.Path
import java.time.OffsetDateTime
import kotlin.io.path.readLines
import kotlin.test.assertEquals

/**
 * The event proposal of old rule and banner pictures plan 4.3 against the database: the Korean runs
 * of `game_events` (a rerun under its own ID), the admin's proposal for a new banner, and the list
 * the one-off review reads. Made-up events only.
 */
class RecruitmentEventProposalTest : TacticDbTest() {
    @Autowired
    private lateinit var proposal: RecruitmentEventProposal

    private lateinit var admin: Cookie
    private lateinit var member: Cookie

    @BeforeEach
    fun events() {
        dsl.execute("truncate game_events")
        admin = memberSessionCookie(insertMember("proposal-admin", role = "admin"), Role.ADMIN)
        member = memberSessionCookie(insertMember("proposal-member"), Role.MEMBER)
        event(801, "first", "2026-11-04T11:00+09:00", "2026-11-18T10:59+09:00", "시험 이벤트")
        // A rerun is proposed under its own ID, 10000 + the event ID.
        event(790, "rerun", "2026-11-18T11:00+09:00", "2026-12-02T10:59+09:00", "시험 복각")
        // Neither a permanent row nor a run with no Korean period is a candidate.
        event(700, "permanent", "2026-11-01T11:00+09:00", "2027-11-01T10:59+09:00", "상설")
        dsl.execute(
            "insert into game_events (event_id, run_type, jp_starts_at, jp_ends_at, name, created_at, updated_at) " +
                "values (805, 'first', '2026-11-18T02:00:00Z', '2026-12-02T02:00:00Z', '일본만', now(), now())",
        )
        // A Korean run with no end yet (the import stores SchaleDB's "no end" as null).
        dsl.execute(
            "insert into game_events (event_id, run_type, global_starts_at, name, created_at, updated_at) " +
                "values (806, 'first', '2027-01-06T11:00+09:00', '끝 없음', now(), now())",
        )
    }

    private fun event(
        id: Int,
        runType: String,
        start: String,
        end: String,
        name: String,
    ) {
        dsl.execute(
            "insert into game_events (event_id, run_type, global_starts_at, global_ends_at, name, created_at, " +
                "updated_at) values ($id, '$runType', '$start', '$end', '$name', now(), now())",
        )
    }

    private fun get(
        startsAt: String,
        session: Cookie = admin,
    ) = mockMvc.get("/api/v1/admin/recruitment/banners/event-proposal") {
        cookie(session)
        param("startsAt", startsAt)
    }

    @Test
    fun `only the admin gets a proposal`() {
        get("2026-11-11T11:00+09:00", member).andExpect { status { isForbidden() } }
    }

    @Test
    fun `a new banner on a change day gets the run that starts that day`() {
        get("2026-11-18T11:00+09:00").andExpect {
            status { isOk() }
            jsonPath("$.eventId") { value(10790) }
            jsonPath("$.rule") { value("sameDayStart") }
            jsonPath("$.endedBeforeStart") { value(false) }
            jsonPath("$.candidates.length()") { value(2) }
            jsonPath("$.candidates[0].eventId") { value(801) }
            jsonPath("$.candidates[1].name") { value("시험 복각") }
        }
    }

    @Test
    fun `a run that ended that morning is proposed with the sign that it ended before the banner`() {
        // The rerun ends 12-02 10:59 and nothing starts that day: the day rule still proposes it.
        get("2026-12-02T11:00+09:00").andExpect {
            status { isOk() }
            jsonPath("$.eventId") { value(10790) }
            jsonPath("$.rule") { value("one") }
            jsonPath("$.endedBeforeStart") { value(true) }
        }
    }

    @Test
    fun `a run with no end holds every day from its start`() {
        get("2027-03-03T11:00+09:00").andExpect {
            status { isOk() }
            jsonPath("$.eventId") { value(806) }
            jsonPath("$.rule") { value("one") }
            jsonPath("$.endedBeforeStart") { value(false) }
            jsonPath("$.candidates[0].endsAt") { doesNotExist() }
        }
    }

    @Test
    fun `a run an older import stored with the far-off close reads as no end`() {
        dsl.execute("delete from game_events where event_id = 806")
        event(807, "first", "2027-01-06T11:00+09:00", "2099-12-31T15:00:00Z", "예전 끝 없음")
        // After the stored close itself: only a run read as open-ended still holds this day.
        get("2100-01-02T11:00+09:00").andExpect {
            status { isOk() }
            jsonPath("$.eventId") { value(807) }
            jsonPath("$.rule") { value("one") }
            jsonPath("$.endedBeforeStart") { value(false) }
            jsonPath("$.candidates[0].endsAt") { doesNotExist() }
        }
    }

    @Test
    fun `a new banner outside every run gets none`() {
        get("2026-12-16T11:00+09:00").andExpect {
            status { isOk() }
            jsonPath("$.eventId") { doesNotExist() }
            jsonPath("$.rule") { value("none") }
            jsonPath("$.endedBeforeStart") { value(false) }
            jsonPath("$.candidates.length()") { value(0) }
        }
    }

    @Test
    fun `the review list has one line per banner with its evidence`(
        @TempDir dir: Path,
    ) {
        fun row(
            start: String,
            student: Int,
            rerun: Boolean = false,
        ) = RecruitmentBannerRow(
            source = "https://example.com/notice?thread=$student",
            start = OffsetDateTime.parse(start),
            end = OffsetDateTime.parse(start).plusDays(14),
            type = BannerType.PICKUP,
            rerun = rerun,
            event = null,
            students = listOf(student),
        )
        val out = dir.resolve("proposal.md")
        val counts =
            proposal.write(
                listOf(
                    row("2026-11-11T11:00+09:00", STRIKER_9001),
                    // Not marked 복각, but the run proposed is a rerun: the note says so.
                    row("2026-11-18T11:00+09:00", STRIKER_10001),
                    row("2026-12-16T11:00+09:00", STRIKER_9001, rerun = true),
                    row("2027-03-03T11:00+09:00", STRIKER_10001),
                ),
                out,
            )
        assertEquals(
            mapOf(EventMatchRule.ONE to 2, EventMatchRule.SAME_DAY_START to 1, EventMatchRule.NONE to 1),
            counts,
        )
        val banners = out.readLines().filter { it.startsWith("| ") && it.substringAfter("| ").first().isDigit() }
        assertThat(banners).hasSize(4)
        assertThat(banners[0]).contains("| 1 | 2026-11-11 11:00 |", "$STRIKER_9001", "| 801 | 시험 이벤트 |", "| one |")
        assertThat(banners[1]).contains("| 10790 | 시험 복각 |", "| sameDayStart |", "801", "not marked 복각")
        assertThat(banners[2]).contains("| — |", "| none |")
        assertThat(banners[3]).contains("| 806 | 끝 없음 |", "| one |", "2027-01-06 11:00 – no end")
    }
}
