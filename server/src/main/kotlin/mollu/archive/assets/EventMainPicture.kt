package mollu.archive.assets

import com.luciad.imageio.webp.CompressionType
import com.luciad.imageio.webp.WebPImageWriterSpi
import com.luciad.imageio.webp.WebPWriteParam
import java.awt.image.BufferedImage
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.IOException
import javax.imageio.IIOImage
import javax.imageio.ImageIO
import javax.imageio.ImageWriteParam
import javax.imageio.stream.MemoryCacheImageInputStream
import javax.imageio.stream.MemoryCacheImageOutputStream
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.ceil
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

/**
 * The home's event main picture as it is stored (spec 11.1, home plan 2a): the PNG scaled to
 * [WIDTH] pixels wide (the height by the ratio) with a Lanczos filter, then encoded as lossy WebP at
 * quality [QUALITY] with webp-imageio, as the card pictures. Only the size and the format change. A
 * picture no wider than [WIDTH] keeps its size. The scenery is opaque, so the alpha is dropped. The
 * same file gives the same bytes on the same encoder, so the pinned SHA-256 is the WebP's.
 *
 * [lossless] is the main story volume banners' conversion (spec 11.1 v1.209): the same decoding,
 * no scaling, lossless WebP with the alpha kept. [banner] is the banners' (banner WebP plan): the same
 * decoding, no scaling, lossy WebP at quality [BANNER_QUALITY] with the alpha kept. [icon] is the small
 * flat icons' (items and rewards): the same at quality [ICON_QUALITY] with sharp YUV, which keeps their
 * hard red and yellow edges from softening (design, banner WebP plan 6.2).
 *
 * The JNI encoder needs `--enable-native-access=ALL-UNNAMED` on the JVM (the upload tasks have it).
 */
object EventMainPicture {
    const val WIDTH = 1600
    const val QUALITY = 0.80f

    /** The banners' quality, the one the user approved on a side-by-side sheet (banner WebP plan). */
    const val BANNER_QUALITY = 0.90f

    /** The small flat icons' quality, with sharp YUV (design per kind, banner WebP plan 6.2). */
    const val ICON_QUALITY = 0.95f

    /**
     * The most pixels a source may state, read from its header before it is decoded: a main picture
     * is about 2048x1439, so a file stating more is refused instead of filling the memory.
     */
    const val MAX_SOURCE_PIXELS = 16_000_000L

    /** Lanczos-3: three lobes on each side. */
    private const val LOBES = 3

    /** The most weights an axis keeps for reuse: 16 MB. */
    private const val MAX_KEPT_WEIGHTS = 2_000_000

    fun webp(png: ByteArray): ByteArray {
        val source = decodeOrThrow(png)
        val scaled =
            if (source.width <= WIDTH) {
                opaque(source)
            } else {
                scale(source, WIDTH, max(1, (source.height.toLong() * WIDTH / source.width.toDouble()).roundToInt()))
            }
        return encode(scaled, CompressionType.Lossy, QUALITY)
    }

    /** The picture at its own size as lossless WebP, transparency kept. */
    fun lossless(png: ByteArray): ByteArray = encode(argb(decodeOrThrow(png)), CompressionType.Lossless)

    /** A banner at its own size as lossy WebP at [BANNER_QUALITY], transparency kept. */
    fun banner(png: ByteArray): ByteArray = encode(argb(decodeOrThrow(png)), CompressionType.Lossy, BANNER_QUALITY)

    /** A small icon at its own size as lossy WebP at [ICON_QUALITY] with sharp YUV, transparency kept. */
    fun icon(png: ByteArray): ByteArray =
        encode(argb(decodeOrThrow(png)), CompressionType.Lossy, ICON_QUALITY, sharpYuv = true)

    private fun argb(source: BufferedImage): BufferedImage {
        val argb = BufferedImage(source.width, source.height, BufferedImage.TYPE_INT_ARGB)
        argb.setRGB(
            0,
            0,
            source.width,
            source.height,
            source.getRGB(0, 0, source.width, source.height, null, 0, source.width),
            0,
            source.width,
        )
        return argb
    }

    private fun decodeOrThrow(png: ByteArray): BufferedImage =
        try {
            decode(png)
        } catch (e: RuntimeException) {
            throw IOException("cannot be decoded: ${e.message}", e)
        }

    private fun encode(
        image: BufferedImage,
        type: CompressionType,
        quality: Float? = null,
        sharpYuv: Boolean = false,
    ): ByteArray {
        val writer = WebPImageWriterSpi().createWriterInstance(null)
        val param = writer.defaultWriteParam as WebPWriteParam
        param.compressionMode = ImageWriteParam.MODE_EXPLICIT
        param.compressionType = type
        quality?.let { param.compressionQuality = it }
        if (sharpYuv) param.useSharpYUV = true
        val bytes = ByteArrayOutputStream()
        MemoryCacheImageOutputStream(bytes).use { stream ->
            writer.output = stream
            try {
                writer.write(null, IIOImage(image, null, null), param)
            } finally {
                writer.dispose()
            }
        }
        return bytes.toByteArray()
    }

    /** Reads the stated size first and refuses more than [MAX_SOURCE_PIXELS] before decoding. */
    private fun decode(png: ByteArray): BufferedImage {
        val stream = MemoryCacheImageInputStream(ByteArrayInputStream(png))
        val reader =
            ImageIO.getImageReaders(stream).asSequence().firstOrNull()
                ?: throw IOException("is not a picture ImageIO can read")
        try {
            reader.input = stream
            val width = reader.getWidth(0)
            val height = reader.getHeight(0)
            if (width.toLong() * height > MAX_SOURCE_PIXELS) {
                throw IOException("states ${width}x$height pixels, more than $MAX_SOURCE_PIXELS")
            }
            return reader.read(0)
        } finally {
            reader.dispose()
        }
    }

    private fun opaque(image: BufferedImage): BufferedImage {
        val out = BufferedImage(image.width, image.height, BufferedImage.TYPE_INT_RGB)
        out.setRGB(
            0,
            0,
            image.width,
            image.height,
            image.getRGB(0, 0, image.width, image.height, null, 0, image.width),
            0,
            image.width,
        )
        return out
    }

    /**
     * Lanczos-3 in two passes, rows then columns, on the three colour channels. The row pass is made one
     * source row at a time and kept only while the column pass still needs it, so beside the picture and
     * its result it holds a few rows, not a float copy of the whole source (which ran a 6-million-pixel
     * picture out of a 256 MB heap). The sums are the same, in the same order, as the full two passes:
     * the pixels, and so the WebP hashes the pins hold, do not change (EventMainPictureScaleTest).
     */
    fun scale(
        image: BufferedImage,
        width: Int,
        height: Int,
    ): BufferedImage {
        val w = image.width
        val h = image.height
        val across = Weights(w, width)
        val down = Weights(h, height)
        val source = IntArray(w)
        // The row pass of the source rows the column pass needs now, by row number.
        val rows = ArrayDeque<FloatArray>()
        var firstRow = 0
        val out = BufferedImage(width, height, BufferedImage.TYPE_INT_RGB)
        val line = IntArray(width)
        for (i in 0 until height) {
            val first = down.first(i)
            val weights = down.of(i)
            while (firstRow < first && rows.isNotEmpty()) {
                rows.removeFirst()
                firstRow++
            }
            if (rows.isEmpty()) firstRow = first
            while (firstRow + rows.size < first + weights.size) {
                image.getRGB(0, firstRow + rows.size, w, 1, source, 0, w)
                rows.addLast(rowPass(source, across, width))
            }
            for (j in 0 until width) {
                var r = 0.0
                var g = 0.0
                var b = 0.0
                for (k in weights.indices) {
                    val row = rows[first + k - firstRow]
                    r += row[j * 3] * weights[k]
                    g += row[j * 3 + 1] * weights[k]
                    b += row[j * 3 + 2] * weights[k]
                }
                line[j] = (channel(r) shl 16) or (channel(g) shl 8) or channel(b)
            }
            out.setRGB(0, i, width, 1, line, 0, width)
        }
        return out
    }

    /** One value as the full pass stored it (a float), rounded into 0..255. */
    private fun channel(sum: Double): Int =
        sum
            .toFloat()
            .roundToInt()
            .coerceIn(0, 255)

    /** One source row resampled across to [length] by [weights], three floats a pixel. */
    private fun rowPass(
        argb: IntArray,
        weights: Weights,
        length: Int,
    ): FloatArray {
        val out = FloatArray(length * 3)
        for (i in 0 until length) {
            val first = weights.first(i)
            val row = weights.of(i)
            var r = 0.0
            var g = 0.0
            var b = 0.0
            for (k in row.indices) {
                val pixel = argb[first + k]
                r += (pixel shr 16 and 0xFF).toFloat() * row[k]
                g += (pixel shr 8 and 0xFF).toFloat() * row[k]
                b += (pixel and 0xFF).toFloat() * row[k]
            }
            out[i * 3] = r.toFloat()
            out[i * 3 + 1] = g.toFloat()
            out[i * 3 + 2] = b.toFloat()
        }
        return out
    }

    /**
     * The Lanczos weights of one axis, [from] long resampled to [length], as the full pass made them: per
     * output place its first source place and its weights. Kept when they are small (an ordinary picture);
     * made again for each use when the axis shrinks so much that keeping them all would fill the memory.
     */
    private class Weights(
        private val from: Int,
        length: Int,
    ) {
        private val ratio = from.toDouble() / length
        private val stretch = max(ratio, 1.0)
        private val support = LOBES * stretch
        private val kept: Array<DoubleArray>? =
            if (length * (2 * support + 1) <= MAX_KEPT_WEIGHTS) Array(length) { make(it) } else null

        fun first(i: Int): Int = max(0, ceil(center(i) - support).toInt())

        fun of(i: Int): DoubleArray = kept?.get(i) ?: make(i)

        private fun center(i: Int) = (i + 0.5) * ratio - 0.5

        private fun make(i: Int): DoubleArray {
            val center = center(i)
            val first = first(i)
            val last = min(from - 1, floor(center + support).toInt())
            val weights = DoubleArray(last - first + 1) { lanczos((first + it - center) / stretch) }
            val sum = weights.sum()
            for (k in weights.indices) weights[k] /= sum
            return weights
        }
    }

    private fun lanczos(x: Double): Double =
        when {
            x == 0.0 -> 1.0

            abs(x) >= LOBES -> 0.0

            // StrictMath: the pin is the WebP's hash, so the weights must be the same bits on every JDK and CPU.
            else -> LOBES * StrictMath.sin(PI * x) * StrictMath.sin(PI * x / LOBES) / (PI * PI * x * x)
        }
}
