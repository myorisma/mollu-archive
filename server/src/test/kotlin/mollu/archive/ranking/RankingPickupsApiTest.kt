package mollu.archive.ranking

import mollu.archive.basedata.ArmorType
import mollu.archive.schedule.KST
import mollu.archive.schedule.PickupRunType
import org.jooq.DSLContext
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.get
import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime
import kotlin.test.assertEquals
import kotlin.test.assertNull

/**
 * `GET /ranking-stats/pickups` on made-up rows, before the rank rows exist (the V99 tables empty): a
 * running Korean pickup of 801 (rerun) and 802 (first) that pairs with Japan's, a 총력전 S1 after both
 * Japanese runs and a 대결전 S2 before 802's.
 */
@SpringBootTest
@AutoConfigureMockMvc
class RankingPickupsApiTest {
    @Autowired
    lateinit var dsl: DSLContext

    @Autowired
    lateinit var service: RankingPickupsService

    @Autowired
    lateinit var mockMvc: MockMvc

    private val now = kst("2027-01-10T12:00")

    @BeforeEach
    fun data() {
        cleanUp()
        dsl.execute(
            "truncate table game_events, schedule_observations, schedule_entries, forecast_baselines, students " +
                "restart identity cascade",
        )
        // Event lag: Japan 08-01 → Korea 11-09, 100 days.
        dsl.execute(
            "insert into game_events (event_id, run_type, jp_starts_at, jp_ends_at, " +
                "global_starts_at, global_ends_at, name, created_at, updated_at) " +
                "values (900, 'first', $T, $T, $T, $T, null, now(), now())",
            ts("2026-08-01T11:00"),
            ts("2026-08-15T11:00"),
            ts("2026-11-09T11:00"),
            ts("2026-11-23T11:00"),
        )
        for (id in listOf(801, 802)) {
            dsl.execute(
                "insert into students (id, origin, name, role, attack_type, defense_type, released_jp, " +
                    "released_global, created_at, updated_at) values (?, 'manual', ?, 'striker', 'mystic', 'light', " +
                    "true, true, now(), now())",
                id,
                "모집API$id",
            )
        }
        jpPickup("801", """{"studentIds": [801], "runType": "rerun"}""", "2026-09-30T11:00")
        jpPickup("802", """{"studentIds": [802], "runType": "first"}""", "2026-10-05T11:00")
        // Korea 01-08 → 01-22, running, one row: 801 pairs with 09-30 (100 days), 802 with 10-05.
        krPickup("""{"studentIds": [801], "runType": "rerun"}""")
        krPickup("""{"studentIds": [802], "runType": "first"}""")
        dsl.execute(
            "insert into bosses (key, external_id, origin, name, supports_total_assault, supports_grand_assault, " +
                "armor_type, created_at, updated_at) values ('pickapi', null, 'manual', '모집API보스', " +
                "true, true, 'heavy', now(), now())",
        )
        val s1 = season("total_assault", "2026-10-07T11:00")
        val s2 = season("grand_assault", "2026-09-01T11:00")
        // A season whose teams were left out: no base, so it counts nowhere and holds nothing back.
        val s3 = season("total_assault", "2026-08-01T11:00")
        raid(s1, completeTo = 20_000)
        raid(s2, completeTo = 20_000)
        raid(s3, completeTo = 0, leftOut = "no teams")
        difficulty(s1, null, "torment", 100)
        difficulty(s1, null, "lunatic", 50)
        difficulty(s2, "light", "torment", 100)
        difficulty(s2, "heavy", "torment", 100)
        difficulty(s3, null, "torment", 0)
        usage(s1, null, "torment", 801, 30, 30, 0)
        usage(s1, null, "lunatic", 801, 30, 30, 0)
        usage(s2, "light", "torment", 801, 10, 10, 0)
        usage(s2, "heavy", "torment", 801, 60, 60, 5)
    }

    @AfterEach
    fun cleanUp() {
        dsl.execute("delete from ranking_raids where season_id in (select id from seasons where boss_key = 'pickapi')")
        dsl.execute("delete from seasons where boss_key = 'pickapi'")
        dsl.execute("delete from bosses where key = 'pickapi'")
        dsl.execute("delete from schedule_entries where source_url like '%thread=9'")
    }

    @Test
    fun `the running pickup's students carry their Japanese runs and the figures of the four groups`() {
        val answer = service.pickups(now)

        assertEquals(PickupRange(LocalDate.parse("2026-01-10"), LocalDate.parse("2027-01-09")), answer.ranges)
        // The rank groups have no rows yet, though the teams reach their ranks.
        assertEquals(listOf(PickupGroup.LUNATIC, PickupGroup.TORMENT_UP), answer.storedGroups)
        assertEquals(kst("2026-10-14T11:00"), answer.recordsUntil)
        val run = answer.pickups.single()
        assertEquals(
            listOf(PickupRunKind.PICKUP, PickupRunState.RUNNING, false),
            listOf(run.kind, run.state, run.forecast),
        )
        assertNull(run.event)
        val (rerun, first) = run.students
        assertEquals(kst("2026-09-30T11:00"), rerun.jpStartsAt)
        assertEquals(kst("2026-10-05T11:00"), first.jpStartsAt)
        assertEquals(LocalDate.parse("2026-10-05"), first.jpReleasedOn)
        assertEquals(PickupRunType.RERUN, rerun.student.runType)

        val groups = rerun.groups.associateBy { it.group }
        assertEquals(PickupGroup.entries, rerun.groups.map { it.group })
        assertEquals(PickupVerdict.NO_DATA, groups.getValue(PickupGroup.TOP1000).verdict)
        // TORMENT and LUNATIC added up in S1 (60 of 150), S2 by armour type: 10 of 100 and 60 of 100.
        val torment = groups.getValue(PickupGroup.TORMENT_UP)
        assertEquals(PickupVerdict.RECOMMENDED, torment.verdict)
        assertEquals(listOf(2, 1), listOf(torment.seasons, torment.halfSeasons))
        assertEquals(PickupBest(s2(), "pickapi", ArmorType.HEAVY, 60, 100), torment.best)
        assertEquals((0.4 + 0.1 + 0.6) / 3, torment.lastYear!!.ownRate, 1e-9)
        // The coming range: S1 only, as S2 started before 09-30.
        assertEquals(PickupRates(0.4, 0.0, 1), torment.coming)
        // LUNATIC: 총력전 only, 30 of 50.
        assertEquals(PickupBest(s1(), "pickapi", null, 30, 50), groups.getValue(PickupGroup.LUNATIC).best)

        // 802 counts from 10-05, so not in S2: S1 alone, where nobody used it, is a real 0.
        val firstTorment = first.groups.single { it.group == PickupGroup.TORMENT_UP }
        assertEquals(PickupVerdict.FEW_SEASONS, firstTorment.verdict)
        assertEquals(PickupRates(0.0, 0.0, 1), firstTorment.coming)
        assertNull(firstTorment.lastYear)
    }

    @Test
    fun `anyone may read it, and without ranking data it is empty, not an error`() {
        dsl.execute("delete from ranking_raids where season_id in (select id from seasons where boss_key = 'pickapi')")

        mockMvc.get("/api/v1/ranking-stats/pickups").andExpect {
            status { isOk() }
            jsonPath("\$.storedGroups.length()") { value(2) }
        }
        val answer = service.pickups(now)
        assertNull(answer.recordsUntil)
        val student =
            answer.pickups
                .single()
                .students
                .first()
        assertEquals(4, student.groups.size)
        assertEquals(setOf(PickupVerdict.NO_DATA), student.groups.map { it.verdict }.toSet())
    }

    private fun s1() = seasonId("2026-10-07T11:00")

    private fun s2() = seasonId("2026-09-01T11:00")

    private fun seasonId(start: String): Long =
        dsl
            .fetchValue(
                "select id from seasons where boss_key = 'pickapi' and starts_at = cast(? as timestamptz)",
                ts(start),
            ).toString()
            .toLong()

    private fun krPickup(details: String) =
        dsl.execute(
            "insert into schedule_entries (source_url, notice_date, region, kind, starts_at, ends_at, " +
                "after_maintenance, details, created_at) values " +
                "('https://forum.nexon.com/bluearchive/board_view?board=1076&thread=9', date '2027-01-01', 'kr', " +
                "'pickup', $T, $T, false, cast(? as jsonb), now())",
            ts("2027-01-08T11:00"),
            ts("2027-01-22T11:00"),
            details,
        )

    private fun jpPickup(
        source: String,
        details: String,
        start: String,
    ) = dsl.execute(
        "insert into schedule_observations (region, kind, source_id, starts_at, ends_at, details, observed_at) " +
            "values ('jp', 'pickup', ?, $T, cast(? as timestamptz) + interval '14 days', cast(? as jsonb), $T)",
        "pickapi-$source",
        ts(start),
        ts(start),
        details,
        ts(start),
    )

    private fun season(
        content: String,
        start: String,
    ): Long =
        dsl
            .fetchValue(
                "insert into seasons (region, content, external_id, season_display, boss_key, terrain, starts_at, " +
                    "ends_at, origin, created_at, updated_at) values ('jp', ?, null, '1', 'pickapi', 'indoor', " +
                    "$T, cast(? as timestamptz) + interval '7 days', 'manual', now(), now()) returning id",
                content,
                ts(start),
                ts(start),
            ).toString()
            .toLong()

    private fun raid(
        season: Long,
        completeTo: Int,
        leftOut: String? = null,
    ) = dsl.execute(
        "insert into ranking_raids (season_id, source, manifest_entry, db_sha256, runs_sha256, runs, team_runs, " +
            "teams_complete_to_rank, has_opening_order, teams_left_out, platinum_rank, cut, curve, " +
            "first_imported_at, imported_at) " +
            "values (?, 'plana', '{}', repeat('a', 64), repeat('b', 64), 30000, 30000, ?, true, ?, " +
            "12000, null, '[]', '2026-12-28T00:00:00Z', '2026-12-28T01:00:00Z')",
        season,
        completeTo,
        leftOut,
    )

    private fun difficulty(
        season: Long,
        armor: String?,
        difficulty: String,
        teamClears: Int,
    ) = dsl.execute(
        "insert into ranking_difficulties (season_id, armor_type, difficulty, runs, team_clears) " +
            "values (?, ?, ?, ?, ?)",
        season,
        armor,
        difficulty,
        teamClears,
        teamClears,
    )

    private fun usage(
        season: Long,
        armor: String?,
        difficulty: String,
        student: Int,
        clears: Int,
        own: Int,
        assist: Int,
    ) = dsl.execute(
        "insert into ranking_student_usage (season_id, armor_type, difficulty, student_id, clears, own_clears, " +
            "assist_clears, own_builds, assist_builds) values (?, ?, ?, ?, ?, ?, ?, '{}', '{}')",
        season,
        armor,
        difficulty,
        student,
        clears,
        own,
        assist,
    )

    private fun ts(local: String): String = LocalDateTime.parse(local).atOffset(KST).toString()

    private fun kst(local: String): Instant = LocalDateTime.parse(local).atOffset(KST).toInstant()

    private companion object {
        const val T = "cast(? as timestamptz)"
    }
}
