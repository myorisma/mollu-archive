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
        // The first run ends that morning and does not hold the day.
        get("2026-11-18T11:00+09:00").andExpect {
            status { isOk() }
            jsonPath("$.eventId") { value(10790) }
            jsonPath("$.rule") { value("one") }
            jsonPath("$.candidates.length()") { value(1) }
            jsonPath("$.candidates[0].name") { value("시험 복각") }
        }
    }

    @Test
    fun `a run that ends on the banner's start day is not proposed`() {
        // The rerun ends 12-02 10:59 and nothing starts that day.
        get("2026-12-02T11:00+09:00").andExpect {
            status { isOk() }
            jsonPath("$.eventId") { doesNotExist() }
            jsonPath("$.rule") { value("none") }
            jsonPath("$.candidates.length()") { value(0) }
        }
    }

    @Test
    fun `a run with no end holds the days within two weeks of its start`() {
        get("2027-01-09T11:00+09:00").andExpect {
            status { isOk() }
            jsonPath("$.eventId") { value(806) }
            jsonPath("$.rule") { value("one") }
            jsonPath("$.candidates[0].endsAt") { doesNotExist() }
        }
        get("2027-01-26T11:00+09:00").andExpect {
            status { isOk() }
            jsonPath("$.eventId") { doesNotExist() }
            jsonPath("$.rule") { value("none") }
        }
    }

    @Test
    fun `a rerun with no end is proposed under its own ID only within two weeks`() {
        dsl.execute(
            "insert into game_events (event_id, run_type, global_starts_at, name, created_at, updated_at) " +
                "values (808, 'rerun', '2027-02-03T11:00+09:00', '끝 없음 복각', now(), now())",
        )
        get("2027-02-06T11:00+09:00").andExpect {
            status { isOk() }
            jsonPath("$.eventId") { value(10808) }
        }
        get("2027-02-23T11:00+09:00").andExpect {
            status { isOk() }
            jsonPath("$.rule") { value("none") }
        }
    }

    @Test
    fun `a permanent row with no end is still not a candidate`() {
        dsl.execute(
            "insert into game_events (event_id, run_type, global_starts_at, name, created_at, updated_at) " +
                "values (809, 'permanent', '2027-04-07T11:00+09:00', '상설 끝 없음', now(), now())",
        )
        get("2027-04-10T11:00+09:00").andExpect {
            status { isOk() }
            jsonPath("$.rule") { value("none") }
            jsonPath("$.candidates.length()") { value(0) }
        }
    }

    @Test
    fun `a run an older import stored with the far-off close reads as no end`() {
        dsl.execute("delete from game_events where event_id = 806")
        event(807, "first", "2027-01-06T11:00+09:00", "2099-12-31T15:00:00Z", "예전 끝 없음")
        get("2027-01-09T11:00+09:00").andExpect {
            status { isOk() }
            jsonPath("$.eventId") { value(807) }
            jsonPath("$.rule") { value("one") }
            jsonPath("$.candidates[0].endsAt") { doesNotExist() }
        }
        // Read as no end, it holds only its first two weeks, not every day up to the stored close.
        get("2027-03-03T11:00+09:00").andExpect {
            status { isOk() }
            jsonPath("$.rule") { value("none") }
        }
    }

    @Test
    fun `a run end the source leaves out comes from the reviewed list`() {
        // Event 854 as the import stores it: no Korean end. Its reviewed end is 2026-06-09 10:59 KST.
        dsl.execute(
            "insert into game_events (event_id, run_type, global_starts_at, name, created_at, updated_at) " +
                "values (854, 'first', '2026-05-26T11:00+09:00', '검토된 끝', now(), now())",
        )
        get("2026-06-02T11:00+09:00").andExpect {
            status { isOk() }
            jsonPath("$.eventId") { value(854) }
            jsonPath("$.candidates[0].endsAt") { value("2026-06-09T01:59:00Z") }
        }
    }

    @Test
    fun `a new banner outside every run gets none`() {
        get("2026-12-16T11:00+09:00").andExpect {
            status { isOk() }
            jsonPath("$.eventId") { doesNotExist() }
            jsonPath("$.rule") { value("none") }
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
                    row("2027-01-09T11:00+09:00", STRIKER_10001),
                    // Past the no-end run's two weeks: no candidate.
                    row("2027-03-03T11:00+09:00", STRIKER_9001),
                ),
                out,
            )
        assertEquals(
            mapOf(EventMatchRule.ONE to 3, EventMatchRule.NONE to 2),
            counts,
        )
        val banners = out.readLines().filter { it.startsWith("| ") && it.substringAfter("| ").first().isDigit() }
        assertThat(banners).hasSize(5)
        assertThat(banners[0]).contains("| 1 | 2026-11-11 11:00 |", "$STRIKER_9001", "| 801 | 시험 이벤트 |", "| one |")
        assertThat(banners[1]).contains("| 10790 | 시험 복각 |", "| one |", "not marked 복각")
        assertThat(banners[2]).contains("| — |", "| none |")
        assertThat(banners[3]).contains("| 806 | 끝 없음 |", "| one |", "2027-01-06 11:00 – no end", "check: 종료일 없음")
        assertThat(banners[4]).contains("| — |", "| none |").doesNotContain("종료일 없음")
        assertThat(banners[0]).doesNotContain("종료일 없음")
    }
}
