package mollu.archive.officialpicture

import com.sun.net.httpserver.HttpServer
import mollu.archive.account.AccountDbTest
import mollu.archive.assets.AssetKeys
import mollu.archive.basedata.images.ImageFormat
import mollu.archive.jooq.tables.records.OfficialPictureRequestsRecord
import mollu.archive.jooq.tables.references.OFFICIAL_PICTURE_HOST_STOPS
import mollu.archive.jooq.tables.references.OFFICIAL_PICTURE_REQUESTS
import org.jooq.exception.DataAccessException
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.extension.ExtendWith
import org.junit.jupiter.api.io.TempDir
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.system.CapturedOutput
import org.springframework.boot.test.system.OutputCaptureExtension
import org.springframework.transaction.support.TransactionTemplate
import java.awt.image.BufferedImage
import java.io.ByteArrayOutputStream
import java.net.InetAddress
import java.net.InetSocketAddress
import java.nio.file.Files
import java.nio.file.Path
import java.nio.file.attribute.FileTime
import java.time.Clock
import java.time.Duration
import java.time.Instant
import java.time.OffsetDateTime
import java.time.ZoneOffset
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicInteger
import javax.imageio.ImageIO
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

/**
 * The fetch step against the test database (plan section 3, step 3). The rows carry real host names
 * with made-up paths; the fetcher resolves them to a made-up public address and connects to a local
 * server that answers by path. The pictures are drawn here.
 */
@ExtendWith(OutputCaptureExtension::class)
class OfficialPictureFetchStepTest : AccountDbTest() {
    @Autowired
    lateinit var step: OfficialPictureFetchStep

    @Autowired
    lateinit var transactions: TransactionTemplate

    @Autowired
    lateinit var properties: OfficialPicturesProperties

    @TempDir
    lateinit var root: Path

    private val server = HttpServer.create(InetSocketAddress(InetAddress.getLoopbackAddress(), 0), 0)
    private val answers = ConcurrentHashMap<String, Triple<Int, String, ByteArray>>()
    private val requested = CopyOnWriteArrayList<String>()
    private var admin = 0L

    private val fetcher =
        OfficialPictureFetcher(
            resolve = { listOf(InetAddress.getByName("8.8.8.8")) },
            open = { raw, _, _, _ ->
                raw.apply { connect(InetSocketAddress(InetAddress.getLoopbackAddress(), server.address.port)) }
            },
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
    fun `a run takes no new request once it is 7 minutes old, and the rest stay waiting`() {
        val ids = (1..3).map { n -> request("/made-up/$n.png").also { serve("/made-up/$n.png", picture()) } }
        // Each look at the clock is 5 minutes later: the start, then 5 (one request), then 10 (no more).
        var now = Instant.parse("2026-12-28T00:00:00Z")
        val ticking =
            object : Clock() {
                override fun getZone() = ZoneOffset.UTC

                override fun withZone(zone: java.time.ZoneId?) = this

                override fun instant(): Instant = now.also { now = now.plus(Duration.ofMinutes(5)) }
            }

        val result = step.run(fetcher, folder, ticking)

        assertEquals(1, result.fetched)
        assertEquals(listOf("fetched", "waiting", "waiting"), ids.map { row(it).state })
        assertEquals(Duration.ofMinutes(7), OfficialPictureFetchStep.RUN_BUDGET)
    }

    @Test
    fun `a run clears the fetch marker when nothing waits, and sets the upload marker for what it fetched`(
        @TempDir requests: Path,
    ) {
        serve("/made-up/m.png", picture())
        request("/made-up/m.png")
        Files.createFile(requests.resolve(OfficialPictureMarkers.FETCH_PENDING))

        step.run(fetcher, folder, markers = OfficialPictureMarkers(requests))

        assertFalse(Files.exists(requests.resolve(OfficialPictureMarkers.FETCH_PENDING)))
        assertTrue(Files.exists(requests.resolve(OfficialPictureMarkers.UPLOAD_PENDING)))
    }

    @Test
    fun `the fetch marker stays for a request left at the budget or a killed run's row, not a stopped host's`(
        @TempDir requests: Path,
    ) {
        val marker = requests.resolve(OfficialPictureMarkers.FETCH_PENDING)
        val markers = OfficialPictureMarkers(requests)
        val stopped = request("/made-up/s.png", host = JP_HOST, page = JP_PAGE)
        dsl
            .insertInto(OFFICIAL_PICTURE_HOST_STOPS)
            .set(OFFICIAL_PICTURE_HOST_STOPS.HOST, JP_HOST)
            .set(OFFICIAL_PICTURE_HOST_STOPS.STATUS, 429)
            .set(OFFICIAL_PICTURE_HOST_STOPS.STOPPED_AT, OffsetDateTime.now())
            .execute()
        step.run(fetcher, folder, markers = markers)
        assertEquals("waiting", row(stopped).state)
        assertFalse(Files.exists(marker), "a stopped host's request waits for a person, not a timer")

        // A run killed a minute ago: its row is ended only once it is 10 minutes old.
        val killed = request("/made-up/k.png")
        dsl
            .update(OFFICIAL_PICTURE_REQUESTS)
            .set(OFFICIAL_PICTURE_REQUESTS.STATE, "fetching")
            .set(OFFICIAL_PICTURE_REQUESTS.STARTED_AT, OffsetDateTime.now().minusMinutes(1))
            .where(OFFICIAL_PICTURE_REQUESTS.ID.eq(killed))
            .execute()
        step.run(fetcher, folder, markers = markers)
        assertEquals("fetching", row(killed).state)
        assertTrue(Files.exists(marker))

        dsl.deleteFrom(OFFICIAL_PICTURE_REQUESTS).where(OFFICIAL_PICTURE_REQUESTS.ID.eq(killed)).execute()
        Files.delete(marker)
        (1..2).forEach { n -> request("/made-up/b$n.png").also { serve("/made-up/b$n.png", picture()) } }
        var now = Instant.parse("2026-12-28T00:00:00Z")
        val ticking =
            object : Clock() {
                override fun getZone() = ZoneOffset.UTC

                override fun withZone(zone: java.time.ZoneId?) = this

                override fun instant(): Instant = now.also { now = now.plus(Duration.ofMinutes(5)) }
            }
        step.run(fetcher, folder, ticking, markers = markers)
        assertTrue(Files.exists(marker), "the request left at the budget")
    }

    @Test
    fun `a run killed after a fetched request still leaves the upload marker`(
        @TempDir requests: Path,
    ) {
        serve("/made-up/u1.png", picture())
        request("/made-up/u1.png")
        request("/made-up/u2.png")
        // The second connection kills the run, as running out of memory would.
        val opened = AtomicInteger()
        val killing =
            OfficialPictureFetcher(
                resolve = { listOf(InetAddress.getByName("8.8.8.8")) },
                open = { raw, _, _, _ ->
                    if (opened.incrementAndGet() == 2) throw Error("killed")
                    raw.apply { connect(InetSocketAddress(InetAddress.getLoopbackAddress(), server.address.port)) }
                },
            )

        assertFailsWith<Error> { step.run(killing, folder, markers = OfficialPictureMarkers(requests)) }

        assertTrue(Files.exists(requests.resolve(OfficialPictureMarkers.UPLOAD_PENDING)))
    }

    @Test
    fun `a failed look at the end sets the fetch marker again`(
        @TempDir requests: Path,
    ) {
        Files.createFile(requests.resolve(OfficialPictureMarkers.FETCH_PENDING))
        val failing = OfficialPictureFetchStep(failingExists(dsl), transactions, properties)

        assertFailsWith<DataAccessException> {
            failing.run(
                fetcher,
                folder,
                markers = OfficialPictureMarkers(requests),
            )
        }

        assertTrue(Files.exists(requests.resolve(OfficialPictureMarkers.FETCH_PENDING)))
    }

    @Test
    fun `the first file of a request whose second cannot be written is removed`() {
        serve("/made-up/a.png", picture())
        val id = request("/made-up/a.png")
        // The WebP's place is a folder that is not empty: the move into it fails.
        Files.createDirectories(root.resolve("$id.webp")).resolve("x").let { Files.writeString(it, "") }

        val result = step.run(fetcher, folder)

        assertEquals(1, result.exitCode)
        assertEquals("failed" to "folderFailed", row(id).state to row(id).reason)
        assertFalse(Files.exists(root.resolve("$id.source")))
    }

    @Test
    fun `the files of a run that ended halfway, and its old parts, are removed`() {
        val old = request("/made-up/old.png")
        val t = OFFICIAL_PICTURE_REQUESTS
        dsl
            .update(t)
            .set(t.STATE, "fetching")
            .set(t.STARTED_AT, OffsetDateTime.now().minusMinutes(11))
            .where(t.ID.eq(old))
            .execute()
        folder.write(folder.source(old), byteArrayOf(1))
        folder.write(folder.converted(old), byteArrayOf(2))
        val tmp = Files.createDirectories(root.resolve(".tmp"))
        val stale = Files.writeString(tmp.resolve("picture-1.part"), "")
        Files.setLastModifiedTime(stale, FileTime.from(Instant.now().minus(Duration.ofMinutes(11))))
        val current = Files.writeString(tmp.resolve("picture-2.part"), "")

        step.run(fetcher, folder)

        assertEquals("failed" to "interrupted", row(old).state to row(old).reason)
        assertFalse(Files.exists(folder.source(old)))
        assertFalse(Files.exists(folder.converted(old)))
        assertFalse(Files.exists(stale))
        assertTrue(Files.exists(current))
    }

    @Test
    fun `a row another run already ended keeps its end, and its files are removed`() {
        serve("/made-up/a.png", picture())
        val id = request("/made-up/a.png")
        val t = OFFICIAL_PICTURE_REQUESTS
        // While this run fetches, another one ends the row as interrupted.
        val ending =
            OfficialPictureFetcher(
                resolve = {
                    dsl
                        .update(t)
                        .set(t.STATE, "failed")
                        .set(t.REASON, "interrupted")
                        .where(t.ID.eq(id))
                        .execute()
                    listOf(InetAddress.getByName("8.8.8.8"))
                },
                open = { raw, _, _, _ ->
                    raw.apply { connect(InetSocketAddress(InetAddress.getLoopbackAddress(), server.address.port)) }
                },
            )

        step.run(ending, folder)

        assertEquals("failed" to "interrupted", row(id).state to row(id).reason)
        assertNull(row(id).fetchedSha256)
        assertFalse(Files.exists(folder.source(id)))
        assertFalse(Files.exists(folder.converted(id)))
    }

    @Test
    fun `old files of an ended or missing row are removed, those of an open row stay`() {
        val t = OFFICIAL_PICTURE_REQUESTS
        val ended = request("/made-up/ended.png")
        dsl
            .update(t)
            .set(t.STATE, "failed")
            .set(t.REASON, "refused")
            .where(t.ID.eq(ended))
            .execute()
        val open = request("/made-up/open.png")
        dsl
            .update(t)
            .set(t.STATE, "fetched")
            .set(t.FETCHED_SHA256, "a".repeat(64))
            .set(t.CONVERTED_SHA256, "b".repeat(64))
            .where(t.ID.eq(open))
            .execute()
        val fresh = request("/made-up/fresh.png")
        dsl
            .update(t)
            .set(t.STATE, "failed")
            .set(t.REASON, "refused")
            .where(t.ID.eq(fresh))
            .execute()
        val missing = open + 1000
        val old = FileTime.from(Instant.now().minus(Duration.ofMinutes(11)))
        for (id in listOf(ended, open, missing, fresh)) {
            folder.write(folder.source(id), byteArrayOf(1))
            folder.write(folder.converted(id), byteArrayOf(2))
            if (id != fresh) {
                Files.setLastModifiedTime(folder.source(id), old)
                Files.setLastModifiedTime(folder.converted(id), old)
            }
        }
        // Not a request file: left alone whatever its age.
        val other = Files.writeString(root.resolve("notes.txt"), "").also { Files.setLastModifiedTime(it, old) }

        step.run(fetcher, folder)

        for (id in listOf(ended, missing)) {
            assertFalse(Files.exists(folder.source(id)), "$id")
            assertFalse(Files.exists(folder.converted(id)), "$id")
        }
        for (id in listOf(open, fresh)) {
            assertTrue(Files.exists(folder.source(id)), "$id")
            assertTrue(Files.exists(folder.converted(id)), "$id")
        }
        assertTrue(Files.exists(other))
    }

    @Test
    fun `a fetching row needs its start, and a fetched one both hashes`() {
        val id = request("/made-up/a.png")
        val t = OFFICIAL_PICTURE_REQUESTS
        val started =
            assertFailsWith<RuntimeException> {
                dsl
                    .update(t)
                    .set(t.STATE, "fetching")
                    .where(t.ID.eq(id))
                    .execute()
            }
        assertTrue("official_picture_requests_started_check" in started.message.orEmpty(), started.message)
        val fetched =
            assertFailsWith<RuntimeException> {
                dsl
                    .update(t)
                    .set(t.STATE, "fetched")
                    .set(t.FETCHED_SHA256, "a".repeat(64))
                    .where(t.ID.eq(id))
                    .execute()
            }
        assertTrue("official_picture_requests_fetched_check" in fetched.message.orEmpty(), fetched.message)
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

    /** A picture of fixed noise: it hardly compresses, as PNG or as WebP. */
    private fun noise(
        width: Int,
        height: Int,
    ): ByteArray {
        val image = BufferedImage(width, height, BufferedImage.TYPE_INT_RGB)
        var seed = 0x2545F491L
        for (y in 0 until height) {
            for (x in 0 until width) {
                seed = seed * 6364136223846793005L + 1442695040888963407L
                image.setRGB(x, y, (seed ushr 40).toInt())
            }
        }
        return ByteArrayOutputStream().also { ImageIO.write(image, "png", it) }.toByteArray()
    }

    @Test
    fun `a picture over 6 million pixels, or over 1 MB as WebP, is refused`() {
        // 2500 x 2500 = 6.25 million pixels: the fetch step's limit, below the hand commands' 16 million.
        val over = BufferedImage(2500, 2500, BufferedImage.TYPE_BYTE_BINARY)
        serve("/made-up/over.png", ByteArrayOutputStream().also { ImageIO.write(over, "png", it) }.toByteArray())
        serve("/made-up/noise.png", noise(1600, 1500))
        val tooMany = request("/made-up/over.png")
        val tooLarge = request("/made-up/noise.png")

        step.run(fetcher, folder)

        assertEquals("tooManyPixels", row(tooMany).reason)
        assertEquals("tooLargeConverted", row(tooLarge).reason)
    }

    @Test
    fun `the attempt is recorded before the host is asked, and a run that ended halfway fails its row`() {
        serve("/made-up/a.png", picture())
        val id = request("/made-up/a.png")
        // The host sees the row already fetching.
        var seen: String? = null
        val looking =
            OfficialPictureFetcher(
                resolve = {
                    seen = row(id).state
                    listOf(InetAddress.getByName("8.8.8.8"))
                },
                open = { raw, _, _, _ ->
                    raw.apply { connect(InetSocketAddress(InetAddress.getLoopbackAddress(), server.address.port)) }
                },
            )
        step.run(looking, folder)
        assertEquals("fetching", seen)
        assertEquals("fetched", row(id).state)

        // Rows a killed run left: the old one ends as interrupted and is not asked again; one a run
        // may still be working on stays.
        val old = request("/made-up/old.png")
        val fresh = request("/made-up/fresh.png")
        val t = OFFICIAL_PICTURE_REQUESTS
        dsl
            .update(t)
            .set(t.STATE, "fetching")
            .set(t.STARTED_AT, OffsetDateTime.now().minusMinutes(11))
            .where(t.ID.eq(old))
            .execute()
        dsl
            .update(t)
            .set(t.STATE, "fetching")
            .set(t.STARTED_AT, OffsetDateTime.now())
            .where(t.ID.eq(fresh))
            .execute()

        val result = step.run(fetcher, folder)

        assertEquals(2, result.exitCode)
        assertEquals("failed" to "interrupted", row(old).state to row(old).reason)
        assertEquals("fetching", row(fresh).state)
        assertEquals(listOf("/made-up/a.png"), requested.toList())
    }

    @Test
    fun `a folder that cannot be written ends the run, logged, with the row failed`(
        @TempDir other: Path,
        output: CapturedOutput,
    ) {
        serve("/made-up/a.png", picture())
        val id = request("/made-up/a.png")
        val notAFolder = Files.writeString(other.resolve("file"), "")

        val result = step.run(fetcher, OfficialPictureFolder(notAFolder))

        assertEquals(1, result.exitCode)
        assertEquals("failed" to "folderFailed", row(id).state to row(id).reason)
        assertTrue(
            output.out.contains("Official picture fetch failed: the picture folder cannot be written"),
            output.out,
        )
    }

    @Test
    fun `a row whose stored host is not its address's host is refused without a request`() {
        serve("/made-up/refused.png", ByteArray(0), "text/plain", 403)
        val id = request("/made-up/refused.png")
        dsl
            .update(OFFICIAL_PICTURE_REQUESTS)
            .set(OFFICIAL_PICTURE_REQUESTS.PICTURE_HOST, "made-up.example")
            .where(OFFICIAL_PICTURE_REQUESTS.ID.eq(id))
            .execute()

        step.run(fetcher, folder)

        assertEquals("failed" to "pictureNotAllowed", row(id).state to row(id).reason)
        assertEquals(emptyList(), requested.toList())
        assertEquals(0, dsl.fetchCount(OFFICIAL_PICTURE_HOST_STOPS))
    }

    @Test
    fun `two runs at once never take the same request`() {
        val ids =
            (1..6).map { n ->
                request("/made-up/$n.png").also { serve("/made-up/$n.png", picture(width = 320 + n)) }
            }
        val pool = Executors.newFixedThreadPool(2)

        val runs = List(2) { pool.submit<OfficialPictureFetchResult> { step.run(fetcher, folder) } }
        val results = runs.map { it.get() }
        pool.shutdown()

        assertEquals(6, results.sumOf { it.fetched })
        assertTrue(ids.all { row(it).state == "fetched" })
        assertEquals(6, requested.size)
        assertEquals(6, requested.toSet().size)
    }

    @Test
    fun `a request another run holds is skipped, and the next one is taken`() {
        val held = request("/made-up/held.png")
        val next = request("/made-up/next.png").also { serve("/made-up/next.png", picture()) }
        val locked = CountDownLatch(1)
        val done = CountDownLatch(1)
        val holder =
            Thread {
                transactions.executeWithoutResult {
                    dsl
                        .selectFrom(
                            OFFICIAL_PICTURE_REQUESTS,
                        ).where(OFFICIAL_PICTURE_REQUESTS.ID.eq(held))
                        .forUpdate()
                        .fetch()
                    locked.countDown()
                    done.await()
                }
            }.apply { start() }
        locked.await()

        val result =
            try {
                step.run(fetcher, folder)
            } finally {
                done.countDown()
                holder.join()
            }

        assertEquals(1, result.fetched)
        assertEquals("waiting" to "fetched", row(held).state to row(next).state)
        assertEquals(listOf("/made-up/next.png"), requested.toList())
    }

    private companion object {
        const val KR_HOST = "dszw1qtcnsa5e.cloudfront.net"
        const val KR_PAGE = "https://forum.nexon.com/bluearchive/board_view?board=1&thread=2"
        const val JP_HOST = "webusstatic.yo-star.com"
        const val JP_PAGE = "https://bluearchive.jp/news/newsJump/1"
    }
}
