package mollu.archive.basedata.images

import mollu.archive.assets.TestWebp
import mollu.archive.picture.TestPictures
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows
import java.awt.Color
import java.awt.image.BufferedImage
import kotlin.test.assertEquals
import kotlin.test.assertNull

/** The opaque box of a full-body picture, measured on made-up WebP pictures. */
class PortraitBoxTest {
    @Test
    fun `a transparent margin gives the exact box, alpha 24 left out and 25 counted`() {
        val box = PortraitBox(7, 11, 23, 41, 18)

        assertEquals(box, PortraitBox.measure(TestPortrait.webp(40, 60, box)))
    }

    @Test
    fun `a box that touches the edges is the whole picture`() {
        val box = PortraitBox(0, 0, 41, 60, 20)

        assertEquals(box, PortraitBox.measure(TestPortrait.webp(41, 60, box)))
    }

    @Test
    fun `the center is the opaque pixels' mean x, not the box middle`() {
        // A 10 × 10 block on the left and a 10 × 1 line on the right: the box is the whole width, its
        // middle at 50, but the mass center at (100 × 4.5 + 10 × 94.5) / 110 = 12.68.
        val image = BufferedImage(100, 10, BufferedImage.TYPE_INT_ARGB)
        for (y in 0 until 10) for (x in 0 until 10) image.setRGB(x, y, 0xFF204080.toInt())
        for (x in 90 until 100) image.setRGB(x, 0, 0xFF204080.toInt())

        assertEquals(PortraitBox(0, 0, 100, 10, 13), PortraitBox.measure(TestPictures.webp(image, lossless = true)))
    }

    @Test
    fun `an opaque picture is its full size, lossless or lossy`() {
        val solid = TestPictures.solid(37, 53, Color.ORANGE)

        assertEquals(PortraitBox(0, 0, 37, 53, 18), PortraitBox.measure(TestPictures.webp(solid, lossless = true)))
        assertEquals(
            PortraitBox(0, 0, 37, 53, 18),
            PortraitBox.measure(TestPictures.webp(solid, lossless = false, quality = 0.8f)),
        )
    }

    @Test
    fun `a picture with no pixel opaque enough has no box`() {
        val faint = BufferedImage(20, 30, BufferedImage.TYPE_INT_ARGB)
        for (y in 0 until 30) for (x in 0 until 20) faint.setRGB(x, y, (24 shl 24) or 0x808080)

        assertNull(PortraitBox.measure(TestPictures.webp(faint, lossless = true)))
    }

    @Test
    fun `bytes the reader cannot decode are an error`() {
        assertThrows<PortraitBoxException> { PortraitBox.measure(TestWebp.bytes(91001)) }
        assertThrows<PortraitBoxException> { PortraitBox.measure("not a picture".toByteArray()) }
    }

    @Test
    fun `the column value goes both ways`() {
        val box = PortraitBox(1, 2, 300, 400, 120)

        assertEquals(listOf<Short?>(1, 2, 300, 400, 120), box.toColumn().toList())
        assertEquals(box, PortraitBox.ofColumn(box.toColumn()))
        assertNull(PortraitBox.ofColumn(null))
    }
}
