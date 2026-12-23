@file:Suppress("ktlint:standard:filename")

package db.migration

import mollu.archive.recruitment.RecruitmentGems
import mollu.archive.recruitment.RecruitmentPity
import mollu.archive.recruitment.RecruitmentService
import mollu.archive.recruitment.RecruitmentSplits
import org.flywaydb.core.api.migration.BaseJavaMigration
import org.flywaydb.core.api.migration.Context

/**
 * The records of the periods from 2026-11-10 11:00 KST take the meaning of V66 (old-rule plan 5.5,
 * 5.7 P8): gem_pulls = the old 청휘석 + ticket pulls (the old ticket pulls held the mileage tickets,
 * now computed), ticket_pulls = 0, free_pulls kept. Then each member's periods are computed in order
 * with [RecruitmentSplits], the calculation the reads use, and a period whose old split (summed over
 * its records) differs from the computed one keeps the old split as the member's override. Records
 * of earlier periods are not touched.
 *
 * It calls the live rule ([RecruitmentGems], [RecruitmentSplits], [RecruitmentPity.STACK_START],
 * [RecruitmentService.PULLS_MAX]) on purpose, and a Java migration has no checksum: it runs once, on the
 * production data at the deploy that adds it, with the rule of that deploy. Every later database is a
 * fresh schema whose records are written with the current rule, so no second copy of the rule is kept.
 */
@Suppress("ClassName", "ktlint:standard:class-naming")
class V67__recruitment_split_data : BaseJavaMigration() {
    private class Row(
        val userId: Long,
        val periodId: Long,
        val gem: Int,
        val ticket: Int,
        val free: Int,
    )

    override fun migrate(context: Context) {
        val connection = context.connection
        // RecruitmentPity.STACK_START.
        val from = "timestamptz '${RecruitmentPity.STACK_START}'"
        val rows =
            connection
                .prepareStatement(
                    """
                    select r.user_id, b.period_id, r.gem_pulls, r.ticket_pulls, r.free_pulls
                    from recruitment_records r
                    join recruitment_banners b on b.id = r.banner_id
                    join recruitment_periods p on p.id = b.period_id
                    where p.starts_at >= $from
                    order by r.user_id, p.starts_at, p.id
                    """.trimIndent(),
                ).use { statement ->
                    statement.executeQuery().use { result ->
                        buildList {
                            while (result.next()) {
                                add(
                                    Row(
                                        result.getLong(1),
                                        result.getLong(2),
                                        result.getInt(3),
                                        result.getInt(4),
                                        result.getInt(5),
                                    ),
                                )
                            }
                        }
                    }
                }
        // A sum above a column's limit keeps the excess as 다른 티켓; the computed split then differs.
        connection
            .prepareStatement(
                """
                update recruitment_records r
                set gem_pulls = least(r.gem_pulls + r.ticket_pulls, ${RecruitmentService.PULLS_MAX}),
                    ticket_pulls = r.gem_pulls + r.ticket_pulls - least(r.gem_pulls + r.ticket_pulls, ${RecruitmentService.PULLS_MAX})
                from recruitment_banners b, recruitment_periods p
                where b.id = r.banner_id and p.id = b.period_id and p.starts_at >= $from
                """.trimIndent(),
            ).use { statement ->
                statement.executeUpdate()
            }
        connection
            .prepareStatement(
                "insert into recruitment_period_splits (user_id, period_id, gem_pulls, ticket_pulls, free_pulls, " +
                    "created_at, updated_at) values (?, ?, ?, ?, ?, now(), now())",
            ).use { insert ->
                for (member in rows.groupBy { it.userId }.values) {
                    // In start order, as the rows came.
                    val periods = member.groupBy { it.periodId }
                    val chain = mutableListOf<RecruitmentSplits.Period>()
                    for ((periodId, records) in periods) {
                        // Kept within V66's check of 0 to 99999 a column.
                        val old =
                            RecruitmentSplits.Split(
                                minOf(records.sumOf { it.gem }, SPLIT_MAX),
                                minOf(records.sumOf { it.ticket }, SPLIT_MAX),
                                minOf(records.sumOf { it.free }, SPLIT_MAX),
                            )
                        val banners =
                            records.map {
                                val gem = minOf(it.gem + it.ticket, RecruitmentService.PULLS_MAX)
                                val other = it.gem + it.ticket - gem
                                RecruitmentGems.Banner(gem + other + it.free, other, it.free)
                            }
                        val period = RecruitmentGems.Period(banners)
                        val computed =
                            RecruitmentSplits
                                .periods(
                                    chain + RecruitmentSplits.Period(period, null),
                                ).last()
                                .computed
                        val split =
                            RecruitmentSplits.Split(
                                computed.paidPulls,
                                RecruitmentGems.TICKET_PULLS * computed.ticketsUsed +
                                    banners.sumOf { it.otherTicketPulls },
                                banners.sumOf { it.freePulls },
                            )
                        if (split == old) {
                            chain += RecruitmentSplits.Period(period, null)
                        } else {
                            chain += RecruitmentSplits.Period(period, old)
                            insert.setLong(1, member.first().userId)
                            insert.setLong(2, periodId)
                            insert.setInt(3, old.gemPulls)
                            insert.setInt(4, old.ticketPulls)
                            insert.setInt(5, old.freePulls)
                            insert.addBatch()
                        }
                    }
                }
                insert.executeBatch()
            }
    }

    private companion object {
        /** recruitment_period_splits_pulls_check (V66). */
        const val SPLIT_MAX = 99_999
    }
}
