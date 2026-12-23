package mollu.archive.assets

import mollu.archive.basedata.images.ImageFormat
import org.springframework.util.unit.DataSize
import java.io.IOException
import java.nio.file.Files
import java.nio.file.Path
import kotlin.io.path.extension
import kotlin.io.path.isRegularFile
import kotlin.io.path.name
import kotlin.system.exitProcess

/**
 * The upload of one 쿠폰 picture (spec 11.1 "쿠폰 pictures"; `mollu coupon-picture <file> [store]`): a
 * PNG or JPEG the person took from the coupon notice with the user's OK, scaled and encoded as the event
 * key art ([EventMainPicture.webp]; a picture no wider than 1600px keeps its size), under
 * `coupons/picture/<first 12 hex digits of the file's SHA-256>.webp`. It prints the key, which the coupon
 * draft names as `pictureKey`. No Spring context and no database: a coupon arrives every few days, so
 * there is no pin in the code and no fill. Nothing is ever removed here.
 */
object CouponPictureUpload {
    /** The largest source file, as the event key art. */
    val MAX_SOURCE_BYTES: DataSize = DataSize.ofMegabytes(16)

    /** The largest stored WebP, as the event pictures. */
    val MAX_BYTES: DataSize = DataSize.ofMegabytes(1)

    private const val HASH_LENGTH = 12

    /** Uploads [file] into [store] and returns the exit code: 0 done, 1 not uploaded. Lines go to [out]. */
    fun run(
        file: Path,
        store: AssetStore,
        out: (String) -> Unit = ::println,
    ): Int {
        val label = "Coupon picture upload"
        val format =
            when (file.extension.lowercase()) {
                "png" -> ImageFormat.PNG
                "jpg", "jpeg" -> ImageFormat.JPEG
                else -> null
            }
        if (format == null || !file.isRegularFile()) {
            out("$label failed: $file is not a .png or .jpg file")
            return PictureUpload.EXIT_FAILED
        }
        val sha256 =
            try {
                if (Files.size(file) > MAX_SOURCE_BYTES.toBytes()) {
                    out("$label failed: $file is larger than $MAX_SOURCE_BYTES")
                    return PictureUpload.EXIT_FAILED
                }
                AssetKeys.sha256(Files.readAllBytes(file))
            } catch (e: IOException) {
                out("$label failed: $file cannot be read: ${e.message}")
                return PictureUpload.EXIT_FAILED
            }
        val key = "${AssetPrefixes.COUPON_PICTURE}${sha256.take(HASH_LENGTH)}.webp"
        val picture =
            UploadPicture(
                file.name,
                file.name,
                sha256,
                { key },
                { false },
                format = format,
                convert = EventMainPicture::webp,
                stored = ImageFormat.WEBP,
                // Re-encoded, so no metadata of the file is stored: the signature is the only check.
                check = { bytes ->
                    if (format.hasSignature(bytes)) null else "is not a ${format.extension.uppercase()} file"
                },
                pinsSource = true,
            )
        return PictureUpload.run(
            label,
            AssetPrefixes.COUPON_PICTURE,
            MAX_SOURCE_BYTES,
            listOf(picture),
            file.toAbsolutePath().parent,
            store,
            out,
            "Put \"pictureKey\": \"$key\" and the file's https:// address as \"pictureSourceUrl\" in the coupon draft.",
            MAX_BYTES,
        )
    }
}

/**
 * `java -cp … mollu.archive.assets.CouponPictureUploadKt --source=<file> [--store=<location>]
 * [--region=<region>]`, through `mollu coupon-picture <file> [store]`.
 */
fun main(args: Array<String>) {
    val options = PictureUpload.options(args)
    val unknown = options.keys - setOf("source", "store", "region")
    val source = options["source"]?.takeIf { it.isNotBlank() }
    if (unknown.isNotEmpty() || source == null) {
        System.err.println(
            "Usage: --source=<local .png or .jpg file> [--store=file:storage/assets/|s3://<bucket>/] " +
                "[--region=ap-northeast-2]",
        )
        exitProcess(PictureUpload.EXIT_FAILED)
    }
    PictureUpload.exit(options, "Coupon picture upload failed") {
        CouponPictureUpload.run(Path.of(source), it)
    }
}
