package mollu.archive.picture

import mollu.archive.assets.AssetStore
import mollu.archive.assets.AssetStores
import mollu.archive.assets.AssetsProperties
import mollu.archive.basedata.ImportResult
import mollu.archive.jooq.tables.records.CardPicturesRecord
import mollu.archive.jooq.tables.references.CARD_PICTURES
import mollu.archive.security.AuthClock
import org.jooq.DSLContext
import org.jooq.impl.DSL
import org.slf4j.LoggerFactory
import org.springframework.stereotype.Service
import java.nio.file.Path
import java.security.MessageDigest
import java.time.ZoneOffset
import java.util.HexFormat

/**
 * The card picture worker (Step 14b, card pictures plan 3.3, 3.4, 7 and 11.1 B): the
 * `card-picture-worker` command. Production runs it as `mollu-copy`, the only user with the
 * role's asset rights; the web app, which has none, leaves its jobs in the spool
 * ([CardPictureSpool]). One run takes the spool's jobs, uploads, then copies, then deletes, and
 * looks again until a look finds no job it has not tried, so jobs written during a run are not left
 * waiting for the next start.
 *
 * - **upload**: the row's two spool files, checked again, go under the row's keys; the row gets
 *   `stored_at`. Nothing is put for a removed row.
 * - **copy** (a fork): the objects of a stored row of the same family (the same
 *   `source_picture_id`, or the first upload itself) and the same SHA-256 go under the row's keys.
 *   The source may be removed by its author (`deleted`) while its objects remain, so the author's
 *   delete does not reach the fork's copy (spec 6.6, plan 7); an `admin` removal takes the family.
 * - **delete**: only for a removed row. While a not removed row of the same family and SHA-256
 *   still waits for its copy (`stored_at` empty), the job stays and the objects with it. Otherwise
 *   both keys are deleted, both paths invalidated (not for an orphan, which nobody else has seen),
 *   and `stored_at` is emptied: the cleanup then knows the objects are gone.
 *
 * A job never names a key or a path: the keys come from the row, and their form is checked here
 * too. A job with no row, or nothing left to do, is dropped with its files. A job that fails (the
 * store, the CDN, a file that fails its checks) stays with its files for the next run, and the
 * run's exit code is 2. The log has counts and the kind of failure only, never a key or an ID.
 */
@Service
class CardPictureWorker(
    private val dsl: DSLContext,
    private val assets: AssetsProperties,
    private val clock: AuthClock,
    private val properties: CardPicturesProperties,
) {
    private val log = LoggerFactory.getLogger(javaClass)

    private enum class Outcome { UPLOADED, COPIED, DELETED, SKIPPED, FAILED }

    /**
     * One run over the spool. [store] and [cdn] are for tests; the command opens the store of
     * `mollu.assets.store` and the CDN of `mollu.card-pictures.distribution-id`.
     */
    fun run(
        store: AssetStore? = null,
        cdn: CdnInvalidator? = null,
    ): CardPictureWorkerResult {
        val spool = CardPictureSpool(Path.of(properties.spool))
        val outcomes = mutableListOf<Outcome>()
        var refused = 0
        val opened = mutableListOf<AutoCloseable>()
        val error =
            try {
                val target = store ?: AssetStores.open(assets).also { (it as? AutoCloseable)?.let(opened::add) }
                val invalidator =
                    cdn ?: CdnInvalidator.open(properties, assets).also { (it as? AutoCloseable)?.let(opened::add) }
                val tried = HashSet<SpoolJob>()
                while (true) {
                    val scan = spool.scan()
                    refused = scan.refused
                    val fresh = scan.jobs.filter { it !in tried }.sortedBy { ORDER.indexOf(it.action) }
                    if (fresh.isEmpty()) break
                    for (job in fresh) {
                        tried += job
                        outcomes += process(spool, job, target, invalidator)
                    }
                }
                null
            } catch (e: Exception) {
                // The class only: store messages name keys and buckets.
                e.javaClass.simpleName
            } finally {
                opened.forEach { it.close() }
            }
        val result =
            CardPictureWorkerResult(
                uploaded = outcomes.count { it == Outcome.UPLOADED },
                copied = outcomes.count { it == Outcome.COPIED },
                deleted = outcomes.count { it == Outcome.DELETED },
                skipped = outcomes.count { it == Outcome.SKIPPED },
                failed = outcomes.count { it == Outcome.FAILED },
                refused = refused,
                error = error,
            )
        val line =
            "Card picture worker: {} uploaded, {} copied, {} deleted, {} skipped, {} failed, {} refused{}"
        val args =
            arrayOf<Any>(
                result.uploaded,
                result.copied,
                result.deleted,
                result.skipped,
                result.failed,
                result.refused,
                error?.let { "; the run stopped on $it" } ?: "",
            )
        if (result.exitCode == ImportResult.EXIT_OK) log.info(line, *args) else log.warn(line, *args)
        return result
    }

    private fun process(
        spool: CardPictureSpool,
        job: SpoolJob,
        store: AssetStore,
        cdn: CdnInvalidator,
    ): Outcome =
        try {
            val row = dsl.selectFrom(CARD_PICTURES).where(CARD_PICTURES.ID.eq(job.pictureId)).fetchOne()
            val outcome =
                when {
                    row == null -> Outcome.SKIPPED
                    job.action == SpoolAction.UPLOAD -> upload(spool, row, store)
                    job.action == SpoolAction.COPY -> copy(row, store)
                    else -> delete(row, store, cdn)
                }
            spool.finish(job)
            outcome
        } catch (e: Exception) {
            log.warn(
                "Card picture worker: one {} job failed ({}); it stays for the next run",
                job.action.code,
                e.javaClass.simpleName,
            )
            Outcome.FAILED
        }

    private fun upload(
        spool: CardPictureSpool,
        row: CardPicturesRecord,
        store: AssetStore,
    ): Outcome {
        if (row.state == CardPictures.REMOVED || row.storedAt != null) return Outcome.SKIPPED
        val format = checkKeys(row)
        val id = row.id!!
        val large =
            spool.readFile(id, CardPictureSpool.LARGE, MAX_LARGE_BYTES)
                ?: throw SpoolRefusedException("no large file")
        val thumb =
            spool.readFile(id, CardPictureSpool.THUMB, MAX_THUMB_BYTES)
                ?: throw SpoolRefusedException("no thumbnail file")
        checkFiles(large, thumb, row, format)
        store.put(row.storageKey!!, large, format.contentType)
        store.put(row.thumbKey!!, thumb, format.contentType)
        markStored(id)
        return Outcome.UPLOADED
    }

    private fun copy(
        row: CardPicturesRecord,
        store: AssetStore,
    ): Outcome {
        if (row.state == CardPictures.REMOVED || row.storedAt != null) return Outcome.SKIPPED
        val format = checkKeys(row)
        val family = row.sourcePictureId ?: row.id!!
        val source =
            dsl
                .selectFrom(CARD_PICTURES)
                .where(
                    DSL
                        .coalesce(CARD_PICTURES.SOURCE_PICTURE_ID, CARD_PICTURES.ID)
                        .eq(family)
                        .and(CARD_PICTURES.CONTENT_SHA256.eq(row.contentSha256))
                        .and(
                            CARD_PICTURES.STATE
                                .ne(CardPictures.REMOVED)
                                .or(CARD_PICTURES.REMOVED_REASON.eq(CardPictures.DELETED)),
                        ).and(CARD_PICTURES.STORED_AT.isNotNull)
                        .and(CARD_PICTURES.ID.ne(row.id)),
                ).orderBy(CARD_PICTURES.STORED_AT, CARD_PICTURES.ID)
                .limit(1)
                .fetchOne()
                ?: throw IllegalStateException("no stored picture of the family")
        checkKeys(source)
        val large = store.read(source.storageKey!!) ?: throw IllegalStateException("source large picture missing")
        val thumb = store.read(source.thumbKey!!) ?: throw IllegalStateException("source thumbnail missing")
        checkFiles(large, thumb, row, format)
        store.put(row.storageKey!!, large, format.contentType)
        store.put(row.thumbKey!!, thumb, format.contentType)
        markStored(row.id!!)
        return Outcome.COPIED
    }

    private fun delete(
        row: CardPicturesRecord,
        store: AssetStore,
        cdn: CdnInvalidator,
    ): Outcome {
        // Never delete the objects of a live picture on a job's word.
        if (row.state != CardPictures.REMOVED) return Outcome.SKIPPED
        checkKeys(row)
        // A fork's copy that waits for these objects goes first (spec 6.6, plan 7).
        if (row.removedReason == CardPictures.DELETED && copyWaits(row)) {
            throw IllegalStateException("a copy of the family waits for these objects")
        }
        store.delete(row.storageKey!!)
        store.delete(row.thumbKey!!)
        if (row.removedReason != ORPHAN) cdn.invalidate(listOf("/${row.storageKey}", "/${row.thumbKey}"))
        dsl
            .update(CARD_PICTURES)
            .setNull(CARD_PICTURES.STORED_AT)
            .where(CARD_PICTURES.ID.eq(row.id))
            .execute()
        return Outcome.DELETED
    }

    /** Whether a not removed row of [row]'s family and SHA-256 still waits for its copy. */
    private fun copyWaits(row: CardPicturesRecord): Boolean =
        dsl.fetchExists(
            CARD_PICTURES,
            DSL
                .coalesce(CARD_PICTURES.SOURCE_PICTURE_ID, CARD_PICTURES.ID)
                .eq(row.sourcePictureId ?: row.id!!)
                .and(CARD_PICTURES.CONTENT_SHA256.eq(row.contentSha256))
                .and(CARD_PICTURES.STATE.ne(CardPictures.REMOVED))
                .and(CARD_PICTURES.STORED_AT.isNull)
                .and(CARD_PICTURES.ID.ne(row.id)),
        )

    private fun markStored(id: String) {
        dsl
            .update(CARD_PICTURES)
            .set(CARD_PICTURES.STORED_AT, clock.now().atOffset(ZoneOffset.UTC))
            .where(CARD_PICTURES.ID.eq(id).and(CARD_PICTURES.STORED_AT.isNull))
            .execute()
    }

    /**
     * The row's keys must be `user/card-pictures/<32 hex>.<ext>` and the thumbnail the same name
     * under `thumb/`, as the web app makes them; the database checks the prefixes, and this checks
     * the whole form once more. Answers the format the extension names.
     */
    private fun checkKeys(row: CardPicturesRecord): StoredFormat {
        val match =
            LARGE_KEY.matchEntire(row.storageKey.orEmpty())
                ?: throw SpoolRefusedException("not a card picture key")
        if (row.thumbKey != CardPictureService.THUMB_PREFIX + match.groupValues[1]) {
            throw SpoolRefusedException("not the thumbnail key of the large one")
        }
        return StoredFormat.entries.first { it.extension == match.groupValues[2] }
    }

    /**
     * The files once more before they go out: the large one is the row's size and SHA-256, and both
     * carry the signature of the row's format, so nothing but that image type reaches the asset host.
     */
    private fun checkFiles(
        large: ByteArray,
        thumb: ByteArray,
        row: CardPicturesRecord,
        format: StoredFormat,
    ) {
        if (large.size != row.bytes) throw SpoolRefusedException("large picture size differs from the row")
        if (sha256(large) != row.contentSha256) throw SpoolRefusedException("large picture hash differs from the row")
        if (!hasSignature(large, format) || !hasSignature(thumb, format)) {
            throw SpoolRefusedException("not a ${format.extension} file")
        }
    }

    companion object {
        /** Uploads first, so a fork's copy finds its family stored; deletes last. */
        private val ORDER = listOf(SpoolAction.UPLOAD, SpoolAction.COPY, SpoolAction.DELETE)

        private const val ORPHAN = "orphan"

        /** No large picture is larger than an upload may be. */
        const val MAX_LARGE_BYTES = CardPictureCodec.MAX_BYTES

        /** A 320-pixel thumbnail is tens of kilobytes. */
        const val MAX_THUMB_BYTES = 1024 * 1024

        private val LARGE_KEY =
            Regex("""^${Regex.escape(CardPictureService.PREFIX)}([0-9a-f]{32}\.(webp|jpg))$""")

        private fun sha256(bytes: ByteArray): String =
            HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes))

        /**
         * WebP: `RIFF`, the RIFF size (the file less 8 bytes), `WEBP`. JPEG: the start-of-image
         * marker and the next marker's `FF`.
         */
        fun hasSignature(
            bytes: ByteArray,
            format: StoredFormat,
        ): Boolean =
            when (format) {
                StoredFormat.WEBP -> {
                    bytes.size >= WEBP_HEADER &&
                        ascii(bytes, 0, "RIFF") &&
                        ascii(bytes, RIFF_TYPE_AT, "WEBP") &&
                        leInt(bytes, RIFF_SIZE_AT).toLong() == bytes.size.toLong() - RIFF_SIZE_EXCLUDES
                }

                StoredFormat.JPEG -> {
                    bytes.size >= JPEG_SIGNATURE.size &&
                        JPEG_SIGNATURE.indices.all { bytes[it] == JPEG_SIGNATURE[it] }
                }
            }

        private const val WEBP_HEADER = 12
        private const val RIFF_SIZE_AT = 4
        private const val RIFF_TYPE_AT = 8
        private const val RIFF_SIZE_EXCLUDES = 8
        private val JPEG_SIGNATURE = byteArrayOf(0xFF.toByte(), 0xD8.toByte(), 0xFF.toByte())

        private fun ascii(
            bytes: ByteArray,
            at: Int,
            text: String,
        ): Boolean = text.indices.all { bytes[at + it] == text[it].code.toByte() }

        private fun leInt(
            bytes: ByteArray,
            at: Int,
        ): Int =
            (bytes[at].toInt() and 0xFF) or
                ((bytes[at + 1].toInt() and 0xFF) shl 8) or
                ((bytes[at + 2].toInt() and 0xFF) shl 16) or
                ((bytes[at + 3].toInt() and 0xFF) shl 24)
    }
}

/**
 * What one worker run did. [exitCode]: 0, 2 when a job failed or was refused (failed jobs stay for
 * the next run), 1 when the run itself failed ([error]).
 */
data class CardPictureWorkerResult(
    val uploaded: Int,
    val copied: Int,
    val deleted: Int,
    /** Jobs with nothing left to do: no row, a removed row, or already stored. */
    val skipped: Int,
    val failed: Int,
    /** Job files that are not jobs the web app writes (a link, a stray member, an unknown action). */
    val refused: Int,
    val error: String?,
) {
    val exitCode: Int
        get() =
            when {
                error != null -> ImportResult.EXIT_FAILED
                failed > 0 || refused > 0 -> ImportResult.EXIT_ATTENTION
                else -> ImportResult.EXIT_OK
            }
}
