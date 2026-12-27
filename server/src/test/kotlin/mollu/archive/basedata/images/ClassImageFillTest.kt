package mollu.archive.basedata.images

import mollu.archive.assets.AssetKeys
import mollu.archive.assets.AssetPrefixes
import mollu.archive.assets.AssetStore
import mollu.archive.assets.ClassImageUpload
import mollu.archive.assets.LocalFolderAssetStore
import mollu.archive.assets.TestPng
import mollu.archive.assets.UiIconKind
import mollu.archive.basedata.BaseDataDbTest
import mollu.archive.jooq.tables.records.UiIconsRecord
import mollu.archive.jooq.tables.references.UI_ICONS
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import org.springframework.beans.factory.annotation.Autowired
import java.nio.file.Path
import java.security.MessageDigest
import java.util.HexFormat
import kotlin.io.path.createDirectories
import kotlin.io.path.deleteExisting
import kotlin.io.path.writeBytes
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

/**
 * The class lettering in two steps (step 11d, spec 11.1): the upload from a made-up local folder
 * (tiny PNG files named `<code>.png`, no game image) into a local folder store,
 * then the server fill against the test database.
 */
class ClassImageFillTest : BaseDataDbTest() {
    @Autowired
    lateinit var filler: ClassImageFiller

    @TempDir
    lateinit var root: Path

    @TempDir
    lateinit var folder: Path

    lateinit var store: LocalFolderAssetStore

    private val lines = mutableListOf<String>()

    @BeforeEach
    fun emptyRows() {
        store = LocalFolderAssetStore(root)
        lines.clear()
        dsl.execute(
            "update ui_icons set storage_key = null, copied_from = null, taken_down = false where kind = 'class'",
        )
        dsl.execute("update ui_icons set source_url = null where kind = 'class'")
    }

    /**
     * The made-up folder: each picture as `<code>.png` (with one unrelated file), and the pictures
     * the upload and the fill are told about.
     */
    private fun folder(vararg codes: String): List<ClassImageUpload.Picture> {
        folder.resolve("other.png").writeBytes(TestPng.bytes(9))
        return codes.mapIndexed { index, code ->
            val bytes = TestPng.bytes(index + 10)
            folder.resolve("$code.png").writeBytes(bytes)
            ClassImageUpload.Picture(code, sha256(bytes))
        }
    }

    private fun sha256(bytes: ByteArray) = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes))

    private fun upload(pictures: List<ClassImageUpload.Picture>) =
        ClassImageUpload.run(folder, store, { lines += it }, pictures)

    private fun row(code: String): UiIconsRecord =
        dsl.selectFrom(UI_ICONS).where(UI_ICONS.KIND.eq("class"), UI_ICONS.CODE.eq(code)).fetchSingle()

    @Test
    fun `the upload puts both files under ui-class and the fill records them`() {
        val pictures = folder("striker", "special")
        assertEquals(0, upload(pictures), lines.toString())
        val keys = store.list(AssetPrefixes.UI_CLASS)
        assertEquals(2, keys.size)
        val special = AssetKeys.uiIcon(AssetPrefixes.UI_CLASS, "special", TestPng.bytes(11))
        assertEquals(listOf(special), keys.filter { "special" in it })

        val result = filler.run(store, pictures)

        assertEquals(listOf(0, 2), listOf(result.exitCode, result.copied), result.toString())
        for (code in listOf("striker", "special")) {
            val row = row(code)
            assertTrue(row.storageKey!!.startsWith("ui/class/$code-"))
            assertEquals(ClassImageUpload.RECORDED_SOURCE, row.sourceUrl)
            assertEquals(ClassImageUpload.RECORDED_SOURCE, row.copiedFrom)
        }
        assertEquals(2, filler.run(store, pictures).unchanged)

        // Uploading the same files again writes nothing new.
        lines.clear()
        assertEquals(0, upload(pictures))
        assertTrue(lines.any { "already in" in it }, lines.toString())
    }

    @Test
    fun `the upload refuses a changed, extra-chunk or missing file and writes nothing`() {
        val pictures = folder("striker", "special")
        folder.resolve("special.png").writeBytes(TestPng.bytes(3))

        assertEquals(1, upload(pictures))
        assertTrue(lines.single().contains("special.png was changed"), lines.toString())
        assertEquals(emptyList(), store.list(AssetPrefixes.UI_CLASS))

        // The SHA-256 matches, but the file carries a text chunk.
        val tagged = TestPng.bytes(10, listOf("tEXt" to "Comment\u0000x".toByteArray(Charsets.ISO_8859_1)))
        folder.resolve("striker.png").writeBytes(tagged)
        lines.clear()
        assertEquals(1, upload(listOf(pictures[0].copy(sha256 = sha256(tagged)))))
        assertTrue(lines.single().contains("striker.png has PNG chunks that are not allowed: tEXt"), lines.toString())

        folder.resolve("striker.png").writeBytes("GIF89a".toByteArray())
        lines.clear()
        assertEquals(1, upload(pictures))
        assertTrue(lines.single().contains("not a PNG"), lines.toString())

        folder.resolve("striker.png").deleteExisting()
        lines.clear()
        assertEquals(1, upload(pictures))
        assertTrue(lines.single().contains("striker.png is missing"), lines.toString())
        assertEquals(emptyList(), store.list(AssetPrefixes.UI_CLASS))
    }

    @Test
    fun `a picture not uploaded yet leaves its row, and a wrong object is not recorded`() {
        val pictures = folder("striker", "special")
        upload(pictures.take(1))
        val bad = "ui/class/special-000000000000.png"
        store.put(bad, TestPng.bytes(3), "image/png")

        val result = filler.run(store, pictures)

        assertEquals(2, result.exitCode, result.toString())
        assertEquals(1, result.copied)
        assertEquals(listOf(StudentIconFailureReason.CONTENT_MISMATCH), result.failures.map { it.reason })
        assertNull(row("special").storageKey)

        // A key whose hash is right, but for another picture than the one the code names.
        store.delete(bad)
        val other = AssetKeys.uiIcon(AssetPrefixes.UI_CLASS, "special", TestPng.bytes(3))
        store.put(other, TestPng.bytes(3), "image/png")
        val wrongPicture = filler.run(store, pictures)
        assertEquals(listOf(StudentIconFailureReason.CONTENT_MISMATCH), wrongPicture.failures.map { it.reason })
        assertTrue("SHA-256 differs" in wrongPicture.failures.single().message)
        assertNull(row("special").storageKey)

        store.delete(other)
        val again = filler.run(store, pictures)
        assertEquals(listOf(0, 1, 1), listOf(again.exitCode, again.unchanged, again.noSource))
    }

    @Test
    fun `a takedown stops the fill, and a taken down row is never written`() {
        val pictures = folder("striker", "special")
        upload(pictures)
        dsl.execute("update ui_icons set taken_down = true where kind = 'class' and code = 'special'")

        val result = filler.run(store, pictures)
        assertEquals(listOf(0, 1, 1), listOf(result.exitCode, result.copied, result.takenDown))
        assertNull(row("special").storageKey)

        dsl.execute(
            "insert into operation_flags (flag, scope, note, set_at) values ('assets_taken_down', 'ui/', 'test', now())",
        )
        val stopped = filler.run(store, pictures)
        assertEquals(1, stopped.exitCode)
        assertTrue("taken down" in stopped.error!!, stopped.error)
    }

    @Test
    fun `the UI sprites take the same two steps under ui-sprite, and the class rows stay`() {
        dsl.execute(
            "update ui_icons set storage_key = null, copied_from = null, source_url = null, taken_down = false " +
                "where kind = 'sprite'",
        )
        val codes = UiIconKind.SPRITE.codes
        val pictures = folder(*codes.toTypedArray())

        assertEquals(
            0,
            ClassImageUpload.run(folder, store, { lines += it }, pictures, UiIconKind.SPRITE),
            lines.toString(),
        )
        assertTrue(lines.last().contains("fill-ui-sprites"), lines.toString())
        assertEquals(codes.size, store.list(AssetPrefixes.UI_SPRITE).size)
        assertEquals(emptyList(), store.list(AssetPrefixes.UI_CLASS))

        val result = filler.run(store, pictures, UiIconKind.SPRITE)

        assertEquals(listOf(0, codes.size), listOf(result.exitCode, result.copied), result.toString())
        val star =
            dsl.selectFrom(UI_ICONS).where(UI_ICONS.KIND.eq("sprite"), UI_ICONS.CODE.eq("card-star")).fetchSingle()
        assertTrue(star.storageKey!!.startsWith("ui/sprite/card-star-"), star.storageKey)
        assertEquals(ClassImageUpload.RECORDED_SOURCE, star.sourceUrl)
        assertNull(row("striker").storageKey)

        // A takedown of ui/sprite/ stops the sprite fill but not the class one.
        dsl.execute(
            "insert into operation_flags (flag, scope, note, set_at) values ('assets_taken_down', 'ui/sprite/', 'test', now())",
        )
        assertEquals(1, filler.run(store, pictures, UiIconKind.SPRITE).exitCode)
        assertEquals(0, filler.run(store, folder("striker", "special")).exitCode)
    }

    /** A made-up MP4 for tests: only an `ftyp` box, no picture and no game file. [variant] sets its bytes. */
    private fun clip(variant: Int = 0): ByteArray =
        byteArrayOf(0, 0, 0, 16) + "ftypisom".toByteArray(Charsets.US_ASCII) + byteArrayOf(0, 0, 2, variant.toByte())

    private fun stray(
        key: String,
        bytes: ByteArray,
    ) {
        val file = root.resolve("objects").resolve(key)
        file.parent.createDirectories()
        file.writeBytes(bytes)
    }

    private fun comingSoonRows() =
        dsl.execute(
            "update ui_icons set storage_key = null, copied_from = null, source_url = null, taken_down = false " +
                "where kind = 'coming-soon'",
        )

    @Test
    fun `the coming-soon clip is uploaded as an MP4 under ui-coming-soon and the sprite fill records it`() {
        comingSoonRows()
        val bytes = clip()
        folder.resolve("soon-video.mp4").writeBytes(bytes)
        val pictures = listOf(ClassImageUpload.Picture("soon-video", sha256(bytes), ImageFormat.MP4))

        assertEquals(
            0,
            ClassImageUpload.run(folder, store, { lines += it }, pictures, UiIconKind.COMING_SOON),
            lines.toString(),
        )
        assertTrue(lines.last().contains("fill-ui-sprites"), lines.toString())
        val key = store.list(AssetPrefixes.UI_COMING_SOON).single()
        assertTrue(Regex("^ui/coming-soon/soon-video-[0-9a-f]{12}\\.mp4$").matches(key), key)
        assertEquals(emptyList(), store.list(AssetPrefixes.UI_SPRITE))

        val result = filler.run(store, pictures, UiIconKind.COMING_SOON)

        assertEquals(listOf(0, 1), listOf(result.exitCode, result.copied), result.toString())
        val video =
            dsl
                .selectFrom(UI_ICONS)
                .where(UI_ICONS.KIND.eq("coming-soon"), UI_ICONS.CODE.eq("soon-video"))
                .fetchSingle()
        assertEquals(key, video.storageKey)
        assertEquals(ClassImageUpload.RECORDED_SOURCE, video.sourceUrl)
        val poster =
            dsl
                .selectFrom(UI_ICONS)
                .where(UI_ICONS.KIND.eq("coming-soon"), UI_ICONS.CODE.eq("soon-poster"))
                .fetchSingle()
        assertNull(poster.storageKey)
    }

    @Test
    fun `the coming-soon upload refuses a file that is not an MP4 or is too large`() {
        val png = TestPng.bytes(5)
        folder.resolve("soon-video.mp4").writeBytes(png)
        val notMp4 = listOf(ClassImageUpload.Picture("soon-video", sha256(png), ImageFormat.MP4))
        assertEquals(1, ClassImageUpload.run(folder, store, { lines += it }, notMp4, UiIconKind.COMING_SOON))
        assertTrue(lines.single().contains("not an MP4"), lines.toString())

        val big = clip() + ByteArray(256 * 1024)
        folder.resolve("soon-video.mp4").writeBytes(big)
        lines.clear()
        val tooBig = listOf(ClassImageUpload.Picture("soon-video", sha256(big), ImageFormat.MP4))
        assertEquals(1, ClassImageUpload.run(folder, store, { lines += it }, tooBig, UiIconKind.COMING_SOON))
        assertTrue(lines.single().contains("larger than"), lines.toString())
        assertEquals(emptyList(), store.list(AssetPrefixes.UI_COMING_SOON))
    }

    @Test
    fun `fill-ui-sprites also fills ui-coming-soon and keeps the worse exit code`() {
        comingSoonRows()
        assertEquals(0, filler.runUiSprites(store))

        // A clip that is not the pinned one is a failure of the sprite command.
        val bytes = clip(1)
        val key = AssetKeys.uiIcon(AssetPrefixes.UI_COMING_SOON, "soon-video", bytes, ImageFormat.MP4.extension)
        store.put(key, bytes, "video/mp4")
        assertEquals(2, filler.runUiSprites(store))
    }

    @Test
    fun `a takedown of the clip alone skips it and leaves the sprite fill green`() {
        comingSoonRows()
        dsl.execute(
            "insert into operation_flags (flag, scope, note, set_at) values " +
                "('assets_taken_down', 'ui/coming-soon/', 'test', now())",
        )
        assertEquals(0, filler.runUiSprites(store))
    }

    @Test
    fun `a file in the other format is not a picture of the place`() {
        comingSoonRows()
        dsl.execute("update ui_icons set storage_key = null, taken_down = false where kind = 'sprite'")
        // A PNG named like the clip under ui/coming-soon/, an MP4 named like the heart under ui/sprite/.
        val png = TestPng.bytes(6)
        // The store refuses a PNG under ui/coming-soon/, so these stand for files put there by hand.
        stray(AssetKeys.uiIcon(AssetPrefixes.UI_COMING_SOON, "soon-video", png), png)
        val mp4 = clip(2)
        stray(AssetKeys.uiIcon(AssetPrefixes.UI_SPRITE, "heart", mp4, "mp4"), mp4)

        val clipRun = filler.run(store, ClassImageUpload.COMING_SOON, UiIconKind.COMING_SOON)
        assertEquals(listOf(0, 1), listOf(clipRun.exitCode, clipRun.noSource), clipRun.toString())
        val spriteRun = filler.run(store, ClassImageUpload.SPRITES, UiIconKind.SPRITE)
        assertEquals(0, spriteRun.exitCode, spriteRun.toString())
    }

    private fun gachaRows() =
        dsl.execute(
            "update ui_icons set storage_key = null, copied_from = null, source_url = null, taken_down = false " +
                "where kind = 'gacha'",
        )

    /** Design standard 55 and 103: "Pick Up!", "New" and 초회 go up under ui/gacha/ and fill-ui-sprites records them. */
    @Test
    fun `the gacha pictures are uploaded under ui-gacha and the sprite fill records them`() {
        gachaRows()
        val pictures =
            listOf("pickup", "new", "first", "first-word").mapIndexed { index, code ->
                val bytes = TestPng.bytes(20 + index)
                folder.resolve("$code.png").writeBytes(bytes)
                ClassImageUpload.Picture(code, sha256(bytes))
            }

        assertEquals(
            0,
            ClassImageUpload.run(folder, store, { lines += it }, pictures, UiIconKind.GACHA),
            lines.toString(),
        )
        assertTrue(lines.last().contains("fill-ui-sprites"), lines.toString())
        val keys = store.list(AssetPrefixes.UI_GACHA)
        assertEquals(4, keys.size, keys.toString())
        assertTrue(
            keys.all { Regex("^ui/gacha/(pickup|new|first|first-word)-[0-9a-f]{12}\\.png$").matches(it) },
            keys.toString(),
        )

        val result = filler.run(store, pictures, UiIconKind.GACHA)

        assertEquals(listOf(0, 4), listOf(result.exitCode, result.copied), result.toString())
        val rows =
            dsl
                .selectFrom(UI_ICONS)
                .where(UI_ICONS.KIND.eq("gacha"))
                .fetch()
                .associate { it.code to it.storageKey }
        assertEquals(keys.toSet(), rows.values.toSet())
    }

    @Test
    fun `fill-ui-sprites also fills ui-gacha, and a takedown of it skips it`() {
        gachaRows()
        assertEquals(0, filler.runUiSprites(store))

        // A picture that is not the pinned one is a failure of the sprite command.
        val bytes = TestPng.bytes(30)
        store.put(AssetKeys.uiIcon(AssetPrefixes.UI_GACHA, "new", bytes), bytes, "image/png")
        assertEquals(2, filler.runUiSprites(store))

        dsl.execute(
            "insert into operation_flags (flag, scope, note, set_at) values " +
                "('assets_taken_down', 'ui/gacha/', 'test', now())",
        )
        assertEquals(0, filler.runUiSprites(store))
    }

    @Test
    fun `the gacha pins are the four pictures, and every row is in the migration`() {
        assertEquals(
            listOf(
                "pickup" to "d20964142d2790e4fa5b2d4aa7267709f7feba9bb7c663afef3eae6e18567c58",
                "new" to "da53995a3726462914581b27410c8c259eb104204fdbf3e744e3bb22f05e481b",
                "first" to "de6e3143575ea609f3773f1ff1c5866716ecba7af380753b3b3087024287f9ea",
                "first-word" to "b9daf1ee789a4a65caf5f0a49a20e4ba36df0c9ee5eb8f812085ac007b98c9cc",
            ),
            ClassImageUpload.picturesOf(UiIconKind.GACHA).map { it.code to it.sha256 },
        )
        val rows = dsl.fetchValues("select code from ui_icons where kind = 'gacha'").toSet()
        assertEquals(setOf("pickup", "new", "first", "first-word"), rows)
        assertEquals(rows, UiIconKind.GACHA.codes.toSet())
    }

    private fun giftGradeRows() =
        dsl.execute(
            "update ui_icons set storage_key = null, copied_from = null, source_url = null, taken_down = false " +
                "where kind = 'gift-grade'",
        )

    /** Design standard 68.8: the three gift-grade faces go up under ui/gift-grade/ and fill-ui-sprites records them. */
    @Test
    fun `the gift-grade faces are uploaded under ui-gift-grade and the sprite fill records them`() {
        giftGradeRows()
        val pictures =
            listOf("best", "love", "like").mapIndexed { index, code ->
                val bytes = TestPng.bytes(40 + index)
                folder.resolve("$code.png").writeBytes(bytes)
                ClassImageUpload.Picture(code, sha256(bytes))
            }

        assertEquals(
            0,
            ClassImageUpload.run(folder, store, { lines += it }, pictures, UiIconKind.GIFT_GRADE),
            lines.toString(),
        )
        assertTrue(lines.last().contains("fill-ui-sprites"), lines.toString())
        val keys = store.list(AssetPrefixes.UI_GIFT_GRADE)
        assertEquals(3, keys.size, keys.toString())
        assertTrue(
            keys.all { Regex("^ui/gift-grade/(best|love|like)-[0-9a-f]{12}\\.png$").matches(it) },
            keys.toString(),
        )

        val result = filler.run(store, pictures, UiIconKind.GIFT_GRADE)

        assertEquals(listOf(0, 3), listOf(result.exitCode, result.copied), result.toString())
        val rows =
            dsl
                .selectFrom(UI_ICONS)
                .where(UI_ICONS.KIND.eq("gift-grade"))
                .fetch()
                .associate { it.code to it.storageKey }
        assertEquals(keys.toSet(), rows.values.toSet())
    }

    @Test
    fun `the gift-grade upload refuses a file that is not the pinned one and writes nothing`() {
        val wrong = TestPng.bytes(50)
        listOf("best", "love", "like").forEach { folder.resolve("$it.png").writeBytes(wrong) }

        assertEquals(
            1,
            ClassImageUpload.run(
                folder,
                store,
                { lines += it },
                ClassImageUpload.picturesOf(UiIconKind.GIFT_GRADE),
                UiIconKind.GIFT_GRADE,
            ),
        )
        assertTrue(lines.any { it.contains("best.png was changed") }, lines.toString())
        assertEquals(emptyList(), store.list(AssetPrefixes.UI_GIFT_GRADE))
    }

    @Test
    fun `fill-ui-sprites also fills ui-gift-grade, and a takedown of it skips it`() {
        giftGradeRows()
        assertEquals(0, filler.runUiSprites(store))

        // A picture that is not the pinned one is a failure of the sprite command.
        val bytes = TestPng.bytes(51)
        store.put(AssetKeys.uiIcon(AssetPrefixes.UI_GIFT_GRADE, "love", bytes), bytes, "image/png")
        assertEquals(2, filler.runUiSprites(store))

        dsl.execute(
            "insert into operation_flags (flag, scope, note, set_at) values " +
                "('assets_taken_down', 'ui/gift-grade/', 'test', now())",
        )
        assertEquals(0, filler.runUiSprites(store))
    }

    @Test
    fun `the gift-grade pins are the three faces, and the rows are in the migration`() {
        assertEquals(
            listOf(
                "best" to "b7aa842850d557e77179d7c532e136eacc4ab7394d736414868c1ac74cf0d650",
                "love" to "d9ec15a445175cb41d0b11821c26c1c22478e130fed39a817d419765bf274aff",
                "like" to "c2efda16adb2e7a286a9af540a339cb64ad2e6857e7cf5928e6f302f5f570af7",
            ),
            ClassImageUpload.picturesOf(UiIconKind.GIFT_GRADE).map { it.code to it.sha256 },
        )
        val rows = dsl.fetchValues("select code from ui_icons where kind = 'gift-grade'").toSet()
        assertEquals(setOf("best", "love", "like"), rows)
        assertEquals(rows, UiIconKind.GIFT_GRADE.codes.toSet())
    }

    /** Design standard 68.17: the six faces go up under ui/icons/terrain-aptitude/ and fill-ui-sprites records them. */
    @Test
    fun `the terrain aptitude faces are uploaded under their prefix and the sprite fill records them`() {
        dsl.execute(
            "update ui_icons set storage_key = null, copied_from = null, source_url = null, taken_down = false " +
                "where kind = 'terrain-aptitude'",
        )
        val pictures =
            UiIconKind.TERRAIN_APTITUDE.codes.mapIndexed { index, code ->
                val bytes = TestPng.bytes(70 + index)
                folder.resolve("$code.png").writeBytes(bytes)
                ClassImageUpload.Picture(code, sha256(bytes))
            }

        assertEquals(
            0,
            ClassImageUpload.run(folder, store, { lines += it }, pictures, UiIconKind.TERRAIN_APTITUDE),
            lines.toString(),
        )
        assertTrue(lines.last().contains("fill-ui-sprites"), lines.toString())
        val keys = store.list(AssetPrefixes.UI_TERRAIN_APTITUDE)
        assertEquals(6, keys.size, keys.toString())
        assertTrue(
            keys.all { Regex("^ui/icons/terrain-aptitude/(d|c|b|a|s|ss)-[0-9a-f]{12}\\.png$").matches(it) },
            keys.toString(),
        )

        val result = filler.run(store, pictures, UiIconKind.TERRAIN_APTITUDE)

        assertEquals(listOf(0, 6), listOf(result.exitCode, result.copied), result.toString())
        val rows =
            dsl
                .selectFrom(UI_ICONS)
                .where(UI_ICONS.KIND.eq("terrain-aptitude"))
                .fetch()
                .associate { it.code to it.storageKey }
        assertEquals(keys.toSet(), rows.values.toSet())
    }

    /** Design standard 68.17, spec 11.1: the six terrain aptitude faces, pinned and filled with the sprites. */
    @Test
    fun `the terrain aptitude pins are the six faces of spec 11_1, and fill-ui-sprites fills them unless taken down`() {
        assertEquals(
            listOf(
                "d" to "51e24a948482251abd98844b183015a4787317de362cffa1d45fb5cf9f37ebaa",
                "c" to "d3c1af4767148b637588c2ae86d33ab818b13f5f6eaec68d3211c4f66f73418b",
                "b" to "b7ef279a3c82eb9fb744a6e165566cbbabe4bcdd3c373d122dd1b2f23784c771",
                "a" to "db860fca8f6e3371b915a09f940c729330501c06eb2d202270e68b410649cd0f",
                "s" to "134cfeaa86e4407a06536fefbab69517d1c4994e1f5b1529230fe4bfc8ab6fe4",
                "ss" to "457fab9b6bc37c215a24d71c05ec42cc1b791217881c501fb59999ede82dcc33",
            ),
            ClassImageUpload.picturesOf(UiIconKind.TERRAIN_APTITUDE).map { it.code to it.sha256 },
        )
        val rows = dsl.fetchValues("select code from ui_icons where kind = 'terrain-aptitude'").toSet()
        assertEquals(setOf("d", "c", "b", "a", "s", "ss"), rows)
        assertEquals(rows, UiIconKind.TERRAIN_APTITUDE.codes.toSet())

        // A picture that is not the pinned one is a failure of the sprite command; a takedown skips the kind.
        val bytes = TestPng.bytes(55)
        store.put(AssetKeys.uiIcon(AssetPrefixes.UI_TERRAIN_APTITUDE, "a", bytes), bytes, "image/png")
        assertEquals(2, filler.runUiSprites(store))
        dsl.execute(
            "insert into operation_flags (flag, scope, note, set_at) values " +
                "('assets_taken_down', 'ui/icons/terrain-aptitude/', 'test', now())",
        )
        assertEquals(0, filler.runUiSprites(store))
    }

    private fun brandRows() =
        dsl.execute(
            "update ui_icons set storage_key = null, copied_from = null, source_url = null, taken_down = false " +
                "where kind = 'brand'",
        )

    /** Spec 11.1, design standard 74: the official marks go up under brand/ and fill-ui-sprites records them. */
    @Test
    fun `the brand marks are uploaded under brand and the sprite fill records them`() {
        brandRows()
        val pictures =
            listOf("x-black", "x-white", "youtube").mapIndexed { index, code ->
                val bytes = TestPng.bytes(60 + index)
                folder.resolve("$code.png").writeBytes(bytes)
                ClassImageUpload.Picture(code, sha256(bytes))
            }

        assertEquals(
            0,
            ClassImageUpload.run(folder, store, { lines += it }, pictures, UiIconKind.BRAND),
            lines.toString(),
        )
        assertTrue(lines.last().contains("fill-ui-sprites"), lines.toString())
        val keys = store.list(AssetPrefixes.BRAND)
        assertEquals(3, keys.size, keys.toString())
        assertTrue(
            keys.all { Regex("^brand/(x-black|x-white|youtube)-[0-9a-f]{12}\\.png$").matches(it) },
            keys.toString(),
        )

        val result = filler.run(store, pictures, UiIconKind.BRAND)

        assertEquals(listOf(0, 3), listOf(result.exitCode, result.copied), result.toString())
        val rows =
            dsl
                .selectFrom(UI_ICONS)
                .where(UI_ICONS.KIND.eq("brand"))
                .fetch()
                .associate { it.code to it.storageKey }
        assertEquals(keys.toSet(), rows.values.toSet())
        brandRows()
    }

    @Test
    fun `the brand upload refuses a file that is not the owner's one and writes nothing`() {
        val wrong = TestPng.bytes(70)
        listOf("x-black", "x-white", "youtube").forEach { folder.resolve("$it.png").writeBytes(wrong) }

        assertEquals(
            1,
            ClassImageUpload.run(
                folder,
                store,
                { lines += it },
                ClassImageUpload.picturesOf(UiIconKind.BRAND),
                UiIconKind.BRAND,
            ),
        )
        assertTrue(lines.any { it.contains("x-black.png was changed") }, lines.toString())
        assertEquals(emptyList(), store.list(AssetPrefixes.BRAND))
    }

    @Test
    fun `fill-ui-sprites also fills brand, and a takedown of brand skips it`() {
        brandRows()
        assertEquals(0, filler.runUiSprites(store))

        // A file that is not the pinned one is a failure of the sprite command.
        val bytes = TestPng.bytes(71)
        store.put(AssetKeys.uiIcon(AssetPrefixes.BRAND, "youtube", bytes), bytes, "image/png")
        assertEquals(2, filler.runUiSprites(store))

        dsl.execute(
            "insert into operation_flags (flag, scope, note, set_at) values " +
                "('assets_taken_down', 'brand/', 'test', now())",
        )
        assertEquals(0, filler.runUiSprites(store))
    }

    /** Made-up SVG text, nothing from any owner. */
    private fun svg(body: String = """<path d="M0 0L10 10" fill="white"/>""") =
        """<svg width="10" height="10" viewBox="0 0 10 10" xmlns="http://www.w3.org/2000/svg">$body</svg>"""
            .toByteArray()

    /** Spec 11.1, design standard 74: the dark theme's X mark is the owner's SVG, stored as image/svg+xml. */
    @Test
    fun `the white X mark is an SVG, uploaded under an svg key with the svg type and filled`() {
        brandRows()
        val bytes = svg()
        folder.resolve("x-white.svg").writeBytes(bytes)
        val pictures = listOf(ClassImageUpload.Picture("x-white", sha256(bytes), ImageFormat.SVG))
        val types = mutableMapOf<String, String>()
        val recording =
            object : AssetStore by store {
                override fun put(
                    key: String,
                    bytes: ByteArray,
                    contentType: String,
                ) {
                    types[key] = contentType
                    store.put(key, bytes, contentType)
                }
            }

        assertEquals(
            0,
            ClassImageUpload.run(folder, recording, { lines += it }, pictures, UiIconKind.BRAND),
            lines.toString(),
        )
        val key = store.list(AssetPrefixes.BRAND).single()
        assertTrue(Regex("^brand/x-white-[0-9a-f]{12}\\.svg$").matches(key), key)
        assertEquals(mapOf(key to "image/svg+xml"), types)

        val result = filler.run(store, pictures, UiIconKind.BRAND)

        assertEquals(listOf(0, 1), listOf(result.exitCode, result.copied), result.toString())
        assertEquals(
            key,
            dsl.fetchValue("select storage_key from ui_icons where kind = 'brand' and code = 'x-white'"),
        )
        brandRows()
    }

    @Test
    fun `the white X pin is the owner's SVG, so a PNG for x-white is refused`() {
        val white = ClassImageUpload.picturesOf(UiIconKind.BRAND).filter { it.code == "x-white" }
        assertEquals(ImageFormat.SVG, white.single().format)
        // A PNG file is not looked for, and a PNG saved as the SVG is refused.
        folder.resolve("x-white.png").writeBytes(TestPng.bytes(72))
        assertEquals(1, ClassImageUpload.run(folder, store, { lines += it }, white, UiIconKind.BRAND))
        assertTrue(lines.any { it.contains("x-white.svg is missing") }, lines.toString())
        folder.resolve("x-white.svg").writeBytes(TestPng.bytes(72))
        assertEquals(1, ClassImageUpload.run(folder, store, { lines += it }, white, UiIconKind.BRAND))
        folder.resolve("x-white.svg").writeBytes(svg())
        assertEquals(1, ClassImageUpload.run(folder, store, { lines += it }, white, UiIconKind.BRAND))
        assertTrue(lines.last().contains("x-white.svg was changed"), lines.toString())
        assertEquals(emptyList(), store.list(AssetPrefixes.BRAND))
    }

    @Test
    fun `an SVG with a script or an event attribute is refused even when it is the pinned file`() {
        for (body in listOf(
            "<script>alert(1)</script>",
            """<path d="M0 0" onload="alert(1)"/>""",
            """<a href="javascript:alert(1)"><path d="M0 0"/></a>""",
            """<foreignObject><div/></foreignObject>""",
        )) {
            val bytes = svg(body)
            folder.resolve("x-white.svg").writeBytes(bytes)
            val pinned = listOf(ClassImageUpload.Picture("x-white", sha256(bytes), ImageFormat.SVG))
            lines.clear()
            assertEquals(1, ClassImageUpload.run(folder, store, { lines += it }, pinned, UiIconKind.BRAND), body)
            assertTrue(lines.single().contains("x-white.svg"), lines.toString())
        }
        assertEquals(emptyList(), store.list(AssetPrefixes.BRAND))
    }

    @Test
    fun `the brand pins are the owners' files, and the rows are in the migration`() {
        assertEquals(
            listOf(
                "x-black" to "391a3a86f40e253b584defa5f284c7402a2175a705ebb2b4b9460112fc92dc77",
                "x-white" to "dd46f96b6f47fcd33683b79ddfaf3daca1d4f8aeba3c0f2bde1584c69cc699d4",
                "youtube" to "1027b1b0517727adb9697155a270744381c3ce9b047b1c8bd8a9389dc7d07a83",
            ),
            ClassImageUpload.picturesOf(UiIconKind.BRAND).map { it.code to it.sha256 },
        )
        val rows = dsl.fetchValues("select code from ui_icons where kind = 'brand'").toSet()
        assertEquals(setOf("x-black", "x-white", "youtube"), rows)
        assertEquals(rows, UiIconKind.BRAND.codes.toSet())
    }

    /** The migration widens the key check to brand/ and nothing else (plan 2026-12-22 home official marks 2). */
    @Test
    fun `the storage key check takes ui and brand keys and still refuses any other prefix`() {
        brandRows()
        dsl.execute(
            "update ui_icons set storage_key = 'brand/x-black-0123456789ab.png' where kind = 'brand' and code = 'x-black'",
        )
        dsl.execute(
            "update ui_icons set storage_key = 'ui/gift-grade/best-0123456789ab.png' where kind = 'gift-grade' and code = 'best'",
        )
        for (key in listOf("students/icon/1-0123456789ab.png", "brandx/x-white.png", "xbrand/x-white.png")) {
            val failure =
                runCatching {
                    dsl.execute("update ui_icons set storage_key = '$key' where kind = 'brand' and code = 'x-white'")
                }.exceptionOrNull()
            assertTrue(
                generateSequence(failure) { it.cause }.any { "ui_icons_storage_key_check" in (it.message ?: "") },
                "$key: $failure",
            )
        }
        brandRows()
        dsl.execute("update ui_icons set storage_key = null where kind = 'gift-grade' and code = 'best'")
    }

    @Test
    fun `the coming-soon pin is the clip alone, and both rows are in the migration`() {
        assertEquals(
            listOf("soon-video" to "b1828cb8bba279a8b179e045fc1aa2951c49c245050d5d552b1f17f368faf86a"),
            ClassImageUpload.picturesOf(UiIconKind.COMING_SOON).map { it.code to it.sha256 },
        )
        assertEquals(ImageFormat.MP4, ClassImageUpload.picturesOf(UiIconKind.COMING_SOON).single().format)
        val rows = dsl.fetchValues("select code from ui_icons where kind = 'coming-soon'").toSet()
        assertEquals(setOf("soon-video", "soon-poster"), rows)
        assertEquals(rows, UiIconKind.COMING_SOON.codes.toSet())
    }

    @Test
    fun `the sprite pictures the upload knows are the rows of the migration`() {
        assertEquals(UiIconKind.SPRITE.codes, ClassImageUpload.picturesOf(UiIconKind.SPRITE).map { it.code })
        val rows = dsl.fetchValues("select code from ui_icons where kind = 'sprite' order by code").toSet()
        assertEquals(UiIconKind.SPRITE.codes.toSet(), rows)
    }
}
