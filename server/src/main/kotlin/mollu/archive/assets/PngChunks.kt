package mollu.archive.assets

import java.util.zip.CRC32

/**
 * The chunk check of the uploaded PNG files (class lettering, boss banners): a file may hold the
 * picture and its color information, nothing else. Text, Exif, time and any other chunk could
 * carry where or how the file was made, so such a file is refused and must be saved again without
 * them.
 */
object PngChunks {
    /**
     * The picture itself and its color information. Not iCCP: an ICC profile's name and its
     * description and copyright tags may carry the tool or device that made the file.
     */
    val ALLOWED: Set<String> =
        setOf("IHDR", "PLTE", "tRNS", "IDAT", "IEND", "sRGB", "gAMA", "cHRM", "pHYs")

    /**
     * What is wrong with [bytes] as an uploaded PNG, or null when it is fine. The text completes
     * "the file ...": not a PNG file, a broken chunk list, or the chunks that are not allowed.
     */
    fun problem(bytes: ByteArray): String? {
        if (bytes.size < SIGNATURE.size || !bytes.copyOfRange(0, SIGNATURE.size).contentEquals(SIGNATURE)) {
            return "is not a PNG file"
        }
        val types =
            try {
                chunkTypes(bytes)
            } catch (e: BrokenPngException) {
                return "has a broken PNG chunk list: ${e.message}"
            }
        val extra = types.filter { it !in ALLOWED }.distinct()
        if (extra.isNotEmpty()) {
            return "has PNG chunks that are not allowed: ${extra.joinToString(", ")} " +
                "(allowed: ${ALLOWED.joinToString(", ")}; save the file again without them)"
        }
        return null
    }

    /**
     * The chunk types of [bytes] in file order, after the signature. The list must start with
     * IHDR, end with IEND at the end of the file, and every chunk must fit and match its CRC.
     */
    fun chunkTypes(bytes: ByteArray): List<String> {
        val types = mutableListOf<String>()
        var at = SIGNATURE.size
        while (true) {
            if (at == bytes.size) throw BrokenPngException("no IEND chunk")
            if (bytes.size - at < HEADER) throw BrokenPngException("a cut chunk header at byte $at")
            val length = readInt(bytes, at).toLong() and 0xFFFFFFFFL
            val typeBytes = bytes.copyOfRange(at + 4, at + HEADER)
            if (typeBytes.any { !(it.toInt() in 'A'.code..'Z'.code || it.toInt() in 'a'.code..'z'.code) }) {
                throw BrokenPngException("a chunk type that is not four letters at byte ${at + 4}")
            }
            val type = String(typeBytes, Charsets.US_ASCII)
            if (length > bytes.size - at - HEADER - CRC) {
                throw BrokenPngException("$type at byte $at is longer than the file")
            }
            val dataEnd = at + HEADER + length.toInt()
            val crc = CRC32()
            crc.update(bytes, at + 4, 4 + length.toInt())
            val expected = readInt(bytes, dataEnd)
            if (crc.value.toInt() != expected) throw BrokenPngException("$type at byte $at has a wrong CRC")
            if (types.isEmpty() && type != "IHDR") throw BrokenPngException("the first chunk is $type, not IHDR")
            types += type
            if (type == "IEND" && length != 0L) throw BrokenPngException("IEND at byte $at holds $length bytes")
            at = dataEnd + CRC
            if (type == "IEND") {
                if (at != bytes.size) throw BrokenPngException("${bytes.size - at} bytes after IEND")
                return types
            }
        }
    }

    class BrokenPngException(
        message: String,
    ) : RuntimeException(message)

    private fun readInt(
        bytes: ByteArray,
        at: Int,
    ): Int =
        ((bytes[at].toInt() and 0xFF) shl 24) or
            ((bytes[at + 1].toInt() and 0xFF) shl 16) or
            ((bytes[at + 2].toInt() and 0xFF) shl 8) or
            (bytes[at + 3].toInt() and 0xFF)

    private const val HEADER = 8
    private const val CRC = 4
    private val SIGNATURE = byteArrayOf(0x89.toByte(), 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A)
}
