package mollu.archive.basedata.images

import mollu.archive.picture.TestPictures
import java.awt.image.BufferedImage

/** Made-up full-body pictures with a known opaque box, as lossless WebP. No game image. */
object TestPortrait {
    /**
     * A [width] × [height] picture, transparent except [box]: opaque inside, one pixel at alpha 25
     * (just above the threshold) in its bottom-right corner, and pixels at alpha 24 (just below it) in
     * each corner of the picture, outside the box. [shade] changes the colour, so two pictures with the
     * same box have different bytes. A lossy picture keeps its alpha lossless (VP8 with ALPH).
     */
    fun webp(
        width: Int,
        height: Int,
        box: PortraitBox,
        shade: Int = 0,
        lossless: Boolean = true,
    ): ByteArray {
        val image = BufferedImage(width, height, BufferedImage.TYPE_INT_ARGB)
        val opaque = (0xFF shl 24) or (0x3060A0 + shade)
        for (y in box.y until box.y + box.h) {
            for (x in box.x until box.x + box.w) image.setRGB(x, y, opaque)
        }
        image.setRGB(box.x + box.w - 1, box.y + box.h - 1, (25 shl 24) or 0x3060A0)
        for ((x, y) in listOf(0 to 0, width - 1 to 0, 0 to height - 1, width - 1 to height - 1)) {
            image.setRGB(x, y, (24 shl 24) or 0xFFFFFF)
        }
        return TestPictures.webp(image, lossless = lossless, quality = 0.9f)
    }
}
