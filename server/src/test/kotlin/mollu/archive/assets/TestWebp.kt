package mollu.archive.assets

import java.io.ByteArrayOutputStream

/**
 * Made-up WebP files for tests: a `RIFF` header and an empty `VP8X` (extended format) chunk, no
 * picture data. They pass the signature check and nothing ever decodes them. No game image is in
 * the repository.
 */
object TestWebp {
    /**
     * 30 bytes: `RIFF`, size, `WEBP`, then `VP8X` with the canvas size set from [studentId] and
     * [variant], so each student (and each variant) has its own bytes and hash.
     */
    fun bytes(
        studentId: Int,
        variant: Int = 0,
    ): ByteArray {
        val chunk = ByteArrayOutputStream()
        chunk.write("VP8X".toByteArray(Charsets.US_ASCII))
        chunk.writeLe(VP8X_PAYLOAD, 4)
        chunk.write(ALPHA_FLAG)
        chunk.writeLe(0, 3) // reserved
        chunk.writeLe(studentId and 0xFFFFFF, 3) // canvas width - 1
        chunk.writeLe(variant and 0xFFFFFF, 3) // canvas height - 1
        val body = chunk.toByteArray()

        val out = ByteArrayOutputStream()
        out.write("RIFF".toByteArray(Charsets.US_ASCII))
        out.writeLe(4 + body.size, 4)
        out.write("WEBP".toByteArray(Charsets.US_ASCII))
        out.write(body)
        return out.toByteArray()
    }

    private fun ByteArrayOutputStream.writeLe(
        value: Int,
        bytes: Int,
    ) {
        for (i in 0 until bytes) write((value ushr (8 * i)) and 0xFF)
    }

    private const val VP8X_PAYLOAD = 10
    private const val ALPHA_FLAG = 0x10
}
