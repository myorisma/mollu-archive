package mollu.archive.assets

import com.twelvemonkeys.imageio.plugins.webp.WebPImageReaderSpi
import org.junit.jupiter.api.Test
import java.awt.image.BufferedImage
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import javax.imageio.ImageIO
import javax.imageio.stream.MemoryCacheImageInputStream
import kotlin.math.abs
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/**
 * The banners' WebP ([EventMainPicture.banner], banner WebP plan): lossy at quality 90, the size in
 * pixels unchanged and the transparency kept; the small icons' ([EventMainPicture.icon]) the same at
 * quality 95 with sharp YUV. The picture is made up: a gradient with a transparent
 * strip and a soft edge, no game image.
 */
class EventMainPictureBannerTest {
    private val width = 120
    private val height = 40

    /** Transparent for x < 20, a soft edge from 20 to 35, then opaque. */
    private fun alphaAt(x: Int): Int =
        when {
            x < 20 -> 0
            x < 36 -> (x - 20) * 16
            else -> 255
        }

    private fun source(): BufferedImage {
        val image = BufferedImage(width, height, BufferedImage.TYPE_INT_ARGB)
        for (y in 0 until height) {
            for (x in 0 until width) {
                image.setRGB(x, y, (alphaAt(x) shl 24) or (x * 2 shl 16) or (y * 6 shl 8) or 0x60)
            }
        }
        return image
    }

    @Test
    fun `a banner keeps its size and its transparency, and the same file gives the same bytes`() {
        check(EventMainPicture::banner)
    }

    @Test
    fun `an icon keeps its size and its transparency at its own setting, and the same file gives the same bytes`() {
        val png = ByteArrayOutputStream().also { ImageIO.write(source(), "png", it) }.toByteArray()
        assertTrue(!EventMainPicture.icon(png).contentEquals(EventMainPicture.banner(png)), "not the banner setting")
        check(EventMainPicture::icon)
    }

    private fun check(convert: (ByteArray) -> ByteArray) {
        val image = source()
        val png = ByteArrayOutputStream().also { ImageIO.write(image, "png", it) }.toByteArray()

        val webp = convert(png)

        assertTrue(webp.contentEquals(convert(png)), "the same bytes every run")
        val reader = WebPImageReaderSpi().createReaderInstance(null)
        reader.input = MemoryCacheImageInputStream(ByteArrayInputStream(webp))
        val decoded = reader.read(0)
        assertEquals(listOf(width, height), listOf(decoded.width, decoded.height))
        for (y in listOf(0, 20, 39)) {
            for (x in listOf(0, 19, 20, 27, 35, 36, 80, 119)) {
                val actual = decoded.getRGB(x, y)
                val expected = image.getRGB(x, y)
                assertEquals(alphaAt(x), actual ushr 24, "alpha at ($x, $y)")
                if (alphaAt(x) == 255) {
                    for (shift in listOf(16, 8, 0)) {
                        val moved = abs((actual shr shift and 0xFF) - (expected shr shift and 0xFF))
                        // Lossy: a colour moves a little (most at the picture's edge), never far.
                        assertTrue(moved <= 12, "($x, $y) moved $moved")
                    }
                }
            }
        }
    }
}
