package mollu.archive.picture

import mollu.archive.admin.RecordRetention
import mollu.archive.assets.AssetStore
import mollu.archive.assets.AssetStores
import mollu.archive.assets.AssetsProperties
import mollu.archive.basedata.ImportResult
import mollu.archive.jooq.tables.references.CARD_PICTURES
import mollu.archive.jooq.tables.references.TACTICS
import mollu.archive.security.AuthClock
import org.jooq.DSLContext
import org.jooq.impl.DSL
import org.jooq.impl.SQLDataType
import org.slf4j.LoggerFactory
import org.springframework.stereotype.Service
import org.springframework.transaction.PlatformTransactionManager
import org.springframework.transaction.support.TransactionTemplate
import java.nio.file.Path
import java.time.Duration
import java.time.Instant
import java.time.ZoneOffset

/**
 * The daily card picture cleanup (Step 14b, card pictures plan 3.4): the `clean-card-pictures`
 * command, run by a timer as `mollu-copy` like the worker, because step 4 lists and deletes in the
 * asset store. In order:
 *
 * 1. **Orphans.** Pending pictures created before the grace window ([GRACE]) that neither their
 *    tactic's saved document nor its draft names become removed (`orphan`). They are locked
 *    (`select … for update`, in ID order) in one transaction, the lock a save's attach takes too
 *    ([CardPictures.checkSave]): a save that holds the row first commits first, and the row is then
 *    attached and no longer pending, so it is left alone. "Names" is the ID anywhere in the jsonb
 *    text, so a draft of any shape keeps its pictures.
 * 2. **Given-up uploads** (plan 5.1). A pending upload (no `source_picture_id`) the worker has not
 *    stored [GIVE_UP] after its creation becomes removed (`orphan`), locked as in step 1, and its
 *    spool files and job go. An attached row is never given up: its job keeps failing, and the
 *    worker's exit code 2 shows it.
 * 3. **Delete jobs** for removed pictures whose objects may still be in the store (`stored_at` set;
 *    the worker empties it once it deleted them): this run's orphans, and older removals whose job
 *    was lost or keeps failing. Removals within the grace window are the web app's own jobs.
 * 4. **Copy jobs** again for a fork's copies (not removed, with `source_picture_id`) still not
 *    stored [COPY_RETRY] after their creation: the job was lost or keeps failing.
 * 5. **Purge.** Removed rows past [KEEP_REMOVED] whose objects are gone are deleted, except while a
 *    live (not removed) picture of the same family remains (the admin record of a takedown).
 * 6. **Sweep.** Keys under `user/card-pictures/` older than the grace window that no row names are
 *    deleted from the store.
 * 7. **Records.** Moderation records and handled reports past their 3 years go ([RecordRetention]);
 *    inquiries handled a year ago go, and the reply emails of those handled 30 days ago are emptied
 *    ([RecordRetention.purgeInquiries], spec 11.3). Last, so that its failure does not keep the pictures'
 *    steps from running.
 *
 * The pictures' database steps run before the store is opened. A failure stops the run (exit code 1); what
 * was done stays done, and the next day's run takes up the rest. The log has counts only.
 */
@Service
class CardPictureCleanup(
    private val dsl: DSLContext,
    private val assets: AssetsProperties,
    private val clock: AuthClock,
    private val properties: CardPicturesProperties,
    private val retention: RecordRetention,
    transactionManager: PlatformTransactionManager,
) {
    private val log = LoggerFactory.getLogger(javaClass)
    private val transactions = TransactionTemplate(transactionManager)

    /** One run. [store] is for tests; the command opens the store of `mollu.assets.store`. */
    fun run(store: AssetStore? = null): CardPictureCleanupResult {
        val now = clock.now()
        var orphaned = 0
        var givenUp = 0
        var deleteJobs = 0
        var copyJobs = 0
        var purged = 0
        var records = 0
        var reports = 0
        var inquiriesDeleted = 0
        var replyEmails = 0
        var swept = 0
        val opened = mutableListOf<AutoCloseable>()
        val error =
            try {
                val orphans = markOrphans(now)
                orphaned = orphans.size
                givenUp = giveUpUploads(now)
                deleteJobs = writeDeleteJobs(now, orphans.filterValues { it }.keys)
                copyJobs = writeCopyJobs(now)
                purged = purge(now)
                val target = store ?: AssetStores.open(assets).also { (it as? AutoCloseable)?.let(opened::add) }
                swept = sweep(target, now)
                retention.purge(now).let { (r, p) ->
                    records = r
                    reports = p
                }
                retention.purgeInquiries(now).let { (d, e) ->
                    inquiriesDeleted = d
                    replyEmails = e
                }
                null
            } catch (e: Exception) {
                // The class only: store messages name keys and buckets.
                e.javaClass.simpleName
            } finally {
                opened.forEach { it.close() }
            }
        val result =
            CardPictureCleanupResult(
                orphaned,
                givenUp,
                deleteJobs,
                copyJobs,
                purged,
                records,
                reports,
                inquiriesDeleted,
                replyEmails,
                swept,
                error,
            )
        val line =
            "Card picture cleanup: {} orphaned, {} uploads given up, {} delete jobs, {} copy jobs, {} purged, {} records, {} reports and {} inquiries past retention, {} reply emails emptied, {} swept{}"
        val args =
            arrayOf<Any>(
                orphaned,
                givenUp,
                deleteJobs,
                copyJobs,
                purged,
                records,
                reports,
                inquiriesDeleted,
                replyEmails,
                swept,
                error?.let { "; the run stopped on $it" } ?: "",
            )
        if (error == null) log.info(line, *args) else log.warn(line, *args)
        return result
    }

    /** Step 1. The orphans' IDs, each with whether its objects were stored. */
    private fun markOrphans(now: Instant): Map<String, Boolean> =
        transactions.execute {
            val draftText = DSL.coalesce(TACTICS.DRAFT.cast(SQLDataType.VARCHAR), DSL.inline(""))
            val named =
                DSL.exists(
                    DSL
                        .selectOne()
                        .from(TACTICS)
                        .where(
                            TACTICS.ID.eq(CARD_PICTURES.TACTIC_ID).and(
                                DSL
                                    .position(TACTICS.DOCUMENT.cast(SQLDataType.VARCHAR), CARD_PICTURES.ID)
                                    .gt(0)
                                    .or(DSL.position(draftText, CARD_PICTURES.ID).gt(0)),
                            ),
                        ),
                )
            val ids =
                dsl
                    .select(CARD_PICTURES.ID)
                    .from(CARD_PICTURES)
                    .where(
                        CARD_PICTURES.STATE
                            .eq(CardPictures.PENDING)
                            .and(CARD_PICTURES.CREATED_AT.lt(now.minus(GRACE).atOffset(ZoneOffset.UTC)))
                            .andNot(named),
                    ).orderBy(CARD_PICTURES.ID)
                    .forUpdate()
                    .fetch(CARD_PICTURES.ID)
                    .filterNotNull()
            if (ids.isEmpty()) {
                emptyMap()
            } else {
                dsl
                    .update(CARD_PICTURES)
                    .set(CARD_PICTURES.STATE, CardPictures.REMOVED)
                    .set(CARD_PICTURES.REMOVED_REASON, ORPHAN)
                    .set(CARD_PICTURES.REMOVED_AT, now.atOffset(ZoneOffset.UTC))
                    .where(CARD_PICTURES.ID.`in`(ids).and(CARD_PICTURES.STATE.eq(CardPictures.PENDING)))
                    .returningResult(CARD_PICTURES.ID, CARD_PICTURES.STORED_AT)
                    .fetch()
                    .associate { it.value1()!! to (it.value2() != null) }
            }
        }!!

    /** Step 2: the number of uploads given up. */
    private fun giveUpUploads(now: Instant): Int {
        val ids =
            transactions.execute {
                val stale =
                    CARD_PICTURES.STATE
                        .eq(CardPictures.PENDING)
                        .and(CARD_PICTURES.SOURCE_PICTURE_ID.isNull)
                        .and(CARD_PICTURES.STORED_AT.isNull)
                        .and(CARD_PICTURES.CREATED_AT.lt(now.minus(GIVE_UP).atOffset(ZoneOffset.UTC)))
                val locked =
                    dsl
                        .select(CARD_PICTURES.ID)
                        .from(CARD_PICTURES)
                        .where(stale)
                        .orderBy(CARD_PICTURES.ID)
                        .forUpdate()
                        .fetch(CARD_PICTURES.ID)
                        .filterNotNull()
                if (locked.isEmpty()) {
                    emptyList()
                } else {
                    dsl
                        .update(CARD_PICTURES)
                        .set(CARD_PICTURES.STATE, CardPictures.REMOVED)
                        .set(CARD_PICTURES.REMOVED_REASON, ORPHAN)
                        .set(CARD_PICTURES.REMOVED_AT, now.atOffset(ZoneOffset.UTC))
                        .where(CARD_PICTURES.ID.`in`(locked).and(stale))
                        .returningResult(CARD_PICTURES.ID)
                        .fetch(CARD_PICTURES.ID)
                        .filterNotNull()
                }
            }!!
        val spool = CardPictureSpool(Path.of(properties.spool))
        ids.forEach { spool.finish(SpoolJob(it, SpoolAction.UPLOAD)) }
        return ids.size
    }

    /** Step 3, after steps 1 and 2 committed. */
    private fun writeDeleteJobs(
        now: Instant,
        storedOrphans: Set<String>,
    ): Int {
        val older =
            dsl
                .select(CARD_PICTURES.ID)
                .from(CARD_PICTURES)
                .where(
                    CARD_PICTURES.STATE
                        .eq(CardPictures.REMOVED)
                        .and(CARD_PICTURES.STORED_AT.isNotNull)
                        .and(CARD_PICTURES.REMOVED_AT.lt(now.minus(GRACE).atOffset(ZoneOffset.UTC))),
                ).orderBy(CARD_PICTURES.ID)
                .fetch(CARD_PICTURES.ID)
                .filterNotNull()
        val ids = (storedOrphans + older).sorted()
        val spool = CardPictureSpool(Path.of(properties.spool))
        ids.forEach { spool.writeJob(it, SpoolAction.DELETE) }
        return ids.size
    }

    /** Step 4. */
    private fun writeCopyJobs(now: Instant): Int {
        val ids =
            dsl
                .select(CARD_PICTURES.ID)
                .from(CARD_PICTURES)
                .where(
                    CARD_PICTURES.STATE
                        .ne(CardPictures.REMOVED)
                        .and(CARD_PICTURES.SOURCE_PICTURE_ID.isNotNull)
                        .and(CARD_PICTURES.STORED_AT.isNull)
                        .and(CARD_PICTURES.CREATED_AT.lt(now.minus(COPY_RETRY).atOffset(ZoneOffset.UTC))),
                ).orderBy(CARD_PICTURES.ID)
                .fetch(CARD_PICTURES.ID)
                .filterNotNull()
        val spool = CardPictureSpool(Path.of(properties.spool))
        ids.forEach { spool.writeJob(it, SpoolAction.COPY) }
        return ids.size
    }

    /** Step 5. */
    private fun purge(now: Instant): Int {
        val removed = CARD_PICTURES.`as`("removed")
        val live = CARD_PICTURES.`as`("live")
        return dsl
            .deleteFrom(removed)
            .where(
                removed.STATE
                    .eq(CardPictures.REMOVED)
                    .and(removed.REMOVED_AT.lt(now.minus(KEEP_REMOVED).atOffset(ZoneOffset.UTC)))
                    .and(removed.STORED_AT.isNull)
                    .andNotExists(
                        DSL
                            .selectOne()
                            .from(live)
                            .where(
                                live.STATE
                                    .ne(CardPictures.REMOVED)
                                    .and(
                                        DSL
                                            .coalesce(live.SOURCE_PICTURE_ID, live.ID)
                                            .eq(DSL.coalesce(removed.SOURCE_PICTURE_ID, removed.ID)),
                                    ),
                            ),
                    ),
            ).execute()
    }

    /** Step 6. */
    private fun sweep(
        store: AssetStore,
        now: Instant,
    ): Int {
        val cutoff = now.minus(GRACE)
        val old = store.listWithTimes(CardPictureService.PREFIX).filter { it.modified.isBefore(cutoff) }.map { it.key }
        var swept = 0
        for (chunk in old.chunked(KEYS_PER_QUERY)) {
            val known =
                dsl
                    .select(CARD_PICTURES.STORAGE_KEY, CARD_PICTURES.THUMB_KEY)
                    .from(CARD_PICTURES)
                    .where(CARD_PICTURES.STORAGE_KEY.`in`(chunk).or(CARD_PICTURES.THUMB_KEY.`in`(chunk)))
                    .fetch()
                    .flatMap { listOf(it.value1(), it.value2()) }
                    .toSet()
            for (key in chunk) {
                if (key in known) continue
                store.delete(key)
                swept++
            }
        }
        return swept
    }

    companion object {
        /** Plan 3.4: an upload has a day to be saved, and nothing younger is swept. */
        val GRACE: Duration = Duration.ofHours(24)

        /** Plan 3.4: rows of removed pictures stay 30 days for the admin record. */
        val KEEP_REMOVED: Duration = Duration.ofDays(30)

        /** Plan 5.1: an upload the worker has not stored a day after its creation is given up. */
        val GIVE_UP: Duration = Duration.ofHours(24)

        /** A fork's copy not stored this long after the fork gets its copy job again. */
        val COPY_RETRY: Duration = Duration.ofMinutes(30)

        private const val ORPHAN = "orphan"
        private const val KEYS_PER_QUERY = 500
    }
}

/** What one cleanup run did. [exitCode]: 0, or 1 when it failed ([error]). */
data class CardPictureCleanupResult(
    /** Pending pictures no document or draft names, past the grace window, now removed (`orphan`). */
    val orphaned: Int,
    /** Pending uploads not stored a day after their creation, now removed (`orphan`). */
    val givenUp: Int,
    /** Delete jobs written for removed pictures whose objects may still be in the store. */
    val deleteJobs: Int,
    /** Copy jobs written again for a fork's copies not stored [CardPictureCleanup.COPY_RETRY] after the fork. */
    val copyJobs: Int,
    /** Removed rows past the 30 days, deleted. */
    val purged: Int,
    /** Moderation records past their retention, deleted. */
    val records: Int,
    /** Handled reports past their retention, deleted. */
    val reports: Int,
    /** Inquiries handled more than a year ago, deleted. */
    val inquiries: Int,
    /** Reply emails of inquiries handled more than 30 days ago, emptied. */
    val replyEmails: Int,
    /** Keys under the prefix with no row, past the grace window, deleted from the store. */
    val swept: Int,
    val error: String?,
) {
    val exitCode: Int get() = if (error == null) ImportResult.EXIT_OK else ImportResult.EXIT_FAILED
}
