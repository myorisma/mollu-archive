package mollu.archive.picture

import mollu.archive.assets.AssetPrefixes
import mollu.archive.assets.AssetStore
import mollu.archive.assets.AssetStores
import mollu.archive.assets.AssetsProperties
import mollu.archive.assets.LocalFolderAssetStore
import mollu.archive.jooq.tables.references.CARD_PICTURES
import mollu.archive.security.AuthClock
import mollu.archive.security.Viewer
import mollu.archive.tactic.TacticException
import mollu.archive.tactic.TacticLimits
import mollu.archive.tactic.TacticProblemCode
import mollu.archive.tactic.TacticService
import org.jooq.DSLContext
import org.springframework.beans.factory.DisposableBean
import org.springframework.boot.context.properties.ConfigurationProperties
import org.springframework.boot.context.properties.EnableConfigurationProperties
import org.springframework.context.annotation.Configuration
import org.springframework.stereotype.Service
import org.springframework.transaction.PlatformTransactionManager
import org.springframework.transaction.support.TransactionTemplate
import java.nio.file.Path
import java.security.MessageDigest
import java.security.SecureRandom
import java.time.Duration
import java.time.Instant
import java.time.OffsetDateTime
import java.time.ZoneOffset
import java.util.HexFormat

/**
 * `mollu.card-pictures.*`. [spool] is the hand-over folder of [CardPictureSpool]: relative to the
 * working directory unless absolute. Production sets the folder the worker reads.
 * [distributionId] is the asset CDN's CloudFront distribution, read only by the worker
 * ([CardPictureWorker]) to invalidate removed pictures; empty means no CDN (development, tests, and
 * while Caddy serves the assets). As environment variables: `MOLLU_CARDPICTURES_SPOOL`,
 * `MOLLU_CARDPICTURES_DISTRIBUTIONID`.
 */
@ConfigurationProperties("mollu.card-pictures")
data class CardPicturesProperties(
    val spool: String = "storage/card-picture-spool",
    val distributionId: String? = null,
)

@Configuration(proxyBeanMethods = false)
@EnableConfigurationProperties(CardPicturesProperties::class)
class CardPicturesConfiguration

/** The answer of an upload (spec 8). [stored] is false until the files are in the asset store. */
data class CardPictureResponse(
    val id: String,
    val url: String,
    val thumbUrl: String,
    val width: Int,
    val height: Int,
    val stored: Boolean,
)

/**
 * `POST /tactics/{publicId}/pictures` (card pictures plan 4): the author check, the codec inside
 * the one permit, then the hand-over. The two files go into the spool, the row is written
 * `pending`, and the upload job comes last, so the worker finds the row its job names.
 *
 * With a local asset store (development and tests) the files also go straight into the store, so
 * the editor can show them, and the row is stored at once.
 */
@Service
class CardPictureService(
    private val tactics: TacticService,
    private val dsl: DSLContext,
    private val assets: AssetsProperties,
    private val clock: AuthClock,
    private val pictures: CardPictures,
    properties: CardPicturesProperties,
    transactionManager: PlatformTransactionManager,
) : DisposableBean {
    private val transactions = TransactionTemplate(transactionManager)

    // Lazy: the encoder loads its native library on the first upload, not when a command starts.
    private val codec by lazy { CardPictureCodec() }
    private val gate = CardPictureGate()
    private val spool = CardPictureSpool(Path.of(properties.spool))
    private val random = SecureRandom()

    /** Every attempt of the last hour, refused and failed ones too; the rows count as well. */
    internal val attempts = UploadAttempts(TacticLimits.PICTURE_UPLOADS_PER_HOUR, Duration.ofHours(1))

    private val localStore: AssetStore? by lazy {
        if (assets.isLocal) LocalFolderAssetStore(AssetStores.localFolder(assets.storeRoot)) else null
    }

    val retryAfterSeconds: Long get() = gate.retryAfterSeconds

    fun upload(
        publicId: String,
        viewer: Viewer,
        bytes: () -> ByteArray,
    ): CardPictureResponse {
        val tacticId = tactics.authorsTacticId(publicId, viewer)
        // Before the decode: a refused upload costs no permit.
        pictures.checkUpload(tacticId, viewer.memberId)
        // Counted before the decode, so a file the codec refuses or a 503 is no free try.
        attempts.count(viewer.memberId, clock.now())
        // Read only now, inside the gate: a refused upload, or one waiting for a permit, holds no copy.
        val picture = gate.run { codec.process(bytes()) }
        val id = PICTURE_ID_PREFIX + hex(PICTURE_ID_BYTES)
        val name = hex(KEY_BYTES) + "." + picture.format.extension
        val storageKey = PREFIX + name
        val thumbKey = THUMB_PREFIX + name

        spool.writePictures(id, picture)
        val store = localStore
        try {
            if (store != null) {
                store.put(storageKey, picture.large.bytes, picture.format.contentType)
                store.put(thumbKey, picture.thumb.bytes, picture.format.contentType)
            }
            val now = clock.now().atOffset(ZoneOffset.UTC)
            // Counted again under the member's lock, with the row written before it is let go: two
            // uploads at once cannot both pass on the same count.
            transactions.executeWithoutResult {
                pictures.lockUploads(viewer.memberId)
                pictures.checkUpload(tacticId, viewer.memberId)
                insertRow(
                    id,
                    tacticId,
                    viewer.memberId,
                    storageKey,
                    thumbKey,
                    picture,
                    if (store !=
                        null
                    ) {
                        now
                    } else {
                        null
                    },
                    now,
                )
            }
        } catch (e: Exception) {
            // The tactic went during the decode, an upload beside it took the last place, or the
            // database failed: no job will ever name the files, nor any row the local ones.
            spool.discardPictures(id)
            store?.delete(storageKey)
            store?.delete(thumbKey)
            throw e
        }
        spool.writeJob(id, SpoolAction.UPLOAD)

        return CardPictureResponse(
            id = id,
            url = assets.urlOf(storageKey)!!,
            thumbUrl = assets.urlOf(thumbKey)!!,
            width = picture.large.width,
            height = picture.large.height,
            stored = store != null,
        )
    }

    override fun destroy() = gate.shutdown()

    private fun insertRow(
        id: String,
        tacticId: Long,
        ownerId: Long,
        storageKey: String,
        thumbKey: String,
        picture: CardPicture,
        storedAt: OffsetDateTime?,
        now: OffsetDateTime,
    ) {
        dsl
            .insertInto(CARD_PICTURES)
            .set(CARD_PICTURES.ID, id)
            .set(CARD_PICTURES.TACTIC_ID, tacticId)
            .set(CARD_PICTURES.OWNER_ID, ownerId)
            .set(CARD_PICTURES.STORAGE_KEY, storageKey)
            .set(CARD_PICTURES.THUMB_KEY, thumbKey)
            .set(CARD_PICTURES.CONTENT_SHA256, sha256(picture.large.bytes))
            .set(CARD_PICTURES.WIDTH, picture.large.width)
            .set(CARD_PICTURES.HEIGHT, picture.large.height)
            .set(CARD_PICTURES.BYTES, picture.large.bytes.size)
            .set(CARD_PICTURES.STATE, PENDING)
            .set(CARD_PICTURES.STORED_AT, storedAt)
            .set(CARD_PICTURES.CREATED_AT, now)
            .execute()
    }

    private fun hex(bytes: Int): String = HexFormat.of().formatHex(ByteArray(bytes).also(random::nextBytes))

    private fun sha256(bytes: ByteArray): String =
        HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes))

    companion object {
        /** Card pictures plan 3.3: no member ID, tactic ID or file name in a key. */
        const val PREFIX = AssetPrefixes.USER_CARD_PICTURES
        const val THUMB_PREFIX = AssetPrefixes.USER_CARD_PICTURES + "thumb/"
        const val PICTURE_ID_PREFIX = "p_"
        const val PENDING = "pending"

        /** 16 hex digits. */
        private const val PICTURE_ID_BYTES = 8

        /** 128 bits: 32 hex digits. */
        private const val KEY_BYTES = 16
    }
}

/**
 * Upload attempts per member within [window], in memory (spec 6.5 limits, `pictureHourly`): every
 * attempt that reaches the decode counts, whatever became of it. A restart forgets them; the rows of
 * the last hour still count ([CardPictures.checkUpload]).
 */
internal class UploadAttempts(
    private val limit: Int,
    private val window: Duration,
) {
    private val times = HashMap<Long, ArrayDeque<Instant>>()

    /** Counts an attempt of [memberId] at [now], or throws `pictureHourly` when [limit] are in the window. */
    @Synchronized
    fun count(
        memberId: Long,
        now: Instant,
    ) {
        val since = now.minus(window)
        for (member in times.values) {
            while (member.isNotEmpty() && !member.first().isAfter(since)) member.removeFirst()
        }
        times.values.removeIf { it.isEmpty() }
        val mine = times.getOrPut(memberId) { ArrayDeque() }
        if (mine.size >= limit) throw TacticException(TacticProblemCode.PICTURE_HOURLY)
        mine.addLast(now)
    }

    /** For tests, whose member IDs start again with each emptied table. */
    @Synchronized
    fun clear() = times.clear()
}
