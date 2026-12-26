package mollu.archive.assets

import mollu.archive.basedata.images.ImageFormat
import org.springframework.util.unit.DataSize
import java.io.IOException
import java.nio.file.Files
import java.nio.file.Path
import kotlin.io.path.isRegularFile
import kotlin.system.exitProcess

/**
 * One picture an upload command puts: the file at the top of the folder, the SHA-256 it must have,
 * its key, and which other keys are pictures of the same place.
 */
class UploadPicture(
    /** How the lines name it (`binah`, `binah street`, `event 801`). */
    val name: String,
    val fileName: String,
    val sha256: String,
    val key: (bytes: ByteArray) -> String,
    /** Whether a key is a picture of exactly this place, with any hash. */
    val isFile: (key: String) -> Boolean,
    /** PNG but for the 준비 중 clip, an MP4 (spec 11.1). */
    val format: ImageFormat = ImageFormat.PNG,
    /**
     * What is stored in place of the file, for the one kind made smaller before the upload (the
     * home's event main picture, spec 11.1): the file is checked, then this is applied, and the
     * SHA-256, the key and the type are the result's. Null: the file is stored as it is.
     */
    val convert: ((ByteArray) -> ByteArray)? = null,
    val stored: ImageFormat = format,
    /** The file's check in place of the format's (PNG chunks, MP4 signature); null: the format's. */
    val check: ((ByteArray) -> String?)? = null,
    /**
     * Whether [sha256] is the file's, not the stored result's (the main story chapter key art, spec
     * 11.1: the pin is the uploaded file's).
     */
    val pinsSource: Boolean = false,
)

/**
 * The steps every upload of hand-made pictures shares (class lettering and UI sprites, boss
 * banners, boss art, event pictures). No Spring context and no database: only the files and the
 * store.
 */
object PictureUpload {
    /**
     * Uploads [pictures] from [folder] into [store] under [prefix] and returns the exit code: 0 done,
     * 1 nothing or not all could be uploaded. Every line goes to [out]. Each file must be a PNG of at
     * most [maxBytes] with the SHA-256 in the code and no chunk but the picture and its color
     * information ([PngChunks]), or for the 준비 중 clip an MP4 that starts with its `ftyp` box. A bad file stops before anything is written, so a run either
     * uploads every picture or none. Nothing is ever removed.
     */
    fun run(
        label: String,
        prefix: String,
        maxBytes: DataSize,
        pictures: List<UploadPicture>,
        folder: Path,
        store: AssetStore,
        out: (String) -> Unit,
        finished: String,
        /** The largest stored object, after a [UploadPicture.convert]. */
        storedMaxBytes: DataSize = maxBytes,
    ): Int {
        // A kind whose pictures are not pinned yet has nothing to upload; saying "finished" would
        // read as done.
        if (pictures.isEmpty()) {
            out("$label failed: no known picture in the code yet (add the SHA-256 pins first)")
            return EXIT_FAILED
        }
        val checked =
            pictures.map { picture ->
                val file = folder.resolve(picture.fileName)
                if (!file.isRegularFile()) {
                    out("$label failed: $file is missing (is $folder the right folder?)")
                    return EXIT_FAILED
                }
                val bytes =
                    try {
                        if (Files.size(file) > maxBytes.toBytes()) {
                            out("$label failed: $file is larger than $maxBytes")
                            return EXIT_FAILED
                        }
                        Files.readAllBytes(file)
                    } catch (e: IOException) {
                        out("$label failed: $file cannot be read: ${e.message}")
                        return EXIT_FAILED
                    }
                val problem =
                    when {
                        picture.check != null -> picture.check.invoke(bytes)
                        picture.format == ImageFormat.PNG -> PngChunks.problem(bytes)
                        picture.format == ImageFormat.SVG -> SvgCheck.problem(bytes)
                        !picture.format.hasSignature(bytes) -> "is not an ${picture.format.extension.uppercase()} file"
                        else -> null
                    }
                problem?.let {
                    out("$label failed: $file $it")
                    return EXIT_FAILED
                }
                val stored =
                    try {
                        picture.convert?.invoke(bytes) ?: bytes
                    } catch (e: IOException) {
                        out("$label failed: $file cannot be converted: ${e.message}")
                        return EXIT_FAILED
                    } catch (e: RuntimeException) {
                        out("$label failed: $file cannot be converted: ${e.message}")
                        return EXIT_FAILED
                    }
                if (stored.size > storedMaxBytes.toBytes()) {
                    out("$label failed: $file is larger than $storedMaxBytes once converted (${stored.size} bytes)")
                    return EXIT_FAILED
                }
                val hash = AssetKeys.sha256(if (picture.pinsSource) bytes else stored)
                if (hash != picture.sha256) {
                    out("$label failed: $file was changed (SHA-256 $hash, expected ${picture.sha256})")
                    return EXIT_FAILED
                }
                Triple(picture, picture.key(stored), stored)
            }
        return try {
            if (store.isStopped()) {
                out("$label failed: the asset store ($store) holds a STOP file")
                return EXIT_FAILED
            }
            store.checkWritable(prefix)
            val listed = store.list(prefix).toSet()
            for ((picture, key, bytes) in checked) {
                // A source pin names the source, not the WebP made from it: a key already there is
                // served as immutable, so it is never written over. A changed picture is a new source.
                if (picture.pinsSource && key in listed) {
                    out("${picture.name}: $key is kept in $store (a key made from a pinned source is never replaced)")
                } else if (key in listed && store.read(key)?.contentEquals(bytes) == true) {
                    out("${picture.name}: $key is already in $store")
                } else {
                    store.put(key, bytes, picture.stored.contentType)
                    out("${picture.name}: uploaded $key to $store")
                }
                val others = listed.filter { it != key && picture.isFile(it) }
                if (others.isNotEmpty()) {
                    out(
                        "${picture.name}: other objects of this picture stay in the store (nothing is removed here): $others",
                    )
                }
            }
            out("$label finished. $finished")
            EXIT_OK
        } catch (e: AssetStoreException) {
            out("$label failed: asset store: ${e.message}")
            EXIT_FAILED
        }
    }

    /** `--name=value` arguments by name; a bare `--name` has the value `""`. */
    fun options(args: Array<String>): Map<String, String> =
        args.associate { arg ->
            val (name, value) = arg.removePrefix("--").split('=', limit = 2).let { it[0] to it.getOrElse(1) { "" } }
            name to value
        }

    /**
     * Opens the store of `--store` and `--region`, runs [upload] with it, closes it and ends the
     * process with the exit code. A bad setting or a store that cannot be opened prints
     * `<failed>: …` and ends with 1.
     */
    fun exit(
        options: Map<String, String>,
        failed: String,
        upload: (AssetStore) -> Int,
    ): Nothing {
        val code =
            try {
                val store =
                    openStore(
                        options["store"]?.takeIf { it.isNotBlank() } ?: "file:storage/assets/",
                        options["region"]?.takeIf { it.isNotBlank() } ?: "ap-northeast-2",
                    )
                try {
                    upload(store)
                } finally {
                    (store as? AutoCloseable)?.close()
                }
            } catch (e: IllegalArgumentException) {
                System.err.println("$failed: ${e.message}")
                EXIT_FAILED
            } catch (e: AssetStoreException) {
                System.err.println("$failed: asset store: ${e.message}")
                EXIT_FAILED
            }
        exitProcess(code)
    }

    /**
     * The store of `--store`: `file:<folder>` (development, `storage/assets/` by default) or
     * `s3://<bucket>/` with the SDK's default credentials. Run by a person, those are the person's: an
     * SSO profile is not read by the SDK here, so export it first
     * (`aws configure export-credentials --format powershell | Invoke-Expression`).
     */
    fun openStore(
        location: String,
        region: String,
    ): AssetStore {
        val root = if (location.endsWith("/")) location else "$location/"
        return when {
            root.startsWith("file:") -> {
                LocalFolderAssetStore(AssetStores.localFolder(root))
            }

            root.startsWith("s3://") -> {
                // The checks of mollu.assets.store; the address is not used here, but the class wants one.
                val properties =
                    AssetsProperties(
                        store = root,
                        baseUrl = "https://assets.invalid/",
                        s3 = AssetsProperties.S3(region = region),
                    )
                S3AssetStore.open(properties)
            }

            else -> {
                throw IllegalArgumentException(
                    "--store must be file:<folder> or s3://<bucket>/: \"${location.take(MAX_QUOTED)}\"",
                )
            }
        }
    }

    /** `file:<folder>` or a bare folder. */
    fun folderOf(source: String): Path = Path.of(source.removePrefix("file:"))

    const val EXIT_OK = 0
    const val EXIT_FAILED = 1
    private const val MAX_QUOTED = 200
}
