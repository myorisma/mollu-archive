package mollu.archive.assets

import mollu.archive.basedata.images.ImageFormat
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import tools.jackson.databind.JsonNode
import tools.jackson.databind.json.JsonMapper
import java.awt.image.BufferedImage
import java.io.ByteArrayOutputStream
import java.nio.file.Path
import javax.imageio.ImageIO
import kotlin.io.path.writeBytes
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/** `mollu pickup-pictures` (spec 11.1 "Pickup pictures on 내 모집 기록"), from made-up pictures. */
class PickupPictureUploadTest {
    @TempDir
    lateinit var root: Path

    @TempDir
    lateinit var folder: Path

    private val lines = mutableListOf<String>()

    private fun file(
        name: String,
        bytes: ByteArray,
    ): DetailPicture {
        folder.resolve(name).writeBytes(bytes)
        // A PNG is pinned by the WebP the upload makes of it (banner WebP plan, 6); a JPEG by its file.
        val stored = if (name.endsWith(".png")) EventMainPicture.banner(bytes) else bytes
        return DetailPicture.ofFile(DetailPictureKind.PICKUP, name, AssetKeys.sha256(stored))
    }

    private fun jpeg(): ByteArray =
        ByteArrayOutputStream()
            .also { ImageIO.write(BufferedImage(2, 2, BufferedImage.TYPE_INT_RGB), "jpeg", it) }
            .toByteArray()

    @Test
    fun `the pins are the 171 banners of 63 notices, each named by a banner of the banner data`() {
        val pins = DetailPictureKind.PICKUP.pictures
        assertEquals(171, pins.size)
        assertEquals(63, pins.map { it.code.substringBefore('-') }.toSet().size)
        assertEquals(
            listOf(155, 16),
            listOf(ImageFormat.PNG, ImageFormat.JPEG).map { f ->
                pins.count { it.format == f }
            },
        )
        assertTrue(pins.all { Regex("[0-9a-f]{64}").matches(it.sha256) })
        // Reruns repeat a picture: 9 pairs of banners pin the same bytes, under their own keys (one pair
        // has the same pixels in two PNG files that differ otherwise, so their WebP is one).
        assertEquals(162, pins.map { it.sha256 }.toSet().size)

        val data: JsonNode =
            JsonMapper.builder().build().readTree(javaClass.getResourceAsStream("/base-data/recruitment-banners.json"))
        val banners =
            data
                .get("banners")
                .values()
                .map { row ->
                    val notice = Regex("[?&]thread=(\\d+)").find(row.get("source").asString())!!.groupValues[1]
                    "$notice-${row.get("students").get(0).asInt()}"
                }.toSet()
        assertEquals(emptyList<String>(), pins.map { it.code }.filterNot { it in banners })
    }

    @Test
    fun `a PNG goes up as WebP without its text chunks, a JPEG as posted, and a second run keeps them`() {
        val store = LocalFolderAssetStore(root)
        val png = TestPng.bytes(1, extra = listOf("tEXt" to "Software\u0000made up".toByteArray()))
        val pictures = listOf(file("1000001-10001.png", png), file("1000001-10002.jpg", jpeg()))
        file("1000001-10003.png", TestPng.bytes(2))

        assertEquals(0, PickupPictureUpload.run(folder, store, { lines += it }, pictures), lines.toString())
        assertEquals(
            listOf(
                "recruitment/pickup/1000001-10001-${pictures[0].sha256.take(12)}.webp",
                "recruitment/pickup/1000001-10002-${pictures[1].sha256.take(12)}.jpg",
            ),
            store.list(AssetPrefixes.RECRUITMENT_PICKUP).sorted(),
        )
        val stored = store.list(AssetPrefixes.RECRUITMENT_PICKUP).sorted().map { store.read(it)!! }
        assertTrue(stored[0].contentEquals(EventMainPicture.banner(png)))
        assertTrue(stored[1].contentEquals(jpeg()))
        assertEquals(0, PickupPictureUpload.run(folder, store, { lines += it }, pictures))
        assertEquals(2, lines.count { "already in" in it }, lines.toString())
    }

    @Test
    fun `a changed, missing, broken or mislabelled file uploads nothing`() {
        val store = LocalFolderAssetStore(root)
        val good = file("1000001-10001.png", TestPng.bytes(1))
        val changed = file("1000001-10002.png", TestPng.bytes(2)).copy(sha256 = good.sha256)
        val missing = DetailPicture.ofFile(DetailPictureKind.PICKUP, "1000001-10003.png", good.sha256)
        val broken = file("1000001-10004.png", TestPng.bytes(4).let { it.copyOf(it.size - 3) })
        val jpegNamedPng = file("1000001-10005.png", jpeg())
        val exif =
            jpeg().let {
                it.copyOfRange(0, 2) + byteArrayOf(0xFF.toByte(), 0xE1.toByte(), 0, 4, 0, 0) +
                    it.copyOfRange(2, it.size)
            }
        val jpegWithExif = file("1000001-10006.jpg", exif)

        for (bad in listOf(changed, missing, broken, jpegNamedPng, jpegWithExif)) {
            lines.clear()
            assertEquals(1, PickupPictureUpload.run(folder, store, { lines += it }, listOf(good, bad)), bad.code)
        }
        assertEquals(emptyList(), store.list(AssetPrefixes.RECRUITMENT_PICKUP))
    }

    @Test
    fun `a pinned file over 2 MB uploads nothing, and one of 1,8 MB does`() {
        val store = LocalFolderAssetStore(root)
        val near = file("1000001-10001.png", TestPng.bytes(1, extra = listOf("zZzZ" to ByteArray(1_850_000))))
        val big = file("1000001-10002.png", TestPng.bytes(2, extra = listOf("zZzZ" to ByteArray(2 * 1024 * 1024))))

        assertEquals(1, PickupPictureUpload.run(folder, store, { lines += it }, listOf(near, big)))
        assertTrue(lines.any { "larger than" in it }, lines.toString())
        assertEquals(emptyList(), store.list(AssetPrefixes.RECRUITMENT_PICKUP))
        assertEquals(0, PickupPictureUpload.run(folder, store, { lines += it }, listOf(near)), lines.toString())
    }

    @Test
    fun `the detail picture upload refuses the pickup kind and points to its own command`() {
        val store = LocalFolderAssetStore(root)
        val pictures = listOf(file("1000001-10001.png", TestPng.bytes(1)))
        assertEquals(1, DetailPictureUpload.run(DetailPictureKind.PICKUP, folder, store, { lines += it }, pictures))
        assertTrue(lines.any { "mollu pickup-pictures" in it }, lines.toString())
        assertEquals(emptyList(), store.list(AssetPrefixes.RECRUITMENT_PICKUP))
    }
}
