package mollu.archive.picture

import com.twelvemonkeys.imageio.plugins.webp.WebPImageReaderSpi
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows
import java.awt.Color
import java.awt.image.BufferedImage
import java.io.ByteArrayInputStream
import java.io.IOException
import javax.imageio.stream.MemoryCacheImageInputStream
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/**
 * The card picture codec (card pictures plan 4 and 10): sniffing, the limits before any decode,
 * metadata, orientation, the first frame, and the two outputs. Every picture is made in the test
 * ([TestPictures]).
 */
class CardPictureCodecTest {
    private val codec = CardPictureCodec()

    @Test
    fun `a PNG is read by its signature, whatever the file was called`() {
        // The codec never sees a name; a PNG uploaded as photo.jpg is the same bytes.
        val picture = codec.process(TestPictures.png(TestPictures.solid(200, 100, Color.GREEN)))
        assertEquals(StoredFormat.WEBP, picture.format)
        assertEquals(200 to 100, picture.large.width to picture.large.height)
        assertEquals(PictureFormat.PNG, CardPictureCodec.sniff(TestPictures.png(TestPictures.solid(2, 2, Color.GREEN))))
    }

    @Test
    fun `text, SVG, an empty file and an unknown signature are refused as pictureFormat`() {
        val refused =
            listOf(
                "hello, this is not a picture\n".toByteArray(),
                """<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><script>alert(1)</script></svg>"""
                    .toByteArray(),
                """<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg"/>""".toByteArray(),
                ByteArray(0),
                byteArrayOf(
                    'G'.code.toByte(),
                    'I'.code.toByte(),
                    'F'.code.toByte(),
                    '8'.code.toByte(),
                    '9'.code.toByte(),
                ),
            )
        for (bytes in refused) {
            assertEquals(PictureRejection.FORMAT, rejection(bytes), String(bytes))
        }
    }

    @Test
    fun `a file with a picture signature and broken content is pictureFormat`() {
        val png = TestPictures.png(TestPictures.solid(50, 50, Color.GREEN))
        assertEquals(PictureRejection.FORMAT, rejection(png.copyOf(60)))
        assertEquals(PictureRejection.FORMAT, rejection(byteArrayOf(0xFF.toByte(), 0xD8.toByte(), 0xFF.toByte(), 0)))
    }

    @Test
    fun `more than 8 MiB is pictureTooLarge, before anything else`() {
        val tooLarge = ByteArray(CardPictureCodec.MAX_BYTES + 1)
        TestPictures.PNG_SIGNATURE.copyInto(tooLarge)
        assertEquals(PictureRejection.TOO_LARGE, rejection(tooLarge))
        assertEquals(8 * 1024 * 1024, CardPictureCodec.MAX_BYTES)
    }

    @Test
    fun `a header over 8,388,608 pixels is picturePixels, without decoding`() {
        assertEquals(8_388_608L, CardPictureCodec.MAX_PIXELS)
        // 141 bytes that would inflate to 2.7 GB of pixels.
        val bomb = TestPictures.pngBomb(30_000, 30_000)
        val started = System.nanoTime()
        assertEquals(PictureRejection.PIXELS, rejection(bomb))
        assertTrue(System.nanoTime() - started < 2_000_000_000L, "the bomb was decoded")
        // One pixel over the cap, as a header only.
        assertEquals(PictureRejection.PIXELS, rejection(TestPictures.pngBomb(4096, 2049)))
    }

    @Test
    fun `a real 3000 x 3000 PNG of 9 MP is picturePixels`() {
        val png = TestPictures.png(TestPictures.solid(3000, 3000, Color.GRAY))
        assertEquals(PictureRejection.PIXELS, rejection(png))
    }

    @Test
    fun `an ultrawide 5120 x 1440 capture passes and comes out at 1600 and 320`() {
        val picture = codec.process(TestPictures.png(TestPictures.marked(5120, 1440)))
        assertEquals(1600 to 450, picture.large.width to picture.large.height)
        assertEquals(320 to 90, picture.thumb.width to picture.thumb.height)
        assertEquals(1600 to 450, decodedSize(picture.large.bytes))
        assertEquals(320 to 90, decodedSize(picture.thumb.bytes))
    }

    @Test
    fun `a 4K capture at 8,294,400 pixels passes`() {
        val picture = codec.process(TestPictures.png(TestPictures.solid(3840, 2160, Color.GRAY)))
        assertEquals(1600 to 900, picture.large.width to picture.large.height)
    }

    @Test
    fun `a small picture keeps its size`() {
        val picture = codec.process(TestPictures.png(TestPictures.solid(300, 200, Color.GRAY)))
        assertEquals(300 to 200, picture.large.width to picture.large.height)
        assertEquals(300 to 200, picture.thumb.width to picture.thumb.height)
    }

    @Test
    fun `the outputs are lossy WebP with no metadata chunks`() {
        val picture = codec.process(TestPictures.jpegWithOrientation(TestPictures.marked(400, 300), 1))
        for (bytes in listOf(picture.large.bytes, picture.thumb.bytes)) {
            assertEquals(PictureFormat.WEBP, CardPictureCodec.sniff(bytes))
            val types = TestPictures.webpChunkTypes(bytes)
            assertTrue("VP8 " in types, types.toString())
            assertTrue(types.all { it in setOf("VP8 ", "VP8X", "ALPH") }, types.toString())
        }
    }

    @Test
    fun `a JPEG with EXIF orientation 6 comes out turned, and without EXIF`() {
        // Stored 400 x 300 with the red mark at the top left; orientation 6 means turn 90 degrees
        // clockwise, so the mark shows at the top right of a 300 x 400 picture.
        val jpeg = TestPictures.jpegWithOrientation(TestPictures.marked(400, 300), 6)
        val picture = codec.process(jpeg)
        assertEquals(300 to 400, picture.large.width to picture.large.height)
        val large = decode(picture.large.bytes)
        assertRed(large.getRGB(large.width - 20, 20), "top right")
        assertNotRed(large.getRGB(20, 20), "top left")
        assertTrue(!String(picture.large.bytes, Charsets.ISO_8859_1).contains("Exif"))
        assertEquals(240 to 320, picture.thumb.width to picture.thumb.height)
    }

    @Test
    fun `EXIF orientation in a PNG eXIf chunk and a WebP EXIF chunk is applied too`() {
        val png =
            TestPictures.pngWithChunks(
                TestPictures.png(TestPictures.marked(400, 300)),
                TestPictures.chunk("eXIf", TestPictures.tiffWithOrientation(6)),
            )
        val webp = TestPictures.webpWithOrientation(TestPictures.marked(400, 300), 6)
        for (bytes in listOf(png, webp)) {
            val picture = codec.process(bytes)
            assertEquals(300 to 400, picture.large.width to picture.large.height)
            val large = decode(picture.large.bytes)
            assertRed(large.getRGB(large.width - 20, 20), "top right")
        }
    }

    @Test
    fun `a huge zTXt chunk is not inflated`() {
        // About 1 MiB of text chunk that would inflate to 1 GiB.
        val plain = TestPictures.png(TestPictures.solid(64, 64, Color.GREEN))
        val png = TestPictures.pngWithChunks(plain, TestPictures.hugeZtxt(1024))
        assertTrue(png.size < CardPictureCodec.MAX_BYTES, "${png.size}")
        codec.process(plain)
        val started = System.nanoTime()
        val picture = codec.process(png)
        assertTrue(System.nanoTime() - started < 1_500_000_000L, "the text chunk was read")
        assertEquals(64 to 64, picture.large.width to picture.large.height)
    }

    @Test
    fun `a progressive JPEG of more than 64 scans is pictureFormat, before it is decoded`() {
        val image = TestPictures.marked(64, 64)
        // A few repeated scans still decode: what is refused is the number of scans.
        val fine = codec.process(TestPictures.progressiveJpeg(image, extraScans = 10))
        assertEquals(64 to 64, fine.large.width to fine.large.height)
        assertEquals(PictureRejection.FORMAT, rejection(TestPictures.progressiveJpeg(image, extraScans = 100)))
    }

    @Test
    fun `an APNG and an animated WebP give their first frame`() {
        for (bytes in listOf(TestPictures.apng(), TestPictures.animatedWebp())) {
            val picture = codec.process(bytes)
            assertEquals(64 to 64, picture.large.width to picture.large.height)
            assertRed(decode(picture.large.bytes).getRGB(32, 32), "the middle")
        }
    }

    @Test
    fun `a lossless WebP from the editor is read by the pure Java decoder`() {
        val picture = codec.process(TestPictures.webp(TestPictures.marked(1600, 900)))
        assertEquals(1600 to 900, picture.large.width to picture.large.height)
    }

    @Test
    fun `without the native library the outputs are JPEG`() {
        val fallback = CardPictureCodec(PictureEncoders.choose { throw UnsatisfiedLinkError("no libwebp here") })
        val picture = fallback.process(TestPictures.png(TestPictures.marked(800, 600)))
        assertEquals(StoredFormat.JPEG, picture.format)
        assertEquals(PictureFormat.JPEG, CardPictureCodec.sniff(picture.large.bytes))
        assertEquals(PictureFormat.JPEG, CardPictureCodec.sniff(picture.thumb.bytes))
        assertEquals(StoredFormat.WEBP, PictureEncoders.choose { }.format)
    }

    @Test
    fun `a probe that fails with a checked exception falls back to JPEG too`() {
        assertEquals(StoredFormat.JPEG, PictureEncoders.choose { throw IOException("the encoder failed") }.format)
    }

    private fun rejection(bytes: ByteArray): PictureRejection =
        assertThrows<PictureRejectedException> {
            codec.process(bytes)
        }.rejection

    /** Decodes a stored WebP with the pure Java reader. */
    private fun decode(webp: ByteArray): BufferedImage {
        val reader = WebPImageReaderSpi().createReaderInstance(null)
        MemoryCacheImageInputStream(ByteArrayInputStream(webp)).use {
            reader.setInput(it, true, true)
            return reader.read(0)
        }
    }

    private fun decodedSize(webp: ByteArray): Pair<Int, Int> = decode(webp).let { it.width to it.height }

    private fun assertRed(
        rgb: Int,
        where: String,
    ) {
        val c = Color(rgb)
        assertTrue(c.red > 200 && c.green < 60 && c.blue < 60, "$where is not red: $c")
    }

    private fun assertNotRed(
        rgb: Int,
        where: String,
    ) {
        val c = Color(rgb)
        assertTrue(!(c.red > 200 && c.green < 60 && c.blue < 60), "$where is red: $c")
    }
}
