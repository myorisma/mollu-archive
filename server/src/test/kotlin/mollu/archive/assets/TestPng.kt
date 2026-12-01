package mollu.archive.assets

import java.io.ByteArrayOutputStream
import java.util.zip.CRC32
import java.util.zip.Deflater

/**
 * Made-up PNG files for tests (step 11d): a real, tiny picture (one gray pixel), so that the PNG
 * signature check passes and a browser could draw it. [variant] sets the pixel, so each variant has
 * its own bytes and hash. [extra] chunks go right after IHDR (for the chunk check, [PngChunks]).
 * No game image is in the repository.
 */
object TestPng {
    fun bytes(
        variant: Int = 0,
        extra: List<Pair<String, ByteArray>> = emptyList(),
    ): ByteArray {
        val out = ByteArrayOutputStream()
        out.write(SIGNATURE)
        val header = ByteArrayOutputStream()
        header.writeInt(1) // width
        header.writeInt(1) // height
        header.write(BIT_DEPTH)
        header.write(GRAY_ALPHA)
        header.write(0) // compression
        header.write(0) // filter
        header.write(0) // interlace
        out.chunk("IHDR", header.toByteArray())
        for ((type, data) in extra) out.chunk(type, data)
        // One row: filter byte 0, gray, alpha.
        val raw = byteArrayOf(0, (variant and 0xFF).toByte(), 0xFF.toByte())
        val deflater = Deflater()
        deflater.setInput(raw)
        deflater.finish()
        val compressed = ByteArray(64)
        val length = deflater.deflate(compressed)
        deflater.end()
        out.chunk("IDAT", compressed.copyOf(length))
        out.chunk("IEND", ByteArray(0))
        return out.toByteArray()
    }

    /** One chunk with its length and CRC, for building a broken file by hand. */
    fun chunk(
        type: String,
        data: ByteArray,
    ): ByteArray = ByteArrayOutputStream().also { it.chunk(type, data) }.toByteArray()

    private fun ByteArrayOutputStream.chunk(
        type: String,
        data: ByteArray,
    ) {
        writeInt(data.size)
        val typeBytes = type.toByteArray(Charsets.US_ASCII)
        write(typeBytes)
        write(data)
        val crc = CRC32()
        crc.update(typeBytes)
        crc.update(data)
        writeInt(crc.value.toInt())
    }

    private fun ByteArrayOutputStream.writeInt(value: Int) {
        for (shift in listOf(24, 16, 8, 0)) write((value ushr shift) and 0xFF)
    }

    private val SIGNATURE = byteArrayOf(0x89.toByte(), 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A)
    private const val BIT_DEPTH = 8
    private const val GRAY_ALPHA = 4
}
