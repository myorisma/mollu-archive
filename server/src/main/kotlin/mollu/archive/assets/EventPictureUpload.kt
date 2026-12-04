package mollu.archive.assets

import org.springframework.util.unit.DataSize
import java.io.IOException
import java.nio.file.Files
import java.nio.file.Path
import java.security.MessageDigest
import java.util.HexFormat
import kotlin.io.path.isRegularFile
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
    private class Upload(
        val picture: EventPicture,
        val key: String,
        val bytes: ByteArray,
    )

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
    ): Int {
        val label = "${kind.label} upload"
        val checked =
            pictures.map { picture ->
                val file = folder.resolve(picture.fileName)
                if (!file.isRegularFile()) {
                    out("$label failed: $file is missing (is $folder the right folder?)")
                    return EXIT_FAILED
                }
                val bytes =
                    try {
                        if (Files.size(file) > EventPictureKind.MAX_BYTES.toBytes()) {
                            out("$label failed: $file is larger than ${EventPictureKind.MAX_BYTES}")
                            return EXIT_FAILED
                        }
                        Files.readAllBytes(file)
                    } catch (e: IOException) {
                        out("$label failed: $file cannot be read: ${e.message}")
                        return EXIT_FAILED
                    }
                PngChunks.problem(bytes)?.let {
                    out("$label failed: $file $it")
                    return EXIT_FAILED
                }
                val hash = sha256(bytes)
                if (hash != picture.sha256) {
                    out("$label failed: $file was changed (SHA-256 $hash, expected ${picture.sha256})")
                    return EXIT_FAILED
                }
                Upload(picture, picture.key(bytes), bytes)
            }
        return try {
            if (store.isStopped()) {
                out("$label failed: the asset store ($store) holds a STOP file")
                return EXIT_FAILED
            }
            store.checkWritable(kind.prefix)
            val listed = store.list(kind.prefix).toSet()
            for (upload in checked) {
                val picture = upload.picture
                val same = upload.key in listed && store.read(upload.key)?.contentEquals(upload.bytes) == true
                if (same) {
                    out("$picture: ${upload.key} is already in $store")
                } else {
                    store.put(upload.key, upload.bytes, PNG)
                    out("$picture: uploaded ${upload.key} to $store")
                }
                val others = listed.filter { it != upload.key && picture.isFile(it) }
                if (others.isNotEmpty()) out("$picture: other objects stay and make the fill fail: $others")
            }
            out(
                "$label finished. Now run ${kind.fillCommand} on the server " +
                    "(mollu event-pictures-fill ${kind.value} here).",
            )
            EXIT_OK
        } catch (e: AssetStoreException) {
            out("$label failed: asset store: ${e.message}")
            EXIT_FAILED
        }
    }

    /** `file:<folder>` or a bare folder. */
    fun folderOf(source: String): Path = Path.of(source.removePrefix("file:"))

    private fun sha256(bytes: ByteArray): String =
        HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes))

    const val EXIT_OK = 0
    const val EXIT_FAILED = 1
    private const val PNG = "image/png"
}

/**
 * `java -cp … mollu.archive.assets.EventPictureUploadKt --kind=banner|enter --source=<folder>
 * [--store=<location>] [--region=<region>]`, through `mollu event-pictures <kind> <folder> [store]`.
 * The store is opened as for the class lettering ([ClassImageUpload.openStore]).
 */
fun main(args: Array<String>) {
    val options =
        args.associate { arg ->
            val (name, value) = arg.removePrefix("--").split('=', limit = 2).let { it[0] to it.getOrElse(1) { "" } }
            name to value
        }
    val unknown = options.keys - setOf("kind", "source", "store", "region")
    val kind = options["kind"]?.let { EventPictureKind.of(it) }
    val source = options["source"]?.takeIf { it.isNotBlank() && it != "file:" }
    if (unknown.isNotEmpty() || kind == null || source == null) {
        System.err.println(
            "Usage: --kind=banner|enter --source=<local folder with <event ID>.png files> " +
                "[--store=file:storage/assets/|s3://<bucket>/] [--region=ap-northeast-2]",
        )
        exitProcess(EventPictureUpload.EXIT_FAILED)
    }
    val code =
        try {
            val store =
                ClassImageUpload.openStore(
                    options["store"]?.takeIf { it.isNotBlank() } ?: "file:storage/assets/",
                    options["region"]?.takeIf { it.isNotBlank() } ?: "ap-northeast-2",
                )
            try {
                EventPictureUpload.run(kind, EventPictureUpload.folderOf(source), store)
            } finally {
                (store as? AutoCloseable)?.close()
            }
        } catch (e: IllegalArgumentException) {
            System.err.println("${kind.label} upload failed: ${e.message}")
            EventPictureUpload.EXIT_FAILED
        } catch (e: AssetStoreException) {
            System.err.println("${kind.label} upload failed: asset store: ${e.message}")
            EventPictureUpload.EXIT_FAILED
        }
    exitProcess(code)
}
