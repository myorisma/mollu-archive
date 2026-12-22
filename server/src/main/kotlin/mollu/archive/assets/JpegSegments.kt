package mollu.archive.assets

/**
 * The segment check of uploaded JPEG files (the main story chapter key art, spec 11.1): a file may
 * hold the picture and its colour information, nothing else, as [PngChunks] for PNG. Exif and XMP
 * (APP1), an ICC profile (APP2, which may name the tool that made it, as PNG's iCCP), any other APPn
 * and comments (COM) could carry where or how the file was made, so such a file is refused and must be
 * saved again without them.
 */
object JpegSegments {
    /** APP0 (the JFIF header) and APP14 (Adobe's colour transform, needed to decode some files). */
    private val ALLOWED_APP = setOf(0xE0, 0xEE)

    /**
     * What is wrong with [bytes] as an uploaded JPEG, or null when it is fine. The text completes
     * "the file ...".
     */
    fun problem(bytes: ByteArray): String? {
        if (bytes.size < 4 || byte(bytes, 0) != 0xFF || byte(bytes, 1) != SOI) return "is not a JPEG file"
        val extra = mutableListOf<String>()
        var at = 2
        while (true) {
            if (at >= bytes.size) return "has no EOI marker"
            if (byte(bytes, at) != 0xFF) return "has a broken JPEG segment list at byte $at"
            while (at < bytes.size && byte(bytes, at) == 0xFF) at++
            if (at >= bytes.size) return "has no EOI marker"
            val marker = byte(bytes, at)
            at++
            when {
                marker == EOI -> {
                    if (at != bytes.size) return "has ${bytes.size - at} bytes after its EOI marker"
                    break
                }

                marker in RST || marker == TEM -> {
                    continue
                }

                else -> {
                    if (bytes.size - at < 2) return "has no EOI marker"
                    val length = (byte(bytes, at) shl 8) or byte(bytes, at + 1)
                    if (length < 2 ||
                        length > bytes.size - at
                    ) {
                        return "has a JPEG segment longer than the file at byte $at"
                    }
                    when {
                        marker in APP && marker !in ALLOWED_APP -> extra += "APP${marker - APP.first}"
                        marker == COM -> extra += "COM"
                    }
                    at += length
                    if (marker == SOS) at = afterScan(bytes, at) ?: return "has no EOI marker"
                }
            }
        }
        if (extra.isNotEmpty()) {
            return "has JPEG segments that are not allowed: ${extra.distinct().joinToString(", ")} " +
                "(only the picture, APP0 and APP14; save the file again without them)"
        }
        return null
    }

    /** The index of the first marker after the entropy-coded data that starts at [from]. */
    private fun afterScan(
        bytes: ByteArray,
        from: Int,
    ): Int? {
        var at = from
        while (at + 1 < bytes.size) {
            if (byte(bytes, at) == 0xFF) {
                val next = byte(bytes, at + 1)
                if (next != 0x00 && next !in RST && next != 0xFF) return at
            }
            at++
        }
        return null
    }

    private fun byte(
        bytes: ByteArray,
        at: Int,
    ): Int = bytes[at].toInt() and 0xFF

    private const val SOI = 0xD8
    private const val EOI = 0xD9
    private const val SOS = 0xDA
    private const val COM = 0xFE
    private const val TEM = 0x01
    private val RST = 0xD0..0xD7
    private val APP = 0xE0..0xEF
}
