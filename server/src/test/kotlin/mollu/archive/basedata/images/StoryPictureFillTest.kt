package mollu.archive.basedata.images

import com.twelvemonkeys.imageio.plugins.webp.WebPImageReaderSpi
import mollu.archive.assets.AssetPrefixes
import mollu.archive.assets.JpegSegments
import mollu.archive.assets.LocalFolderAssetStore
import mollu.archive.assets.StoryPicture
import mollu.archive.assets.StoryPictureKind
import mollu.archive.assets.StoryPictureUpload
import mollu.archive.assets.TestPng
import mollu.archive.basedata.BaseDataCli
import mollu.archive.basedata.BaseDataCommand
import mollu.archive.basedata.BaseDataDbTest
import mollu.archive.jooq.tables.records.StoryPicturesRecord
import mollu.archive.jooq.tables.references.STORY_PICTURES
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows
import org.junit.jupiter.api.io.TempDir
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.dao.DataIntegrityViolationException
import java.awt.image.BufferedImage
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.nio.file.Path
import java.security.MessageDigest
import java.util.HexFormat
import javax.imageio.ImageIO
import javax.imageio.stream.MemoryCacheImageInputStream
import kotlin.io.path.deleteExisting
import kotlin.io.path.writeBytes
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

/**
 * The main story chapter key art in two steps (spec 6.2 `story_pictures`, 11.1 "Main story chapter
 * key art"): the upload from a made-up local folder (pictures drawn here, no notice image) into a
 * temporary local folder store, then the server fill against the test database. The names and notice
 * addresses are made up too.
 */
class StoryPictureFillTest : BaseDataDbTest() {
    @Autowired
    lateinit var filler: StoryPictureFiller

    @TempDir
    lateinit var root: Path

    @TempDir
    lateinit var folder: Path

    lateinit var store: LocalFolderAssetStore

    private val lines = mutableListOf<String>()

    @BeforeEach
    fun emptyTable() {
        store = LocalFolderAssetStore(root)
        lines.clear()
        dsl.execute("truncate table story_pictures")
    }

    private fun sha256(bytes: ByteArray) = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes))

    /** A made-up 16:9 picture, [variant] changing its colours, as [format] ("png" or "jpg"). */
    private fun picture(
        format: String,
        variant: Int = 0,
        width: Int = 320,
    ): ByteArray {
        val height = width * 9 / 16
        val image = BufferedImage(width, height, BufferedImage.TYPE_INT_RGB)
        for (y in 0 until height) for (x in 0 until width) image.setRGB(x, y, (x shl 16) or (y shl 8) or variant)
        return ByteArrayOutputStream().also { ImageIO.write(image, format, it) }.toByteArray()
    }

    private fun upload(pictures: List<StoryPicture>) =
        StoryPictureUpload.run(StoryPictureKind.MAIN_CHAPTER, folder, store, { lines += it }, pictures)

    private fun row(name: String): StoryPicturesRecord? =
        dsl.selectFrom(STORY_PICTURES).where(STORY_PICTURES.NAME.eq(name)).fetchOne()

    private fun webpSize(bytes: ByteArray): List<Int> {
        val reader = WebPImageReaderSpi().createReaderInstance(null)
        reader.input = MemoryCacheImageInputStream(ByteArrayInputStream(bytes))
        return listOf(reader.getWidth(0), reader.getHeight(0))
    }

    @Test
    fun `the home's chapter key art is pinned by name with the uploaded file's SHA-256`() {
        assertEquals(
            mapOf(
                "kr-p2-vol2-odysseia-c1-second" to "ab824eb06f332099d2f7165b8e22711063fbc3f9649526f97616f35a5f7dceff",
                "jp-p2-ex-lore-c3" to "418ce084ab29616e5d92d553b9788e308b1bdaf5c9c1c7768162e68b9918af53",
            ),
            StoryPictureKind.MAIN_CHAPTER.pictures.associate { it.name to it.sha256 },
        )
    }

    @Test
    fun `a PNG and a JPEG source become WebP under stories-main-chapter, and the fill records them with the notice`() {
        val png = picture("png", 1)
        val jpg = picture("jpg", 2, width = 2000)
        folder.resolve("kr-p2-vol2-test-c1-first.png").writeBytes(png)
        folder.resolve("jp-p1-vol4-test-c3.jpg").writeBytes(jpg)
        val krNotice = "https://forum.nexon.com/bluearchive/board_view?thread=1"
        val jpNotice = "https://bluearchive.jp/news/newsJump/1"
        val pictures =
            listOf(
                StoryPicture(StoryPictureKind.MAIN_CHAPTER, "kr-p2-vol2-test-c1-first", sha256(png), krNotice),
                StoryPicture(StoryPictureKind.MAIN_CHAPTER, "jp-p1-vol4-test-c3", sha256(jpg), jpNotice),
            )

        assertEquals(0, upload(pictures), lines.toString())

        val keys = store.list(AssetPrefixes.STORY_MAIN_CHAPTER).sorted()
        // The key carries the first 12 hex digits of the uploaded file's SHA-256, the pin.
        assertEquals(
            listOf(
                "stories/main-chapter/jp-p1-vol4-test-c3-${sha256(jpg).take(12)}.webp",
                "stories/main-chapter/kr-p2-vol2-test-c1-first-${sha256(png).take(12)}.webp",
            ),
            keys,
        )
        // Never scaled up; a wider one is scaled to 1600px wide.
        assertEquals(listOf(320, 180), webpSize(store.read(keys[1])!!))
        assertEquals(listOf(1600, 900), webpSize(store.read(keys[0])!!))

        val result = filler.run(StoryPictureKind.MAIN_CHAPTER, store, pictures)

        assertEquals(listOf(0, 2, 0), listOf(result.exitCode, result.filled, result.failed), result.toString())
        val kr = assertNotNull(row("kr-p2-vol2-test-c1-first"))
        assertEquals(
            listOf<Any?>("main_chapter", keys[1], krNotice, false),
            listOf(kr.kind, kr.storageKey, kr.sourceUrl, kr.takenDown),
        )
        assertEquals(jpNotice, row("jp-p1-vol4-test-c3")!!.sourceUrl)
        assertEquals(2, filler.run(StoryPictureKind.MAIN_CHAPTER, store, pictures).unchanged)

        // Uploading the same files again keeps both keys.
        lines.clear()
        assertEquals(0, upload(pictures))
        assertEquals(2, lines.count { "is kept" in it }, lines.toString())

        assertEquals(BaseDataCommand.FILL_STORY_MAIN_CHAPTER, BaseDataCli.parse(arrayOf("fill-story-main-chapter")))
        assertEquals(StoryPictureKind.MAIN_CHAPTER, StoryPictureKind.of("main_chapter"))
    }

    @Test
    fun `an uploaded key is kept even when the WebP made from the same source now differs`() {
        val png = picture("png", 3)
        folder.resolve("kr-p2-vol2-test-c2.png").writeBytes(png)
        val pictures =
            listOf(
                StoryPicture(
                    StoryPictureKind.MAIN_CHAPTER,
                    "kr-p2-vol2-test-c2",
                    sha256(png),
                    "https://forum.nexon.com/bluearchive/board_view?thread=2",
                ),
            )
        assertEquals(0, upload(pictures), lines.toString())
        val key = store.list(AssetPrefixes.STORY_MAIN_CHAPTER).single()
        // What an older encoder made from the same source: the key is served as immutable, so it stays.
        val earlier = store.read(key)!! + byteArrayOf(0)
        store.put(key, earlier, "image/webp")

        lines.clear()
        assertEquals(0, upload(pictures), lines.toString())

        assertTrue(store.read(key)!!.contentEquals(earlier))
        assertTrue(lines.any { "$key is kept" in it }, lines.toString())
    }

    @Test
    fun `the upload refuses a pin mismatch, metadata, both formats or a missing file, and writes nothing`() {
        val png = picture("png", 1)
        val name = "kr-p2-vol2-test-c1"
        val pictures =
            listOf(StoryPicture(StoryPictureKind.MAIN_CHAPTER, name, sha256(png), "https://example.com/notice"))

        // Another file than the pinned one.
        folder.resolve("$name.png").writeBytes(picture("png", 9))
        assertEquals(1, upload(pictures))
        assertTrue(lines.single().contains("$name.png was changed"), lines.toString())
        assertEquals(emptyList(), store.list(AssetPrefixes.STORY_MAIN_CHAPTER))

        // A PNG with a text chunk.
        folder.resolve("$name.png").writeBytes(TestPng.bytes(4, listOf("tEXt" to "a\u0000b".toByteArray())))
        lines.clear()
        assertEquals(1, upload(pictures))
        assertTrue(lines.single().contains("not allowed"), lines.toString())

        // Both a PNG and a JPEG of one name.
        folder.resolve("$name.png").writeBytes(png)
        folder.resolve("$name.jpg").writeBytes(picture("jpg"))
        lines.clear()
        assertEquals(1, upload(pictures))
        assertTrue(lines.single().contains("both"), lines.toString())

        // A JPEG with Exif or a comment, pinned as it is: refused for its metadata, not its hash.
        folder.resolve("$name.png").deleteExisting()
        for (segment in listOf(app1Exif(), comment())) {
            val jpg = withSegment(picture("jpg"), segment)
            folder.resolve("$name.jpg").writeBytes(jpg)
            val pinned = listOf(StoryPicture(StoryPictureKind.MAIN_CHAPTER, name, sha256(jpg), "https://example.com/n"))
            lines.clear()
            assertEquals(1, upload(pinned))
            assertTrue(lines.single().contains("not allowed"), lines.toString())
        }

        // Neither file.
        folder.resolve("$name.jpg").deleteExisting()
        lines.clear()
        assertEquals(1, upload(pictures))
        assertTrue(lines.single().contains("$name.png or $name.jpg is missing"), lines.toString())
        assertEquals(emptyList(), store.list(AssetPrefixes.STORY_MAIN_CHAPTER))
    }

    /** Main story plan 3: a prologue is chapter 0, in the name and in V61's check (V90). */
    @Test
    fun `a prologue's picture is named c0, and the table takes that name only`() {
        fun stored(name: String) =
            try {
                dsl.execute(
                    "insert into story_pictures (name, kind, created_at, updated_at) values (?, 'main_chapter', now(), now())",
                    name,
                )
                true
            } catch (_: DataIntegrityViolationException) {
                false
            }
        val names =
            listOf("jp-p1-prologue-c0", "kr-p2-prologue-c0-first", "kr-p2-vol1-test-c10", "kr-p2-x-c00", "kr-p2-x-c01")
        assertEquals(listOf(true, true, true, false, false), names.map { StoryPicture.NAME.matches(it) })
        assertEquals(listOf(true, true, true, false, false), names.map(::stored))
    }

    @Test
    fun `the JPEG check keeps the picture and colour segments and refuses the rest`() {
        val jpg = picture("jpg")
        assertNull(JpegSegments.problem(jpg))
        assertTrue(JpegSegments.problem(withSegment(jpg, app1Exif()))!!.contains("APP1"))
        assertTrue(JpegSegments.problem(withSegment(jpg, comment()))!!.contains("COM"))
        assertTrue(JpegSegments.problem(jpg + byteArrayOf(1, 2, 3))!!.contains("after"))
        assertTrue(JpegSegments.problem(jpg.copyOf(jpg.size - 2))!!.contains("EOI"))
        assertTrue(JpegSegments.problem(TestPng.bytes())!!.contains("not a JPEG"))
    }

    @Test
    fun `a wrong object, two objects, a name the code does not know or a taken down row are not recorded`() {
        val png = picture("png", 1)
        val name = "kr-p2-vol2-test-c1"
        val pin = StoryPicture(StoryPictureKind.MAIN_CHAPTER, name, sha256(png), "https://example.com/notice")
        folder.resolve("$name.png").writeBytes(png)
        assertEquals(0, upload(listOf(pin)), lines.toString())
        val webp = store.list(AssetPrefixes.STORY_MAIN_CHAPTER).single()
        val bytes = store.read(webp)!!

        // A key whose hash is not the pin's.
        store.delete(webp)
        store.put("stories/main-chapter/$name-000000000000.webp", bytes, "image/webp")
        val wrong = filler.run(StoryPictureKind.MAIN_CHAPTER, store, listOf(pin))
        assertEquals(listOf(2, 0), listOf(wrong.exitCode, wrong.filled), wrong.toString())
        assertNull(row(name))

        // Two objects of one name.
        store.put(webp, bytes, "image/webp")
        val two = filler.run(StoryPictureKind.MAIN_CHAPTER, store, listOf(pin))
        assertEquals(StudentIconFailureReason.AMBIGUOUS_FILE, two.failures.single().reason)
        store.delete("stories/main-chapter/$name-000000000000.webp")

        // A name the code does not pin.
        val unknown = filler.run(StoryPictureKind.MAIN_CHAPTER, store, emptyList())
        assertEquals(StudentIconFailureReason.SOURCE_NOT_ALLOWED, unknown.failures.single().reason)

        // A taken down row is never written; a takedown flag on the prefix stops the run.
        dsl.execute(
            "insert into story_pictures (name, kind, taken_down, created_at, updated_at) " +
                "values ('$name', 'main_chapter', true, now(), now())",
        )
        val down = filler.run(StoryPictureKind.MAIN_CHAPTER, store, listOf(pin))
        assertEquals(listOf(0, 1), listOf(down.filled, down.takenDown), down.toString())
        assertNull(row(name)!!.storageKey)
        dsl.execute(
            "insert into operation_flags (flag, scope, note, set_at) values " +
                "('assets_taken_down', 'stories/main-chapter/', 'test', now())",
        )
        assertEquals(1, filler.run(StoryPictureKind.MAIN_CHAPTER, store, listOf(pin)).exitCode)
    }

    @Test
    fun `a picture name follows the chapter pattern and needs an https notice`() {
        val sha = "0".repeat(64)
        val ok =
            StoryPicture(StoryPictureKind.MAIN_CHAPTER, "kr-p2-vol2-odysseia-c1-first", sha, "https://example.com/")
        assertEquals("stories/main-chapter/kr-p2-vol2-odysseia-c1-first-000000000000.webp", ok.key)
        for (bad in listOf("kr-p2-vol2", "us-p1-vol1-c1", "kr-p0-vol1-c1", "kr-p1-Vol1-c1", "kr-p1-vol1-c1-middle")) {
            assertThrows<IllegalArgumentException>(bad) {
                StoryPicture(StoryPictureKind.MAIN_CHAPTER, bad, sha, "https://example.com/")
            }
        }
        assertThrows<IllegalArgumentException> {
            StoryPicture(StoryPictureKind.MAIN_CHAPTER, "kr-p1-vol1-c1", sha, "http://example.com/")
        }
    }

    /** [jpeg] with [segment] right after its SOI marker. */
    private fun withSegment(
        jpeg: ByteArray,
        segment: ByteArray,
    ): ByteArray = jpeg.copyOfRange(0, 2) + segment + jpeg.copyOfRange(2, jpeg.size)

    private fun app1Exif(): ByteArray = segment(0xE1, "Exif\u0000\u0000made-up".toByteArray(Charsets.US_ASCII))

    private fun comment(): ByteArray = segment(0xFE, "made-up comment".toByteArray(Charsets.US_ASCII))

    private fun segment(
        marker: Int,
        data: ByteArray,
    ): ByteArray {
        val length = data.size + 2
        return byteArrayOf(0xFF.toByte(), marker.toByte(), (length shr 8).toByte(), length.toByte()) + data
    }
}
