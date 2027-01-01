package mollu.archive.assets

import mollu.archive.basedata.images.ImageFormat
import java.nio.file.Path
import kotlin.system.exitProcess

/**
 * Uploads the official pickup pictures of 내 모집 기록 (spec 11.1 "Pickup pictures on 내 모집 기록") from a
 * local folder into the asset store (`mollu pickup-pictures <folder>`). No Spring context and no
 * database; the server half is the `pickup` kind of `fill-detail-pictures` ([DetailPictureKind.PICKUP]).
 *
 * Each picture of [PickupPictureHashes] is `<notice number>-<first pickup student ID>.png` or `.jpg` at
 * the top of the folder and at most 2 MB. A PNG must have a whole chunk list and a JPEG only the
 * picture, APP0 and APP14 ([JpegSegments]). A JPEG is stored as posted; a PNG is stored as WebP
 * (quality 90, alpha kept, same size; banner WebP plan, 6), its text chunks not carried over. The pin
 * is the SHA-256 of what is stored. A bad or missing file stops before anything is written. The key is
 * `recruitment/pickup/<notice>-<student>-<first 12 hex digits of SHA-256>.webp` (or `.jpg`). Other
 * files in the folder are not read. Nothing is ever removed here; the older `.png` keys stay.
 */
object PickupPictureUpload {
    fun run(
        folder: Path,
        store: AssetStore,
        out: (String) -> Unit = ::println,
        pictures: List<DetailPicture> = DetailPictureKind.PICKUP.pictures,
    ): Int =
        PictureUpload.run(
            "Pickup picture upload",
            AssetPrefixes.RECRUITMENT_PICKUP,
            DetailPictureKind.PICKUP.maxBytes,
            pictures.map {
                UploadPicture(
                    it.toString(),
                    it.fileName,
                    it.sha256,
                    it::key,
                    it::isFile,
                    format = it.format,
                    convert = it.convert,
                    stored = it.stored,
                    check = if (it.format == ImageFormat.JPEG) JpegSegments::problem else ::pngProblem,
                )
            },
            folder,
            store,
            out,
            "Now run fill-detail-pictures on the server (mollu detail-pictures-fill here).",
        )

    /** A PNG with a whole chunk list; its text chunks are the publisher's and are not checked. */
    private fun pngProblem(bytes: ByteArray): String? {
        if (!ImageFormat.PNG.hasSignature(bytes)) return "is not a PNG file"
        return try {
            PngChunks.chunkTypes(bytes)
            null
        } catch (e: PngChunks.BrokenPngException) {
            "has a broken PNG chunk list: ${e.message}"
        }
    }
}

/**
 * `java -cp … mollu.archive.assets.PickupPictureUploadKt --source=<folder> [--store=<location>]
 * [--region=<region>]`, through `mollu pickup-pictures <folder> [store]`.
 */
fun main(args: Array<String>) {
    val options = PictureUpload.options(args)
    val unknown = options.keys - setOf("source", "store", "region")
    val source = options["source"]?.takeIf { it.isNotBlank() && it != "file:" }
    if (unknown.isNotEmpty() || source == null) {
        System.err.println(
            "Usage: --source=<local folder with <notice>-<student>.png or .jpg files> " +
                "[--store=file:storage/assets/|s3://<bucket>/] [--region=ap-northeast-2]",
        )
        exitProcess(PictureUpload.EXIT_FAILED)
    }
    PictureUpload.exit(options, "Pickup picture upload failed") {
        PickupPictureUpload.run(PictureUpload.folderOf(source), it)
    }
}
