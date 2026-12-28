package mollu.archive.ranking

import com.sun.net.httpserver.HttpExchange
import com.sun.net.httpserver.HttpServer
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.io.TempDir
import java.net.InetSocketAddress
import java.nio.file.Files
import java.nio.file.Path
import java.time.Duration
import java.util.Base64
import kotlin.test.Test
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertIs
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** The source's address, played by a fake server on this machine: nothing here leaves the PC. */
class RankingSourceTest {
    @TempDir
    lateinit var dir: Path

    private val server: HttpServer =
        HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0).apply {
            executor =
                java.util.concurrent.Executors
                    .newCachedThreadPool()
            start()
        }
    private val base = "http://127.0.0.1:${server.address.port}/v2/"
    private val asked = java.util.Collections.synchronizedList(mutableListOf<Map<String, String?>>())

    @AfterEach
    fun stop() = server.stop(0)

    private fun serve(
        path: String,
        handle: (HttpExchange) -> Unit,
    ) = server.createContext("/v2/$path") { exchange ->
        asked +=
            listOf("Accept-Encoding", "If-None-Match", "If-Modified-Since").associateWith {
                exchange.requestHeaders.getFirst(it)
            }
        exchange.use(handle)
    }

    private fun answer(
        exchange: HttpExchange,
        body: ByteArray,
        vararg headers: Pair<String, String>,
    ) {
        headers.forEach { (name, value) -> exchange.responseHeaders.add(name, value) }
        exchange.sendResponseHeaders(200, body.size.toLong())
        exchange.responseBody.write(body)
    }

    private val bytes = ByteArray(5000) { (it % 251).toByte() }

    @Test
    fun `an answer without Content-Encoding is used as it is, with its ETag and Last-Modified`() {
        serve("JP/20261216.db") {
            answer(
                it,
                bytes,
                "ETag" to "\"a1\"",
                "Last-Modified" to "Wed, 16 Dec 2026 00:00:00 GMT",
            )
        }
        val file = assertIs<Fetched.File>(HttpRankingSource(base).file("JP/20261216.db", dir.resolve("a.db")))
        assertContentEquals(bytes, Files.readAllBytes(file.download.path))
        assertEquals(5000, file.bytes)
        assertEquals("\"a1\"", file.download.etag)
        assertEquals("Wed, 16 Dec 2026 00:00:00 GMT", file.download.lastModified)
        assertEquals("br, identity", asked.single()["Accept-Encoding"])
    }

    @Test
    fun `an identity answer is used as it is`() {
        serve("manifest.json") { answer(it, "{}".toByteArray(), "Content-Encoding" to "identity") }
        assertEquals("{}", String(HttpRankingSource(base).manifest()))
    }

    @Test
    fun `a br answer is decoded from Brotli`() {
        serve("JP/x.db") { answer(it, Base64.getDecoder().decode(BR_TEXT), "Content-Encoding" to "br") }
        val file = assertIs<Fetched.File>(HttpRankingSource(base).file("JP/x.db", dir.resolve("x.db")))
        assertEquals("ranking-br-".repeat(50), Files.readString(file.download.path))
        assertEquals("br, identity", asked.single()["Accept-Encoding"])
    }

    @Test
    fun `a br answer that decodes past the cap is cut off while it is written and deleted`() {
        // 14 bytes sent, 100,000 zeros decoded.
        serve("JP/bomb.db") { answer(it, Base64.getDecoder().decode(BR_ZEROS), "Content-Encoding" to "br") }
        val into = dir.resolve("bomb.db")
        val error =
            assertFailsWith<RaidRefusedException> {
                HttpRankingSource(base, maxFileBytes = 12_000).file("JP/bomb.db", into)
            }
        assertEquals("bomb.db is larger than 12000 bytes", error.message)
        assertFalse(Files.exists(into))
    }

    @Test
    fun `an answer in another encoding fails the run`() {
        serve("JP/x.db") { answer(it, bytes, "Content-Encoding" to "gzip") }
        val into = dir.resolve("x.db")
        val error = assertFailsWith<RankingRunException> { HttpRankingSource(base).file("JP/x.db", into) }
        assertEquals("an answer in 'gzip' cannot be read", error.message)
        assertEquals(emptyList(), Files.list(dir).use { it.toList() })
    }

    @Test
    fun `a file past the cap is cut off while it is written and deleted`() {
        // Sent chunked, with no length: the cap is counted as the bytes arrive.
        serve("JP/big.db") {
            it.sendResponseHeaders(200, 0)
            repeat(10) { _ -> it.responseBody.write(bytes) }
        }
        val into = dir.resolve("big.db")
        val error =
            assertFailsWith<RaidRefusedException> {
                HttpRankingSource(base, maxFileBytes = 12_000).file("JP/big.db", into)
            }
        assertEquals("big.db is larger than 12000 bytes", error.message)
        assertFalse(Files.exists(into))
    }

    /** Headers at once, then one byte every 100 ms, [bytes] in all (none: a stall). */
    private fun drip(
        path: String,
        bytes: Int,
    ) = serve(path) {
        it.sendResponseHeaders(200, 0)
        try {
            // The headers go out first, so that a stall is the body's deadline, not the headers'.
            it.responseBody.flush()
            repeat(bytes) { _ ->
                it.responseBody.write(1)
                it.responseBody.flush()
                Thread.sleep(100)
            }
            if (bytes == 0) Thread.sleep(5_000)
        } catch (_: java.io.IOException) {
            // The client went away at its deadline.
        }
    }

    @Test
    fun `a body that drips or stalls past the deadline fails the run and leaves no file`() {
        drip("JP/drip.db", 50)
        drip("JP/stall.db", 0)
        drip("manifest.json", 50)
        val source = HttpRankingSource(base, timeout = Duration.ofSeconds(1))
        val manifests = { manifestLeftovers() }
        val before = manifests()
        for (name in listOf("drip", "stall")) {
            val into = dir.resolve("$name.db")
            val started = System.nanoTime()
            val error = assertFailsWith<RankingRunException> { source.file("JP/$name.db", into) }
            assertEquals("JP/$name.db took longer than 1 seconds", error.message)
            // A file that was coming in counts towards the raid's three failures.
            assertTrue(error.counts)
            assertTrue(Duration.ofNanos(System.nanoTime() - started) < Duration.ofSeconds(4))
        }
        assertFailsWith<RankingRunException> { source.manifest() }
        assertEquals(emptyList(), Files.list(dir).use { it.toList() })
        assertEquals(before, manifests())
    }

    @Test
    fun `no answer in time does not count towards the raid's failures`() {
        serve("JP/silent.db") { _ -> Thread.sleep(3_000) }
        val source = HttpRankingSource(base, timeout = Duration.ofSeconds(1))
        val error = assertFailsWith<RankingRunException> { source.file("JP/silent.db", dir.resolve("silent.db")) }
        assertEquals("JP/silent.db had no answer within 1 seconds", error.message)
        assertFalse(error.counts)
        assertEquals(emptyList(), Files.list(dir).use { it.toList() })
    }

    /** The manifest's raw files in the temp folder, which the manifest download writes to. */
    private fun manifestLeftovers() =
        Files.list(Path.of(System.getProperty("java.io.tmpdir"))).use { list ->
            list
                .map { it.fileName.toString() }
                .filter { it.startsWith("mollu-ranking-manifest-") }
                .toList()
                .toSet()
        }

    @Test
    fun `a body cut short fails the run`() {
        serve("JP/cut.db") {
            it.sendResponseHeaders(200, 5000)
            it.responseBody.write(bytes, 0, 100)
            it.responseBody.flush()
            it.close()
        }
        val error =
            assertFailsWith<RankingRunException> { HttpRankingSource(base).file("JP/cut.db", dir.resolve("cut.db")) }
        assertTrue(error.message!!.startsWith("JP/cut.db could not be fetched: "))
        assertEquals(emptyList(), Files.list(dir).use { it.toList() })
    }

    @Test
    fun `a broken Brotli stream refuses the raid`() {
        serve("JP/broken.db") { answer(it, bytes, "Content-Encoding" to "br") }
        val error =
            assertFailsWith<RaidRefusedException> {
                HttpRankingSource(
                    base,
                ).file("JP/broken.db", dir.resolve("broken.db"))
            }
        assertTrue(error.message!!.startsWith("JP/broken.db cannot be decoded: "))
        serve("manifest.json") { answer(it, bytes, "Content-Encoding" to "br") }
        val manifest = assertFailsWith<RankingRunException> { HttpRankingSource(base).manifest() }
        // The manifest's name once, not "manifest.json: manifest.json …".
        assertTrue(manifest.message!!.startsWith("manifest.json cannot be decoded: "), manifest.message)
        assertEquals(emptyList(), Files.list(dir).use { it.toList() })
    }

    @Test
    fun `no connection fails the run`() {
        val closed = java.net.ServerSocket(0, 0, java.net.InetAddress.getByName("127.0.0.1")).use { it.localPort }
        val error =
            assertFailsWith<RankingRunException> {
                HttpRankingSource("http://127.0.0.1:$closed/v2/").file("JP/x.db", dir.resolve("x.db"))
            }
        assertTrue(error.message!!.startsWith("JP/x.db could not be fetched: "))
    }

    @Test
    fun `a conditional request sends the stored headers back and a 304 is not modified`() {
        serve("JP/x.parquet") { it.sendResponseHeaders(304, -1) }
        val since = RankingDownload(Path.of(""), "\"a1\"", "Wed, 16 Dec 2026 00:00:00 GMT")
        assertEquals(Fetched.NotModified, HttpRankingSource(base).file("JP/x.parquet", dir.resolve("x.parquet"), since))
        assertEquals("\"a1\"", asked.single()["If-None-Match"])
        assertEquals("Wed, 16 Dec 2026 00:00:00 GMT", asked.single()["If-Modified-Since"])
    }

    @Test
    fun `a redirect is not followed and other statuses fail the run`() {
        serve("JP/moved.db") {
            it.responseHeaders.add("Location", "http://127.0.0.1:1/elsewhere")
            it.sendResponseHeaders(302, -1)
        }
        serve("JP/blocked.db") { it.sendResponseHeaders(403, -1) }
        val source = HttpRankingSource(base)
        assertEquals(
            "JP/moved.db: HTTP 302",
            assertFailsWith<RankingRunException> { source.file("JP/moved.db", dir.resolve("m.db")) }.message,
        )
        assertEquals(
            "JP/blocked.db: HTTP 403",
            assertFailsWith<RankingRunException> { source.file("JP/blocked.db", dir.resolve("b.db")) }.message,
        )
        assertNull(asked.first()["If-None-Match"])
    }

    @Test
    fun `a manifest past 1 MB fails the run`() {
        serve("manifest.json") { answer(it, ByteArray((1 shl 20) + 1)) }
        assertFailsWith<RankingRunException> { HttpRankingSource(base).manifest() }
    }

    @Test
    fun `only an HTTPS address is taken, or HTTP to this machine`() {
        assertFailsWith<IllegalArgumentException> { HttpRankingSource("http://example.invalid/v2/") }
        HttpRankingSource("https://example.invalid/v2/")
    }

    @Test
    fun `a folder source copies the file and refuses a path outside it`() {
        val folder = Files.createDirectories(dir.resolve("copies/JP"))
        Files.write(folder.resolve("20261216.db"), bytes)
        val source = FolderRankingSource(dir.resolve("copies"))
        val file = assertIs<Fetched.File>(source.file("JP/20261216.db", dir.resolve("out.db")))
        assertContentEquals(bytes, Files.readAllBytes(file.download.path))
        assertFailsWith<RaidRefusedException> { source.file("../outside.db", dir.resolve("o.db")) }
    }

    private companion object {
        /** "ranking-br-" 50 times and 100,000 zero bytes, Brotli-encoded. */
        const val BR_TEXT = "GyUC+CVbxOSqENIqgGCs1Ro="
        const val BR_ZEROS = "W5+GgX8CIB4LBLL8AgA="
    }
}
