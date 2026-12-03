package mollu.archive.basedata.images

import mollu.archive.assets.AssetKeys
import mollu.archive.assets.AssetPrefixes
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
        assertEquals(emptyMap(), store.metadata(special))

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

    @Test
    fun `the sprite pictures the upload knows are the rows of the migration`() {
        assertEquals(UiIconKind.SPRITE.codes, ClassImageUpload.picturesOf(UiIconKind.SPRITE).map { it.code })
        val rows = dsl.fetchValues("select code from ui_icons where kind = 'sprite' order by code").toSet()
        assertEquals(UiIconKind.SPRITE.codes.toSet(), rows)
    }
}
