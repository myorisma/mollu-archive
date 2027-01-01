package mollu.archive.assets

import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import java.nio.file.Path
import kotlin.io.path.writeBytes
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/** `mollu enemy-pictures` (spec 11.1 "Exception: enemy pictures"), from made-up pictures. */
class EnemyPictureUploadTest {
    @TempDir
    lateinit var root: Path

    @TempDir
    lateinit var folder: Path

    private val lines = mutableListOf<String>()

    private fun file(
        icon: String,
        rgb: Int,
    ): String {
        val bytes = TestPng.bytes(rgb)
        folder.resolve("$icon.png").writeBytes(bytes)
        // The pin is the stored WebP's (banner WebP plan, 6).
        return AssetKeys.sha256(EventMainPicture.banner(bytes))
    }

    @Test
    fun `the pins are the 325 approved pictures`() {
        val pins = EnemyPictureHashes.ICON
        assertEquals(325, pins.size)
        // Keys are lower case: two codes that differ only in case would share one place.
        val codes = pins.keys.map { it.lowercase() }
        assertEquals(325, codes.toSet().size)
        for ((icon, sha256) in pins) {
            assertTrue(Regex("EnemyInfo_[A-Za-z0-9_-]+").matches(icon), icon)
            assertTrue(Regex("[0-9a-f]{64}").matches(sha256), icon)
        }
    }

    @Test
    fun `each pinned picture goes under enemies-icon as WebP by its code in lower case, and a second run keeps it`() {
        val store = LocalFolderAssetStore(root)
        val pins = mapOf("EnemyInfo_Made_Up-HG" to file("EnemyInfo_Made_Up-HG", 1))
        file("EnemyInfo_Not_Pinned", 2)
        val key = "enemies/icon/enemyinfo_made_up-hg-${pins.values.first().take(12)}.webp"

        assertEquals(0, EnemyPictureUpload.run(folder, store, { lines += it }, pins), lines.toString())
        assertEquals(listOf(key), store.list(AssetPrefixes.ENEMY_ICON))
        assertEquals(0, EnemyPictureUpload.run(folder, store, { lines += it }, pins))
        assertTrue(lines.any { "already in" in it }, lines.toString())
    }

    @Test
    fun `a changed or missing file uploads nothing`() {
        val store = LocalFolderAssetStore(root)
        val good = "EnemyInfo_A" to file("EnemyInfo_A", 1)
        file("EnemyInfo_B", 2)

        for (bad in listOf("EnemyInfo_B", "EnemyInfo_Missing")) {
            assertEquals(1, EnemyPictureUpload.run(folder, store, { lines += it }, mapOf(good, bad to good.second)))
        }
        assertEquals(emptyList(), store.list(AssetPrefixes.ENEMY_ICON))
    }

    @Test
    fun `a pinned file over 1 MB uploads nothing`() {
        val store = LocalFolderAssetStore(root)
        // A real PNG padded past 1 MB with one ancillary chunk; its own hash is the pin.
        val bytes = TestPng.bytes(extra = listOf("zZzZ" to ByteArray(1024 * 1024)))
        folder.resolve("EnemyInfo_Big.png").writeBytes(bytes)

        assertEquals(
            1,
            EnemyPictureUpload.run(folder, store, { lines += it }, mapOf("EnemyInfo_Big" to AssetKeys.sha256(bytes))),
        )
        assertTrue(lines.any { "larger than" in it }, lines.toString())
        assertEquals(emptyList(), store.list(AssetPrefixes.ENEMY_ICON))
    }
}
