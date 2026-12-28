package mollu.archive.officialpicture

import mollu.archive.assets.AssetKeys
import mollu.archive.assets.AssetStore
import mollu.archive.assets.AssetStoreException
import mollu.archive.assets.AssetStores
import mollu.archive.assets.AssetTakedown
import mollu.archive.assets.AssetsProperties
import mollu.archive.basedata.ImportResult
import mollu.archive.basedata.images.ImageFormat
import mollu.archive.jooq.tables.records.OfficialPictureRequestsRecord
import mollu.archive.jooq.tables.references.EVENT_PICTURES
import mollu.archive.jooq.tables.references.OFFICIAL_PICTURE_REQUESTS
import mollu.archive.jooq.tables.references.STORY_PICTURES
import org.jooq.DSLContext
import org.jooq.impl.DSL
import org.slf4j.LoggerFactory
import org.springframework.stereotype.Service
import org.springframework.transaction.support.TransactionTemplate
import java.io.IOException
import java.nio.file.Path

/** What one upload run did; [exitCode] 0 all uploaded, 2 some failed, 1 the run failed. */
data class OfficialPictureUploadResult(
    val uploaded: Int,
    val failed: Int,
    val error: String?,
) {
    val exitCode: Int
        get() =
            when {
                error != null -> ImportResult.EXIT_FAILED
                failed > 0 -> ImportResult.EXIT_ATTENTION
                else -> ImportResult.EXIT_OK
            }
}

/**
 * The upload step (plan section 3, step 4): the `upload-official-pictures` command. Production runs it
 * as `mollu-copy` with the asset role, like the card picture worker; it reads only the picture folder
 * and the rows, and never opens an outside address.
 *
 * It trusts nothing the fetch step says about the files: each fetched row's two files are read again
 * (regular files, no link followed, within their limits), their SHA-256 must be what the fetch step
 * recorded, and the WebP's signature and the size its header states are checked here without a decode.
 * The key is made from the source hash it computed itself: `<prefix>[<target>-]<12 hex digits>.webp`.
 * A taken-down prefix or target is checked just before the upload and ends the request as failed with
 * nothing written. A key already in the store is kept, never written over. The row becomes `done` with
 * the key and the hash, and the two files are removed once that is committed. A STOP file in the store
 * ends the run and leaves the rows fetched. It writes only the done columns.
 */
@Service
class OfficialPictureUploadStep(
    private val dsl: DSLContext,
    private val transactions: TransactionTemplate,
    private val properties: OfficialPicturesProperties,
    private val assets: AssetsProperties,
) {
    private val log = LoggerFactory.getLogger(javaClass)

    /**
     * One run. At its end (also after a store failure) it clears [OfficialPictureMarkers.UPLOAD_PENDING]
     * and sets it again while a row is still fetched. [store], [folder] and [markers] are for tests.
     */
    fun run(
        store: AssetStore? = null,
        folder: OfficialPictureFolder = OfficialPictureFolder(Path.of(properties.folder)),
        markers: OfficialPictureMarkers = OfficialPictureMarkers.of(properties),
    ): OfficialPictureUploadResult {
        var uploaded = 0
        var failed = 0
        var opened: AssetStore? = store
        val error =
            try {
                while (true) {
                    val (id, ok) =
                        transactions.execute {
                            takeOne(folder) { opened ?: AssetStores.open(assets).also { opened = it } }
                        } ?: break
                    // Only once the row's end is committed: a rolled-back row keeps its files for the next run.
                    try {
                        folder.remove(id)
                    } catch (e: IOException) {
                        // The fetch step removes the files of an ended row at its next run.
                        log.warn("Official picture request {}: its files cannot be removed: {}", id, e.toString())
                    }
                    if (ok) uploaded++ else failed++
                }
                null
            } catch (e: AssetStoreException) {
                "asset store: ${e.message}"
            } finally {
                if (store == null) (opened as? AutoCloseable)?.close()
            }
        markers.clear(OfficialPictureMarkers.UPLOAD_PENDING)
        val t = OFFICIAL_PICTURE_REQUESTS
        // A failed look sets it again: without it no timer run would take what is left.
        val left =
            try {
                dsl.fetchExists(t, t.STATE.eq(OfficialPictureState.FETCHED.value))
            } catch (e: RuntimeException) {
                markers.set(OfficialPictureMarkers.UPLOAD_PENDING)
                throw e
            }
        if (left) markers.set(OfficialPictureMarkers.UPLOAD_PENDING)
        if (error == null) {
            log.info("Official picture upload finished (uploaded {}, failed {})", uploaded, failed)
        } else {
            log.error("Official picture upload failed: {} (uploaded {}, failed {})", error, uploaded, failed)
        }
        return OfficialPictureUploadResult(uploaded, failed, error)
    }

    private fun takeOne(
        folder: OfficialPictureFolder,
        store: () -> AssetStore,
    ): Pair<Long, Boolean>? {
        val t = OFFICIAL_PICTURE_REQUESTS
        val row =
            dsl
                .selectFrom(t)
                .where(t.STATE.eq(OfficialPictureState.FETCHED.value))
                .orderBy(t.ID)
                .limit(1)
                .forUpdate()
                .skipLocked()
                .fetchOne() ?: return null
        val id = row.id!!
        val kind = OfficialPictureKind.of(row.kind!!)!!
        val reason =
            when {
                // Before anything reads it: a target its kind cannot have fails this row alone.
                !kind.takes(row.target) -> {
                    OfficialPictureReason.INVALID_TARGET
                }

                takenDown(dsl, kind, row.target) -> {
                    OfficialPictureReason.TAKEN_DOWN
                }

                else -> {
                    val checked = check(folder, row)
                    if (checked is Checked.Refused) {
                        checked.reason
                    } else {
                        val (sha256, webp) = (checked as Checked.Ok).let { it.sha256 to it.webp }
                        val key = keyOf(kind, row.target, sha256)
                        val target = store()
                        // A STOP ends the run with the row still fetched, to be uploaded once it is lifted.
                        if (target.isStopped()) throw AssetStoreException("the asset store holds a STOP file")
                        // Only a listed key is read (S3 refuses a missing one to a role that lists under a
                        // prefix), and a stored key is kept. A store failure ends the run: the row rolls back
                        // to fetched with its files, for the next run, with no new outside fetch.
                        if (key !in target.list(kind.prefix)) target.put(key, webp, ImageFormat.WEBP.contentType)
                        dsl
                            .update(t)
                            .set(t.STATE, OfficialPictureState.DONE.value)
                            .set(t.SHA256, sha256)
                            .set(t.STORAGE_KEY, key)
                            .set(t.FINISHED_AT, DSL.currentOffsetDateTime())
                            .where(t.ID.eq(id))
                            .execute()
                        log.info("Official picture request {} uploaded as {}", id, key)
                        return id to true
                    }
                }
            }
        fail(row, reason)
        log.warn("Official picture request {} failed: {}", id, reason.value)
        return id to false
    }

    private sealed interface Checked {
        class Ok(
            val sha256: String,
            val webp: ByteArray,
        ) : Checked

        class Refused(
            val reason: OfficialPictureReason,
        ) : Checked
    }

    private fun check(
        folder: OfficialPictureFolder,
        row: OfficialPictureRequestsRecord,
    ): Checked {
        val id = row.id!!
        val source = folder.read(folder.source(id), OfficialPictureFetcher.MAX_BYTES)
        val webp = folder.read(folder.converted(id), OfficialPictureFetchStep.MAX_CONVERTED_BYTES.toLong())
        if (source == null || webp == null) return Checked.Refused(OfficialPictureReason.FILE_CHANGED)
        val sha256 = AssetKeys.sha256(source)
        if (sha256 != row.fetchedSha256 || AssetKeys.sha256(webp) != row.convertedSha256) {
            return Checked.Refused(OfficialPictureReason.FILE_CHANGED)
        }
        if (!ImageFormat.WEBP.hasSignature(webp)) return Checked.Refused(OfficialPictureReason.WRONG_SIGNATURE)
        val size = WebpHeader.size(webp) ?: return Checked.Refused(OfficialPictureReason.UNREADABLE)
        if (size.first > MAX_WIDTH || size.first.toLong() * size.second > OfficialPictureFetchStep.MAX_PIXELS) {
            return Checked.Refused(OfficialPictureReason.TOO_MANY_PIXELS)
        }
        return Checked.Ok(sha256, webp)
    }

    private fun fail(
        row: OfficialPictureRequestsRecord,
        reason: OfficialPictureReason,
    ) {
        val t = OFFICIAL_PICTURE_REQUESTS
        dsl
            .update(t)
            .set(t.STATE, OfficialPictureState.FAILED.value)
            .set(t.REASON, reason.value)
            .set(t.FINISHED_AT, DSL.currentOffsetDateTime())
            .where(t.ID.eq(row.id))
            .execute()
    }

    companion object {
        /** The widest stored picture: the conversion's 1600px. */
        const val MAX_WIDTH = 1600

        private const val HASH_LENGTH = 12

        /** Whether the kind's prefix is taken down, or the target's row is (`event_pictures`, `story_pictures`). */
        fun takenDown(
            dsl: DSLContext,
            kind: OfficialPictureKind,
            target: String?,
        ): Boolean {
            if (AssetTakedown.isTakenDown(dsl, kind.prefix)) return true
            return when (kind) {
                OfficialPictureKind.COUPON -> {
                    false
                }

                OfficialPictureKind.KEY_ART -> {
                    dsl.fetchExists(
                        EVENT_PICTURES,
                        EVENT_PICTURES.EVENT_ID
                            .eq(target!!.toInt()) // [OfficialPictureKind.takes] checked it
                            .and(EVENT_PICTURES.KIND.eq("key_art"))
                            .and(EVENT_PICTURES.TAKEN_DOWN.isTrue),
                    )
                }

                OfficialPictureKind.MAIN_CHAPTER -> {
                    dsl.fetchExists(
                        STORY_PICTURES,
                        STORY_PICTURES.NAME
                            .eq(target)
                            .and(STORY_PICTURES.KIND.eq("main_chapter"))
                            .and(STORY_PICTURES.TAKEN_DOWN.isTrue),
                    )
                }
            }
        }

        /** The key of a picture of [kind] for [target] whose source has [sha256]. */
        fun keyOf(
            kind: OfficialPictureKind,
            target: String?,
            sha256: String,
        ): String = kind.prefix + (target?.let { "$it-" } ?: "") + sha256.take(HASH_LENGTH) + ".webp"
    }
}

/** The size a WebP states in its first chunk (`VP8 `, `VP8L` or `VP8X`), read without decoding it. */
object WebpHeader {
    fun size(bytes: ByteArray): Pair<Int, Int>? {
        if (bytes.size < 30) return null

        fun u(i: Int) = bytes[i].toInt() and 0xff
        return when (String(bytes, 12, 4, Charsets.US_ASCII)) {
            "VP8 " -> {
                if (u(23) != 0x9d || u(24) != 0x01 || u(25) != 0x2a) return null
                ((u(26) or (u(27) shl 8)) and 0x3fff) to ((u(28) or (u(29) shl 8)) and 0x3fff)
            }

            "VP8L" -> {
                if (u(20) != 0x2f) return null
                val bits = u(21) or (u(22) shl 8) or (u(23) shl 16) or (u(24) shl 24)
                ((bits and 0x3fff) + 1) to (((bits shr 14) and 0x3fff) + 1)
            }

            "VP8X" -> {
                ((u(24) or (u(25) shl 8) or (u(26) shl 16)) + 1) to ((u(27) or (u(28) shl 8) or (u(29) shl 16)) + 1)
            }

            else -> {
                null
            }
        }
    }
}
