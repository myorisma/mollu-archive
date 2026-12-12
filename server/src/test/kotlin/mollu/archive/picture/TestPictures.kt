package mollu.archive.picture

import com.luciad.imageio.webp.CompressionType
import com.luciad.imageio.webp.WebPImageWriterSpi
import com.luciad.imageio.webp.WebPWriteParam
import java.awt.Color
import java.awt.image.BufferedImage
import java.io.ByteArrayOutputStream
import java.io.DataOutputStream
import java.util.zip.CRC32
import java.util.zip.Deflater
import javax.imageio.IIOImage
import javax.imageio.ImageIO
import javax.imageio.ImageWriteParam
import javax.imageio.stream.MemoryCacheImageOutputStream

/**
 * Pictures for the card picture tests, made in code: no picture file is in the repository. The
 * odd ones (a pixel bomb, an APNG, an animated WebP, EXIF orientation) are put together chunk by
 * chunk.
 */
object TestPictures {
    val PNG_SIGNATURE =
        byteArrayOf(0x89.toByte(), 'P'.code.toByte(), 'N'.code.toByte(), 'G'.code.toByte(), 13, 10, 26, 10)

    fun solid(
        width: Int,
        height: Int,
        color: Color,
    ): BufferedImage =
        BufferedImage(width, height, BufferedImage.TYPE_INT_RGB).apply {
            createGraphics().run {
                this.color = color
                fillRect(0, 0, width, height)
                dispose()
            }
        }

    /** A picture with a red top-left quarter on white, to see where a rotation put it. */
    fun marked(
        width: Int,
        height: Int,
    ): BufferedImage =
        solid(width, height, Color.WHITE).apply {
            createGraphics().run {
                color = Color.RED
                fillRect(0, 0, width / 4, height / 4)
                dispose()
            }
        }

    fun png(image: BufferedImage): ByteArray =
        ByteArrayOutputStream()
            .also {
                ImageIO.write(image, "png", it)
            }.toByteArray()

    fun jpeg(image: BufferedImage): ByteArray =
        ByteArrayOutputStream()
            .also {
                ImageIO.write(image, "jpeg", it)
            }.toByteArray()

    /**
     * A progressive JPEG of [image] (the JDK's default scan script) with its last scan repeated
     * [extraScans] times before the end: a scan bomb, which libjpeg decodes with warnings only.
     */
    fun progressiveJpeg(
        image: BufferedImage,
        extraScans: Int,
    ): ByteArray {
        val writer = ImageIO.getImageWritersByFormatName("jpeg").next()
        val param = writer.defaultWriteParam
        param.progressiveMode = ImageWriteParam.MODE_DEFAULT
        val out = ByteArrayOutputStream()
        MemoryCacheImageOutputStream(out).use {
            writer.output = it
            writer.write(null, IIOImage(image, null, null), param)
        }
        writer.dispose()
        val jpeg = out.toByteArray()
        // The last scan runs from its SOS marker to the EOI marker; an FF in scan data is followed by 00.
        var sos = jpeg.size - 2
        while (!(jpeg[sos] == 0xFF.toByte() && jpeg[sos + 1] == 0xDA.toByte())) sos--
        val result = ByteArrayOutputStream()
        result.write(jpeg, 0, jpeg.size - 2)
        repeat(extraScans) { result.write(jpeg, sos, jpeg.size - 2 - sos) }
        result.write(0xFF)
        result.write(0xD9)
        return result.toByteArray()
    }

    /** A lossless or lossy WebP of [image], through the JNI encoder. */
    fun webp(
        image: BufferedImage,
        lossless: Boolean = true,
        quality: Float = 1f,
    ): ByteArray {
        val writer = WebPImageWriterSpi().createWriterInstance(null)
        val param = writer.defaultWriteParam as WebPWriteParam
        param.compressionMode = ImageWriteParam.MODE_EXPLICIT
        param.compressionType = if (lossless) CompressionType.Lossless else CompressionType.Lossy
        param.compressionQuality = quality
        val out = ByteArrayOutputStream()
        MemoryCacheImageOutputStream(out).use {
            writer.output = it
            writer.write(null, IIOImage(image, null, null), param)
        }
        writer.dispose()
        return out.toByteArray()
    }

    /** A JPEG of [image] with an APP1 Exif block whose IFD0 holds only the orientation. */
    fun jpegWithOrientation(
        image: BufferedImage,
        orientation: Int,
    ): ByteArray {
        val jpeg = jpeg(image)
        val tiff = tiffWithOrientation(orientation, gps = true)
        val length = 2 + 6 + tiff.size
        val out = ByteArrayOutputStream()
        out.write(0xFF)
        out.write(0xD8)
        out.write(0xFF)
        out.write(0xE1)
        out.write(length shr 8)
        out.write(length and 0xFF)
        out.writeBytes("Exif\u0000\u0000".toByteArray(Charsets.ISO_8859_1))
        out.writeBytes(tiff)
        out.write(jpeg, 2, jpeg.size - 2)
        return out.toByteArray()
    }

    /** A big-endian TIFF with IFD0: the orientation, and (with [gps]) a GPS IFD pointer. */
    fun tiffWithOrientation(
        orientation: Int,
        gps: Boolean = false,
    ): ByteArray {
        val tiff = ByteArrayOutputStream()
        DataOutputStream(tiff).run {
            writeBytes("MM")
            writeShort(42)
            writeInt(8)
            writeShort(if (gps) 2 else 1)
            writeShort(0x0112)
            writeShort(3)
            writeInt(1)
            writeShort(orientation)
            writeShort(0)
            if (gps) {
                // GPSInfo IFD pointer to an empty IFD right after this one.
                writeShort(0x8825)
                writeShort(4)
                writeInt(1)
                writeInt(8 + 2 + 2 * 12 + 4)
            }
            writeInt(0)
            if (gps) {
                writeShort(0)
                writeInt(0)
            }
        }
        return tiff.toByteArray()
    }

    /** A PNG chunk with its length and CRC. */
    fun chunk(
        type: String,
        data: ByteArray,
    ): ByteArray {
        val out = ByteArrayOutputStream()
        val crc = CRC32()
        val typeBytes = type.toByteArray(Charsets.ISO_8859_1)
        crc.update(typeBytes)
        crc.update(data)
        out.writeInt(data.size)
        out.writeBytes(typeBytes)
        out.writeBytes(data)
        out.writeInt(crc.value.toInt())
        return out.toByteArray()
    }

    /** [png] with [chunks] put in right after IHDR. */
    fun pngWithChunks(
        png: ByteArray,
        vararg chunks: ByteArray,
    ): ByteArray {
        val afterIhdr = 8 + 12 + 13
        val out = ByteArrayOutputStream()
        out.write(png, 0, afterIhdr)
        chunks.forEach { out.writeBytes(it) }
        out.write(png, afterIhdr, png.size - afterIhdr)
        return out.toByteArray()
    }

    /** A small PNG that declares [width] × [height] in IHDR, with a stream of zero rows. */
    fun pngBomb(
        width: Int,
        height: Int,
    ): ByteArray {
        val out = ByteArrayOutputStream()
        out.writeBytes(PNG_SIGNATURE)
        out.writeBytes(chunk("IHDR", ihdr(width, height)))
        out.writeBytes(chunk("IDAT", deflate(ByteArray(64 * 1024))))
        out.writeBytes(chunk("IEND", ByteArray(0)))
        return out.toByteArray()
    }

    /**
     * A `zTXt` chunk whose text inflates to [inflatedMiB] MiB of zeros: its compressed size is about
     * a thousandth of that.
     */
    fun hugeZtxt(inflatedMiB: Int): ByteArray {
        val data = ByteArrayOutputStream()
        data.writeBytes("Comment".toByteArray(Charsets.ISO_8859_1))
        data.write(0)
        data.write(0)
        val deflater = Deflater(Deflater.BEST_COMPRESSION)
        val zeros = ByteArray(1024 * 1024)
        val buffer = ByteArray(64 * 1024)
        repeat(inflatedMiB) {
            deflater.setInput(zeros)
            while (!deflater.needsInput()) data.write(buffer, 0, deflater.deflate(buffer))
        }
        deflater.finish()
        while (!deflater.finished()) data.write(buffer, 0, deflater.deflate(buffer))
        deflater.end()
        return chunk("zTXt", data.toByteArray())
    }

    /** An APNG of two 64 × 64 frames: red (the default image, IDAT), then blue (fdAT). */
    fun apng(): ByteArray {
        val size = 64
        val out = ByteArrayOutputStream()
        out.writeBytes(PNG_SIGNATURE)
        out.writeBytes(chunk("IHDR", ihdr(size, size)))
        out.writeBytes(chunk("acTL", ByteArrayOutputStream().apply { writeInt(2) }.apply { writeInt(0) }.toByteArray()))
        out.writeBytes(chunk("fcTL", fctl(0, size)))
        out.writeBytes(chunk("IDAT", deflate(rows(size, 255, 0, 0))))
        out.writeBytes(chunk("fcTL", fctl(1, size)))
        val fdat = ByteArrayOutputStream()
        fdat.writeInt(2)
        fdat.writeBytes(deflate(rows(size, 0, 0, 255)))
        out.writeBytes(chunk("fdAT", fdat.toByteArray()))
        out.writeBytes(chunk("IEND", ByteArray(0)))
        return out.toByteArray()
    }

    /** An animated WebP of two 64 × 64 frames: red, then blue. */
    fun animatedWebp(): ByteArray {
        val red = webpChunkPayload(webp(solid(64, 64, Color.RED)), "VP8L")
        val blue = webpChunkPayload(webp(solid(64, 64, Color.BLUE)), "VP8L")
        val anim = ByteArrayOutputStream().apply { le(0, 4) }.apply { le(0, 2) }.toByteArray()
        return riff(
            riffChunk("VP8X", vp8x(0x02, 64, 64)),
            riffChunk("ANIM", anim),
            riffChunk("ANMF", anmf(red)),
            riffChunk("ANMF", anmf(blue)),
        )
    }

    /** [webp] with an `EXIF` chunk holding [orientation], in an extended (VP8X) file. */
    fun webpWithOrientation(
        image: BufferedImage,
        orientation: Int,
    ): ByteArray {
        val vp8l = webpChunkPayload(webp(image), "VP8L")
        return riff(
            riffChunk("VP8X", vp8x(0x08, image.width, image.height)),
            riffChunk("VP8L", vp8l),
            riffChunk("EXIF", tiffWithOrientation(orientation)),
        )
    }

    /** The chunk types of a RIFF WebP file, in order. */
    fun webpChunkTypes(webp: ByteArray): List<String> {
        val types = mutableListOf<String>()
        var p = 12
        while (p + 8 <= webp.size) {
            types += String(webp, p, 4, Charsets.ISO_8859_1)
            val length = leInt(webp, p + 4)
            p += 8 + length + (length and 1)
        }
        return types
    }

    fun webpChunkPayload(
        webp: ByteArray,
        type: String,
    ): ByteArray {
        var p = 12
        while (p + 8 <= webp.size) {
            val length = leInt(webp, p + 4)
            if (String(webp, p, 4, Charsets.ISO_8859_1) == type) return webp.copyOfRange(p + 8, p + 8 + length)
            p += 8 + length + (length and 1)
        }
        error("no $type chunk")
    }

    private fun leInt(
        b: ByteArray,
        p: Int,
    ): Int =
        (b[p].toInt() and 0xFF) or ((b[p + 1].toInt() and 0xFF) shl 8) or ((b[p + 2].toInt() and 0xFF) shl 16) or
            ((b[p + 3].toInt() and 0xFF) shl 24)

    private fun riff(vararg chunks: ByteArray): ByteArray {
        val body = ByteArrayOutputStream()
        body.writeBytes("WEBP".toByteArray(Charsets.ISO_8859_1))
        chunks.forEach { body.writeBytes(it) }
        val out = ByteArrayOutputStream()
        out.writeBytes("RIFF".toByteArray(Charsets.ISO_8859_1))
        out.le(body.size(), 4)
        out.writeBytes(body.toByteArray())
        return out.toByteArray()
    }

    private fun riffChunk(
        type: String,
        data: ByteArray,
    ): ByteArray {
        val out = ByteArrayOutputStream()
        out.writeBytes(type.toByteArray(Charsets.ISO_8859_1))
        out.le(data.size, 4)
        out.writeBytes(data)
        if (data.size and 1 == 1) out.write(0)
        return out.toByteArray()
    }

    private fun vp8x(
        flags: Int,
        width: Int,
        height: Int,
    ): ByteArray =
        ByteArrayOutputStream()
            .apply {
                write(flags)
                write(0)
                write(0)
                write(0)
                le(width - 1, 3)
                le(height - 1, 3)
            }.toByteArray()

    private fun anmf(vp8l: ByteArray): ByteArray =
        ByteArrayOutputStream()
            .apply {
                le(0, 3)
                le(0, 3)
                le(63, 3)
                le(63, 3)
                le(100, 3)
                write(0)
                writeBytes(riffChunk("VP8L", vp8l))
            }.toByteArray()

    private fun ihdr(
        width: Int,
        height: Int,
    ): ByteArray =
        ByteArrayOutputStream()
            .apply {
                writeInt(width)
                writeInt(height)
                write(8)
                write(2)
                write(0)
                write(0)
                write(0)
            }.toByteArray()

    private fun fctl(
        sequence: Int,
        size: Int,
    ): ByteArray =
        ByteArrayOutputStream()
            .apply {
                writeInt(sequence)
                writeInt(size)
                writeInt(size)
                writeInt(0)
                writeInt(0)
                write(0)
                write(10)
                write(0)
                write(100)
                write(0)
                write(0)
            }.toByteArray()

    /** Filter byte 0 and RGB pixels of one color, for [size] rows of [size] pixels. */
    private fun rows(
        size: Int,
        r: Int,
        g: Int,
        b: Int,
    ): ByteArray {
        val raw = ByteArray(size * (1 + 3 * size))
        for (y in 0 until size) {
            var p = y * (1 + 3 * size) + 1
            repeat(size) {
                raw[p++] = r.toByte()
                raw[p++] = g.toByte()
                raw[p++] = b.toByte()
            }
        }
        return raw
    }

    private fun deflate(raw: ByteArray): ByteArray {
        val deflater = Deflater(Deflater.BEST_COMPRESSION)
        deflater.setInput(raw)
        deflater.finish()
        val out = ByteArrayOutputStream()
        val buffer = ByteArray(64 * 1024)
        while (!deflater.finished()) out.write(buffer, 0, deflater.deflate(buffer))
        deflater.end()
        return out.toByteArray()
    }

    private fun ByteArrayOutputStream.writeInt(value: Int) {
        write(value ushr 24)
        write(value ushr 16)
        write(value ushr 8)
        write(value)
    }

    private fun ByteArrayOutputStream.le(
        value: Int,
        bytes: Int,
    ) {
        for (i in 0 until bytes) write(value ushr (8 * i))
    }
}
