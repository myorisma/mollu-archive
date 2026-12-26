package mollu.archive.assets

import mollu.archive.coupon.Coupons
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import java.awt.image.BufferedImage
import java.io.ByteArrayOutputStream
import java.nio.file.Path
import java.security.MessageDigest
import java.util.HexFormat
import javax.imageio.ImageIO
import kotlin.io.path.writeBytes
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/**
 * `mollu coupon-picture` (spec 11.1 "쿠폰 pictures") from made-up pictures drawn here into a temporary
 * local folder store: the WebP key under `coupons/picture/` that the coupon draft accepts, a second run
 * that keeps it, and the refused files.
 */
class CouponPictureUploadTest {
    @TempDir
    lateinit var root: Path

    @TempDir
    lateinit var folder: Path

    private val lines = mutableListOf<String>()

    private fun picture(format: String): ByteArray {
        val image = BufferedImage(390, 220, BufferedImage.TYPE_INT_RGB)
        for (y in 0 until 220) for (x in 0 until 390) image.setRGB(x, y, (x shl 16) or (y shl 8))
        return ByteArrayOutputStream().also { ImageIO.write(image, format, it) }.toByteArray()
    }

    @Test
    fun `a PNG or JPEG becomes a WebP under coupons-picture keyed by the file's hash`() {
        val store = LocalFolderAssetStore(root)
        for (format in listOf("png", "jpg")) {
            val bytes = picture(format)
            val file = folder.resolve("coupon.$format").also { it.writeBytes(bytes) }
            val hash = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes))
            val key = "coupons/picture/${hash.take(12)}.webp"

            assertEquals(0, CouponPictureUpload.run(file, store) { lines += it }, lines.toString())
            val stored = store.read(key)!!
            assertEquals("RIFF", String(stored, 0, 4, Charsets.US_ASCII))
            assertEquals("WEBP", String(stored, 8, 4, Charsets.US_ASCII))
            assertTrue(Coupons.isPictureKey(key), key)
            assertTrue(lines.last().contains("\"pictureKey\": \"$key\""), lines.toString())

            // Again: kept, not written over.
            assertEquals(0, CouponPictureUpload.run(file, store) { lines += it })
            assertTrue(lines.any { it.contains("is kept") }, lines.toString())
        }
        assertEquals(2, store.list(AssetPrefixes.COUPON_PICTURE).size)
    }

    @Test
    fun `a file that is not a PNG or JPEG is refused and nothing is written`() {
        val store = LocalFolderAssetStore(root)
        val gif = folder.resolve("coupon.gif").also { it.writeBytes(picture("png")) }
        val fake = folder.resolve("coupon.png").also { it.writeBytes("not a picture".toByteArray()) }
        assertEquals(1, CouponPictureUpload.run(gif, store) { lines += it })
        assertEquals(1, CouponPictureUpload.run(fake, store) { lines += it })
        assertEquals(1, CouponPictureUpload.run(folder.resolve("missing.png"), store) { lines += it })
        assertEquals(emptyList(), store.list(AssetPrefixes.COUPON_PICTURE))
    }

    @Test
    fun `a draft picture key is a WebP directly under coupons-picture`() {
        assertTrue(Coupons.isPictureKey("coupons/picture/0123456789ab.webp"))
        for (key in listOf(
            "coupons/picture/.webp",
            "coupons/picture/x.png",
            "coupons/picture/a/b.webp",
            "coupons/picture/../x.webp",
            "events/key-art/x.webp",
            "coupons/picture/" + "a".repeat(200) + ".webp",
            "coupons/picture/X.webp",
        )) {
            assertEquals(false, Coupons.isPictureKey(key), key)
        }
    }
}
