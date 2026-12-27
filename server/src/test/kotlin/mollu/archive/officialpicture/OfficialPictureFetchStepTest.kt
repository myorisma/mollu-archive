package mollu.archive.officialpicture

import com.sun.net.httpserver.HttpServer
import mollu.archive.account.AccountDbTest
import mollu.archive.assets.AssetKeys
import mollu.archive.basedata.images.ImageFormat
import mollu.archive.jooq.tables.records.OfficialPictureRequestsRecord
import mollu.archive.jooq.tables.references.OFFICIAL_PICTURE_HOST_STOPS
import mollu.archive.jooq.tables.references.OFFICIAL_PICTURE_REQUESTS
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import org.springframework.beans.factory.annotation.Autowired
import java.awt.image.BufferedImage
import java.io.ByteArrayOutputStream
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.Socket
import java.nio.file.Files
import java.nio.file.Path
import java.time.OffsetDateTime
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CopyOnWriteArrayList
import javax.imageio.ImageIO
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

/**
 * The fetch step against the test database (plan section 3, step 3). The rows carry real host names
 * with made-up paths; the fetcher resolves them to a made-up public address and connects to a local
 * server that answers by path. The pictures are drawn here.
 */
class OfficialPictureFetchStepTest : AccountDbTest() {
    @Autowired
    lateinit var step: OfficialPictureFetchStep

    @TempDir
    lateinit var root: Path

    private val server = HttpServer.create(InetSocketAddress(InetAddress.getLoopbackAddress(), 0), 0)
    private val answers = ConcurrentHashMap<String, Triple<Int, String, ByteArray>>()
    private val requested = CopyOnWriteArrayList<String>()
    private var admin = 0L

    private val fetcher =
        OfficialPictureFetcher(
            resolve = { listOf(InetAddress.getByName("8.8.8.8")) },
            open = { _, _, _ -> Socket(InetAddress.getLoopbackAddress(), server.address.port) },
        )

    private val folder get() = OfficialPictureFolder(root)

    @BeforeEach
    fun start() {
        server.createContext("/") { exchange ->
            exchange.use {
                requested += it.requestURI.toString()
                val (status, type, body) = answers[it.requestURI.toString()] ?: Triple(404, "text/plain", ByteArray(0))
                it.responseHeaders.add("Content-Type", type)
                it.sendResponseHeaders(status, if (body.isEmpty()) -1 else body.size.toLong())
                it.responseBody.write(body)
            }
        }
        server.start()
        // Not under the users cascade: a stop left by one test would hold the host in the next.
        dsl.deleteFrom(OFFICIAL_PICTURE_HOST_STOPS).execute()
        admin = insertMember("official-picture-admin", role = "admin")
    }

    @AfterEach
    fun stopServer() = server.stop(0)

    private fun picture(
        width: Int = 320,
        height: Int = 180,
        format: String = "png",
    ): ByteArray {
        val image = BufferedImage(width, height, BufferedImage.TYPE_INT_RGB)
        for (y in 0 until height) for (x in 0 until width) image.setRGB(x, y, (x shl 16) or (y shl 8))
        return ByteArrayOutputStream().also { ImageIO.write(image, format, it) }.toByteArray()
    }

    private fun request(
        path: String,
        host: String = KR_HOST,
        page: String = KR_PAGE,
    ): Long =
        dsl
            .insertInto(OFFICIAL_PICTURE_REQUESTS)
            .set(OFFICIAL_PICTURE_REQUESTS.KIND, OfficialPictureKind.COUPON.value)
            .set(OFFICIAL_PICTURE_REQUESTS.PICTURE_URL, "https://$host$path")
            .set(OFFICIAL_PICTURE_REQUESTS.PICTURE_HOST, host)
            .set(OFFICIAL_PICTURE_REQUESTS.PAGE_URL, page)
            .set(OFFICIAL_PICTURE_REQUESTS.REQUESTED_BY, admin)
            .set(OFFICIAL_PICTURE_REQUESTS.CREATED_AT, OffsetDateTime.now())
            .returningResult(OFFICIAL_PICTURE_REQUESTS.ID)
            .fetchSingle()
            .value1()!!

    private fun row(id: Long): OfficialPictureRequestsRecord =
        dsl.fetchSingle(OFFICIAL_PICTURE_REQUESTS, OFFICIAL_PICTURE_REQUESTS.ID.eq(id))

    private fun serve(
        path: String,
        bytes: ByteArray,
        type: String = "image/png",
        status: Int = 200,
    ) {
        answers[path] = Triple(status, type, bytes)
    }

    @Test
    fun `a waiting request is fetched, converted and left in the folder with both hashes`() {
        val png = picture(width = 2000, height = 1125)
        serve("/made-up/a.png", png)
        val id = request("/made-up/a.png")

        val result = step.run(fetcher, folder)

        assertEquals(1, result.fetched, result.toString())
        assertEquals(0, result.exitCode)
        val row = row(id)
        assertEquals("fetched", row.state)
        assertNull(row.reason)
        assertEquals(AssetKeys.sha256(png), row.fetchedSha256)
        val webp = Files.readAllBytes(folder.converted(id))
        assertEquals(AssetKeys.sha256(webp), row.convertedSha256)
        assertTrue(ImageFormat.WEBP.hasSignature(webp))
        assertEquals(AssetKeys.sha256(png), AssetKeys.sha256(Files.readAllBytes(folder.source(id))))
        // The step writes only the fetch columns.
        assertNull(row.sha256)
        assertNull(row.storageKey)
        // A second run finds nothing left.
        assertEquals(0, step.run(fetcher, folder).fetched)
        assertEquals(listOf("/made-up/a.png"), requested.toList())
    }

    @Test
    fun `a 403 fails the request and stops the host, whose other requests stay waiting`() {
        serve("/made-up/refused.png", ByteArray(0), "text/plain", 403)
        val refused = request("/made-up/refused.png")
        val sameHost = request("/made-up/b.png")
        serve("/bluearchive_jp_web/mainsite/upload/news/c.png", picture())
        val otherHost = request("/bluearchive_jp_web/mainsite/upload/news/c.png", JP_HOST, JP_PAGE)

        val result = step.run(fetcher, folder)

        assertEquals(2, result.exitCode)
        assertEquals("failed", row(refused).state)
        assertEquals("refused", row(refused).reason)
        assertEquals("waiting", row(sameHost).state)
        assertEquals("fetched", row(otherHost).state)
        val stop = dsl.fetchSingle(OFFICIAL_PICTURE_HOST_STOPS)
        assertEquals(KR_HOST to 403, stop.host to stop.status)
        // A restart does not forget it; clearing the row lets the next run take the request.
        step.run(fetcher, folder)
        assertEquals("waiting", row(sameHost).state)
        dsl.deleteFrom(OFFICIAL_PICTURE_HOST_STOPS).execute()
        serve("/made-up/b.png", picture())
        step.run(fetcher, folder)
        assertEquals("fetched", row(sameHost).state)
    }

    @Test
    fun `a 429 stops the host as well`() {
        serve("/made-up/busy.png", ByteArray(0), "text/plain", 429)
        val id = request("/made-up/busy.png")

        step.run(fetcher, folder)

        assertEquals("rateLimited", row(id).reason)
        assertEquals(429, dsl.fetchSingle(OFFICIAL_PICTURE_HOST_STOPS).status)
    }

    @Test
    fun `each refused file fails with its reason and leaves nothing in the folder`() {
        serve("/made-up/jpeg-as-png.png", picture(format = "jpg"))
        serve("/made-up/garbage.png", byteArrayOf(0x89.toByte(), 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 1, 2, 3))
        serve("/made-up/page.png", "<html></html>".toByteArray(), "text/html")
        // 5000 x 4000 = 20 million pixels, over the conversion's 16 million; tiny as a two-colour PNG.
        val huge = BufferedImage(5000, 4000, BufferedImage.TYPE_BYTE_BINARY)
        serve("/made-up/huge.png", ByteArrayOutputStream().also { ImageIO.write(huge, "png", it) }.toByteArray())
        serve("/made-up/moved.png", ByteArray(0), "text/plain", 301)
        val reasons =
            mapOf(
                request("/made-up/jpeg-as-png.png") to "wrongSignature",
                request("/made-up/garbage.png") to "unreadable",
                request("/made-up/page.png") to "wrongType",
                request("/made-up/huge.png") to "tooManyPixels",
                request("/made-up/moved.png") to "redirect",
            )

        val result = step.run(fetcher, folder)

        assertEquals(5, result.failed)
        assertEquals(reasons, reasons.keys.associateWith { row(it).reason })
        assertTrue(reasons.keys.all { row(it).state == "failed" && row(it).finishedAt != null })
        assertEquals(
            emptyList(),
            Files.list(root).use { files ->
                files.filter { it.fileName.toString() != ".tmp" }.toList()
            },
        )
    }

    @Test
    fun `a row whose addresses no longer pass the check is refused without a request`() {
        val id = request("/made-up/a.png", host = "d2t5jvnhy1royk.cloudfront.net")
        val page = request("/made-up/a.png", page = "https://example.com/notice")

        step.run(fetcher, folder)

        assertEquals("pictureNotAllowed", row(id).reason)
        assertEquals("pageNotOfficial", row(page).reason)
        assertEquals(emptyList(), requested.toList())
    }

    private companion object {
        const val KR_HOST = "dszw1qtcnsa5e.cloudfront.net"
        const val KR_PAGE = "https://forum.nexon.com/bluearchive/board_view?board=1&thread=2"
        const val JP_HOST = "webusstatic.yo-star.com"
        const val JP_PAGE = "https://bluearchive.jp/news/newsJump/1"
    }
}
