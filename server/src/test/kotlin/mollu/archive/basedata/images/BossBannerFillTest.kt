package mollu.archive.basedata.images

import mollu.archive.assets.AssetKeys
import mollu.archive.assets.AssetPrefixes
import mollu.archive.assets.BossBanner
import mollu.archive.assets.BossBannerUpload
import mollu.archive.assets.ClassImageUpload
import mollu.archive.assets.EventMainPicture
import mollu.archive.assets.LocalFolderAssetStore
import mollu.archive.assets.TestPng
import mollu.archive.assets.TestWebp
import mollu.archive.basedata.BaseDataDbTest
import mollu.archive.jooq.tables.records.BossesRecord
import mollu.archive.jooq.tables.references.BOSSES
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import org.springframework.beans.factory.annotation.Autowired
import java.nio.file.Path
import java.security.MessageDigest
import java.util.HexFormat
import kotlin.io.path.deleteExisting
import kotlin.io.path.writeBytes
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

/**
 * The boss banners in two steps (step 11e, spec 11.1): the upload from a made-up local folder
 * (tiny PNG files named `<boss key>.png`, no game image) into a local folder store as WebP,
 * then the server fill against the test database's made-up bosses alpha, bravo and charlie.
 */
class BossBannerFillTest : BaseDataDbTest() {
    @Autowired
    lateinit var filler: BossBannerFiller

    @TempDir
    lateinit var root: Path

    @TempDir
    lateinit var folder: Path

    lateinit var store: LocalFolderAssetStore

    private val lines = mutableListOf<String>()

    @BeforeEach
    fun bosses() {
        store = LocalFolderAssetStore(root)
        lines.clear()
        runImport()
    }

    /**
     * The made-up folder: each banner as `<boss key>.png` (with one unrelated file), and the
     * banners the upload and the fill are told about. charlie gets none.
     */
    private fun folder(vararg bossKeys: String): List<BossBannerUpload.Banner> {
        folder.resolve("other.png").writeBytes(TestPng.bytes(9))
        return bossKeys.mapIndexed { index, bossKey ->
            val bytes = TestPng.bytes(index + 20)
            folder.resolve("$bossKey.png").writeBytes(bytes)
            BossBannerUpload.Banner(bossKey, sha256(EventMainPicture.banner(bytes)))
        }
    }

    private fun sha256(bytes: ByteArray) = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes))

    private fun upload(banners: List<BossBannerUpload.Banner>) =
        BossBannerUpload.run(folder, store, { lines += it }, banners)

    private fun row(key: String): BossesRecord = dsl.selectFrom(BOSSES).where(BOSSES.KEY.eq(key)).fetchSingle()

    @Test
    fun `the upload puts the files under bosses-banner and the fill records them`() {
        val banners = folder("alpha", "bravo")
        assertEquals(0, upload(banners), lines.toString())
        val keys = store.list(AssetPrefixes.BOSS_BANNER).sorted()
        assertEquals(
            listOf("alpha" to 20, "bravo" to 21).map { (boss, variant) ->
                AssetKeys.bossBanner(boss, EventMainPicture.banner(TestPng.bytes(variant)))
            },
            keys,
        )

        val result = filler.run(store, banners)

        assertEquals(listOf(0, 2, 1), listOf(result.exitCode, result.filled, result.noSource), result.toString())
        for (bossKey in listOf("alpha", "bravo")) {
            val row = row(bossKey)
            assertTrue(Regex("^bosses/banner/$bossKey-[0-9a-f]{12}\\.webp$").matches(row.bannerKey!!), row.bannerKey)
            assertEquals(ClassImageUpload.RECORDED_SOURCE, row.bannerSourceUrl)
            assertEquals(ClassImageUpload.RECORDED_SOURCE, row.bannerCopiedFrom)
        }
        assertNull(row("charlie").bannerKey)
        assertEquals(2, filler.run(store, banners).unchanged)

        // Uploading the same files again writes nothing new.
        lines.clear()
        assertEquals(0, upload(banners))
        assertEquals(2, lines.count { "already in" in it }, lines.toString())
    }

    @Test
    fun `the upload refuses a changed, extra-chunk, too large or missing file and writes nothing`() {
        val banners = folder("alpha", "bravo")
        folder.resolve("bravo.png").writeBytes(TestPng.bytes(3))

        assertEquals(1, upload(banners))
        assertTrue(lines.single().contains("bravo.png was changed"), lines.toString())
        assertEquals(emptyList(), store.list(AssetPrefixes.BOSS_BANNER))

        // The SHA-256 matches, but the file carries Exif and time chunks.
        val tagged = TestPng.bytes(20, listOf("eXIf" to ByteArray(4), "tIME" to ByteArray(7)))
        folder.resolve("alpha.png").writeBytes(tagged)
        lines.clear()
        assertEquals(1, upload(listOf(banners[0].copy(sha256 = sha256(EventMainPicture.banner(tagged))))))
        assertTrue(
            lines.single().contains("alpha.png has PNG chunks that are not allowed: eXIf, tIME"),
            lines.toString(),
        )

        folder.resolve("alpha.png").writeBytes(ByteArray(BossBanner.MAX_BYTES.toBytes().toInt() + 1))
        lines.clear()
        assertEquals(1, upload(banners))
        assertTrue(lines.single().contains("larger than"), lines.toString())

        folder.resolve("alpha.png").deleteExisting()
        lines.clear()
        assertEquals(1, upload(banners))
        assertTrue(lines.single().contains("alpha.png is missing"), lines.toString())
        assertEquals(emptyList(), store.list(AssetPrefixes.BOSS_BANNER))
    }

    @Test
    fun `a wrong object, two objects or a boss the code does not know are not recorded`() {
        val banners = folder("alpha", "bravo")
        upload(banners.take(1))
        store.put("bosses/banner/bravo-000000000000.webp", TestWebp.bytes(3), "image/webp")
        store.put(AssetKeys.bossBanner("charlie", TestWebp.bytes(4)), TestWebp.bytes(4), "image/webp")
        store.put(AssetKeys.bossBanner("alpha", TestWebp.bytes(5)), TestWebp.bytes(5), "image/webp")

        val result = filler.run(store, banners)

        assertEquals(2, result.exitCode, result.toString())
        assertEquals(
            mapOf(
                "alpha" to StudentIconFailureReason.AMBIGUOUS_FILE,
                "bravo" to StudentIconFailureReason.CONTENT_MISMATCH,
                "charlie" to StudentIconFailureReason.SOURCE_NOT_ALLOWED,
            ),
            result.failures.associate { it.bossKey to it.reason },
        )
        for (key in listOf("alpha", "bravo", "charlie")) assertNull(row(key).bannerKey)
    }

    @Test
    fun `a banner of the wrong picture is not recorded`() {
        val banners = folder("alpha", "bravo")
        // A key whose hash is right, but for another picture than the one the code names.
        val other = AssetKeys.bossBanner("bravo", TestWebp.bytes(3))
        store.put(other, TestWebp.bytes(3), "image/webp")
        val wrongPicture = filler.run(store, banners)
        assertEquals(listOf(StudentIconFailureReason.CONTENT_MISMATCH), wrongPicture.failures.map { it.reason })
        assertTrue("SHA-256 differs" in wrongPicture.failures.single().message)
        assertNull(row("bravo").bannerKey)
    }

    @Test
    fun `the old png beside the webp does not stop the fill, which moves the row to the webp`() {
        val banners = folder("alpha")
        val old = AssetKeys.uiIcon(AssetPrefixes.BOSS_BANNER, "alpha", TestPng.bytes(20))
        store.put(old, TestPng.bytes(20), "image/png")
        dsl.execute("update bosses set banner_key = '$old' where key = 'alpha'")
        assertEquals(0, upload(banners), lines.toString())
        val webp = AssetKeys.bossBanner("alpha", EventMainPicture.banner(TestPng.bytes(20)))
        assertEquals(listOf(old, webp).sorted(), store.list(AssetPrefixes.BOSS_BANNER).sorted())

        val result = filler.run(store, banners)

        assertEquals(listOf(0, 1), listOf(result.exitCode, result.filled), result.toString())
        assertEquals(webp, row("alpha").bannerKey)
        assertTrue(old.endsWith(".png") && webp.endsWith(".webp"))
    }

    @Test
    fun `a takedown stops the fill, and a taken down boss is never written`() {
        val banners = folder("alpha", "bravo")
        upload(banners)
        dsl.execute("update bosses set banner_taken_down = true where key = 'bravo'")

        val result = filler.run(store, banners)
        assertEquals(listOf(0, 1, 1), listOf(result.exitCode, result.filled, result.takenDown))
        assertNull(row("bravo").bannerKey)

        dsl.execute(
            "insert into operation_flags (flag, scope, note, set_at) values ('assets_taken_down', 'bosses/', 'test', now())",
        )
        val stopped = filler.run(store, banners)
        assertEquals(1, stopped.exitCode)
        assertTrue("taken down" in stopped.error!!, stopped.error)
    }

    @Test
    fun `every banner is a distinct boss and file`() {
        val entries = BossBanner.entries
        assertEquals(15, entries.size)
        assertEquals(entries.size, entries.map { it.bossKey }.toSet().size)
        assertEquals(entries.size, entries.map { it.sha256 }.toSet().size)
        assertTrue(entries.all { it.sha256.matches(Regex("[0-9a-f]{64}")) })
        assertEquals(entries.map { it.bossKey }, BossBannerUpload.BANNERS.map { it.bossKey })
    }
}
