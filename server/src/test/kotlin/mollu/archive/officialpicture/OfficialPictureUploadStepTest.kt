package mollu.archive.officialpicture

import mollu.archive.account.AccountDbTest
import mollu.archive.assets.AssetKeys
import mollu.archive.assets.AssetPrefixes
import mollu.archive.assets.AssetTakedown
import mollu.archive.assets.EventMainPicture
import mollu.archive.assets.EventPictureKind
import mollu.archive.assets.LocalFolderAssetStore
import mollu.archive.assets.StoryPictureKind
import mollu.archive.basedata.images.EventPictureFiller
import mollu.archive.basedata.images.StoryPictureFiller
import mollu.archive.jooq.tables.records.OfficialPictureRequestsRecord
import mollu.archive.jooq.tables.references.EVENT_PICTURES
import mollu.archive.jooq.tables.references.OFFICIAL_PICTURE_REQUESTS
import mollu.archive.jooq.tables.references.OPERATION_FLAGS
import mollu.archive.jooq.tables.references.STORY_PICTURES
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import org.springframework.beans.factory.annotation.Autowired
import java.awt.image.BufferedImage
import java.io.ByteArrayOutputStream
import java.nio.file.Files
import java.nio.file.Path
import java.time.OffsetDateTime
import javax.imageio.ImageIO
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

/**
 * The upload step against the test database and a temporary local store (plan section 3, step 4),
 * then the fills reading the done requests as their pins (section 5). The rows are written as the
 * fetch step leaves them, with pictures drawn here and made-up official addresses.
 */
class OfficialPictureUploadStepTest : AccountDbTest() {
    @Autowired
    lateinit var step: OfficialPictureUploadStep

    @Autowired
    lateinit var eventFiller: EventPictureFiller

    @Autowired
    lateinit var storyFiller: StoryPictureFiller

    @TempDir
    lateinit var storeRoot: Path

    @TempDir
    lateinit var folderRoot: Path

    lateinit var store: LocalFolderAssetStore
    private val folder get() = OfficialPictureFolder(folderRoot)
    private var admin = 0L

    @BeforeEach
    fun setUp() {
        store = LocalFolderAssetStore(storeRoot)
        dsl.execute("truncate table event_pictures, story_pictures, operation_flags")
        admin = insertMember("official-picture-admin", role = "admin")
    }

    private fun png(
        variant: Int = 0,
        width: Int = 320,
    ): ByteArray {
        val height = width * 9 / 16
        val image = BufferedImage(width, height, BufferedImage.TYPE_INT_RGB)
        for (y in 0 until height) for (x in 0 until width) image.setRGB(x, y, (x shl 16) or (y shl 8) or variant)
        return ByteArrayOutputStream().also { ImageIO.write(image, "png", it) }.toByteArray()
    }

    /** A row as the fetch step leaves it, with its two files in the folder. */
    private fun fetched(
        kind: OfficialPictureKind = OfficialPictureKind.COUPON,
        target: String? = null,
        source: ByteArray = png(),
        webp: ByteArray = EventMainPicture.webp(source),
        page: String = PAGE,
    ): Long {
        val t = OFFICIAL_PICTURE_REQUESTS
        val id =
            dsl
                .insertInto(t)
                .set(t.KIND, kind.value)
                .set(t.TARGET, target)
                .set(t.PICTURE_URL, "https://dszw1qtcnsa5e.cloudfront.net/made-up.png")
                .set(t.PICTURE_HOST, "dszw1qtcnsa5e.cloudfront.net")
                .set(t.PAGE_URL, page)
                .set(t.STATE, "fetched")
                .set(t.FETCHED_SHA256, AssetKeys.sha256(source))
                .set(t.CONVERTED_SHA256, AssetKeys.sha256(webp))
                .set(t.REQUESTED_BY, admin)
                .set(t.CREATED_AT, OffsetDateTime.now())
                .set(t.FETCHED_AT, OffsetDateTime.now())
                .returningResult(t.ID)
                .fetchSingle()
                .value1()!!
        folder.write(folder.source(id), source)
        folder.write(folder.converted(id), webp)
        return id
    }

    private fun row(id: Long): OfficialPictureRequestsRecord =
        dsl.fetchSingle(OFFICIAL_PICTURE_REQUESTS, OFFICIAL_PICTURE_REQUESTS.ID.eq(id))

    private fun run() = step.run(store, folder)

    @Test
    fun `a fetched coupon picture is uploaded under the source hash and the request is done`() {
        val source = png(1)
        val id = fetched(source = source)

        assertEquals(0, run().exitCode)

        val key = "coupons/picture/${AssetKeys.sha256(source).take(12)}.webp"
        val row = row(id)
        assertEquals("done" to key, row.state to row.storageKey)
        assertEquals(AssetKeys.sha256(source), row.sha256)
        assertEquals(listOf(key), store.list(AssetPrefixes.COUPON_PICTURE))
        assertEquals(AssetKeys.sha256(EventMainPicture.webp(source)), AssetKeys.sha256(store.read(key)!!))
        assertFalse(Files.exists(folder.source(id)) || Files.exists(folder.converted(id)))
    }

    @Test
    fun `the same source again keeps the stored key and is done with it`() {
        val source = png(2)
        fetched(source = source)
        run()
        val key = store.list(AssetPrefixes.COUPON_PICTURE).single()
        val first = store.read(key)!!
        // The same source, but another WebP (as from another encoder): the stored object is kept.
        val again = fetched(source = source, webp = EventMainPicture.webp(png(3)))

        run()

        assertEquals(key, row(again).storageKey)
        assertEquals(AssetKeys.sha256(first), AssetKeys.sha256(store.read(key)!!))
    }

    @Test
    fun `a file swapped or removed after the fetch is refused and nothing is uploaded`() {
        val swappedSource = fetched(source = png(4))
        folder.write(folder.source(swappedSource), png(5))
        val swappedWebp = fetched(source = png(6))
        folder.write(folder.converted(swappedWebp), EventMainPicture.webp(png(7)))
        val missing = fetched(source = png(8))
        Files.delete(folder.converted(missing))

        assertEquals(2, run().exitCode)

        for (id in listOf(swappedSource, swappedWebp, missing)) assertEquals("fileChanged", row(id).reason)
        assertEquals(emptyList(), store.list(""))
    }

    @Test
    fun `a STOP in the store ends the run and leaves the request fetched with its files`() {
        val id = fetched(source = png(11))
        Files.writeString(storeRoot.resolve(LocalFolderAssetStore.STOP), "")

        assertEquals(1, run().exitCode)

        assertEquals("fetched", row(id).state)
        assertTrue(Files.exists(folder.source(id)) && Files.exists(folder.converted(id)))
        assertEquals(emptyList(), store.list(""))
    }

    @Test
    fun `a converted file that is not a small WebP is refused`() {
        val notWebp = fetched(source = png(9), webp = png(9))
        val wide = fetched(source = png(10), webp = EventMainPicture.lossless(png(10, width = 1700)))

        run()

        assertEquals("wrongSignature", row(notWebp).reason)
        assertEquals("tooManyPixels", row(wide).reason)
        assertEquals(emptyList(), store.list(""))
    }

    @Test
    fun `a taken-down prefix or target ends the request as failed with nothing written`() {
        dsl
            .insertInto(OPERATION_FLAGS)
            .set(OPERATION_FLAGS.FLAG, AssetTakedown.FLAG)
            .set(OPERATION_FLAGS.SCOPE, AssetPrefixes.COUPON_PICTURE)
            .set(OPERATION_FLAGS.SET_AT, OffsetDateTime.now())
            .execute()
        val coupon = fetched()
        dsl
            .insertInto(EVENT_PICTURES)
            .set(EVENT_PICTURES.EVENT_ID, 801)
            .set(EVENT_PICTURES.KIND, "key_art")
            .set(EVENT_PICTURES.TAKEN_DOWN, true)
            .set(EVENT_PICTURES.CREATED_AT, OffsetDateTime.now())
            .set(EVENT_PICTURES.UPDATED_AT, OffsetDateTime.now())
            .execute()
        val keyArt = fetched(OfficialPictureKind.KEY_ART, "801", png(11))

        run()

        assertEquals("takenDown", row(coupon).reason)
        assertEquals("takenDown", row(keyArt).reason)
        assertNull(row(keyArt).storageKey)
        assertEquals(emptyList(), store.list(""))
        assertFalse(Files.exists(folder.source(coupon)))
    }

    @Test
    fun `fetched key art replaces the event's row through the fill, with its page as the source`() {
        // An older key art of the event is in the store already; the fill looks only at the new key.
        store.put("events/key-art/801-aaaaaaaaaaaa.webp", EventMainPicture.webp(png(12)), "image/webp")
        val source = png(13)
        val id = fetched(OfficialPictureKind.KEY_ART, "801", source, page = "https://bluearchive.jp/news/newsJump/1")
        run()
        val key = row(id).storageKey!!
        assertEquals("events/key-art/801-${AssetKeys.sha256(source).take(12)}.webp", key)

        val result = eventFiller.run(EventPictureKind.KEY_ART, store)

        assertEquals(1, result.filled, result.toString())
        val picture = dsl.fetchSingle(EVENT_PICTURES, EVENT_PICTURES.EVENT_ID.eq(801))
        assertEquals(key to "https://bluearchive.jp/news/newsJump/1", picture.storageKey to picture.sourceUrl)
    }

    @Test
    fun `fetched chapter art is recorded by the story fill under its name`() {
        val name = "kr-p2-vol9-madeup-c1"
        val source = png(14)
        val id = fetched(OfficialPictureKind.MAIN_CHAPTER, name, source)
        run()

        val result = storyFiller.run(StoryPictureKind.MAIN_CHAPTER, store)

        assertEquals(1, result.filled, result.toString())
        val picture = dsl.fetchSingle(STORY_PICTURES, STORY_PICTURES.NAME.eq(name))
        assertEquals(row(id).storageKey to PAGE, picture.storageKey to picture.sourceUrl)
    }

    private companion object {
        const val PAGE = "https://forum.nexon.com/bluearchive/board_view?board=1&thread=2"
    }
}
