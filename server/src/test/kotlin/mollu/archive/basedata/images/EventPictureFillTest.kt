package mollu.archive.basedata.images

import com.twelvemonkeys.imageio.plugins.webp.WebPImageReaderSpi
import mollu.archive.assets.AssetKeys
import mollu.archive.assets.AssetPrefixes
import mollu.archive.assets.ClassImageUpload
import mollu.archive.assets.EventMainPicture
import mollu.archive.assets.EventPicture
import mollu.archive.assets.EventPictureHashes
import mollu.archive.assets.EventPictureKind
import mollu.archive.assets.EventPictureUpload
import mollu.archive.assets.LocalFolderAssetStore
import mollu.archive.assets.TestPng
import mollu.archive.assets.TestWebp
import mollu.archive.basedata.BaseDataCli
import mollu.archive.basedata.BaseDataCommand
import mollu.archive.basedata.BaseDataDbTest
import mollu.archive.jooq.tables.records.EventPicturesRecord
import mollu.archive.jooq.tables.references.EVENT_PICTURES
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows
import org.junit.jupiter.api.io.TempDir
import org.springframework.beans.factory.annotation.Autowired
import java.awt.image.BufferedImage
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.nio.file.Path
import java.security.MessageDigest
import java.util.HexFormat
import java.util.zip.CRC32
import javax.imageio.ImageIO
import javax.imageio.stream.MemoryCacheImageInputStream
import kotlin.io.path.deleteExisting
import kotlin.io.path.writeBytes
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

/**
 * The 미래시 event pictures in two steps (spec 6.2 `event_pictures`, 11.1): the upload from a
 * made-up local folder (tiny PNG files, no game image) into a temporary local folder store, then the
 * server fill against the test database. The event IDs are made up too; the rows need no
 * `game_events` row.
 */
class EventPictureFillTest : BaseDataDbTest() {
    @Autowired
    lateinit var filler: EventPictureFiller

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
        dsl.execute("truncate table event_pictures")
    }

    /**
     * The made-up folder: each picture as `<event ID>.png` (with one unrelated file), and the pictures,
     * pinned by what the upload stores (a banner's WebP).
     */
    private fun folder(
        kind: EventPictureKind,
        vararg eventIds: Int,
    ): List<EventPicture> {
        folder.resolve("other.png").writeBytes(TestPng.bytes(9))
        return eventIds.mapIndexed { index, eventId ->
            val bytes = TestPng.bytes(index + 20)
            val picture = EventPicture(kind, eventId, sha256(kind.convert?.invoke(bytes) ?: bytes))
            folder.resolve(picture.fileName).writeBytes(bytes)
            picture
        }
    }

    private fun sha256(bytes: ByteArray) = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes))

    private fun upload(
        kind: EventPictureKind,
        pictures: List<EventPicture>,
    ) = EventPictureUpload.run(kind, folder, store, { lines += it }, pictures)

    private fun row(
        eventId: Int,
        kind: EventPictureKind,
    ): EventPicturesRecord? =
        dsl
            .selectFrom(EVENT_PICTURES)
            .where(EVENT_PICTURES.EVENT_ID.eq(eventId), EVENT_PICTURES.KIND.eq(kind.value))
            .fetchOne()

    @Test
    fun `a banner goes under events-banner and the fill makes the event's banner row`() {
        val pictures = folder(EventPictureKind.BANNER, 801, 844)
        assertEquals(0, upload(EventPictureKind.BANNER, pictures), lines.toString())
        val keys = store.list(AssetPrefixes.EVENT_BANNER).sorted()
        assertEquals(listOf("events/banner/801-", "events/banner/844-"), keys.map { it.substringBeforeLast('-') + "-" })
        assertTrue(keys.all { AssetKeys.matchesContent(it, store.read(it)!!) }, keys.toString())
        assertEquals(emptyList(), store.list(AssetPrefixes.EVENT_ENTER))

        val result = filler.run(EventPictureKind.BANNER, store, pictures)

        assertEquals(listOf(0, 2, 0), listOf(result.exitCode, result.filled, result.noSource), result.toString())
        for (eventId in listOf(801, 844)) {
            val row = assertNotNull(row(eventId, EventPictureKind.BANNER))
            assertTrue(Regex("^events/banner/$eventId-[0-9a-f]{12}\\.webp$").matches(row.storageKey!!), row.storageKey)
            assertEquals(ClassImageUpload.RECORDED_SOURCE, row.sourceUrl)
            assertEquals(ClassImageUpload.RECORDED_SOURCE, row.copiedFrom)
            assertFalse(row.takenDown!!)
            assertNotNull(row.createdAt)
            assertNull(row(eventId, EventPictureKind.ENTER), "the round picture is another row")
        }
        assertEquals(2, filler.run(EventPictureKind.BANNER, store, pictures).unchanged)

        // Uploading the same files again writes nothing new.
        lines.clear()
        assertEquals(0, upload(EventPictureKind.BANNER, pictures))
        assertEquals(2, lines.count { "already in" in it }, lines.toString())
    }

    @Test
    fun `a round picture goes under events-enter, and an event the code knows without an object is left alone`() {
        val pictures = folder(EventPictureKind.ENTER, 701, 862)
        assertEquals(0, upload(EventPictureKind.ENTER, pictures.take(1)), lines.toString())
        assertEquals(
            listOf("events/enter/701"),
            store.list(AssetPrefixes.EVENT_ENTER).map { it.substringBeforeLast('-') },
        )
        // A round picture is stored as WebP (banner WebP plan, 6).
        assertTrue(store.list(AssetPrefixes.EVENT_ENTER).single().endsWith(".webp"))

        val result = filler.run(EventPictureKind.ENTER, store, pictures)

        assertEquals(listOf(0, 1, 1), listOf(result.exitCode, result.filled, result.noSource), result.toString())
        assertTrue(row(701, EventPictureKind.ENTER)!!.storageKey!!.startsWith("events/enter/701-"))
        assertNull(row(862, EventPictureKind.ENTER))
        assertNull(row(701, EventPictureKind.BANNER))
    }

    @Test
    fun `a title logo goes under events-logo unchanged and the fill makes its row`() {
        val pictures = folder(EventPictureKind.LOGO, 861)
        assertEquals(0, upload(EventPictureKind.LOGO, pictures), lines.toString())
        val key = store.list(AssetPrefixes.EVENT_LOGO).single()
        assertTrue(Regex("^events/logo/861-[0-9a-f]{12}\\.png$").matches(key), key)
        assertTrue(store.read(key)!!.contentEquals(TestPng.bytes(20)), "served unchanged")

        val result = filler.run(EventPictureKind.LOGO, store, pictures)

        assertEquals(listOf(0, 1), listOf(result.exitCode, result.filled), result.toString())
        assertEquals(key, row(861, EventPictureKind.LOGO)!!.storageKey)
        assertNull(row(861, EventPictureKind.BANNER))
    }

    @Test
    fun `a main picture is scaled to a 1600px wide WebP under events-main and the fill records it`() {
        // A made-up 2048x1439 picture the size of a main picture: a gradient, no game image.
        val image = BufferedImage(2048, 1439, BufferedImage.TYPE_INT_RGB)
        for (y in 0 until 1439) for (x in 0 until 2048) image.setRGB(x, y, (x / 8 shl 16) or (y / 6 shl 8) or 0x40)
        val png = ByteArrayOutputStream().also { ImageIO.write(image, "png", it) }.toByteArray()
        folder.resolve("861.png").writeBytes(png)
        val webp = EventMainPicture.webp(png)
        val pictures = listOf(EventPicture(EventPictureKind.MAIN, 861, sha256(webp)))

        assertEquals(0, upload(EventPictureKind.MAIN, pictures), lines.toString())

        val key = store.list(AssetPrefixes.EVENT_MAIN).single()
        assertTrue(Regex("^events/main/861-[0-9a-f]{12}\\.webp$").matches(key), key)
        val stored = store.read(key)!!
        assertTrue(stored.contentEquals(webp), "the same bytes every run")
        assertTrue(stored.size < 1024 * 1024, "${stored.size} bytes")
        val reader = WebPImageReaderSpi().createReaderInstance(null)
        reader.input = MemoryCacheImageInputStream(ByteArrayInputStream(stored))
        assertEquals(listOf(1600, 1124), listOf(reader.getWidth(0), reader.getHeight(0)))
        // The scaled picture is the same gradient: red x / 8 and green y / 6 at the source position
        // (x * 1.28, y * 1.28), blue 0x40, within what lossy WebP moves a pixel.
        val decoded = reader.read(0)
        for ((x, y) in listOf(100 to 100, 800 to 562, 1500 to 1000)) {
            val rgb = decoded.getRGB(x, y)
            val expected = listOf((x + 0.5) * 1.28 / 8, (y + 0.5) * 2048.0 / 1600 / 6, 64.0)
            val actual = listOf(rgb shr 16 and 0xFF, rgb shr 8 and 0xFF, rgb and 0xFF)
            for (i in 0..2) {
                assertTrue(
                    kotlin.math.abs(actual[i] - expected[i]) <= 6,
                    "($x, $y): $actual, expected $expected",
                )
            }
        }

        val result = filler.run(EventPictureKind.MAIN, store, pictures)

        assertEquals(listOf(0, 1), listOf(result.exitCode, result.filled), result.toString())
        assertEquals(key, row(861, EventPictureKind.MAIN)!!.storageKey)
        // Uploading the same file again writes nothing new.
        lines.clear()
        assertEquals(0, upload(EventPictureKind.MAIN, pictures))
        assertEquals(1, lines.count { "already in" in it }, lines.toString())
    }

    @Test
    fun `a kind without a known picture uploads nothing and fails`() {
        assertEquals(1, upload(EventPictureKind.MAIN, emptyList()), lines.toString())
        assertTrue(lines.single().contains("no known picture"), lines.toString())
        assertEquals(emptyList(), store.list(AssetPrefixes.EVENT_MAIN))
    }

    @Test
    fun `key art is scaled to a 1600px wide WebP under events-key-art, with the notice as its source`() {
        // A made-up 1920x1080 picture, no notice image.
        val image = BufferedImage(1920, 1080, BufferedImage.TYPE_INT_RGB)
        for (y in 0 until 1080) for (x in 0 until 1920) image.setRGB(x, y, (x / 8 shl 16) or (y / 5 shl 8) or 0x40)
        val png = ByteArrayOutputStream().also { ImageIO.write(image, "png", it) }.toByteArray()
        folder.resolve("861.png").writeBytes(png)
        val webp = EventMainPicture.webp(png)
        val notice = "https://forum.nexon.com/bluearchive/board_view?thread=1"
        val pictures = listOf(EventPicture(EventPictureKind.KEY_ART, 861, sha256(webp), notice))

        assertEquals(0, upload(EventPictureKind.KEY_ART, pictures), lines.toString())

        val key = store.list(AssetPrefixes.EVENT_KEY_ART).single()
        assertTrue(Regex("^events/key-art/861-[0-9a-f]{12}\\.webp$").matches(key), key)
        assertTrue(store.read(key)!!.contentEquals(webp))
        val reader = WebPImageReaderSpi().createReaderInstance(null)
        reader.input = MemoryCacheImageInputStream(ByteArrayInputStream(webp))
        assertEquals(listOf(1600, 900), listOf(reader.getWidth(0), reader.getHeight(0)))

        val result = filler.run(EventPictureKind.KEY_ART, store, pictures)

        assertEquals(listOf(0, 1), listOf(result.exitCode, result.filled), result.toString())
        val row = row(861, EventPictureKind.KEY_ART)!!
        assertEquals(key, row.storageKey)
        assertEquals(notice, row.sourceUrl)
        assertEquals(ClassImageUpload.RECORDED_SOURCE, row.copiedFrom)
        assertEquals(1, filler.run(EventPictureKind.KEY_ART, store, pictures).unchanged)
        assertEquals(BaseDataCommand.FILL_EVENT_KEY_ART, BaseDataCli.parse(arrayOf("fill-event-key-art")))
        assertEquals(EventPictureKind.KEY_ART, EventPictureKind.of("key_art"))
        // Only key art carries a notice address, and it must have one.
        assertThrows<IllegalArgumentException> { EventPicture(EventPictureKind.KEY_ART, 861, sha256(webp)) }
        assertThrows<IllegalArgumentException> { EventPicture(EventPictureKind.MAIN, 861, sha256(webp), notice) }
    }

    @Test
    fun `a main picture is refused before decoding when it states too many pixels, and a thin one keeps a row`() {
        // A PNG header that states 100000x100000 pixels, with no pixel data.
        val huge = png(100_000, 100_000)
        val error = assertThrows<java.io.IOException> { EventMainPicture.webp(huge) }
        assertTrue(error.message!!.contains("pixels"), error.message)
        // 4000x1 scales to 1600x1, not 1600x0.
        val thin = BufferedImage(4000, 1, BufferedImage.TYPE_INT_RGB)
        val bytes = ByteArrayOutputStream().also { ImageIO.write(thin, "png", it) }.toByteArray()
        val reader = WebPImageReaderSpi().createReaderInstance(null)
        reader.input = MemoryCacheImageInputStream(ByteArrayInputStream(EventMainPicture.webp(bytes)))
        assertEquals(listOf(1600, 1), listOf(reader.getWidth(0), reader.getHeight(0)))
    }

    /** A PNG signature, an IHDR stating [width]x[height] RGB, and IEND. */
    private fun png(
        width: Int,
        height: Int,
    ): ByteArray {
        val out = ByteArrayOutputStream()
        out.write(byteArrayOf(0x89.toByte(), 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A))

        fun chunk(
            type: String,
            data: ByteArray,
        ) {
            out.write(
                java.nio.ByteBuffer
                    .allocate(4)
                    .putInt(data.size)
                    .array(),
            )
            val body = type.toByteArray() + data
            out.write(body)
            out.write(
                java.nio.ByteBuffer
                    .allocate(4)
                    .putInt(CRC32().also { it.update(body) }.value.toInt())
                    .array(),
            )
        }
        chunk(
            "IHDR",
            java.nio.ByteBuffer
                .allocate(13)
                .putInt(width)
                .putInt(height)
                .put(8)
                .put(2)
                .put(0)
                .put(0)
                .put(0)
                .array(),
        )
        chunk("IEND", ByteArray(0))
        return out.toByteArray()
    }

    @Test
    fun `the upload refuses a changed, too large or missing file and writes nothing`() {
        val pictures = folder(EventPictureKind.BANNER, 801, 802)
        folder.resolve("802.png").writeBytes(TestPng.bytes(3))

        assertEquals(1, upload(EventPictureKind.BANNER, pictures))
        assertTrue(lines.single().contains("802.png was changed"), lines.toString())
        assertEquals(emptyList(), store.list(AssetPrefixes.EVENT_BANNER))

        folder.resolve("801.png").writeBytes(ByteArray(EventPictureKind.MAX_BYTES.toBytes().toInt() + 1))
        lines.clear()
        assertEquals(1, upload(EventPictureKind.BANNER, pictures))
        assertTrue(lines.single().contains("larger than"), lines.toString())

        folder.resolve("801.png").deleteExisting()
        lines.clear()
        assertEquals(1, upload(EventPictureKind.BANNER, pictures))
        assertTrue(lines.single().contains("801.png is missing"), lines.toString())

        // A PNG with a text chunk is refused too.
        val chunked = TestPng.bytes(4, listOf("tEXt" to "a\u0000b".toByteArray()))
        folder.resolve("801.png").writeBytes(chunked)
        lines.clear()
        assertEquals(
            1,
            upload(EventPictureKind.BANNER, listOf(EventPicture(EventPictureKind.BANNER, 801, sha256(chunked)))),
        )
        assertTrue(lines.single().contains("tEXt"), lines.toString())
        assertEquals(emptyList(), store.list(AssetPrefixes.EVENT_BANNER))
    }

    @Test
    fun `a wrong object, two objects or an event the code does not know are not recorded`() {
        val pictures = folder(EventPictureKind.BANNER, 801, 802)
        upload(EventPictureKind.BANNER, pictures.take(1))
        store.put("events/banner/802-000000000000.webp", TestWebp.bytes(3), "image/webp")
        store.put(webpKey("803", 4), TestWebp.bytes(4), "image/webp")
        store.put(webpKey("801", 5), TestWebp.bytes(5), "image/webp")
        // Not an event picture's name: ignored.
        store.put(
            AssetKeys.uiIcon(AssetPrefixes.EVENT_BANNER, "event", TestPng.bytes(6)),
            TestPng.bytes(6),
            "image/png",
        )
        store.put(
            AssetKeys.uiIcon(AssetPrefixes.EVENT_BANNER, "60000", TestPng.bytes(7)),
            TestPng.bytes(7),
            "image/png",
        )

        val result = filler.run(EventPictureKind.BANNER, store, pictures)

        assertEquals(2, result.exitCode, result.toString())
        assertEquals(
            mapOf(
                801 to StudentIconFailureReason.AMBIGUOUS_FILE,
                802 to StudentIconFailureReason.CONTENT_MISMATCH,
                803 to StudentIconFailureReason.SOURCE_NOT_ALLOWED,
            ),
            result.failures.associate { it.eventId to it.reason },
        )
        assertEquals(0, dsl.fetchCount(EVENT_PICTURES))
    }

    private fun webpKey(
        name: String,
        variant: Int,
    ) = AssetKeys.uiIcon(AssetPrefixes.EVENT_BANNER, name, TestWebp.bytes(variant), "webp")

    @Test
    fun `the old png beside the webp does not stop the fill, which moves the row to the webp`() {
        val pictures = folder(EventPictureKind.BANNER, 801)
        val old = AssetKeys.uiIcon(AssetPrefixes.EVENT_BANNER, "801", TestPng.bytes(20))
        store.put(old, TestPng.bytes(20), "image/png")
        dsl.execute(
            "insert into event_pictures (event_id, kind, storage_key, created_at, updated_at) " +
                "values (801, 'banner', '$old', now(), now())",
        )
        assertEquals(0, upload(EventPictureKind.BANNER, pictures), lines.toString())
        val webp = pictures.single().key(EventMainPicture.banner(TestPng.bytes(20)))
        assertEquals(listOf(old, webp).sorted(), store.list(AssetPrefixes.EVENT_BANNER).sorted())

        val result = filler.run(EventPictureKind.BANNER, store, pictures)

        assertEquals(listOf(0, 1), listOf(result.exitCode, result.filled), result.toString())
        assertEquals(webp, row(801, EventPictureKind.BANNER)!!.storageKey)
        assertTrue(old.endsWith(".png") && webp.endsWith(".webp"))
    }

    @Test
    fun `a takedown stops the fill, and a taken down row is never written`() {
        val banners = folder(EventPictureKind.BANNER, 801, 802)
        upload(EventPictureKind.BANNER, banners)
        // Taken down before it was ever filled: a row without a key.
        dsl.execute(
            "insert into event_pictures (event_id, kind, taken_down, created_at, updated_at) " +
                "values (802, 'banner', true, now(), now())",
        )

        val result = filler.run(EventPictureKind.BANNER, store, banners)
        assertEquals(listOf(0, 1, 1), listOf(result.exitCode, result.filled, result.takenDown), result.toString())
        assertNull(row(802, EventPictureKind.BANNER)!!.storageKey)

        // A flag on the banner prefix stops that fill only; the round pictures' prefix is another one.
        val enter = folder(EventPictureKind.ENTER, 801)
        upload(EventPictureKind.ENTER, enter)
        dsl.execute(
            "insert into operation_flags (flag, scope, note, set_at) " +
                "values ('assets_taken_down', 'events/banner/', 'test', now())",
        )
        val stopped = filler.run(EventPictureKind.BANNER, store, banners)
        assertEquals(1, stopped.exitCode)
        assertTrue("taken down" in stopped.error!!, stopped.error)
        assertEquals(0, filler.run(EventPictureKind.ENTER, store, enter).exitCode)

        dsl.execute(
            "insert into operation_flags (flag, scope, note, set_at) values ('assets_taken_down', 'events/', 'test', now())",
        )
        assertEquals(1, filler.run(EventPictureKind.ENTER, store, enter).exitCode)
    }

    @Test
    fun `the two fills are commands, and the keys keep the kinds and events apart`() {
        assertEquals(BaseDataCommand.FILL_EVENT_BANNERS, BaseDataCli.parse(arrayOf("fill-event-banners")))
        assertEquals(BaseDataCommand.FILL_EVENT_ENTER, BaseDataCli.parse(arrayOf("fill-event-enter")))
        assertEquals(setOf("image/png", "image/webp"), AssetPrefixes.contentTypes[AssetPrefixes.EVENT_BANNER])
        assertEquals(setOf("image/png", "image/webp"), AssetPrefixes.contentTypes[AssetPrefixes.EVENT_ENTER])
        assertEquals(AssetPrefixes.EVENT_ENTER, AssetPrefixes.prefixOf("events/enter/861-0123456789ab.png"))
        assertEquals(AssetPrefixes.EVENT_LOGO, AssetPrefixes.prefixOf("events/logo/861-0123456789ab.png"))
        assertEquals(AssetPrefixes.EVENT_MAIN, AssetPrefixes.prefixOf("events/main/861-0123456789ab.webp"))
        assertEquals(setOf("image/png"), AssetPrefixes.contentTypes[AssetPrefixes.EVENT_LOGO])
        assertEquals(setOf("image/webp"), AssetPrefixes.contentTypes[AssetPrefixes.EVENT_MAIN])
        assertEquals(BaseDataCommand.FILL_EVENT_MAIN, BaseDataCli.parse(arrayOf("fill-event-main")))
        assertEquals(BaseDataCommand.FILL_EVENT_LOGO, BaseDataCli.parse(arrayOf("fill-event-logo")))
        assertEquals(EventPictureKind.BANNER, EventPictureKind.of("banner"))
        assertEquals(EventPictureKind.LOGO, EventPictureKind.of("logo"))
        assertNull(EventPictureKind.of("poster"))

        val main = EventPicture(EventPictureKind.MAIN, 861, "0".repeat(64))
        val mainKey = main.key(TestPng.bytes(1))
        assertTrue(Regex("^events/main/861-[0-9a-f]{12}\\.webp$").matches(mainKey), mainKey)
        assertTrue(main.isFile(mainKey))
        assertFalse(main.isFile(mainKey.replace(".webp", ".png")))
        assertEquals(861, EventPicture.eventIdOf(EventPictureKind.MAIN, mainKey))
        assertNull(EventPicture.eventIdOf(EventPictureKind.MAIN, mainKey.replace(".webp", ".png")))
        assertEquals("861.png", main.fileName)

        val banner = EventPicture(EventPictureKind.BANNER, 861, "0".repeat(64))
        val key = banner.key(TestPng.bytes(1))
        assertTrue(Regex("^events/banner/861-[0-9a-f]{12}\\.webp$").matches(key), key)
        assertTrue(banner.isFile(key))
        assertFalse(banner.isFile(key.replace(".webp", ".png")))
        assertNull(EventPicture.eventIdOf(EventPictureKind.BANNER, key.replace(".webp", ".png")))
        assertFalse(banner.isFile(key.replace("/861-", "/8610-")))
        assertFalse(banner.isFile(key.replace("events/banner/", "events/enter/")))
        assertEquals(861, EventPicture.eventIdOf(EventPictureKind.BANNER, key))
        assertNull(EventPicture.eventIdOf(EventPictureKind.ENTER, key))
        assertNull(EventPicture.eventIdOf(EventPictureKind.BANNER, "events/banner/0861-0123456789ab.png"))
        assertNull(EventPicture.eventIdOf(EventPictureKind.BANNER, "events/banner/10861-0123456789ab.png"))
        assertEquals("861.png", banner.fileName)
    }

    @Test
    fun `every pinned picture is a distinct event and file`() {
        val banners = EventPictureHashes.BANNERS
        val enter = EventPictureHashes.ENTER
        assertEquals(64, banners.size)
        assertEquals(62, enter.size)
        val ids = banners.keys + enter.keys
        assertTrue(ids.all { it in EventPicture.EVENT_IDS }, ids.toString())
        val hashes = banners.values + enter.values
        assertEquals(hashes.size, hashes.toSet().size)
        assertTrue(hashes.all { it.matches(Regex("[0-9a-f]{64}")) })
        assertEquals(banners.size, EventPictureKind.BANNER.pictures.size)
        assertEquals(enter.size, EventPictureKind.ENTER.pictures.size)
        // The title logos of the archive (event IDs 701 to 861); the main pictures are not read yet.
        val logos = EventPictureHashes.LOGOS
        assertEquals(61, logos.size)
        assertTrue(logos.keys.all { it in EventPicture.EVENT_IDS }, logos.keys.toString())
        assertEquals(logos.size, logos.values.toSet().size)
        assertTrue(logos.values.all { it.matches(Regex("[0-9a-f]{64}")) })
        assertEquals(emptyMap(), EventPictureHashes.MAIN)
        assertEquals(logos.size, EventPictureKind.LOGO.pictures.size)
        // The key art, each with its notice: the picture is not in Git, so its pin is written out here too.
        assertEquals(
            listOf(
                EventPicture(
                    EventPictureKind.KEY_ART,
                    811,
                    "9f582e6b3aeb71a91b6f3695132854a58cabd666d69571bf006db8ae07cd6ce5",
                    "https://forum.nexon.com/bluearchive/board_view?board=1053&thread=1862616",
                ),
                EventPicture(
                    EventPictureKind.KEY_ART,
                    848,
                    "943ed73bda5c97c6088b486b05d6d3656300072339e2f2bf99828b89a09397fe",
                    "https://forum.nexon.com/bluearchive/board_view?board=1076&thread=3598952",
                ),
                EventPicture(
                    EventPictureKind.KEY_ART,
                    858,
                    "ddc61b43564403c2f8f670d06447ab91d7c828f62d40f3a68df6ac6fe4f44f5e",
                    "https://forum.nexon.com/bluearchive/board_view?board=1076&thread=3536012",
                ),
                EventPicture(
                    EventPictureKind.KEY_ART,
                    863,
                    "2bd7ac7992aeb9eefd70eba8aed8100fe530cceabac7907d0b1241d4c22a533c",
                    "https://bluearchive.jp/news/newsJump/702",
                ),
                EventPicture(
                    EventPictureKind.KEY_ART,
                    866,
                    "6f08826e8292262164524904aae8ef256d4336e4fc93b71b01df650fb136d464",
                    "https://bluearchive.jp/news/newsJump/725",
                ),
            ),
            EventPictureKind.KEY_ART.pictures,
        )
    }
}
