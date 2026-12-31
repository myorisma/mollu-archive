package mollu.archive.basedata

import mollu.archive.assets.AssetKeys
import mollu.archive.assets.AssetPrefixes
import mollu.archive.assets.SpriteImage
import mollu.archive.assets.TestPng
import mollu.archive.assets.UiIconKind
import mollu.archive.basedata.images.ImageFormat
import mollu.archive.basedata.images.StudentIconFailureReason
import org.junit.jupiter.api.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

/** The step 11d pieces that need no database: the command name, exit codes, keys and the PNG check. */
class IconCommandsTest {
    @Test
    fun `fill-class-images is a command and the icon copy keeps the worse exit code`() {
        assertEquals(BaseDataCommand.FILL_CLASS_IMAGES, BaseDataCli.parse(arrayOf("fill-class-images")))
        assertEquals(BaseDataCommand.FILL_UI_SPRITES, BaseDataCli.parse(arrayOf("fill-ui-sprites")))
        assertEquals(0, BaseDataCli.worse(0, 0))
        assertEquals(2, BaseDataCli.worse(0, 2))
        assertEquals(2, BaseDataCli.worse(2, 0))
        assertEquals(1, BaseDataCli.worse(2, 1))
        assertEquals(1, BaseDataCli.worse(1, 2))
    }

    @Test
    fun `a UI picture key carries its code and content hash, and matches only its own code`() {
        val bytes = TestPng.bytes(1)
        val key = AssetKeys.uiIcon(AssetPrefixes.UI_TERRAIN, "street", bytes)

        assertTrue(Regex("^ui/terrain/street-[0-9a-f]{12}\\.png$").matches(key), key)
        assertTrue(AssetKeys.isValidKey(key))
        assertTrue(AssetKeys.isUiIconFile(AssetPrefixes.UI_TERRAIN, "street", key))
        assertFalse(AssetKeys.isUiIconFile(AssetPrefixes.UI_TERRAIN, "outdoor", key))
        assertFalse(AssetKeys.isUiIconFile(AssetPrefixes.UI_TYPE, "street", key))
        assertFalse(AssetKeys.isUiIconFile(AssetPrefixes.UI_TERRAIN, "street", "ui/terrain/_probe-0011"))
        assertTrue(AssetKeys.matchesContent(key, bytes))
        assertFalse(AssetKeys.matchesContent(key, TestPng.bytes(2)))
    }

    @Test
    fun `a UI picture key matches only its place's format`() {
        val png = AssetKeys.uiIcon(AssetPrefixes.UI_SPRITE, "heart", TestPng.bytes(1))
        val mp4 = AssetKeys.uiIcon(AssetPrefixes.UI_SPRITE, "heart", TestPng.bytes(1), "mp4")
        assertTrue(AssetKeys.isUiIconFile(AssetPrefixes.UI_SPRITE, "heart", png))
        assertFalse(AssetKeys.isUiIconFile(AssetPrefixes.UI_SPRITE, "heart", mp4))

        val clip = AssetKeys.uiIcon(AssetPrefixes.UI_COMING_SOON, "soon-video", TestPng.bytes(1), "mp4")
        val still = AssetKeys.uiIcon(AssetPrefixes.UI_COMING_SOON, "soon-video", TestPng.bytes(1))
        assertTrue(AssetKeys.isUiIconFile(AssetPrefixes.UI_COMING_SOON, "soon-video", clip, "mp4"))
        assertFalse(AssetKeys.isUiIconFile(AssetPrefixes.UI_COMING_SOON, "soon-video", still, "mp4"))
    }

    @Test
    fun `a sprite code with dashes reads back whole, and a longer code does not match a shorter one`() {
        val bytes = TestPng.bytes(4)
        val key = AssetKeys.uiIcon(AssetPrefixes.UI_SPRITE, "card-weapon-star", bytes)

        assertTrue(Regex("^ui/sprite/card-weapon-star-[0-9a-f]{12}\\.png$").matches(key), key)
        assertTrue(AssetKeys.isValidKey(key))
        assertTrue(AssetKeys.isUiIconFile(AssetPrefixes.UI_SPRITE, "card-weapon-star", key))
        assertFalse(AssetKeys.isUiIconFile(AssetPrefixes.UI_SPRITE, "card-weapon", key))
        assertFalse(AssetKeys.isUiIconFile(AssetPrefixes.UI_SPRITE, "weapon-star", key))
        assertFalse(AssetKeys.isUiIconFile(AssetPrefixes.UI_CLASS, "card-weapon-star", key))
        // Every sprite code fits the code column (16) and has its own picture hash.
        assertTrue(SpriteImage.entries.all { it.code.length <= 16 && Regex("^[a-z-]+$").matches(it.code) })
        assertEquals(
            SpriteImage.entries.size,
            SpriteImage.entries
                .map { it.sha256 }
                .toSet()
                .size,
        )
        assertEquals(
            SpriteImage.entries.filter { it.prefix == AssetPrefixes.UI_SPRITE }.map { it.code },
            UiIconKind.SPRITE.codes,
        )
    }

    @Test
    fun `fill-boss-banners is a command, and a banner key carries the boss key and content hash`() {
        assertEquals(BaseDataCommand.FILL_BOSS_BANNERS, BaseDataCli.parse(arrayOf("fill-boss-banners")))
        val bytes = TestPng.bytes(7)
        val key = AssetKeys.bossBanner("drumbarka", bytes)

        assertTrue(Regex("^bosses/banner/drumbarka-[0-9a-f]{12}\\.webp$").matches(key), key)
        assertTrue(AssetKeys.isValidKey(key))
        assertTrue(AssetKeys.isBossBannerFile("drumbarka", key))
        assertFalse(AssetKeys.isBossBannerFile("drum", key))
        assertFalse(AssetKeys.isBossBannerFile("drumbarka", "bosses/banner/drumbarkas-0123456789ab.webp"))
        // The old PNG of the same boss is not this kind's file any more (banner WebP plan).
        assertFalse(AssetKeys.isBossBannerFile("drumbarka", key.replace(".webp", ".png")))
        assertFalse(AssetKeys.isUiIconFile(AssetPrefixes.UI_CLASS, "drumbarka", key))
        assertTrue(AssetKeys.matchesContent(key, bytes))
        // A key with a dash or digits still reads back whole.
        val dashed = AssetKeys.bossBanner("boss-2", bytes)
        assertTrue(AssetKeys.isBossBannerFile("boss-2", dashed))
        assertFalse(AssetKeys.isBossBannerFile("boss", dashed))
        assertTrue(AssetKeys.matchesContent(dashed, bytes))
        assertEquals(setOf("image/png", "image/webp"), AssetPrefixes.contentTypes[AssetPrefixes.BOSS_BANNER])
    }

    @Test
    fun `the UI prefixes take PNG only, the student ones WebP only`() {
        assertEquals(setOf("image/png"), mollu.archive.assets.AssetPrefixes.contentTypes[AssetPrefixes.UI_CLASS])
        assertEquals(setOf("image/webp"), mollu.archive.assets.AssetPrefixes.contentTypes[AssetPrefixes.STUDENT_ICON])
        assertTrue(ImageFormat.PNG.hasSignature(TestPng.bytes()))
        assertFalse(ImageFormat.PNG.hasSignature("RIFF\u0000\u0000\u0000\u0000WEBP".toByteArray(Charsets.ISO_8859_1)))
        assertFalse(ImageFormat.WEBP.hasSignature(TestPng.bytes()))
        assertTrue(ImageFormat.PNG.isContentType("image/png; charset=binary"))
        assertFalse(ImageFormat.PNG.isContentType("image/webp"))
        assertEquals(StudentIconFailureReason.NOT_PNG, ImageFormat.PNG.wrongType)
    }
}
