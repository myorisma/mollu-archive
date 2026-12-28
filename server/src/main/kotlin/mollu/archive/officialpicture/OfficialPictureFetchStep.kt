package mollu.archive.officialpicture

import mollu.archive.assets.AssetKeys
import mollu.archive.assets.EventMainPicture
import mollu.archive.basedata.ImportResult
import mollu.archive.basedata.images.ImageFormat
import mollu.archive.jooq.tables.records.OfficialPictureRequestsRecord
import mollu.archive.jooq.tables.references.OFFICIAL_PICTURE_HOST_STOPS
import mollu.archive.jooq.tables.references.OFFICIAL_PICTURE_REQUESTS
import org.jooq.DSLContext
import org.jooq.impl.DSL
import org.slf4j.LoggerFactory
import org.springframework.boot.context.properties.ConfigurationProperties
import org.springframework.boot.context.properties.EnableConfigurationProperties
import org.springframework.context.annotation.Configuration
import org.springframework.stereotype.Service
import org.springframework.transaction.support.TransactionTemplate
import java.io.ByteArrayInputStream
import java.io.IOException
import java.io.UncheckedIOException
import java.nio.file.Path
import java.time.Clock
import java.time.Duration
import java.time.OffsetDateTime
import javax.imageio.ImageIO
import javax.imageio.stream.MemoryCacheImageInputStream

/**
 * `mollu.official-pictures` (plan section 3). [folder]: the picture folder between the two steps
 * (production: `/var/spool/mollu-official-pictures`, from mollu.env). [requestFolder]: the folder of
 * the run markers and the wake file ([OfficialPictureMarkers]); none in development.
 */
@ConfigurationProperties("mollu.official-pictures")
data class OfficialPicturesProperties(
    val folder: String = "storage/official-pictures",
    val requestFolder: String? = null,
)

@Configuration(proxyBeanMethods = false)
@EnableConfigurationProperties(OfficialPicturesProperties::class)
class OfficialPicturesConfiguration

/** What one fetch run did; [exitCode] 0 all fetched, 2 some failed, 1 the run failed. */
data class OfficialPictureFetchResult(
    val fetched: Int,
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
 * The fetch step (plan section 3, step 3): the `fetch-official-pictures` command. Production runs it
 * as its own user with no AWS role, and its unit blocks the metadata address and the private ranges
 * (infra/server/mollu-fetch-official-pictures.service). It never opens the asset store.
 *
 * Each run first ends as `interrupted` the rows an earlier run took and never finished. Then it takes the
 * waiting rows one at a time (`FOR UPDATE SKIP LOCKED`, so two runs never take the same one), oldest first,
 * leaving the rows of a stopped host waiting, and records the attempt (`fetching`) before the host is asked;
 * no transaction is open while it fetches. For each: the two addresses are
 * checked again ([OfficialPictureSources]), the picture is fetched once with no retry
 * ([OfficialPictureFetcher]), checked (PNG or JPEG by type and signature, at most 16 MB, the pixel count
 * from the header before the decode) and converted as `mollu coupon-picture` does (WebP, quality 80, at
 * most 1600px wide, at most 1 MB). Both files go into the picture folder and the row becomes `fetched`
 * with their SHA-256; any refusal makes it `failed` with its reason. A 403 or 429 also stops the host
 * until a person clears it. It writes only the fetch columns.
 */
@Service
class OfficialPictureFetchStep(
    private val dsl: DSLContext,
    private val transactions: TransactionTemplate,
    private val properties: OfficialPicturesProperties,
) {
    private val log = LoggerFactory.getLogger(javaClass)

    /**
     * One run. It takes no new request once it is [budget] old, so the unit's limit never cuts a
     * request in half; the rest stay waiting for the next run. At its end it sets the markers from the
     * rows, and sets [OfficialPictureMarkers.UPLOAD_PENDING] as soon as a row is fetched, so that a run
     * killed later still leaves it. [fetcher], [folder], [clock] and [markers] are for tests.
     */
    fun run(
        fetcher: OfficialPictureFetcher = OfficialPictureFetcher(),
        folder: OfficialPictureFolder = OfficialPictureFolder(Path.of(properties.folder)),
        clock: Clock = Clock.systemUTC(),
        budget: Duration = RUN_BUDGET,
        markers: OfficialPictureMarkers = OfficialPictureMarkers.of(properties),
    ): OfficialPictureFetchResult {
        val started = clock.instant()
        var fetched = 0
        var failed = failInterrupted(folder)
        var error: String? = null
        while (true) {
            if (Duration.between(started, clock.instant()) >= budget) {
                log.info("Official picture fetch: {} old, the waiting requests are left for the next run", budget)
                break
            }
            val row = transactions.execute { claim() } ?: break
            val id = row.id!!
            val outcome = fetchOne(row, fetcher)
            if (outcome is FetchOutcome.Failed) {
                transactions.executeWithoutResult {
                    fail(id, outcome.reason)
                    outcome.status?.let { stop(OfficialPictureSources.parse(row.pictureUrl!!)!!.host, it) }
                }
                log.warn("Official picture request {} failed: {}", id, outcome.reason.value)
                failed++
                continue
            }
            val (source, webp) = (outcome as Converted).let { it.source to it.webp }
            try {
                folder.write(folder.source(id), source)
                folder.write(folder.converted(id), webp)
            } catch (e: IOException) {
                transactions.executeWithoutResult { fail(id, OfficialPictureReason.FOLDER_FAILED) }
                // The first file may be in: nothing will read it.
                removeFiles(folder, id)
                failed++
                error = "the picture folder cannot be written: ${e.javaClass.simpleName}"
                break
            }
            val recorded =
                transactions.execute {
                    val t = OFFICIAL_PICTURE_REQUESTS
                    dsl
                        .update(t)
                        .set(t.STATE, OfficialPictureState.FETCHED.value)
                        .set(t.FETCHED_SHA256, AssetKeys.sha256(source))
                        .set(t.CONVERTED_SHA256, AssetKeys.sha256(webp))
                        .set(t.FETCHED_AT, DSL.currentOffsetDateTime())
                        .where(t.ID.eq(id))
                        .and(t.STATE.eq(OfficialPictureState.FETCHING.value))
                        .execute()
                }
            if (recorded != 1) {
                // Another run ended the row meanwhile (a run by hand, past the stale limit): its end stays.
                removeFiles(folder, id)
                log.warn("Official picture request {} was ended by another run while it was fetched", id)
                continue
            }
            markers.set(OfficialPictureMarkers.UPLOAD_PENDING)
            log.info("Official picture request {} fetched ({} bytes, {} as WebP)", id, source.size, webp.size)
            fetched++
        }
        mark(markers)
        if (error == null) {
            log.info("Official picture fetch finished (fetched {}, failed {})", fetched, failed)
        } else {
            log.error("Official picture fetch failed: {} (fetched {}, failed {})", error, fetched, failed)
        }
        return OfficialPictureFetchResult(fetched, failed, error)
    }

    /**
     * Clears [OfficialPictureMarkers.FETCH_PENDING], then sets it again while a row still needs a fetch
     * run: waiting on a host that is not stopped (left at the budget, or saved after the last look), or
     * fetching (a killed run's, which a run ends as interrupted once it is [STALE]). Cleared first, so
     * that a request saved meanwhile is either seen here or sets it itself. Sets
     * [OfficialPictureMarkers.UPLOAD_PENDING] while a row is fetched.
     */
    private fun mark(markers: OfficialPictureMarkers) {
        val t = OFFICIAL_PICTURE_REQUESTS
        markers.clear(OfficialPictureMarkers.FETCH_PENDING)
        // A failed look sets it again: without it no timer run would take what is left.
        val pending =
            try {
                fetchPending()
            } catch (e: RuntimeException) {
                markers.set(OfficialPictureMarkers.FETCH_PENDING)
                throw e
            }
        if (pending) markers.set(OfficialPictureMarkers.FETCH_PENDING)
        if (dsl.fetchExists(t, t.STATE.eq(OfficialPictureState.FETCHED.value))) {
            markers.set(OfficialPictureMarkers.UPLOAD_PENDING)
        }
    }

    private fun fetchPending(): Boolean {
        val t = OFFICIAL_PICTURE_REQUESTS
        val waiting =
            t.STATE.eq(OfficialPictureState.WAITING.value).andNotExists(
                DSL
                    .selectOne()
                    .from(
                        OFFICIAL_PICTURE_HOST_STOPS,
                    ).where(OFFICIAL_PICTURE_HOST_STOPS.HOST.eq(t.PICTURE_HOST)),
            )
        return dsl.fetchExists(t, waiting.or(t.STATE.eq(OfficialPictureState.FETCHING.value)))
    }

    /**
     * Ends as `interrupted` the rows a run took and never finished: killed, out of memory or a restart
     * (plan section 4). Only those older than [STALE], so a run still working on its row is left alone.
     * Nothing asks the host again by itself; the admin sends a new request. Their files, and the parts in
     * `.tmp/` such a run left, are removed.
     */
    private fun failInterrupted(folder: OfficialPictureFolder): Int {
        val t = OFFICIAL_PICTURE_REQUESTS
        val ids =
            dsl
                .update(t)
                .set(t.STATE, OfficialPictureState.FAILED.value)
                .set(t.REASON, OfficialPictureReason.INTERRUPTED.value)
                .set(t.FINISHED_AT, DSL.currentOffsetDateTime())
                .where(t.STATE.eq(OfficialPictureState.FETCHING.value))
                .and(t.STARTED_AT.lt(OffsetDateTime.now().minus(STALE)))
                .returningResult(t.ID)
                .fetch(t.ID)
        for (id in ids) removeFiles(folder, id!!)
        try {
            folder.removeParts(STALE)
        } catch (e: IOException) {
            log.warn("Official picture fetch: the old parts cannot be removed: {}", e.toString())
        } catch (e: UncheckedIOException) {
            log.warn("Official picture fetch: the old parts cannot be removed: {}", e.toString())
        }
        removeLeftovers(folder)
        if (ids.isNotEmpty()) {
            log.warn(
                "Official picture fetch: {} request(s) of an earlier run ended halfway",
                ids.size,
            )
        }
        return ids.size
    }

    /**
     * Removes the files older than [STALE] whose row is ended (failed or done) or gone: what a removal
     * that failed, or a run (of either step) that died between its row and its files, left. The row
     * is always ended first, so a file of a row still waiting, fetching or fetched is never touched.
     */
    private fun removeLeftovers(folder: OfficialPictureFolder) {
        val ids =
            try {
                folder.ids(STALE)
            } catch (e: IOException) {
                log.warn("Official picture fetch: the picture folder cannot be listed: {}", e.toString())
                return
            } catch (e: UncheckedIOException) {
                log.warn("Official picture fetch: the picture folder cannot be listed: {}", e.toString())
                return
            }
        if (ids.isEmpty()) return
        val t = OFFICIAL_PICTURE_REQUESTS
        val open =
            dsl
                .select(t.ID)
                .from(t)
                .where(t.ID.`in`(ids))
                .and(t.STATE.notIn(OfficialPictureState.FAILED.value, OfficialPictureState.DONE.value))
                .fetchSet(t.ID)
        val left = ids - open.filterNotNull().toSet()
        // Only the real removals: a failed one is logged by itself, and the next run tries again.
        val removed = left.count { removeFiles(folder, it) }
        if (removed > 0) {
            log.warn(
                "Official picture fetch: removed the files left of {} ended request(s)",
                removed,
            )
        }
    }

    /** Removes the files of [id], true when there was a file and it went; a failure is logged, and [removeLeftovers] tries again. */
    private fun removeFiles(
        folder: OfficialPictureFolder,
        id: Long,
    ): Boolean =
        try {
            folder.remove(id)
        } catch (e: IOException) {
            log.warn("Official picture request {}: its files cannot be removed: {}", id, e.toString())
            false
        }

    /**
     * Takes the oldest waiting row of a host that is not stopped and records the attempt (`fetching`) in
     * its own short transaction, before the host is asked; null when none is left.
     */
    private fun claim(): OfficialPictureRequestsRecord? {
        val t = OFFICIAL_PICTURE_REQUESTS
        val row =
            dsl
                .selectFrom(t)
                .where(t.STATE.eq(OfficialPictureState.WAITING.value))
                .andNotExists(
                    DSL
                        .selectOne()
                        .from(OFFICIAL_PICTURE_HOST_STOPS)
                        .where(OFFICIAL_PICTURE_HOST_STOPS.HOST.eq(t.PICTURE_HOST)),
                ).orderBy(t.ID)
                .limit(1)
                .forUpdate()
                .skipLocked()
                .fetchOne() ?: return null
        dsl
            .update(t)
            .set(t.STATE, OfficialPictureState.FETCHING.value)
            .set(t.STARTED_AT, DSL.currentOffsetDateTime())
            .where(t.ID.eq(row.id))
            .execute()
        return row
    }

    /** A fetched and converted picture, inside this step only. */
    private class Converted(
        val source: ByteArray,
        val webp: ByteArray,
    ) : FetchOutcome

    private fun fetchOne(
        row: OfficialPictureRequestsRecord,
        fetcher: OfficialPictureFetcher,
    ): FetchOutcome {
        OfficialPictureSources.problem(row.pictureUrl!!, row.pageUrl!!)?.let { return FetchOutcome.Failed(it) }
        // The host stops go by picture_host: a row whose column is not its address's host would pass one.
        if (OfficialPictureSources.parse(row.pictureUrl!!)!!.host != row.pictureHost) {
            return FetchOutcome.Failed(OfficialPictureReason.PICTURE_NOT_ALLOWED)
        }
        val answer = fetcher.fetch(OfficialPictureSources.parse(row.pictureUrl!!)!!)
        if (answer !is FetchOutcome.Fetched) return answer
        checkFile(answer.bytes, answer.contentType)?.let { return FetchOutcome.Failed(it) }
        val webp =
            try {
                EventMainPicture.webp(answer.bytes)
            } catch (e: IOException) {
                return FetchOutcome.Failed(OfficialPictureReason.UNREADABLE)
            } catch (e: RuntimeException) {
                return FetchOutcome.Failed(OfficialPictureReason.UNREADABLE)
            }
        if (webp.size > MAX_CONVERTED_BYTES) return FetchOutcome.Failed(OfficialPictureReason.TOO_LARGE_CONVERTED)
        return Converted(answer.bytes, webp)
    }

    private fun fail(
        id: Long,
        reason: OfficialPictureReason,
    ) {
        val t = OFFICIAL_PICTURE_REQUESTS
        dsl
            .update(t)
            .set(t.STATE, OfficialPictureState.FAILED.value)
            .set(t.REASON, reason.value)
            .set(t.FINISHED_AT, DSL.currentOffsetDateTime())
            .where(t.ID.eq(id))
            .and(t.STATE.eq(OfficialPictureState.FETCHING.value))
            .execute()
    }

    private fun stop(
        host: String,
        status: Int,
    ) {
        val s = OFFICIAL_PICTURE_HOST_STOPS
        dsl
            .insertInto(s, s.HOST, s.STATUS, s.STOPPED_AT)
            .values(DSL.value(host), DSL.value(status), DSL.currentOffsetDateTime())
            .onConflict(s.HOST)
            .doNothing()
            .execute()
        log.warn("Official picture fetch stopped for a host after {}", status)
    }

    companion object {
        /** The largest stored WebP, as `mollu coupon-picture`. */
        const val MAX_CONVERTED_BYTES = 1024 * 1024

        /**
         * The most pixels a source may state, read from its header before the decode (plan section 4): what
         * the conversion fits in the unit's 384 MB heap, measured (OfficialPictureHeapTest). The hand commands
         * keep [EventMainPicture.MAX_SOURCE_PIXELS].
         */
        const val MAX_PIXELS = 6_000_000L

        /**
         * A fetching row older than this was left by a run that ended halfway: a live run keeps a row fetching
         * for one request (a minute at most) and its conversion, and its unit cuts it at 12 minutes.
         */
        val STALE: Duration = Duration.ofMinutes(10)

        /**
         * A run takes no new request after this. It counts from [run], the unit's 12 minutes from the
         * unit's start (up to two of them waiting for the upload's lock): the start-up, one more request (a minute at most) and its conversion must fit in
         * the rest.
         */
        val RUN_BUDGET: Duration = Duration.ofMinutes(7)

        /** Why [bytes] of [contentType] are refused before the decode, or null. */
        fun checkFile(
            bytes: ByteArray,
            contentType: String,
        ): OfficialPictureReason? {
            val format =
                when (contentType) {
                    "image/png" -> ImageFormat.PNG
                    "image/jpeg" -> ImageFormat.JPEG
                    else -> return OfficialPictureReason.WRONG_TYPE
                }
            if (bytes.size > OfficialPictureFetcher.MAX_BYTES) return OfficialPictureReason.TOO_LARGE
            if (!format.hasSignature(bytes)) return OfficialPictureReason.WRONG_SIGNATURE
            val stream = MemoryCacheImageInputStream(ByteArrayInputStream(bytes))
            val reader =
                ImageIO.getImageReaders(stream).asSequence().firstOrNull() ?: return OfficialPictureReason.UNREADABLE
            return try {
                reader.input = stream
                if (reader.getWidth(0).toLong() * reader.getHeight(0) >
                    MAX_PIXELS
                ) {
                    OfficialPictureReason.TOO_MANY_PIXELS
                } else {
                    null
                }
            } catch (e: IOException) {
                OfficialPictureReason.UNREADABLE
            } catch (e: RuntimeException) {
                OfficialPictureReason.UNREADABLE
            } finally {
                reader.dispose()
            }
        }
    }
}
