package mollu.archive.picture

import com.luciad.imageio.webp.CompressionType
import com.luciad.imageio.webp.WebPImageWriterSpi
import com.luciad.imageio.webp.WebPWriteParam
import com.twelvemonkeys.imageio.plugins.webp.WebPImageReaderSpi
import org.slf4j.LoggerFactory
import java.awt.AlphaComposite
import java.awt.Color
import java.awt.RenderingHints
import java.awt.image.BufferedImage
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.IOException
import javax.imageio.IIOImage
import javax.imageio.ImageReader
import javax.imageio.ImageWriteParam
import javax.imageio.ImageWriter
import javax.imageio.spi.IIORegistry
import javax.imageio.spi.ImageReaderSpi
import javax.imageio.spi.ImageWriterSpi
import javax.imageio.stream.MemoryCacheImageInputStream
import javax.imageio.stream.MemoryCacheImageOutputStream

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

/**
 * The encoder: lossy WebP through the JNI libwebp at quality 0.82 (research 2026-12-12), or, only
 * when that library cannot be loaded on this host, the JDK's JPEG at 0.90, which matches it on
 * screenshots at about twice the size. Chosen once per process and logged once.
 */
object PictureEncoders {
    private val log = LoggerFactory.getLogger(PictureEncoders::class.java)

    /**
     * The process's encoder: WebP when a 1 × 1 picture encodes, else JPEG. [choose] never throws,
     * so the lazy value is set on the first upload and the probe never runs again.
     */
    val default: PictureEncoder by lazy {
        choose {
            WebpEncoder.encode(
                BufferedImage(1, 1, BufferedImage.TYPE_INT_RGB),
            )
        }
    }

    /** [WebpEncoder] when [probe] runs, [JpegEncoder] when it fails in any way (the library, the write). */
    fun choose(probe: () -> Unit): PictureEncoder =
        try {
            probe()
            WebpEncoder
        } catch (e: LinkageError) {
            fallBack(e)
        } catch (e: Exception) {
            // The loader reports a missing or unloadable library this way too; a write can throw IOException.
            fallBack(e)
        }

    private fun fallBack(e: Throwable): PictureEncoder {
        log.warn("The WebP encoder could not be loaded; card pictures are stored as JPEG: {}", e.toString())
        return JpegEncoder
    }

    /** Lossy WebP, quality 0.82, default method, no sharp YUV. */
    object WebpEncoder : PictureEncoder {
        private val spi = WebPImageWriterSpi()

        override val format = StoredFormat.WEBP

        override fun encode(image: BufferedImage): ByteArray {
            val writer = spi.createWriterInstance(null)
            val param = writer.defaultWriteParam as WebPWriteParam
            param.compressionMode = ImageWriteParam.MODE_EXPLICIT
            param.compressionType = CompressionType.Lossy
            param.compressionQuality = WEBP_QUALITY
            return write(writer, image, param)
        }
    }

    /** JPEG, quality 0.90; transparency is laid on white. */
    object JpegEncoder : PictureEncoder {
        private val spi = jdkProvider(ImageWriterSpi::class.java, "com.sun.imageio.plugins.jpeg.JPEGImageWriterSpi")

        override val format = StoredFormat.JPEG

        override fun encode(image: BufferedImage): ByteArray {
            val opaque =
                if (!image.colorModel.hasAlpha()) {
                    image
                } else {
                    BufferedImage(image.width, image.height, BufferedImage.TYPE_INT_RGB).also {
                        val g = it.createGraphics()
                        g.color = Color.WHITE
                        g.fillRect(0, 0, it.width, it.height)
                        g.drawImage(image, 0, 0, null)
                        g.dispose()
                    }
                }
            val writer = spi.createWriterInstance(null)
            val param = writer.defaultWriteParam
            param.compressionMode = ImageWriteParam.MODE_EXPLICIT
            param.compressionQuality = JPEG_QUALITY
            return write(writer, opaque, param)
        }
    }

    private fun write(
        writer: ImageWriter,
        image: BufferedImage,
        param: ImageWriteParam,
    ): ByteArray {
        val bytes = ByteArrayOutputStream()
        try {
            MemoryCacheImageOutputStream(bytes).use {
                writer.output = it
                writer.write(null, IIOImage(image, null, null), param)
            }
        } finally {
            writer.dispose()
        }
        return bytes.toByteArray()
    }

    private const val WEBP_QUALITY = 0.82f
    private const val JPEG_QUALITY = 0.90f
}

/**
 * Turns an uploaded picture into the two stored ones (card pictures plan 4, research
 * 2026-12-12-card-picture-codec): pure, no Spring, one call per upload. The caller runs it inside
 * the one decoding permit ([CardPictureGate]).
 *
 * 1. At most [MAX_BYTES]; the format by its signature only (JPEG, PNG, WebP; anything else, SVG and
 *    text included, is [PictureRejection.FORMAT]).
 * 2. The reader is made from its plugin class: the JDK's for PNG and JPEG, TwelveMonkeys' pure Java
 *    one for WebP. Never through ImageIO's lookup, so the JNI library's own WebP reader is never
 *    used: native code only ever sees pixels decoded here.
 * 3. A JPEG of more than [MAX_SCANS] scans (SOS markers) is [PictureRejection.FORMAT], found by
 *    walking its markers before any decode: each scan of a progressive JPEG is a pass over the whole
 *    picture, and libjpeg sets no limit.
 * 4. The size from the header, metadata ignored; above [MAX_PIXELS] is [PictureRejection.PIXELS],
 *    before any pixel is decoded.
 * 5. Image 0 only: the first frame of an animated WebP, the default image of an APNG.
 * 6. Scaled into a new sRGB picture (a 2 × 2 box halving, then one bicubic step) with a long side
 *    of at most [LARGE_SIDE], turned by the EXIF orientation ([ExifOrientation]), and the
 *    thumbnail ([THUMB_SIDE]) from that. Nothing of the upload's metadata survives.
 * 7. Both encoded by [encoder].
 */
class CardPictureCodec(
    private val encoder: PictureEncoder = PictureEncoders.default,
) {
    fun process(bytes: ByteArray): CardPicture {
        if (bytes.size > MAX_BYTES) throw PictureRejectedException(PictureRejection.TOO_LARGE)
        val format = sniff(bytes)
        if (format == PictureFormat.JPEG && jpegScans(bytes) > MAX_SCANS) {
            throw PictureRejectedException(PictureRejection.FORMAT)
        }
        val decoded = decode(format, bytes)
        val alpha = decoded.colorModel.hasAlpha()
        val large = orient(scale(decoded, LARGE_SIDE, alpha), ExifOrientation.of(format, bytes))
        val thumb = scale(large, THUMB_SIDE, alpha)
        return CardPicture(
            format = encoder.format,
            large = EncodedPicture(encoder.encode(large), large.width, large.height),
            thumb = EncodedPicture(encoder.encode(thumb), thumb.width, thumb.height),
        )
    }

    private fun decode(
        format: PictureFormat,
        bytes: ByteArray,
    ): BufferedImage {
        val reader = readerOf(format)
        try {
            MemoryCacheImageInputStream(ByteArrayInputStream(bytes)).use { input ->
                reader.setInput(input, true, true)
                val width = reader.getWidth(0).toLong()
                val height = reader.getHeight(0).toLong()
                if (width <= 0 || height <= 0) throw PictureRejectedException(PictureRejection.FORMAT)
                if (width * height > MAX_PIXELS) throw PictureRejectedException(PictureRejection.PIXELS)
                return reader.read(0, reader.defaultReadParam)
            }
        } catch (e: PictureRejectedException) {
            throw e
        } catch (_: IOException) {
            throw PictureRejectedException(PictureRejection.FORMAT)
        } catch (_: RuntimeException) {
            // Decoders meet broken input with index, argument and state errors too.
            throw PictureRejectedException(PictureRejection.FORMAT)
        } finally {
            reader.dispose()
        }
    }

    private fun readerOf(format: PictureFormat): ImageReader =
        when (format) {
            PictureFormat.PNG -> PNG_READER
            PictureFormat.JPEG -> JPEG_READER
            PictureFormat.WEBP -> WEBP_READER
        }.createReaderInstance(null)

    companion object {
        /** The upload limit of spec 6.5: 8 MiB. */
        const val MAX_BYTES = 8 * 1024 * 1024

        /** 2^23: a 3840 × 2160 or a 5120 × 1440 capture passes (research 2026-12-12). */
        const val MAX_PIXELS = 8_388_608L

        /** More scans than any real encoder writes (libjpeg's default script has 10). */
        const val MAX_SCANS = 64

        const val LARGE_SIDE = 1600
        const val THUMB_SIDE = 320

        private val PNG_READER =
            jdkProvider(ImageReaderSpi::class.java, "com.sun.imageio.plugins.png.PNGImageReaderSpi")
        private val JPEG_READER =
            jdkProvider(ImageReaderSpi::class.java, "com.sun.imageio.plugins.jpeg.JPEGImageReaderSpi")
        private val WEBP_READER: ImageReaderSpi = WebPImageReaderSpi()

        private val PNG_SIGNATURE = byteArrayOf(0x89.toByte(), 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A)

        fun sniff(bytes: ByteArray): PictureFormat =
            when {
                bytes.size >= 8 && bytes.copyOf(8).contentEquals(PNG_SIGNATURE) -> {
                    PictureFormat.PNG
                }

                bytes.size >= 3 && u8(bytes, 0) == 0xFF && u8(bytes, 1) == 0xD8 && u8(bytes, 2) == 0xFF -> {
                    PictureFormat.JPEG
                }

                bytes.size >= 12 && ascii(bytes, 0) == "RIFF" && ascii(bytes, 8) == "WEBP" -> {
                    PictureFormat.WEBP
                }

                else -> {
                    throw PictureRejectedException(PictureRejection.FORMAT)
                }
            }

        private fun u8(
            bytes: ByteArray,
            at: Int,
        ): Int = bytes[at].toInt() and 0xFF

        /**
         * The SOS markers of a JPEG, counted up to one past [MAX_SCANS]. Segments are skipped by
         * their length; scan data is stepped through byte by byte, where an FF is followed by 00
         * (a stuffed byte) or a restart marker. Ends at EOI or at the end of the bytes.
         */
        internal fun jpegScans(b: ByteArray): Int {
            var scans = 0
            var i = 2
            while (i + 1 < b.size) {
                if (u8(b, i) != 0xFF) {
                    i++
                    continue
                }
                val marker = u8(b, i + 1)
                when {
                    marker == 0xFF -> {
                        i++
                    }

                    marker == 0x00 || marker == 0x01 || marker in 0xD0..0xD8 -> {
                        i += 2
                    }

                    marker == 0xD9 -> {
                        return scans
                    }

                    else -> {
                        if (i + 4 > b.size) return scans
                        val length = (u8(b, i + 2) shl 8) or u8(b, i + 3)
                        if (length < 2) return scans
                        if (marker == 0xDA && ++scans > MAX_SCANS) return scans
                        i += 2 + length
                    }
                }
            }
            return scans
        }

        private fun ascii(
            bytes: ByteArray,
            at: Int,
        ): String = String(bytes, at, 4, Charsets.ISO_8859_1)

        /**
         * Halves with bilinear (a 2 × 2 box) while that stays at or above the target, then one
         * bicubic step to it. Always draws into a new sRGB picture, also when no scaling is needed.
         */
        private fun scale(
            source: BufferedImage,
            maxSide: Int,
            alpha: Boolean,
        ): BufferedImage {
            val factor = minOf(1.0, maxSide / maxOf(source.width, source.height).toDouble())
            val targetWidth = maxOf(1, Math.round(source.width * factor).toInt())
            val targetHeight = maxOf(1, Math.round(source.height * factor).toInt())
            val type = if (alpha) BufferedImage.TYPE_INT_ARGB else BufferedImage.TYPE_INT_RGB
            var current = source
            do {
                val halve = current.width / 2 >= targetWidth && current.height / 2 >= targetHeight
                val width = if (halve) current.width / 2 else targetWidth
                val height = if (halve) current.height / 2 else targetHeight
                val next = BufferedImage(width, height, type)
                val g = next.createGraphics()
                g.composite = AlphaComposite.Src
                g.setRenderingHint(
                    RenderingHints.KEY_INTERPOLATION,
                    if (halve) {
                        RenderingHints.VALUE_INTERPOLATION_BILINEAR
                    } else {
                        RenderingHints.VALUE_INTERPOLATION_BICUBIC
                    },
                )
                g.setRenderingHint(RenderingHints.KEY_RENDERING, RenderingHints.VALUE_RENDER_QUALITY)
                g.drawImage(current, 0, 0, width, height, null)
                g.dispose()
                current = next
            } while (current.width != targetWidth || current.height != targetHeight)
            return current
        }

        /** [source] turned as EXIF [orientation] 2 to 8 asks; 1 (or anything else) as it is. */
        private fun orient(
            source: BufferedImage,
            orientation: Int,
        ): BufferedImage {
            if (orientation !in 2..8) return source
            val w = source.width
            val h = source.height
            val swap = orientation >= 5
            val turned = BufferedImage(if (swap) h else w, if (swap) w else h, source.type)
            val pixels = source.getRGB(0, 0, w, h, null, 0, w)
            for (y in 0 until h) {
                for (x in 0 until w) {
                    val (dx, dy) =
                        when (orientation) {
                            2 -> w - 1 - x to y
                            3 -> w - 1 - x to h - 1 - y
                            4 -> x to h - 1 - y
                            5 -> y to x
                            6 -> h - 1 - y to x
                            7 -> h - 1 - y to w - 1 - x
                            else -> y to w - 1 - x
                        }
                    turned.setRGB(dx, dy, pixels[y * w + x])
                }
            }
            return turned
        }
    }
}

/**
 * The JDK's own ImageIO plugin of [className]. Its classes are not exported, so the instance the
 * JDK registered is taken by its exact class name; no other plugin can be returned.
 */
internal fun <T : Any> jdkProvider(
    category: Class<T>,
    className: String,
): T =
    IIORegistry
        .getDefaultInstance()
        .getServiceProviders(category, false)
        .asSequence()
        .firstOrNull { it.javaClass.name == className }
        ?: error("The JDK has no ImageIO plugin $className")
