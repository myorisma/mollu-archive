package mollu.archive.assets

import org.junit.jupiter.api.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** The chunk check of the uploaded PNG files, on PNG files made in the test. */
class PngChunksTest {
    @Test
    fun `a picture with only allowed chunks passes`() {
        val png =
            TestPng.bytes(
                1,
                listOf(
                    "sRGB" to byteArrayOf(0),
                    "gAMA" to byteArrayOf(0, 0, 0xB1.toByte(), 0x8F.toByte()),
                    "pHYs" to ByteArray(9),
                ),
            )
        assertNull(PngChunks.problem(png))
        assertEquals(listOf("IHDR", "sRGB", "gAMA", "pHYs", "IDAT", "IEND"), PngChunks.chunkTypes(png))
        assertNull(PngChunks.problem(TestPng.bytes(2)))
    }

    @Test
    fun `a text or Exif chunk is refused by name`() {
        val png =
            TestPng.bytes(
                1,
                listOf(
                    "tEXt" to "Software\u0000made up".toByteArray(Charsets.ISO_8859_1),
                    "eXIf" to ByteArray(4),
                    "tEXt" to "Comment\u0000x".toByteArray(Charsets.ISO_8859_1),
                ),
            )
        val problem = assertNotNull(PngChunks.problem(png))
        assertTrue(problem.startsWith("has PNG chunks that are not allowed: tEXt, eXIf "), problem)
    }

    @Test
    fun `an ICC profile is refused, its name and tags may carry the tool or device`() {
        val png = TestPng.bytes(1, listOf("iCCP" to "made up\u0000\u0000".toByteArray(Charsets.ISO_8859_1)))
        val problem = assertNotNull(PngChunks.problem(png))
        assertTrue(problem.startsWith("has PNG chunks that are not allowed: iCCP "), problem)
    }

    @Test
    fun `a broken chunk list fails`() {
        val good = TestPng.bytes(1)

        // Cut in the middle of IDAT.
        val cut = good.copyOf(good.size - 20)
        assertFailsWith<PngChunks.BrokenPngException> { PngChunks.chunkTypes(cut) }
        assertTrue(PngChunks.problem(cut)!!.startsWith("has a broken PNG chunk list"))

        // One data byte of IHDR changed, so its CRC no longer matches.
        val garbled = good.copyOf().also { it[16] = (it[16] + 1).toByte() }
        val crc = assertFailsWith<PngChunks.BrokenPngException> { PngChunks.chunkTypes(garbled) }
        assertTrue("wrong CRC" in crc.message!!, crc.message)

        // A length far beyond the file.
        val long = good.copyOf().also { it[8] = 0x7F }
        assertFailsWith<PngChunks.BrokenPngException> { PngChunks.chunkTypes(long) }

        // Bytes after IEND.
        val trailing = good + byteArrayOf(1, 2, 3)
        val after = assertFailsWith<PngChunks.BrokenPngException> { PngChunks.chunkTypes(trailing) }
        assertTrue("after IEND" in after.message!!, after.message)

        // An IEND with data.
        val fatEnd = good.copyOf(good.size - 12) + TestPng.chunk("IEND", byteArrayOf(1, 2))
        val end = assertFailsWith<PngChunks.BrokenPngException> { PngChunks.chunkTypes(fatEnd) }
        assertEquals("IEND at byte ${good.size - 12} holds 2 bytes", end.message)

        // No chunk at all, and not a PNG.
        assertFailsWith<PngChunks.BrokenPngException> { PngChunks.chunkTypes(good.copyOf(8)) }
        assertEquals("is not a PNG file", PngChunks.problem("GIF89a".toByteArray()))
    }
}
