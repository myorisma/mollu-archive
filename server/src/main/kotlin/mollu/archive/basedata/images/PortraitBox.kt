package mollu.archive.basedata.images

import com.twelvemonkeys.imageio.plugins.webp.WebPImageReaderSpi
import java.awt.image.BufferedImage
import java.io.ByteArrayInputStream
import java.io.IOException
import javax.imageio.stream.MemoryCacheImageInputStream

/**
 * The opaque bounding box of a full-body picture (`students.portrait_box`), in picture pixels: the
 * smallest rectangle around every pixel whose alpha is above [ALPHA_THRESHOLD], and [centerX], the
 * horizontal mass center of those pixels. All in edge coordinates: pixel i covers i to i + 1, so the
 * box runs from x to x + w and a symmetric shape centers on x + w / 2. The student detail fits its frame to the box's height and
 * centers it on [centerX].
 */
data class PortraitBox(
    val x: Int,
    val y: Int,
    val w: Int,
    val h: Int,
    val centerX: Int,
) {
    /** The column value, `{x, y, w, h, centerX}`. */
    fun toColumn(): Array<Short?> = arrayOf(x.toShort(), y.toShort(), w.toShort(), h.toShort(), centerX.toShort())

    companion object {
        /** Alpha (0–255) above this counts as opaque: the value design measured with. */
        const val ALPHA_THRESHOLD = 24

        /** 2^24 pixels (64 MB as ARGB): far above any full-body picture, well inside the command's heap. */
        private const val MAX_PIXELS = 16_777_216L

        /** The box of a column value; null without one. */
        fun ofColumn(value: Array<Short?>?): PortraitBox? {
            if (value == null || value.size != 5 || value.any { it == null }) return null
            val v = value.map { it!!.toInt() }
            return PortraitBox(v[0], v[1], v[2], v[3], v[4])
        }

        /**
         * The box of a WebP picture, decoded with TwelveMonkeys' pure Java reader (as card pictures):
         * the whole picture when it has no alpha channel, null when no pixel is opaque enough.
         * [centerX] is the plain mean of the opaque pixels' centers (index + 0.5), rounded. Throws [PortraitBoxException]
         * when the bytes cannot be decoded.
         */
        fun measure(bytes: ByteArray): PortraitBox? {
            val image = decode(bytes)
            val width = image.width
            val height = image.height
            // Without an alpha channel every pixel is opaque.
            val alpha = image.alphaRaster
            val row = IntArray(width) { 255 }
            var minX = width
            var maxX = -1
            var minY = height
            var maxY = -1
            var sumX = 0L
            var count = 0L
            for (y in 0 until height) {
                alpha?.getSamples(0, y, width, 1, 0, row)
                for (x in 0 until width) {
                    if (row[x] > ALPHA_THRESHOLD) {
                        if (x < minX) minX = x
                        if (x > maxX) maxX = x
                        if (minY > y) minY = y
                        maxY = y
                        sumX += x
                        count++
                    }
                }
            }
            if (count == 0L) return null
            return PortraitBox(
                minX,
                minY,
                maxX - minX + 1,
                maxY - minY + 1,
                Math.round(sumX.toDouble() / count + 0.5).toInt(),
            )
        }

        private fun decode(bytes: ByteArray): BufferedImage {
            val reader = WebPImageReaderSpi().createReaderInstance(null)
            try {
                MemoryCacheImageInputStream(ByteArrayInputStream(bytes)).use { input ->
                    reader.setInput(input, true, true)
                    val width = reader.getWidth(0)
                    val height = reader.getHeight(0)
                    if (width <= 0 || height <= 0 || width > Short.MAX_VALUE || height > Short.MAX_VALUE ||
                        width.toLong() * height > MAX_PIXELS
                    ) {
                        throw PortraitBoxException("a picture of $width × $height pixels is not measured")
                    }
                    return reader.read(0, reader.defaultReadParam)
                }
            } catch (e: PortraitBoxException) {
                throw e
            } catch (e: IOException) {
                throw PortraitBoxException("not a WebP the reader decodes: ${e.message}", e)
            } catch (e: RuntimeException) {
                // Decoders meet broken input with index, argument and state errors too.
                throw PortraitBoxException("not a WebP the reader decodes: ${e.javaClass.simpleName}", e)
            } finally {
                reader.dispose()
            }
        }
    }
}

/** A picture whose box could not be measured: not a WebP the reader decodes, or too large. */
class PortraitBoxException(
    message: String,
    cause: Throwable? = null,
) : RuntimeException(message, cause)
