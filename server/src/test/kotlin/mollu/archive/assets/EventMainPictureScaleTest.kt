package mollu.archive.assets

import org.junit.jupiter.api.Test
import java.awt.image.BufferedImage
import java.nio.ByteBuffer
import kotlin.test.assertEquals

/**
 * The 1600px scale of [EventMainPicture] (review of PR 615): it keeps only a few rows of the row pass
 * instead of a float copy of the whole source, and must still give the same pixels as the full two
 * passes did, since a stored key art's pin is its WebP's hash. The expected hashes were taken from the
 * full two-pass scale before the change.
 */
class EventMainPictureScaleTest {
    /** A made-up picture of [width]×[height]: a fixed noise, so every channel value and edge is used. */
    private fun noise(
        width: Int,
        height: Int,
        type: Int = BufferedImage.TYPE_INT_RGB,
        alpha: Boolean = false,
    ): BufferedImage {
        val image = BufferedImage(width, height, type)
        var seed = 0x2545F491L
        for (y in 0 until height) {
            for (x in 0 until width) {
                seed = (seed * 6364136223846793005L + 1442695040888963407L)
                // With [alpha], every pixel has its own transparency, which the opaque result drops.
                image.setRGB(x, y, if (alpha) (seed ushr 32).toInt() else (seed ushr 33).toInt() or (0xff shl 24))
            }
        }
        return image
    }

    private fun hashOf(image: BufferedImage): String {
        val pixels = image.getRGB(0, 0, image.width, image.height, null, 0, image.width)
        val bytes = ByteBuffer.allocate(pixels.size * 4)
        pixels.forEach { bytes.putInt(it) }
        return AssetKeys.sha256(bytes.array()) + " ${image.width}x${image.height}"
    }

    @Test
    fun `the scale gives the same pixels as the full two passes`() {
        assertEquals(
            listOf(GOLDEN_WIDE, GOLDEN_TALL, GOLDEN_ALPHA, GOLDEN_TRANSPARENT),
            listOf(
                hashOf(EventMainPicture.scale(noise(2048, 1439), 1600, 1124)),
                hashOf(EventMainPicture.scale(noise(1700, 3000), 1600, 2824)),
                hashOf(EventMainPicture.scale(noise(3301, 47, BufferedImage.TYPE_INT_ARGB), 1600, 23)),
                hashOf(EventMainPicture.scale(noise(3301, 47, BufferedImage.TYPE_INT_ARGB, alpha = true), 1600, 23)),
            ),
        )
    }

    private companion object {
        const val GOLDEN_WIDE = "d4da7a942a6eea97653dfcf96caeddc7f37f64a24c0d48f29535bad8b0d110aa 1600x1124"
        const val GOLDEN_TALL = "6ce5274b4e7acb5f97d12c4b1ecdd947d7a8c143f31bbce2b7d1d2425a038bf4 1600x2824"
        const val GOLDEN_TRANSPARENT = "d3a2f1110f8c0ecedbc569042eb377f8e030d97768a52da708894f2b9769fa43 1600x23"
        const val GOLDEN_ALPHA = "08cd9185e68a1f8a33d705386b8d3f8c43036fc80395c5dfbf8a0d0d70c8dcbf 1600x23"
    }
}
