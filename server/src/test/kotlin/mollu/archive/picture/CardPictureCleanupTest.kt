package mollu.archive.picture

import mollu.archive.jooq.tables.references.CARD_PICTURES
import mollu.archive.tactic.TacticSamples
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.extension.ExtendWith
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.system.CapturedOutput
import org.springframework.boot.test.system.OutputCaptureExtension
import org.springframework.transaction.PlatformTransactionManager
import org.springframework.transaction.support.TransactionTemplate
import java.nio.file.Files
import java.time.Duration
import java.time.Instant
import java.util.concurrent.Executors
import java.util.concurrent.Future
import java.util.concurrent.TimeUnit
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlin.test.fail

/**
 * The daily card picture cleanup (Step 14b, card pictures plan 3.4 and 10): orphaned uploads past
 * the grace window, delete jobs for removed pictures whose objects may remain, keys without a row,
 * removed rows past 30 days, and the race with a save that attaches a pending picture.
 */
@ExtendWith(OutputCaptureExtension::class)
class CardPictureCleanupTest : CardPictureDbTest() {
    @Autowired
    lateinit var cleanup: CardPictureCleanup

    @Autowired
    lateinit var pictures: CardPictures

    @Autowired
    lateinit var transactionManager: PlatformTransactionManager

    private val store = MemoryAssetStore()
    private var author = 0L
    private var tacticId = 0L

    @BeforeEach
    fun setUp() {
        author = insertMember("picture-cleanup-author")
        tacticId = tacticId(createTactic(author))
    }

    // ---- 1. orphans ----

    @Test
    fun `a pending picture past the grace window that no document or draft names becomes an orphan`() {
        val orphan = insertPicture(tacticId, author, createdAgo = PAST_GRACE)
        val fresh = insertPicture(tacticId, author, createdAgo = Duration.ofHours(23))
        val inDraft = insertPicture(tacticId, author, createdAgo = PAST_GRACE)
        val inDocument = insertPicture(tacticId, author, createdAgo = PAST_GRACE)
        val ofDeletedTactic = insertPicture(null, author, createdAgo = PAST_GRACE)
        dsl.execute(
            "update tactics set draft = cast(? as jsonb), draft_saved_at = now(), " +
                "document = jsonb_set(document, '{note}', to_jsonb(cast(? as text))) where id = ?",
            """{"v":2,"tactic":{"document":{"parties":[{"steps":[{"picture":{"id":"$inDraft"}}]}]}}}""",
            "a note naming $inDocument",
            tacticId,
        )

        val result = cleanup.run(store)

        for (id in listOf(orphan, ofDeletedTactic)) {
            val row = row(id)
            assertEquals("removed", row.state)
            assertEquals("orphan", row.removedReason)
            assertNotNull(row.removedAt)
        }
        for (id in listOf(fresh, inDraft, inDocument)) assertEquals("pending", row(id).state, id)
        assertEquals(2, result.orphaned)
        assertEquals(0, result.exitCode)
    }

    @Test
    fun `attached pictures are never orphans, however old`() {
        val attached = insertPicture(tacticId, author, state = "attached", createdAgo = Duration.ofDays(400))

        cleanup.run(store)

        assertEquals("attached", row(attached).state)
    }

    // ---- 2. delete jobs ----

    @Test
    fun `removed pictures whose objects may remain get delete jobs, outside the grace window`() {
        val stored = insertPicture(tacticId, author, state = "removed", createdAgo = PAST_GRACE)
        val gone = insertPicture(tacticId, author, state = "removed", createdAgo = PAST_GRACE, stored = false)
        val recent = insertPicture(tacticId, author, state = "removed", createdAgo = Duration.ofHours(1))

        val result = cleanup.run(store)

        assertEquals(setOf(CardPictureSpool.jobName(stored, SpoolAction.DELETE)), jobs())
        assertFalse(CardPictureSpool.jobName(gone, SpoolAction.DELETE) in jobs())
        assertFalse(CardPictureSpool.jobName(recent, SpoolAction.DELETE) in jobs())
        assertEquals(1, result.deleteJobs)
    }

    @Test
    fun `an orphan made in this run gets its delete job in the same run`() {
        val orphan = insertPicture(tacticId, author, createdAgo = PAST_GRACE)

        cleanup.run(store)

        assertEquals("removed", row(orphan).state)
        assertEquals(setOf(CardPictureSpool.jobName(orphan, SpoolAction.DELETE)), jobs())
    }

    // ---- 3. keys without a row ----

    @Test
    fun `keys under the prefix without a row are deleted once older than the grace window`() {
        val old = Instant.now().minus(PAST_GRACE)
        val known = insertPicture(tacticId, author, state = "attached", files = false)
        store.seed(row(known).storageKey!!, byteArrayOf(1), old)
        store.seed(row(known).thumbKey!!, byteArrayOf(1), old)
        store.seed("${LARGE}0123456789abcdef0123456789abcdef.webp", byteArrayOf(1), old)
        store.seed("${THUMB}0123456789abcdef0123456789abcdef.webp", byteArrayOf(1), old)
        store.seed("${LARGE}fedcba9876543210fedcba9876543210.webp", byteArrayOf(1), Instant.now().minusSeconds(60))
        store.seed("students/icon/1-0123456789ab.webp", byteArrayOf(1), old)

        val result = cleanup.run(store)

        assertEquals(
            setOf(
                row(known).storageKey,
                row(known).thumbKey,
                "${LARGE}fedcba9876543210fedcba9876543210.webp",
                "students/icon/1-0123456789ab.webp",
            ),
            store.objects.keys,
        )
        assertEquals(2, result.swept)
    }

    // ---- 4. purge ----

    @Test
    fun `removed rows are purged after 30 days unless their family still has a live picture`() {
        val lone = insertPicture(tacticId, author, state = "removed", createdAgo = PAST_KEEP, stored = false)
        val withLiveCopy = insertPicture(tacticId, author, state = "removed", createdAgo = PAST_KEEP, stored = false)
        insertPicture(tacticId, author, state = "attached", sourceId = withLiveCopy)
        val removedCopy =
            insertPicture(
                tacticId,
                author,
                state = "removed",
                sourceId = withLiveCopy,
                createdAgo = PAST_KEEP,
                stored = false,
            )
        val young = insertPicture(tacticId, author, state = "removed", createdAgo = Duration.ofDays(29), stored = false)
        val stillStored = insertPicture(tacticId, author, state = "removed", createdAgo = PAST_KEEP)

        val result = cleanup.run(store)

        assertNull(dsl.fetchOne(CARD_PICTURES, CARD_PICTURES.ID.eq(lone)))
        for (id in listOf(withLiveCopy, removedCopy, young, stillStored)) {
            assertNotNull(dsl.fetchOne(CARD_PICTURES, CARD_PICTURES.ID.eq(id)), id)
        }
        assertEquals(1, result.purged)
    }

    // ---- lost and failing jobs ----

    @Test
    fun `a fork's copy still not stored after 30 minutes gets its copy job again`() {
        val lost =
            insertPicture(
                tacticId,
                author,
                state = "attached",
                sourceId = SOURCE,
                stored = false,
                createdAgo = Duration.ofMinutes(31),
            )
        insertPicture(
            tacticId,
            author,
            state = "attached",
            sourceId = SOURCE,
            stored = false,
            createdAgo = Duration.ofMinutes(10),
        )
        insertPicture(tacticId, author, state = "attached", sourceId = SOURCE, createdAgo = Duration.ofHours(2))
        insertPicture(
            tacticId,
            author,
            state = "removed",
            removedReason = "deleted",
            sourceId = SOURCE,
            stored = false,
            createdAgo = Duration.ofHours(2),
        )

        val result = cleanup.run(store)

        assertEquals(setOf(CardPictureSpool.jobName(lost, SpoolAction.COPY)), jobs())
        assertEquals(0, result.exitCode)
    }

    @Test
    fun `a pending upload still not stored a day after it was made is given up with its spool files and job`() {
        val givenUp = insertPicture(tacticId, author, stored = false, files = false, createdAgo = PAST_GRACE)
        val young = insertPicture(tacticId, author, stored = false, files = false, createdAgo = Duration.ofHours(23))
        // Both named in the draft, so neither is an orphan of step 1.
        dsl.execute(
            "update tactics set draft = cast(? as jsonb), draft_saved_at = now() where id = ?",
            """{"v":2,"names":["$givenUp","$young"]}""",
            tacticId,
        )
        for (id in listOf(givenUp, young)) waitingUpload(id)

        val result = cleanup.run(store)

        val row = row(givenUp)
        assertEquals("removed", row.state)
        assertEquals("orphan", row.removedReason)
        assertNotNull(row.removedAt)
        assertFalse(Files.exists(spool.resolve("$givenUp${CardPictureSpool.LARGE}")))
        assertFalse(Files.exists(spool.resolve("$givenUp${CardPictureSpool.THUMB}")))
        assertEquals("pending", row(young).state)
        assertTrue(Files.exists(spool.resolve("$young${CardPictureSpool.LARGE}")))
        assertEquals(setOf(CardPictureSpool.jobName(young, SpoolAction.UPLOAD)), jobs())
        assertEquals(0, result.exitCode)
    }

    @Test
    fun `an attached upload still not stored after a day is never given up, and its job stays`() {
        val attached =
            insertPicture(tacticId, author, state = "attached", stored = false, files = false, createdAgo = PAST_GRACE)
        waitingUpload(attached)

        cleanup.run(store)

        assertEquals("attached", row(attached).state)
        assertTrue(Files.exists(spool.resolve("$attached${CardPictureSpool.LARGE}")))
        assertEquals(setOf(CardPictureSpool.jobName(attached, SpoolAction.UPLOAD)), jobs())
    }

    // ---- the race with a save (plan 3.4, 10) ----

    @Test
    fun `a save that attaches a pending picture while the cleanup runs ends with the picture attached`() {
        val id = insertPicture(tacticId, author, createdAgo = PAST_GRACE)
        val document =
            TacticSamples.document(listOf(TacticSamples.party(steps = listOf(TacticSamples.card("s0", picture = id)))))
        val executor = Executors.newSingleThreadExecutor()
        try {
            var running: Future<CardPictureCleanupResult>? = null
            TransactionTemplate(transactionManager).executeWithoutResult {
                // The save's own lock and attach: the row is locked until this transaction commits.
                val check = pictures.checkSave(tacticId, author, document, "/tactic/document")
                assertEquals(listOf(id), check.kept)
                pictures.attach(tacticId, check.kept)
                running = executor.submit<CardPictureCleanupResult> { cleanup.run(store) }
                awaitLockWait()
            }
            val result = running!!.get(30, TimeUnit.SECONDS)

            assertEquals("attached", row(id).state)
            assertNull(row(id).removedAt)
            assertEquals(0, result.orphaned)
            assertEquals(emptySet(), jobs())
        } finally {
            executor.shutdownNow()
        }
    }

    // ---- the log ----

    @Test
    fun `the cleanup logs counts and no key`(output: CapturedOutput) {
        val orphan = insertPicture(tacticId, author, createdAgo = PAST_GRACE)
        store.seed("${LARGE}0123456789abcdef0123456789abcdef.webp", byteArrayOf(1), Instant.now().minus(PAST_GRACE))

        cleanup.run(store)

        assertFalse(CardPictureService.PREFIX in output.all, output.all)
        assertFalse(orphan in output.all, output.all)
        assertTrue("1 orphaned" in output.all, output.all)
    }

    @Test
    fun `a store failure fails the run and leaves the rows' changes made so far`() {
        val orphan = insertPicture(tacticId, author, createdAgo = PAST_GRACE)
        store.failing = true

        val result = cleanup.run(store)

        assertEquals(1, result.exitCode)
        assertEquals("removed", row(orphan).state)
    }

    // ---- helpers ----

    /** The two spool files of [id] and its upload job, as the upload leaves them. */
    private fun waitingUpload(id: String) {
        Files.createDirectories(spool)
        Files.write(spool.resolve("$id${CardPictureSpool.LARGE}"), byteArrayOf(1))
        Files.write(spool.resolve("$id${CardPictureSpool.THUMB}"), byteArrayOf(2))
        CardPictureSpool(spool).writeJob(id, SpoolAction.UPLOAD)
    }

    /**
     * Waits until another connection waits for a lock: the cleanup's `for update` on the row this
     * test's transaction holds. pg_locks is read live, not from a snapshot of this transaction.
     */
    private fun awaitLockWait() {
        val deadline = System.nanoTime() + Duration.ofSeconds(15).toNanos()
        while (System.nanoTime() < deadline) {
            val waiting = dsl.fetchValue("select count(*) from pg_locks where not granted") as Number
            if (waiting.toInt() > 0) return
            Thread.sleep(50)
        }
        fail("the cleanup never waited for the row lock of the save")
    }

    companion object {
        val PAST_GRACE: Duration = Duration.ofHours(25)
        val PAST_KEEP: Duration = Duration.ofDays(31)
        const val SOURCE = "p_0000000000000000"
    }
}
