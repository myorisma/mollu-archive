package mollu.archive.assets

import java.io.IOException
import java.nio.file.Files
import java.nio.file.Path
import java.security.MessageDigest
import java.util.HexFormat
import kotlin.io.path.isRegularFile
import kotlin.system.exitProcess

/**
 * The upload half of the class lettering (step 11d, spec 11.1): uploads the two pictures from a
 * local folder into the asset store under `ui/class/` (`mollu class-images`). The folder is
 * outside the repository and outside the server; the server half (`fill-class-images`) then
 * records the keys. No Spring context and no database: only the files and the store.
 *
 * Each picture is `<code>.png` at the top of the folder (`striker.png`, `special.png`). It must
 * have the SHA-256 in the code ([ClassImage.sha256]), be a PNG of at most 64 KB and hold no chunk
 * but the picture and its color information ([PngChunks]). Its key is content-hashed like every
 * asset key ([AssetKeys.uiIcon]), so uploading again writes nothing new. Nothing is ever removed
 * here.
 */
object ClassImageUpload {
    /** One picture to upload: the row's code and the SHA-256 its file must have. */
    data class Picture(
        val code: String,
        val sha256: String,
    )

    val PICTURES: List<Picture> = ClassImage.entries.map { Picture(it.code, it.sha256) }

    /**
     * What the fills write as the source of an uploaded picture (`ui_icons.source_url` and
     * `copied_from`, `bosses.banner_source_url` and `banner_copied_from`).
     */
    const val RECORDED_SOURCE = "upload"

    /** The file of a picture or banner in the local folder: `<name>.png` at its top. */
    fun fileName(name: String): String = "$name.png"

    /** One checked picture, ready to put. */
    private class Upload(
        val picture: Picture,
        val key: String,
        val bytes: ByteArray,
    )

    /**
     * Uploads [pictures] from [folder] into [store] and returns the exit code: 0 done, 1 nothing
     * or not all could be uploaded. Every line goes to [out]. A bad file stops before anything is
     * written, so a run either uploads every picture or none.
     */
    fun run(
        folder: Path,
        store: AssetStore,
        out: (String) -> Unit = ::println,
        pictures: List<Picture> = PICTURES,
    ): Int {
        val prefix = UiIconKind.CLASS.prefix
        val checked =
            pictures.map { picture ->
                val file = folder.resolve(fileName(picture.code))
                if (!file.isRegularFile()) {
                    out("Class image upload failed: $file is missing (is $folder the right folder?)")
                    return EXIT_FAILED
                }
                val bytes =
                    try {
                        if (Files.size(file) > UiIconKind.MAX_BYTES.toBytes()) {
                            out("Class image upload failed: $file is larger than ${UiIconKind.MAX_BYTES}")
                            return EXIT_FAILED
                        }
                        Files.readAllBytes(file)
                    } catch (e: IOException) {
                        out("Class image upload failed: $file cannot be read: ${e.message}")
                        return EXIT_FAILED
                    }
                PngChunks.problem(bytes)?.let {
                    out("Class image upload failed: $file $it")
                    return EXIT_FAILED
                }
                val hash = sha256(bytes)
                if (hash != picture.sha256) {
                    out("Class image upload failed: $file was changed (SHA-256 $hash, expected ${picture.sha256})")
                    return EXIT_FAILED
                }
                Upload(picture, AssetKeys.uiIcon(prefix, picture.code, bytes), bytes)
            }
        return try {
            if (store.isStopped()) {
                out("Class image upload failed: the asset store ($store) holds a STOP file")
                return EXIT_FAILED
            }
            store.checkWritable(prefix)
            val listed = store.list(prefix).toSet()
            for (upload in checked) {
                val code = upload.picture.code
                val same =
                    upload.key in listed &&
                        store.read(upload.key)?.contentEquals(upload.bytes) == true
                if (same) {
                    out("$code: ${upload.key} is already in $store")
                } else {
                    store.put(upload.key, upload.bytes, PNG)
                    out("$code: uploaded ${upload.key} to $store")
                }
                val others = listed.filter { it != upload.key && AssetKeys.isUiIconFile(prefix, code, it) }
                if (others.isNotEmpty()) out("$code: other objects stay and make the fill fail: $others")
            }
            out("Class image upload finished. Now run fill-class-images on the server (mollu class-images-fill here).")
            EXIT_OK
        } catch (e: AssetStoreException) {
            out("Class image upload failed: asset store: ${e.message}")
            EXIT_FAILED
        }
    }

    private fun sha256(bytes: ByteArray): String =
        HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes))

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

    const val EXIT_OK = 0
    const val EXIT_FAILED = 1
    private const val PNG = "image/png"
    private const val MAX_QUOTED = 200
}

/**
 * `java -cp … mollu.archive.assets.ClassImageUploadKt --folder=<folder> [--store=<location>]
 * [--region=<region>]`, through `mollu class-images <folder> [store]`.
 */
fun main(args: Array<String>) {
    val options =
        args.associate { arg ->
            val (name, value) = arg.removePrefix("--").split('=', limit = 2).let { it[0] to it.getOrElse(1) { "" } }
            name to value
        }
    val unknown = options.keys - setOf("folder", "store", "region")
    val folder = options["folder"]?.takeIf { it.isNotBlank() }
    if (unknown.isNotEmpty() || folder == null) {
        System.err.println(
            "Usage: --folder=<local folder with striker.png and special.png> " +
                "[--store=file:storage/assets/|s3://<bucket>/] [--region=ap-northeast-2]",
        )
        exitProcess(ClassImageUpload.EXIT_FAILED)
    }
    val code =
        try {
            val store =
                ClassImageUpload.openStore(
                    options["store"]?.takeIf { it.isNotBlank() } ?: "file:storage/assets/",
                    options["region"]?.takeIf { it.isNotBlank() } ?: "ap-northeast-2",
                )
            try {
                ClassImageUpload.run(Path.of(folder), store)
            } finally {
                (store as? AutoCloseable)?.close()
            }
        } catch (e: IllegalArgumentException) {
            System.err.println("Class image upload failed: ${e.message}")
            ClassImageUpload.EXIT_FAILED
        } catch (e: AssetStoreException) {
            System.err.println("Class image upload failed: asset store: ${e.message}")
            ClassImageUpload.EXIT_FAILED
        }
    exitProcess(code)
}
