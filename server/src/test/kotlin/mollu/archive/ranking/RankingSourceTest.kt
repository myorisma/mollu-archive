package mollu.archive.ranking

import com.sun.net.httpserver.HttpExchange
import com.sun.net.httpserver.HttpServer
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.io.TempDir
import java.net.InetSocketAddress
import java.nio.file.Files
import java.nio.file.Path
import java.util.Base64
import kotlin.test.Test
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertIs
import kotlin.test.assertNull

/** The source's address, played by a fake server on this machine: nothing here leaves the PC. */
class RankingSourceTest {
    @TempDir
    lateinit var dir: Path

    private val server: HttpServer = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0).apply { start() }
    private val base = "http://127.0.0.1:${server.address.port}/v2/"
    private val asked = mutableListOf<Map<String, String?>>()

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
        assertFalse(Files.exists(into))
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
