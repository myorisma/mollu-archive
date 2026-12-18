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
 * no scaling, lossless WebP with the alpha kept.
 *
 * The JNI encoder needs `--enable-native-access=ALL-UNNAMED` on the JVM (the upload tasks have it).
 */
object EventMainPicture {
    const val WIDTH = 1600
    const val QUALITY = 0.80f

    /**
     * The most pixels a source may state, read from its header before it is decoded: a main picture
     * is about 2048x1439, so a file stating more is refused instead of filling the memory.
     */
    const val MAX_SOURCE_PIXELS = 16_000_000L

    /** Lanczos-3: three lobes on each side. */
    private const val LOBES = 3

    fun webp(png: ByteArray): ByteArray {
        val source = decodeOrThrow(png)
        val scaled =
            if (source.width <= WIDTH) {
                opaque(source)
            } else {
                scale(source, WIDTH, max(1, (source.height.toLong() * WIDTH / source.width.toDouble()).roundToInt()))
            }
        return encode(scaled, CompressionType.Lossy)
    }

    /** The picture at its own size as lossless WebP, transparency kept. */
    fun lossless(png: ByteArray): ByteArray {
        val source = decodeOrThrow(png)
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
        return encode(argb, CompressionType.Lossless)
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
    ): ByteArray {
        val writer = WebPImageWriterSpi().createWriterInstance(null)
        val param = writer.defaultWriteParam as WebPWriteParam
        param.compressionMode = ImageWriteParam.MODE_EXPLICIT
        param.compressionType = type
        if (type == CompressionType.Lossy) param.compressionQuality = QUALITY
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

    /** Lanczos-3 in two passes, rows then columns, on the three colour channels. */
    fun scale(
        image: BufferedImage,
        width: Int,
        height: Int,
    ): BufferedImage {
        val w = image.width
        val h = image.height
        val argb = image.getRGB(0, 0, w, h, null, 0, w)
        val channels = FloatArray(w * h * 3)
        for (i in argb.indices) {
            channels[i * 3] = (argb[i] shr 16 and 0xFF).toFloat()
            channels[i * 3 + 1] = (argb[i] shr 8 and 0xFF).toFloat()
            channels[i * 3 + 2] = (argb[i] and 0xFF).toFloat()
        }
        val rows = pass(channels, w, h, width, horizontal = true)
        val both = pass(rows, width, h, height, horizontal = false)
        val out = BufferedImage(width, height, BufferedImage.TYPE_INT_RGB)
        val pixels = IntArray(width * height)
        for (i in pixels.indices) {
            val r = both[i * 3].roundToInt().coerceIn(0, 255)
            val g = both[i * 3 + 1].roundToInt().coerceIn(0, 255)
            val b = both[i * 3 + 2].roundToInt().coerceIn(0, 255)
            pixels[i] = (r shl 16) or (g shl 8) or b
        }
        out.setRGB(0, 0, width, height, pixels, 0, width)
        return out
    }

    /** One axis: [w]×[h] in, the axis resampled to [length]. */
    private fun pass(
        input: FloatArray,
        w: Int,
        h: Int,
        length: Int,
        horizontal: Boolean,
    ): FloatArray {
        val from = if (horizontal) w else h
        val across = if (horizontal) h else w
        val outW = if (horizontal) length else w
        val out = FloatArray(outW * (if (horizontal) h else length) * 3)
        val ratio = from.toDouble() / length
        val stretch = max(ratio, 1.0)
        val support = LOBES * stretch
        for (i in 0 until length) {
            val center = (i + 0.5) * ratio - 0.5
            val first = max(0, ceil(center - support).toInt())
            val last = min(from - 1, floor(center + support).toInt())
            val weights = DoubleArray(last - first + 1) { lanczos((first + it - center) / stretch) }
            val sum = weights.sum()
            for (k in weights.indices) weights[k] /= sum
            for (j in 0 until across) {
                var r = 0.0
                var g = 0.0
                var b = 0.0
                for (k in weights.indices) {
                    val at = if (horizontal) (j * w + first + k) * 3 else ((first + k) * w + j) * 3
                    r += input[at] * weights[k]
                    g += input[at + 1] * weights[k]
                    b += input[at + 2] * weights[k]
                }
                val to = if (horizontal) (j * outW + i) * 3 else (i * outW + j) * 3
                out[to] = r.toFloat()
                out[to + 1] = g.toFloat()
                out[to + 2] = b.toFloat()
            }
        }
        return out
    }

    private fun lanczos(x: Double): Double =
        when {
            x == 0.0 -> 1.0

            abs(x) >= LOBES -> 0.0

            // StrictMath: the pin is the WebP's hash, so the weights must be the same bits on every JDK and CPU.
            else -> LOBES * StrictMath.sin(PI * x) * StrictMath.sin(PI * x / LOBES) / (PI * PI * x * x)
        }
}
