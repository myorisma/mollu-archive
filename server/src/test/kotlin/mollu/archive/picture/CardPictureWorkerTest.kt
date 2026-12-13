package mollu.archive.picture

import mollu.archive.assets.TestWebp
import mollu.archive.jooq.tables.references.CARD_PICTURES
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.extension.ExtendWith
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.system.CapturedOutput
import org.springframework.boot.test.system.OutputCaptureExtension
import java.awt.Color
import java.nio.file.Files
import java.security.MessageDigest
import java.util.HexFormat
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

/**
 * The card picture worker (Step 14b, card pictures plan 3.3, 3.4, 7 and 11.1 B): the upload, delete
 * and copy jobs of the spool against an asset store in memory and a recording CDN. The keys always
 * come from the row; the files are checked again before they go out; a failed job stays for the
 * next run, and the log has counts only.
 */
@ExtendWith(OutputCaptureExtension::class)
class CardPictureWorkerTest : CardPictureDbTest() {
    @Autowired
    lateinit var worker: CardPictureWorker

    @Autowired
    lateinit var pictures: CardPictures

    private val store = MemoryAssetStore()
    private val cdn = RecordingCdn()
    private var author = 0L
    private var other = 0L
    private var tacticId = 0L

    @BeforeEach
    fun setUp() {
        author = insertMember("picture-worker-author")
        other = insertMember("picture-worker-other")
        tacticId = tacticId(createTactic(author))
    }

    // ---- upload ----

    @Test
    fun `an upload puts both files under the row's keys and marks the row stored`() {
        val id = waitingUpload()

        val result = worker.run(store, cdn)

        val row = row(id)
        assertEquals(setOf(row.storageKey, row.thumbKey), store.objects.keys)
        assertContentEquals(LARGE_BYTES, store.objects.getValue(row.storageKey!!).bytes)
        assertContentEquals(THUMB_BYTES, store.objects.getValue(row.thumbKey!!).bytes)
        assertEquals("image/webp", store.objects.getValue(row.storageKey!!).contentType)
        assertNotNull(row.storedAt)
        assertEquals(emptySet(), jobs())
        assertFalse(Files.exists(spool.resolve("$id.large")))
        assertFalse(Files.exists(spool.resolve("$id.thumb")))
        // A new random key was never cached: nothing to invalidate.
        assertEquals(emptyList(), cdn.calls)
        assertEquals(1, result.uploaded)
        assertEquals(0, result.exitCode)
    }

    @Test
    fun `an upload of a removed picture puts nothing and clears its spool files`() {
        val id = waitingUpload(state = "removed")

        val result = worker.run(store, cdn)

        assertTrue(store.objects.isEmpty())
        assertNull(row(id).storedAt)
        assertEquals(emptySet(), jobs())
        assertFalse(Files.exists(spool.resolve("$id.large")))
        assertEquals(1, result.skipped)
        assertEquals(0, result.exitCode)
    }

    @Test
    fun `an upload of a picture that has no row is dropped`() {
        val id = "p_00000000000000ff"
        Files.write(spool.resolve("$id.large"), LARGE_BYTES)
        CardPictureSpool(spool).writeJob(id, SpoolAction.UPLOAD)

        val result = worker.run(store, cdn)

        assertTrue(store.objects.isEmpty())
        assertEquals(emptySet(), jobs())
        assertFalse(Files.exists(spool.resolve("$id.large")))
        assertEquals(1, result.skipped)
    }

    @Test
    fun `a file whose type is not the row's format is refused and the job stays`() {
        // The row's key says WebP; the files are a PNG and an HTML page, with a matching hash and size.
        val png = TestPictures.png(TestPictures.solid(4, 4, Color.RED))
        val pngId = waitingUpload(large = png)
        val htmlId = waitingUpload(thumb = "<html><script>alert(1)</script></html>".toByteArray())

        val result = worker.run(store, cdn)

        assertTrue(store.objects.isEmpty())
        for (id in listOf(pngId, htmlId)) {
            assertNull(row(id).storedAt)
            assertTrue(CardPictureSpool.jobName(id, SpoolAction.UPLOAD) in jobs())
            assertTrue(Files.exists(spool.resolve("$id.large")))
        }
        assertEquals(2, result.failed)
        assertEquals(2, result.exitCode)
    }

    @Test
    fun `a large file that is not the row's size or hash is refused`() {
        val id = waitingUpload()
        dsl
            .update(CARD_PICTURES)
            .set(CARD_PICTURES.BYTES, LARGE_BYTES.size + 1)
            .where(CARD_PICTURES.ID.eq(id))
            .execute()
        val second = waitingUpload()
        dsl
            .update(CARD_PICTURES)
            .set(CARD_PICTURES.CONTENT_SHA256, "b".repeat(64))
            .where(CARD_PICTURES.ID.eq(second))
            .execute()

        val result = worker.run(store, cdn)

        assertTrue(store.objects.isEmpty())
        assertEquals(2, result.failed)
        assertEquals(2, jobs().size)
    }

    @Test
    fun `a job with a member besides the action and the ID is refused and nothing is put`() {
        val id = waitingUpload()
        Files.writeString(
            spool.resolve(CardPictureSpool.jobName(id, SpoolAction.UPLOAD)),
            """{"action":"upload","pictureId":"$id","key":"students/icon/1-0123456789ab.webp"}""" + "\n",
        )

        val result = worker.run(store, cdn)

        assertTrue(store.objects.isEmpty())
        assertNull(row(id).storedAt)
        assertEquals(1, result.refused)
        assertEquals(0, result.uploaded)
        assertEquals(2, result.exitCode)
    }

    // ---- delete ----

    @Test
    fun `a delete removes both keys, invalidates their paths and marks the row not stored`() {
        val id = insertPicture(tacticId, author, state = "removed", removedReason = "deleted", files = false)
        val row = row(id)
        store.seed(row.storageKey!!, LARGE_BYTES)
        store.seed(row.thumbKey!!, THUMB_BYTES)
        val kept = insertPicture(tacticId, author, state = "attached", files = false)
        store.seed(row(kept).storageKey!!, LARGE_BYTES)
        CardPictureSpool(spool).writeJob(id, SpoolAction.DELETE)

        val result = worker.run(store, cdn)

        assertEquals(setOf(row(kept).storageKey), store.objects.keys)
        assertEquals(listOf(listOf("/${row.storageKey}", "/${row.thumbKey}")), cdn.calls.toList())
        assertNull(row(id).storedAt)
        assertEquals(emptySet(), jobs())
        assertEquals(1, result.deleted)
        assertEquals(0, result.exitCode)
    }

    @Test
    fun `an orphan's delete sends no invalidation`() {
        val id = insertPicture(tacticId, author, state = "removed", removedReason = "orphan", files = false)
        store.seed(row(id).storageKey!!, LARGE_BYTES)
        CardPictureSpool(spool).writeJob(id, SpoolAction.DELETE)

        worker.run(store, cdn)

        assertTrue(store.objects.isEmpty())
        assertEquals(emptyList(), cdn.calls)
    }

    @Test
    fun `a delete job for a picture that is not removed deletes nothing`() {
        val id = insertPicture(tacticId, author, state = "attached", files = false)
        val row = row(id)
        store.seed(row.storageKey!!, LARGE_BYTES)
        store.seed(row.thumbKey!!, THUMB_BYTES)
        CardPictureSpool(spool).writeJob(id, SpoolAction.DELETE)

        val result = worker.run(store, cdn)

        assertEquals(setOf(row.storageKey, row.thumbKey), store.objects.keys)
        assertEquals(emptyList(), cdn.calls)
        assertNotNull(row(id).storedAt)
        assertEquals(emptySet(), jobs())
        assertEquals(1, result.skipped)
    }

    @Test
    fun `a failed invalidation keeps the delete job, and the next run finishes it`() {
        val id = insertPicture(tacticId, author, state = "removed", removedReason = "admin", files = false)
        store.seed(row(id).storageKey!!, LARGE_BYTES)
        CardPictureSpool(spool).writeJob(id, SpoolAction.DELETE)
        cdn.failing = true

        assertEquals(1, worker.run(store, cdn).failed)
        assertEquals(setOf(CardPictureSpool.jobName(id, SpoolAction.DELETE)), jobs())

        cdn.failing = false
        val result = worker.run(store, cdn)
        assertEquals(1, result.deleted)
        assertEquals(1, cdn.calls.size)
        assertEquals(emptySet(), jobs())
    }

    // ---- copy ----

    @Test
    fun `a copy puts the family's stored objects under the row's new keys`() {
        val source =
            insertPicture(
                tacticId,
                author,
                state = "attached",
                bytes = LARGE_BYTES.size,
                sha256 = sha256(LARGE_BYTES),
                files = false,
            )
        store.seed(row(source).storageKey!!, LARGE_BYTES)
        store.seed(row(source).thumbKey!!, THUMB_BYTES)
        val forkId = tacticId(createTactic(other))
        val copy =
            insertPicture(
                forkId,
                other,
                state = "attached",
                sourceId = source,
                bytes = LARGE_BYTES.size,
                sha256 = sha256(LARGE_BYTES),
                files = false,
                stored = false,
            )
        CardPictureSpool(spool).writeJob(copy, SpoolAction.COPY)

        val result = worker.run(store, cdn)

        val row = row(copy)
        assertContentEquals(LARGE_BYTES, store.objects.getValue(row.storageKey!!).bytes)
        assertContentEquals(THUMB_BYTES, store.objects.getValue(row.thumbKey!!).bytes)
        assertEquals(4, store.objects.size)
        assertNotNull(row.storedAt)
        assertEquals(emptySet(), jobs())
        assertEquals(1, result.copied)
        assertEquals(0, result.exitCode)
    }

    @Test
    fun `a copy is made from a source its author removed while its objects remain`() {
        val source = storedSource(state = "removed", removedReason = "deleted")
        val copy = waitingCopy(source)
        CardPictureSpool(spool).writeJob(copy, SpoolAction.COPY)

        val result = worker.run(store, cdn)

        val row = row(copy)
        assertNotNull(row.storedAt)
        assertContentEquals(LARGE_BYTES, store.objects.getValue(row.storageKey!!).bytes)
        assertEquals(4, store.objects.size)
        assertEquals(emptySet(), jobs())
        assertEquals(1, result.copied)
        assertEquals(0, result.exitCode)
    }

    @Test
    fun `an admin removal takes the family - no copy is made from it, and the job stays`() {
        val source = storedSource(state = "removed", removedReason = "admin")
        val copy = waitingCopy(source)
        CardPictureSpool(spool).writeJob(copy, SpoolAction.COPY)

        val result = worker.run(store, cdn)

        assertNull(row(copy).storedAt)
        assertEquals(2, store.objects.size)
        assertEquals(setOf(CardPictureSpool.jobName(copy, SpoolAction.COPY)), jobs())
        assertEquals(1, result.failed)
    }

    @Test
    fun `the author's delete before the fork's copy is stored does not reach the copy`() {
        // Spec 6.6, plan 7: A deletes the tactic while B's copy waits (its job lost or not run yet).
        val source = storedSource(state = "attached")
        val sourceRow = row(source)
        val copy = waitingCopy(source)
        // The web app's own delete job, as the tactic delete writes it.
        pictures.removeOfTactic(tacticId)
        assertEquals(setOf(CardPictureSpool.jobName(source, SpoolAction.DELETE)), jobs())

        worker.run(store, cdn)

        // The delete waits for the copy: the objects stay, and so does its job.
        assertEquals(setOf(sourceRow.storageKey, sourceRow.thumbKey), store.objects.keys)
        assertNotNull(row(source).storedAt)
        assertEquals(setOf(CardPictureSpool.jobName(source, SpoolAction.DELETE)), jobs())

        // Once the copy job is there, one run copies first, then deletes.
        CardPictureSpool(spool).writeJob(copy, SpoolAction.COPY)
        val result = worker.run(store, cdn)

        val copied = row(copy)
        assertNotNull(copied.storedAt)
        assertEquals(setOf(copied.storageKey, copied.thumbKey), store.objects.keys)
        assertContentEquals(LARGE_BYTES, store.objects.getValue(copied.storageKey!!).bytes)
        assertNull(row(source).storedAt)
        assertEquals(emptySet(), jobs())
        assertEquals(1, result.copied)
        assertEquals(1, result.deleted)
        assertEquals(0, result.exitCode)
    }

    // ---- failures ----

    @Test
    fun `a store failure keeps the job and its files, the log names no key, and the next run finishes`(
        output: CapturedOutput,
    ) {
        val id = waitingUpload()
        val row = row(id)
        store.failing = true

        val failed = worker.run(store, cdn)

        assertEquals(1, failed.failed)
        assertEquals(2, failed.exitCode)
        assertEquals(setOf(CardPictureSpool.jobName(id, SpoolAction.UPLOAD)), jobs())
        assertTrue(Files.exists(spool.resolve("$id.large")))
        assertTrue(Files.exists(spool.resolve("$id.thumb")))
        assertFalse(row.storageKey!! in output.all, output.all)
        assertFalse(CardPictureService.PREFIX in output.all, output.all)
        assertFalse(id in output.all, output.all)

        store.failing = false
        val done = worker.run(store, cdn)

        assertEquals(1, done.uploaded)
        assertEquals(0, done.exitCode)
        assertEquals(emptySet(), jobs())
    }

    /**
     * The worker alarm counts the lines `WARN "Card picture worker:"` through a log metric filter in
     * infra/terraform/prod/monitoring.tf: a failed job and the failed run's summary are both such
     * lines, and a clean run writes none.
     */
    @Test
    fun `the lines the worker alarm counts are WARN lines that start with its name`(output: CapturedOutput) {
        fun counted() = output.all.lines().count { " WARN " in it && ALARM_LINE in it }

        waitingUpload()
        store.failing = true
        worker.run(store, cdn)
        assertEquals(2, counted(), output.all)

        store.failing = false
        worker.run(store, cdn)
        assertEquals(2, counted(), "a clean run writes no counted line")
    }

    // ---- helpers ----

    /** A source picture of the author's tactic whose objects are in the store. */
    private fun storedSource(
        state: String,
        removedReason: String? = null,
    ): String {
        val id =
            insertPicture(
                tacticId,
                author,
                state = state,
                removedReason = removedReason,
                bytes = LARGE_BYTES.size,
                sha256 = sha256(LARGE_BYTES),
                files = false,
            )
        store.seed(row(id).storageKey!!, LARGE_BYTES)
        store.seed(row(id).thumbKey!!, THUMB_BYTES)
        return id
    }

    /** A fork's copy of [source] in a tactic of the other member, not stored yet. */
    private fun waitingCopy(source: String): String =
        insertPicture(
            tacticId(createTactic(other)),
            other,
            state = "attached",
            sourceId = source,
            bytes = LARGE_BYTES.size,
            sha256 = sha256(LARGE_BYTES),
            files = false,
            stored = false,
        )

    /** A pending row the worker has not stored, its two files in the spool and its upload job. */
    private fun waitingUpload(
        large: ByteArray = LARGE_BYTES,
        thumb: ByteArray = THUMB_BYTES,
        state: String = "pending",
    ): String {
        val id =
            insertPicture(
                tacticId,
                author,
                state = state,
                removedReason = if (state == "removed") "deleted" else null,
                bytes = large.size,
                sha256 = sha256(large),
                files = false,
                stored = false,
            )
        Files.createDirectories(spool)
        Files.write(spool.resolve("$id${CardPictureSpool.LARGE}"), large)
        Files.write(spool.resolve("$id${CardPictureSpool.THUMB}"), thumb)
        CardPictureSpool(spool).writeJob(id, SpoolAction.UPLOAD)
        return id
    }

    private fun sha256(bytes: ByteArray): String =
        HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes))

    companion object {
        val LARGE_BYTES: ByteArray = TestWebp.bytes(1599, 1199)
        val THUMB_BYTES: ByteArray = TestWebp.bytes(319, 239)
    }
}

/** The start of the worker's WARN lines, as the alarm's log metric filter matches it. */
private const val ALARM_LINE = "Card picture worker:"
