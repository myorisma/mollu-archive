package mollu.archive.admin

import mollu.archive.jooq.tables.references.MODERATION_ACTIONS
import mollu.archive.jooq.tables.references.REPORTS
import mollu.archive.jooq.tables.references.USERS
import mollu.archive.picture.CardPictureCleanup
import mollu.archive.picture.CardPictureDbTest
import mollu.archive.picture.MemoryAssetStore
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import java.time.OffsetDateTime
import java.time.ZoneOffset

/**
 * The records' retention (spec 11.3, legal D6; user 2026-12-15): moderation records and handled
 * reports go 3 years after they were written or handled, in the daily cleanup run. A pending report
 * is never purged.
 */
class RecordRetentionTest : CardPictureDbTest() {
    @Autowired
    lateinit var cleanup: CardPictureCleanup

    @Test
    fun `the daily cleanup deletes the records and handled reports past 3 years, and keeps the rest`() {
        val admin = insertMember("retention-admin")
        val reporter = insertMember("retention-reporter")
        val tactic = tacticId(createTactic(insertMember("retention-author")))
        val now = clock.now().atOffset(ZoneOffset.UTC)
        val old = now.minusYears(3).minusSeconds(1)
        val recent = now.minusYears(3).plusSeconds(1)

        val oldAction = action(admin, old)
        val recentAction = action(admin, recent)
        val oldHidden = report(tactic, reporter, "hidden", old)
        val oldRejected = report(tactic, null, "rejected", old)
        val recentHandled = report(tactic, reporter, "rejected", recent)
        // Pending since long ago: never purged, however old.
        val oldPending = report(tactic, admin, "pending", null, created = old.minusYears(1))

        val result = cleanup.run(MemoryAssetStore())

        assertNull(result.error)
        assertEquals(1, result.records)
        assertEquals(2, result.reports)
        assertEquals(listOf(recentAction), dsl.fetch(MODERATION_ACTIONS).map { it.id })
        assertEquals(
            setOf(recentHandled, oldPending),
            dsl.fetch(REPORTS).map { it.id }.toSet(),
            "gone: $oldHidden, $oldRejected; kept: the recent handled one and the pending one",
        )
        assertEquals(0, oldAction.let { dsl.fetchCount(MODERATION_ACTIONS, MODERATION_ACTIONS.ID.eq(it)) })
    }

    @Test
    fun `a member still suspended keeps the record of their latest suspension, however old`() {
        val admin = insertMember("retention-admin")
        val suspended = insertMember("retention-suspended")
        val lifted = insertMember("retention-lifted")
        val now = clock.now().atOffset(ZoneOffset.UTC)
        dsl
            .update(USERS)
            .set(USERS.WRITE_SUSPENDED_AT, now.minusYears(4))
            .where(USERS.ID.eq(suspended))
            .execute()

        val earlier = action(admin, now.minusYears(5), member = suspended)
        val latest = action(admin, now.minusYears(4), member = suspended)
        val other = action(admin, now.minusYears(4), member = lifted)

        val result = cleanup.run(MemoryAssetStore())

        assertNull(result.error)
        assertEquals(2, result.records, "gone: $earlier, $other")
        assertEquals(listOf(latest), dsl.fetch(MODERATION_ACTIONS).map { it.id })
    }

    private fun action(
        admin: Long,
        at: OffsetDateTime,
        member: Long? = null,
    ): Long =
        dsl
            .insertInto(MODERATION_ACTIONS)
            .set(MODERATION_ACTIONS.ADMIN_ID, admin)
            .set(MODERATION_ACTIONS.TARGET_KIND, member?.let { ModerationLog.MEMBER_TARGET })
            .set(MODERATION_ACTIONS.TARGET_ID, member)
            .set(MODERATION_ACTIONS.TARGET_TEXT, "가짜 대상")
            .set(MODERATION_ACTIONS.ACTION, ModerationLog.SUSPEND_WRITING)
            .set(MODERATION_ACTIONS.REASON, "테스트")
            .set(MODERATION_ACTIONS.CREATED_AT, at)
            .returning(MODERATION_ACTIONS.ID)
            .fetchSingle()
            .id!!

    private fun report(
        tactic: Long,
        reporter: Long?,
        status: String,
        handled: OffsetDateTime?,
        created: OffsetDateTime = handled!!.minusDays(1),
    ): Long =
        dsl
            .insertInto(REPORTS)
            .set(REPORTS.TACTIC_ID, tactic)
            .set(REPORTS.REPORTER_ID, reporter)
            .set(REPORTS.REASON, "spam")
            .set(REPORTS.STATUS, status)
            .set(REPORTS.HANDLED_AT, handled)
            .set(REPORTS.CREATED_AT, created)
            .returning(REPORTS.ID)
            .fetchSingle()
            .id!!
}
