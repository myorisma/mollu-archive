package mollu.archive.assets

import org.springframework.util.unit.DataSize
import java.nio.file.Path
import kotlin.system.exitProcess

/**
 * Uploads the enemy pictures of the event page (spec 11.1 "Exception: enemy pictures") from a local
 * folder into the asset store (`mollu enemy-pictures <folder>`). No Spring context and no database.
 *
 * As [EventPictureUpload]: each picture of [EnemyPictureHashes] is `<icon code>.png` at the top of the
 * folder, must have its SHA-256, be a PNG of at most 1 MB and hold no chunk but the picture and its
 * colour information. It is stored as WebP at the banners' setting ([DetailPictureKind.webp]), and the
 * pin is the WebP's SHA-256. A bad or missing file stops before anything is written. The key is
 * `enemies/icon/<icon code in lower case>-<first 12 hex digits of SHA-256>.webp`. Other files in the
 * folder are not read. Nothing is ever removed here. The server half is the `enemy` kind of
 * `fill-detail-pictures` ([DetailPictureKind.ENEMY]), which records the keys.
 */
object EnemyPictureUpload {
    /** The largest picture accepted (spec 11.1: each file at most 1 MB). */
    private val MAX_BYTES: DataSize = DataSize.ofMegabytes(1)

    fun run(
        folder: Path,
        store: AssetStore,
        out: (String) -> Unit = ::println,
        pictures: Map<String, String> = EnemyPictureHashes.ICON,
    ): Int =
        PictureUpload.run(
            "Enemy picture upload",
            AssetPrefixes.ENEMY_ICON,
            MAX_BYTES,
            pictures.map { (icon, sha256) ->
                // The fill's own picture, so the key and the format are the ones it looks for.
                val picture = DetailPicture(DetailPictureKind.ENEMY, icon.lowercase(), sha256)
                UploadPicture(
                    icon,
                    "$icon.png",
                    sha256,
                    picture::key,
                    picture::isFile,
                    convert = picture.convert,
                    stored = picture.stored,
                )
            },
            folder,
            store,
            out,
            "Now run fill-detail-pictures on the server (mollu detail-pictures-fill here).",
        )
}

/**
 * `java -cp … mollu.archive.assets.EnemyPictureUploadKt --source=<folder> [--store=<location>]
 * [--region=<region>]`, through `mollu enemy-pictures <folder> [store]`.
 */
fun main(args: Array<String>) {
    val options = PictureUpload.options(args)
    val unknown = options.keys - setOf("source", "store", "region")
    val source = options["source"]?.takeIf { it.isNotBlank() && it != "file:" }
    if (unknown.isNotEmpty() || source == null) {
        System.err.println(
            "Usage: --source=<local folder with <icon code>.png files> " +
                "[--store=file:storage/assets/|s3://<bucket>/] [--region=ap-northeast-2]",
        )
        exitProcess(PictureUpload.EXIT_FAILED)
    }
    PictureUpload.exit(options, "Enemy picture upload failed") {
        EnemyPictureUpload.run(PictureUpload.folderOf(source), it)
    }
}
