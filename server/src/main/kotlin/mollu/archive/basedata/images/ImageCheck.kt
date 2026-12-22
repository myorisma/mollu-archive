package mollu.archive.basedata.images

import org.springframework.http.InvalidMediaTypeException
import org.springframework.http.MediaType
import org.springframework.util.unit.DataSize

/**
 * A picture format a copy accepts. Each asset prefix takes one (`AssetPrefixes`): the student
 * pictures WebP, the UI pictures PNG (step 11d). [wrongType] is the failure of a `200` whose
 * `Content-Type` is not [contentType].
 */
enum class ImageFormat(
    val contentType: String,
    val wrongType: StudentIconFailureReason,
    /** The first bytes of every file of the format. */
    private val signature: List<Pair<Int, ByteArray>>,
    /** The signature, for messages. */
    val signatureText: String,
    /** The file name ending of an uploaded file and of its key. */
    val extension: String,
) {
    /** `RIFF`, four size bytes, `WEBP`. */
    WEBP(
        "image/webp",
        StudentIconFailureReason.NOT_WEBP,
        listOf(0 to "RIFF".toByteArray(Charsets.US_ASCII), 8 to "WEBP".toByteArray(Charsets.US_ASCII)),
        "RIFF…WEBP",
        "webp",
    ),

    /** `\x89PNG\r\n\x1a\n`. */
    PNG(
        "image/png",
        StudentIconFailureReason.NOT_PNG,
        listOf(0 to byteArrayOf(0x89.toByte(), 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A)),
        "the PNG signature",
        "png",
    ),

    /**
     * `\xFF\xD8\xFF`. Only the shared drill background (spec 11.1 v1.190), uploaded as the file it
     * is and never copied over HTTP, so [wrongType] is never sent.
     */
    JPEG(
        "image/jpeg",
        StudentIconFailureReason.BAD_SIGNATURE,
        listOf(0 to byteArrayOf(0xFF.toByte(), 0xD8.toByte(), 0xFF.toByte())),
        "the JPEG signature",
        "jpg",
    ),

    /**
     * An MP4 starts with its `ftyp` box: four size bytes, `ftyp`. Only the 준비 중 clip (spec 11.1),
     * which is uploaded and never copied over HTTP, so [wrongType] is never sent.
     */
    MP4(
        "video/mp4",
        StudentIconFailureReason.BAD_SIGNATURE,
        listOf(4 to "ftyp".toByteArray(Charsets.US_ASCII)),
        "an MP4 ftyp box",
        "mp4",
    ),

    /**
     * SVG text, with no fixed first bytes, so [hasSignature] is always true. Only the X logo of the
     * home's 공식 링크 (spec 11.1), uploaded and never copied over HTTP. The guard is its SHA-256 pin,
     * checked by the upload and the fill; the upload's text check (SvgCheck) is only a second net.
     */
    SVG(
        "image/svg+xml",
        StudentIconFailureReason.BAD_SIGNATURE,
        emptyList(),
        "SVG text",
        "svg",
    ),
    ;

    private val mediaType: MediaType = MediaType.parseMediaType(contentType)

    /**
     * [contentType], with any parameters ignored (even one Spring would refuse, such as an unknown
     * charset). False for no type or a broken one.
     */
    fun isContentType(value: String?): Boolean {
        val type = value?.substringBefore(';')?.trim()
        if (type.isNullOrEmpty()) return false
        return try {
            mediaType.equalsTypeAndSubtype(MediaType.parseMediaType(type))
        } catch (_: InvalidMediaTypeException) {
            false
        }
    }

    fun hasSignature(bytes: ByteArray): Boolean =
        signature.all { (at, part) ->
            bytes.size >= at + part.size && bytes.copyOfRange(at, at + part.size).contentEquals(part)
        }
}

/**
 * The checks a copied picture must pass (plan step 4, section 2 "응답 검사"). The HTTP source also
 * wants status 200 and the format's `Content-Type`; a file has no type, so files get the signature
 * and size checks only. The WebP shorthands are the student pictures'.
 */
object ImageCheck {
    const val CONTENT_TYPE = "image/webp"

    /** `image/webp`, see [ImageFormat.isContentType]. */
    fun isWebpContentType(value: String?): Boolean = ImageFormat.WEBP.isContentType(value)

    /** The first 12 bytes are `RIFF`, four size bytes, `WEBP`. */
    fun hasWebpSignature(bytes: ByteArray): Boolean = ImageFormat.WEBP.hasSignature(bytes)

    /** Null when [bytes] pass the size limit and the [format]'s signature, else the reason they fail. */
    fun check(
        bytes: ByteArray,
        maxBytes: DataSize,
        format: ImageFormat = ImageFormat.WEBP,
    ): StudentIconFailureReason? =
        when {
            bytes.size > maxBytes.toBytes() -> StudentIconFailureReason.TOO_LARGE
            !format.hasSignature(bytes) -> StudentIconFailureReason.BAD_SIGNATURE
            else -> null
        }
}
