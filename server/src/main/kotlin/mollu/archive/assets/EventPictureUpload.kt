package mollu.archive.assets

import mollu.archive.basedata.images.ImageFormat
import org.springframework.util.unit.DataSize
import java.nio.file.Path
import kotlin.system.exitProcess

/**
 * The kinds of event pictures (spec 6.2 `event_pictures`, 11.1): the 미래시's banner and round
 * picture, and the home's main picture, title logo (home plan 2a) and key art (v1.207). [value] is
 * the command's argument (`mollu event-pictures banner|enter|main|logo|key_art`) and the `kind`
 * column of `event_pictures`, [prefix] the kind's part of the asset store, [fillCommand] the server
 * half, [stored] what the store holds: the file as it is, but for [MAIN] and [KEY_ART], which the
 * upload scales and encodes as WebP ([EventMainPicture]), and [BANNER] and [ENTER], which it encodes
 * as WebP at its own size ([EventMainPicture.banner]; banner WebP plan).
 */
enum class EventPictureKind(
    val value: String,
    val prefix: String,
    val fillCommand: String,
    val label: String,
    val stored: ImageFormat = ImageFormat.PNG,
) {
    /** The in-game event banner: the wide card at the start of an event row, as WebP. */
    BANNER("banner", AssetPrefixes.EVENT_BANNER, "fill-event-banners", "Event banner", ImageFormat.WEBP),

    /** The round event picture next to the banner, as WebP at its own size like [BANNER]. */
    ENTER("enter", AssetPrefixes.EVENT_ENTER, "fill-event-enter", "Event round picture", ImageFormat.WEBP),

    /** The home's event main picture: the event's main screen scenery, as a 1600px wide WebP. */
    MAIN("main", AssetPrefixes.EVENT_MAIN, "fill-event-main", "Event main picture", ImageFormat.WEBP),

    /** The home's event title logo (transparent PNG, unchanged). */
    LOGO("logo", AssetPrefixes.EVENT_LOGO, "fill-event-logo", "Event title logo"),

    /**
     * The home's event key art: the picture of the event's official Korean notice, whole, as a WebP at
     * most 1600px wide like [MAIN]. Its row's source is the notice's address ([EventPicture.sourceUrl]).
     */
    KEY_ART("key_art", AssetPrefixes.EVENT_KEY_ART, "fill-event-key-art", "Event key art", ImageFormat.WEBP),
    ;

    /** Whether the upload scales the file to at most 1600px wide ([EventMainPicture.webp]). */
    val scaled: Boolean get() = this == MAIN || this == KEY_ART

    /** What the upload stores in place of the file; null: the file as it is. */
    val convert: ((ByteArray) -> ByteArray)?
        get() =
            when {
                scaled -> EventMainPicture::webp
                this == BANNER || this == ENTER -> EventMainPicture::banner
                else -> null
            }

    /** Every picture of this kind the code knows, by event ID. */
    val pictures: List<EventPicture>
        get() =
            when (this) {
                BANNER -> EventPictureHashes.BANNERS

                ENTER -> EventPictureHashes.ENTER

                MAIN -> EventPictureHashes.MAIN

                LOGO -> EventPictureHashes.LOGOS

                KEY_ART -> return EventPictureHashes.KEY_ART.map { (eventId, pin) ->
                    EventPicture(this, eventId, pin.sha256, pin.noticeUrl)
                }
            }.map { (eventId, sha256) -> EventPicture(this, eventId, sha256) }

    companion object {
        /** The largest picture accepted (as the boss banners: 1 MB; the largest measured well under it). */
        val MAX_BYTES: DataSize = DataSize.ofMegabytes(1)

        /** The largest main picture or key art file before its conversion (a 2048x1439 PNG); the WebP keeps [MAX_BYTES]. */
        val MAX_SOURCE_BYTES: DataSize = DataSize.ofMegabytes(16)

        fun of(value: String): EventPictureKind? = entries.firstOrNull { it.value == value }
    }
}

/**
 * One event picture: the SchaleDB event ID (never a rerun's own ID, which is 10000 + the event ID),
 * the kind and the SHA-256 of what is stored (for a converted kind the WebP the upload makes,
 * so the fill checks the stored bytes as for every kind). The file is `<event ID>.png` at the top of
 * the upload folder, the key `<the kind's prefix><event ID>-<first 12 hex digits of SHA-256>.<png|webp>`.
 * [sourceUrl] is the official notice's address, for [EventPictureKind.KEY_ART] only (spec 11.1); the
 * other kinds record the neutral source.
 */
data class EventPicture(
    val kind: EventPictureKind,
    val eventId: Int,
    val sha256: String,
    val sourceUrl: String? = null,
) {
    init {
        require(eventId in EVENT_IDS) { "event ID $eventId is outside $EVENT_IDS" }
        require((kind == EventPictureKind.KEY_ART) == (sourceUrl != null)) {
            "event $eventId: only key art carries its notice address"
        }
        require(
            sourceUrl == null || sourceUrl.startsWith("https://"),
        ) { "event $eventId: the notice address is not https" }
    }

    /** The file at the top of the upload folder. */
    val fileName: String get() = "$eventId.png"

    fun key(bytes: ByteArray): String = AssetKeys.uiIcon(kind.prefix, eventId.toString(), bytes, kind.stored.extension)

    /** Whether [key] is a picture of exactly this event and kind, with any hash. */
    fun isFile(key: String): Boolean =
        AssetKeys.isUiIconFile(kind.prefix, eventId.toString(), key, kind.stored.extension)

    override fun toString(): String = "event $eventId"

    companion object {
        /** The event IDs `event_pictures` accepts (its check constraint). */
        val EVENT_IDS = 1..9999

        private val NAME = Regex("^([1-9][0-9]{0,3})-[0-9a-f]{12}\\.(png|webp)$")

        /**
         * The event ID a key under [kind]'s prefix names, or null for any other key (another prefix,
         * a probe object, a name that is not `<event ID>-<hash>.<the kind's extension>`).
         */
        fun eventIdOf(
            kind: EventPictureKind,
            key: String,
        ): Int? {
            val name = key.removePrefix(kind.prefix)
            if (name.length == key.length) return null
            val parts = NAME.matchEntire(name)?.groupValues ?: return null
            return if (parts[2] == kind.stored.extension) parts[1].toInt() else null
        }
    }
}

/**
 * The upload half of the event pictures (spec 11.1): uploads every picture of one
 * [EventPictureKind] from a local folder into the asset store (`mollu event-pictures
 * banner|enter|main|logo|key_art`). The folder is outside the repository and outside the server; the server
 * half (`fill-event-banners`, `fill-event-enter`, `fill-event-main`, `fill-event-logo`,
 * `fill-event-key-art`) then records the keys. No Spring context and no database. A main picture or
 * key art is checked as a PNG of at most 16 MB, then scaled and encoded ([EventMainPicture]); a banner
 * or round picture is checked as a PNG of at most 1 MB and encoded at its own size
 * ([EventMainPicture.banner]). The WebP must be at most 1 MB and have the SHA-256 in the code.
 *
 * As [BossArtUpload]: each picture is [EventPicture.fileName] at the top of the folder and must be a
 * PNG of at most 1 MB (main picture and key art: 16 MB) and hold no chunk but the picture and its color
 * information ([PngChunks]); what is stored must have the SHA-256 in the code. A bad or missing file stops before anything is written. Its key carries
 * its content hash and no object metadata is sent, so uploading again writes nothing new. Nothing
 * is ever removed here.
 */
object EventPictureUpload {
    /**
     * Uploads [pictures] (by default every one of [kind]) from [folder] into [store] and returns the
     * exit code: 0 done, 1 nothing or not all could be uploaded. Every line goes to [out].
     */
    fun run(
        kind: EventPictureKind,
        folder: Path,
        store: AssetStore,
        out: (String) -> Unit = ::println,
        pictures: List<EventPicture> = kind.pictures,
    ): Int =
        PictureUpload.run(
            "${kind.label} upload",
            kind.prefix,
            if (kind.scaled) EventPictureKind.MAX_SOURCE_BYTES else EventPictureKind.MAX_BYTES,
            pictures.map {
                UploadPicture(
                    it.toString(),
                    it.fileName,
                    it.sha256,
                    it::key,
                    it::isFile,
                    convert = kind.convert,
                    stored = kind.stored,
                )
            },
            folder,
            store,
            out,
            "Now run ${kind.fillCommand} on the server (mollu event-pictures-fill ${kind.value} here).",
            EventPictureKind.MAX_BYTES,
        )
}

/**
 * `java -cp … mollu.archive.assets.EventPictureUploadKt --kind=banner|enter|main|logo|key_art --source=<folder>
 * [--store=<location>] [--region=<region>]`, through `mollu event-pictures <kind> <folder> [store]`.
 * The store is opened as for the class lettering ([PictureUpload.openStore]).
 */
fun main(args: Array<String>) {
    val options = PictureUpload.options(args)
    val unknown = options.keys - setOf("kind", "source", "store", "region")
    val kind = options["kind"]?.let { EventPictureKind.of(it) }
    val source = options["source"]?.takeIf { it.isNotBlank() && it != "file:" }
    if (unknown.isNotEmpty() || kind == null || source == null) {
        System.err.println(
            "Usage: --kind=banner|enter|main|logo|key_art --source=<local folder with <event ID>.png files> " +
                "[--store=file:storage/assets/|s3://<bucket>/] [--region=ap-northeast-2]",
        )
        exitProcess(PictureUpload.EXIT_FAILED)
    }
    PictureUpload.exit(options, "${kind.label} upload failed") {
        EventPictureUpload.run(kind, PictureUpload.folderOf(source), it)
    }
}
