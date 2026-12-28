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
import java.nio.file.Path
import javax.imageio.ImageIO
import javax.imageio.stream.MemoryCacheImageInputStream

/**
 * `mollu.official-pictures` (plan section 3). [folder]: the picture folder between the two steps
 * (production: `/var/spool/mollu-official-pictures`, from mollu.env). [wakeFile]: the file the web app
 * writes after saving a request, which the fetch unit's path unit watches; none in development.
 */
@ConfigurationProperties("mollu.official-pictures")
data class OfficialPicturesProperties(
    val folder: String = "storage/official-pictures",
    val wakeFile: String? = null,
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
 * Each run takes the waiting rows one at a time (`FOR UPDATE SKIP LOCKED`, so two runs never take the
 * same one), oldest first, leaving the rows of a stopped host waiting. For each: the two addresses are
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

    /** One run; [fetcher] and [folder] are for tests. */
    fun run(
        fetcher: OfficialPictureFetcher = OfficialPictureFetcher(),
        folder: OfficialPictureFolder = OfficialPictureFolder(Path.of(properties.folder)),
    ): OfficialPictureFetchResult {
        var fetched = 0
        var failed = 0
        val error =
            try {
                while (true) {
                    val outcome = transactions.execute { takeOne(folder, fetcher) } ?: break
                    if (outcome) fetched++ else failed++
                }
                null
            } catch (e: IOException) {
                "the picture folder cannot be written: ${e.javaClass.simpleName}"
            }
        if (error == null) {
            log.info("Official picture fetch finished (fetched {}, failed {})", fetched, failed)
        } else {
            log.error("Official picture fetch failed: {} (fetched {}, failed {})", error, fetched, failed)
        }
        return OfficialPictureFetchResult(fetched, failed, error)
    }

    /** Takes and handles one waiting row; null when none is left, else whether it was fetched. */
    private fun takeOne(
        folder: OfficialPictureFolder,
        fetcher: OfficialPictureFetcher,
    ): Boolean? {
        val t = OFFICIAL_PICTURE_REQUESTS
        val row =
            dsl
                .selectFrom(t)
                .where(t.STATE.eq(OfficialPictureState.WAITING.value))
                .andNotExists(
                    DSL
                        .selectOne()
                        .from(
                            OFFICIAL_PICTURE_HOST_STOPS,
                        ).where(OFFICIAL_PICTURE_HOST_STOPS.HOST.eq(t.PICTURE_HOST)),
                ).orderBy(t.ID)
                .limit(1)
                .forUpdate()
                .skipLocked()
                .fetchOne() ?: return null
        val outcome = fetchOne(row, fetcher)
        if (outcome is FetchOutcome.Failed) {
            fail(row, outcome.reason)
            outcome.status?.let { stop(row.pictureHost!!, it) }
            log.warn("Official picture request {} failed: {}", row.id, outcome.reason.value)
            return false
        }
        val (source, webp) = (outcome as Converted).let { it.source to it.webp }
        val id = row.id!!
        folder.write(folder.source(id), source)
        folder.write(folder.converted(id), webp)
        dsl
            .update(t)
            .set(t.STATE, OfficialPictureState.FETCHED.value)
            .set(t.FETCHED_SHA256, AssetKeys.sha256(source))
            .set(t.CONVERTED_SHA256, AssetKeys.sha256(webp))
            .set(t.FETCHED_AT, DSL.currentOffsetDateTime())
            .where(t.ID.eq(id))
            .execute()
        log.info("Official picture request {} fetched ({} bytes, {} as WebP)", id, source.size, webp.size)
        return true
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

        /** The most pixels a source may state: the conversion's own limit ([EventMainPicture.MAX_SOURCE_PIXELS]). */
        const val MAX_PIXELS = EventMainPicture.MAX_SOURCE_PIXELS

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
