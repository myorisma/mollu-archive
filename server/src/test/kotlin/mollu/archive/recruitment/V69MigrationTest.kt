package mollu.archive.recruitment

import mollu.archive.TestDatabase
import org.flywaydb.core.Flyway
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import javax.sql.DataSource
import kotlin.test.assertEquals

/**
 * V68 and V69 (old-rule plan 5.5, 5.7 P8): the records of the periods from 2026-11-10 11:00 KST
 * fold their ticket pulls into the rest, and a period whose old split differs from the computed one
 * keeps it as the member's override, so no member's 청휘석 per period changes. Earlier records stay
 * as typed. Made-up students and banners only.
 */
@SpringBootTest
class V69MigrationTest {
    @Autowired
    lateinit var dataSource: DataSource

    private val schema = "${TestDatabase.schema}_v69_splits"

    @AfterEach
    fun dropSchema() {
        dataSource.connection.use { it.createStatement().execute("drop schema if exists $schema cascade") }
    }

    private fun migrate(target: String) {
        Flyway
            .configure()
            .dataSource(dataSource)
            .schemas(schema)
            .defaultSchema(schema)
            .target(target)
            .load()
            .migrate()
    }

    private fun run(vararg sql: String) {
        dataSource.connection.use { c -> c.createStatement().use { s -> sql.forEach { s.executeUpdate(it) } } }
    }

    private fun rows(sql: String): List<String> =
        dataSource.connection.use { c ->
            val result = c.createStatement().executeQuery(sql)
            buildList {
                while (result.next()) {
                    add((1..result.metaData.columnCount).joinToString(" ") { result.getString(it) ?: "-" })
                }
            }
        }

    private fun record(
        id: Int,
        user: Int,
        banner: Int,
        gem: Int,
        ticket: Int,
        free: Int,
    ) = "insert into $schema.recruitment_records (id, user_id, banner_id, gem_pulls, ticket_pulls, free_pulls, " +
        "star3_count, students_unnamed, start_stack, start_stack_typed, end_stack, pity_mode, manual_half_failures, " +
        "own_choice, rule_version, created_at, updated_at) overriding system value values ($id, $user, $banner, " +
        "$gem, $ticket, $free, 0, false, null, false, null, 'auto', null, false, 2, now(), now())"

    /** The 청휘석 pulls per member and period from the change on, as the reads compute them. */
    private fun gemPulls(after: Boolean): Map<Pair<Long, Long>, Int> {
        val records =
            rows(
                "select r.user_id, b.period_id, r.gem_pulls, r.ticket_pulls, r.free_pulls " +
                    "from $schema.recruitment_records r " +
                    "join $schema.recruitment_banners b on b.id = r.banner_id " +
                    "join $schema.recruitment_periods p on p.id = b.period_id " +
                    "where p.starts_at >= '2026-11-10 02:00+00' order by r.user_id, p.starts_at, p.id",
            ).map { line -> line.split(" ").map(String::toLong) }
        if (!after) return records.groupBy({ it[0] to it[1] }, { it[2].toInt() }).mapValues { it.value.sum() }
        val splits =
            rows(
                "select user_id, period_id, gem_pulls, ticket_pulls, free_pulls from $schema.recruitment_period_splits",
            ).map { line -> line.split(" ").map(String::toLong) }
                .associate { (it[0] to it[1]) to RecruitmentSplits.Split(it[2].toInt(), it[3].toInt(), it[4].toInt()) }
        return records
            .groupBy { it[0] }
            .flatMap { (user, rows) ->
                val periods = rows.groupBy { it[1] }
                val inputs =
                    periods.map { (period, list) ->
                        RecruitmentSplits.Period(
                            RecruitmentGems.Period(
                                list.map {
                                    RecruitmentGems.Banner(
                                        (it[2] + it[3] + it[4]).toInt(),
                                        it[3].toInt(),
                                        it[4].toInt(),
                                    )
                                },
                            ),
                            splits[user to period],
                        )
                    }
                periods.keys.zip(RecruitmentSplits.periods(inputs)) { period, result ->
                    (user to period) to (result.split?.gemPulls ?: result.computed.paidPulls)
                }
            }.toMap()
    }

    @Test
    fun `ticket pulls fold into the rest, an override keeps a differing split, and earlier records stay`() {
        migrate("64")
        run(
            "insert into $schema.students (id, origin, name, role, attack_type, defense_type, released_jp, " +
                "released_global, created_at, updated_at) values " +
                "(101, 'schaledb', '학생101', 'striker', 'explosion', 'light', true, true, now(), now()), " +
                "(102, 'schaledb', '학생102', 'striker', 'explosion', 'light', true, true, now(), now())",
            *(1..7)
                .map {
                    "insert into $schema.users (id, display_name, role, created_at, terms_version, terms_agreed_at) " +
                        "overriding system value values ($it, 'm$it', 'member', now(), 1, now())"
                }.toTypedArray(),
            "insert into $schema.recruitment_periods (id, starts_at, ends_at) overriding system value values " +
                "(1, '2026-10-27 02:00+00', '2026-11-10 02:00+00'), " +
                "(2, '2026-11-10 02:00+00', '2026-11-24 02:00+00'), " +
                "(3, '2026-11-24 02:00+00', '2026-12-08 02:00+00'), (4, '2026-11-03 02:00+00', '2026-11-17 02:00+00')",
            "insert into $schema.recruitment_banners (id, period_id, type, rerun, pickup_student_id, stack_scope, " +
                "source_url, created_at, updated_at) overriding system value values " +
                "(1, 1, 'pickup', false, 101, 'regular', 'https://example.com/1', now(), now()), " +
                "(2, 2, 'pickup', false, 101, 'regular', 'https://example.com/2', now(), now()), " +
                "(3, 2, 'fes', false, 102, 'special', 'https://example.com/3', now(), now()), " +
                "(4, 3, 'pickup', false, 101, 'regular', 'https://example.com/4', now(), now()), " +
                "(5, 4, 'pickup', false, 102, 'regular', 'https://example.com/5', now(), now())",
            // Member 1: 200 typed as 160 + 40 tickets, the computed split: automatic.
            record(1, 1, 2, 160, 40, 0),
            // Member 2: 200 typed all 청휘석: kept as the override.
            record(2, 2, 2, 200, 0, 0),
            // Member 3: before the change and straddling it: untouched.
            record(3, 3, 1, 50, 10, 10),
            record(4, 3, 5, 30, 20, 5),
            // Member 4: 70 | 30, the carried ticket on period 3's first 10: automatic both.
            record(5, 4, 2, 70, 0, 0),
            record(6, 4, 4, 20, 10, 0),
            // Member 5: 175 over two banners typed 150 / 20 / 5 (computed 140 / 30 / 5): an override, which
            // passes no ticket on, so period 3's 30 typed as 청휘석 matches and stays automatic.
            record(7, 5, 2, 100, 20, 5),
            record(8, 5, 3, 50, 0, 0),
            record(9, 5, 4, 30, 0, 0),
            // Member 6: free pulls kept, the ticket at 70 on 71–80.
            record(10, 6, 3, 60, 10, 10),
            // Member 7: 청휘석 + tickets above a column's 9999: the excess stays as 다른 티켓, and the override keeps it.
            record(11, 7, 2, 9000, 2000, 0),
        )
        val before = gemPulls(after = false)
        migrate("69")

        assertEquals(
            listOf(
                "1 200 0 0",
                "2 200 0 0",
                "3 50 10 10",
                "4 30 20 5",
                "5 70 0 0",
                "6 30 0 0",
                "7 120 0 5",
                "8 50 0 0",
                "9 30 0 0",
                "10 70 0 10",
                "11 9999 1001 0",
            ),
            rows("select id, gem_pulls, ticket_pulls, free_pulls from $schema.recruitment_records order by id"),
        )
        assertEquals(
            listOf("2 2 200 0 0", "5 2 150 20 5", "7 2 9000 2000 0"),
            rows(
                "select user_id, period_id, gem_pulls, ticket_pulls, free_pulls " +
                    "from $schema.recruitment_period_splits order by user_id, period_id",
            ),
        )
        // No member's 청휘석 per period changes.
        assertEquals(before, gemPulls(after = true))
    }

    @Test
    fun `an old split above the override's 99999 is kept at 99999`() {
        migrate("64")
        run(
            "insert into $schema.students (id, origin, name, role, attack_type, defense_type, released_jp, " +
                "released_global, created_at, updated_at) values " +
                "(101, 'schaledb', '학생101', 'striker', 'explosion', 'light', true, true, now(), now())",
            "insert into $schema.users (id, display_name, role, created_at, terms_version, terms_agreed_at) " +
                "overriding system value values (1, 'm1', 'member', now(), 1, now())",
            "insert into $schema.recruitment_periods (id, starts_at, ends_at) overriding system value values " +
                "(2, '2026-11-10 02:00+00', '2026-11-24 02:00+00')",
            // Eleven banners of one period, each at every column's 9999: 109,989 a column in the period.
            *(1..11)
                .flatMap {
                    listOf(
                        "insert into $schema.recruitment_banners (id, period_id, type, rerun, pickup_student_id, " +
                            "stack_scope, source_url, created_at, updated_at) overriding system value values " +
                            "($it, 2, 'pickup', false, 101, 'regular', 'https://example.com/$it', now(), now())",
                        record(it, 1, it, 9999, 9999, 9999),
                    )
                }.toTypedArray(),
        )
        migrate("69")

        assertEquals(
            listOf("1 2 99999 99999 99999"),
            rows(
                "select user_id, period_id, gem_pulls, ticket_pulls, free_pulls from $schema.recruitment_period_splits",
            ),
        )
    }
}
