package mollu.archive.picture

/**
 * The EXIF orientation (tag 0x0112 of IFD0, 1 to 8) of an uploaded picture, found by walking the
 * file's own structure with bounded reads: JPEG APP1 `Exif`, PNG `eXIf` before the first `IDAT`,
 * WebP `EXIF`. Anything unexpected, short or out of range means 1 (as stored). No other EXIF field is
 * read, and nothing of it is kept.
 */
internal object ExifOrientation {
    fun of(
        format: PictureFormat,
        bytes: ByteArray,
    ): Int =
        when (format) {
            PictureFormat.JPEG -> jpeg(bytes)
            PictureFormat.PNG -> png(bytes)
            PictureFormat.WEBP -> webp(bytes)
        }

    private fun jpeg(b: ByteArray): Int {
        var i = 2
        while (i + 4 <= b.size) {
            if (u8(b, i) != 0xFF) return 1
            val marker = u8(b, i + 1)
            when {
                marker == 0xFF -> {
                    i++
                    continue
                }

                marker == 0x01 || marker in 0xD0..0xD8 -> {
                    i += 2
                    continue
                }

                // Start of scan or end of image: no APP1 before the pixels.
                marker == 0xDA || marker == 0xD9 -> {
                    return 1
                }
            }
            val length = u16(b, i + 2, false)
            if (length < 2 || i + 2 + length > b.size) return 1
            if (marker == 0xE1 && length >= 16 && ascii(b, i + 4, 6) == "Exif\u0000\u0000") {
                return tiff(b, i + 10, i + 2 + length)
            }
            i += 2 + length
        }
        return 1
    }

    private fun png(b: ByteArray): Int {
        var p = 8
        while (p + 12 <= b.size) {
            val length = u32(b, p, false)
            val type = ascii(b, p + 4, 4)
            if (p + 12 + length > b.size) return 1
            if (type == "eXIf") return tiff(b, p + 8, p + 8 + length.toInt())
            // eXIf must come before the pixels; one after them is not looked at.
            if (type == "IDAT" || type == "IEND") return 1
            p += 12 + length.toInt()
        }
        return 1
    }

    private fun webp(b: ByteArray): Int {
        var p = 12
        while (p + 8 <= b.size) {
            val type = ascii(b, p, 4)
            val length = u32(b, p + 4, true)
            if (p + 8 + length > b.size) return 1
            if (type == "EXIF") {
                // Some writers put the JPEG APP1 header before the TIFF data.
                var start = p + 8
                if (length >= 6 && ascii(b, start, 6) == "Exif\u0000\u0000") start += 6
                return tiff(b, start, p + 8 + length.toInt())
            }
            p += 8 + length.toInt() + (length.toInt() and 1)
        }
        return 1
    }

    /** The orientation in the TIFF structure at [start] (byte order mark first) that ends at [end]. */
    private fun tiff(
        b: ByteArray,
        start: Int,
        end: Int,
    ): Int {
        if (start + 8 > end) return 1
        val little =
            when (ascii(b, start, 2)) {
                "II" -> true
                "MM" -> false
                else -> return 1
            }
        val ifd = u32(b, start + 4, little)
        if (ifd < 8 || start + ifd + 2 > end) return 1
        val p = start + ifd.toInt()
        val count = u16(b, p, little)
        for (k in 0 until count) {
            val entry = p + 2 + 12 * k
            if (entry + 12 > end) return 1
            if (u16(b, entry, little) == ORIENTATION_TAG) {
                val value = u16(b, entry + 8, little)
                return if (value in 1..8) value else 1
            }
        }
        return 1
    }

    private const val ORIENTATION_TAG = 0x0112

    private fun u8(
        b: ByteArray,
        p: Int,
    ): Int = b[p].toInt() and 0xFF

    private fun u16(
        b: ByteArray,
        p: Int,
        little: Boolean,
    ): Int = if (little) u8(b, p) or (u8(b, p + 1) shl 8) else (u8(b, p) shl 8) or u8(b, p + 1)

    private fun u32(
        b: ByteArray,
        p: Int,
        little: Boolean,
    ): Long =
        if (little) {
            u16(b, p, true).toLong() or (u16(b, p + 2, true).toLong() shl 16)
        } else {
            (u16(b, p, false).toLong() shl 16) or u16(b, p + 2, false).toLong()
        }

    private fun ascii(
        b: ByteArray,
        p: Int,
        n: Int,
    ): String = if (p + n > b.size) "" else String(b, p, n, Charsets.ISO_8859_1)
}
