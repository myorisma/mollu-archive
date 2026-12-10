package mollu.archive.assets

import org.springframework.util.unit.DataSize
import java.nio.file.Path
import kotlin.system.exitProcess

/**
 * The two kinds of 미래시 event pictures (spec 6.2 `event_pictures`, 11.1 "미래시 event pictures"):
 * [value] is the command's argument (`mollu event-pictures banner|enter`) and the `kind` column of
 * `event_pictures`, [prefix] the kind's part of the asset store, [fillCommand] the server half.
 */
enum class EventPictureKind(
    val value: String,
    val prefix: String,
    val fillCommand: String,
    val label: String,
) {
    /** The in-game event banner: the wide card at the start of an event row. */
    BANNER("banner", AssetPrefixes.EVENT_BANNER, "fill-event-banners", "Event banner"),

    /** The round event picture next to the banner. */
    ENTER("enter", AssetPrefixes.EVENT_ENTER, "fill-event-enter", "Event round picture"),
    ;

    /** Every picture of this kind the code knows, by event ID. */
    val pictures: List<EventPicture>
        get() =
            when (this) {
                BANNER -> EventPictureHashes.BANNERS
                ENTER -> EventPictureHashes.ENTER
            }.map { (eventId, sha256) -> EventPicture(this, eventId, sha256) }

    companion object {
        /** The largest picture accepted (as the boss banners: 1 MB; the largest measured well under it). */
        val MAX_BYTES: DataSize = DataSize.ofMegabytes(1)

        fun of(value: String): EventPictureKind? = entries.firstOrNull { it.value == value }
    }
}

/**
 * One event picture: the SchaleDB event ID (never a rerun's own ID, which is 10000 + the event ID),
 * the kind and the SHA-256 its file must have. The file is `<event ID>.png` at the top of the upload
 * folder, the key `events/<kind>/<event ID>-<first 12 hex digits of SHA-256>.png`.
 */
data class EventPicture(
    val kind: EventPictureKind,
    val eventId: Int,
    val sha256: String,
) {
    init {
        require(eventId in EVENT_IDS) { "event ID $eventId is outside $EVENT_IDS" }
    }

    /** The file at the top of the upload folder. */
    val fileName: String get() = "$eventId.png"

    fun key(bytes: ByteArray): String = AssetKeys.uiIcon(kind.prefix, eventId.toString(), bytes)

    /** Whether [key] is a picture of exactly this event and kind, with any hash. */
    fun isFile(key: String): Boolean = AssetKeys.isUiIconFile(kind.prefix, eventId.toString(), key)

    override fun toString(): String = "event $eventId"

    companion object {
        /** The event IDs `event_pictures` accepts (its check constraint). */
        val EVENT_IDS = 1..9999

        private val NAME = Regex("^([1-9][0-9]{0,3})-[0-9a-f]{12}\\.png$")

        /**
         * The event ID a key under [kind]'s prefix names, or null for any other key (another prefix,
         * a probe object, a name that is not `<event ID>-<hash>.png`).
         */
        fun eventIdOf(
            kind: EventPictureKind,
            key: String,
        ): Int? {
            val name = key.removePrefix(kind.prefix)
            if (name.length == key.length) return null
            return NAME
                .matchEntire(name)
                ?.groupValues
                ?.get(1)
                ?.toInt()
        }
    }
}

/**
 * The upload half of the 미래시 event pictures (spec 11.1): uploads every picture of one
 * [EventPictureKind] from a local folder into the asset store (`mollu event-pictures
 * banner|enter`). The folder is outside the repository and outside the server; the server half
 * (`fill-event-banners`, `fill-event-enter`) then records the keys. No Spring context and no
 * database.
 *
 * As [BossArtUpload]: each picture is [EventPicture.fileName] at the top of the folder, must have
 * the SHA-256 in the code, be a PNG of at most 1 MB and hold no chunk but the picture and its color
 * information ([PngChunks]). A bad or missing file stops before anything is written. Its key carries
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
            EventPictureKind.MAX_BYTES,
            pictures.map { UploadPicture(it.toString(), it.fileName, it.sha256, it::key, it::isFile) },
            folder,
            store,
            out,
            "Now run ${kind.fillCommand} on the server (mollu event-pictures-fill ${kind.value} here).",
        )
}

/**
 * `java -cp … mollu.archive.assets.EventPictureUploadKt --kind=banner|enter --source=<folder>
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
            "Usage: --kind=banner|enter --source=<local folder with <event ID>.png files> " +
                "[--store=file:storage/assets/|s3://<bucket>/] [--region=ap-northeast-2]",
        )
        exitProcess(PictureUpload.EXIT_FAILED)
    }
    PictureUpload.exit(options, "${kind.label} upload failed") {
        EventPictureUpload.run(kind, PictureUpload.folderOf(source), it)
    }
}
