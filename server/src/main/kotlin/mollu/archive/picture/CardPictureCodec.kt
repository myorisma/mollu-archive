package mollu.archive.picture

import java.awt.image.BufferedImage

/** The formats an upload may have, told by the file signature. */
enum class PictureFormat {
    JPEG,
    PNG,
    WEBP,
}

/** The format the server stores both pictures in. */
enum class StoredFormat(
    val contentType: String,
    val extension: String,
) {
    WEBP("image/webp", "webp"),
    JPEG("image/jpeg", "jpg"),
}

/** Why an upload was refused; [code] is the problem+json `code`. */
enum class PictureRejection(
    val code: String,
) {
    TOO_LARGE("pictureTooLarge"),
    PIXELS("picturePixels"),
    FORMAT("pictureFormat"),
}

class PictureRejectedException(
    val rejection: PictureRejection,
) : RuntimeException(rejection.code)

/** One stored picture: its bytes in the [CardPicture.format] and its size. */
class EncodedPicture(
    val bytes: ByteArray,
    val width: Int,
    val height: Int,
)

/** The two pictures of one upload. */
class CardPicture(
    val format: StoredFormat,
    val large: EncodedPicture,
    val thumb: EncodedPicture,
)

/** Encodes a picture the server drew itself. */
interface PictureEncoder {
    val format: StoredFormat

    fun encode(image: BufferedImage): ByteArray
}

object PictureEncoders {
    fun choose(probe: () -> Unit): PictureEncoder = TODO()
}

class CardPictureCodec(
    private val encoder: PictureEncoder = TODO(),
) {
    fun process(bytes: ByteArray): CardPicture = TODO()

    companion object {
        const val MAX_BYTES = 8 * 1024 * 1024
        const val MAX_PIXELS = 8_388_608L

        fun sniff(bytes: ByteArray): PictureFormat = TODO()
    }
}
