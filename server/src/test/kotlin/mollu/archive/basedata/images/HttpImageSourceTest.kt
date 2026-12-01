package mollu.archive.basedata.images

import mollu.archive.assets.TestWebp
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.Test
import org.springframework.util.unit.DataSize
import java.io.IOException
import java.net.InetAddress
import java.net.ServerSocket
import java.time.Duration
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicReference
import kotlin.concurrent.thread
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertIs
import kotlin.test.assertTrue

/**
 * The HTTP icon source against a local server on 127.0.0.1 (plan step 4, section 14, test 4). No
 * internet. The size limit is a few KB, so that the failures are quick. Tests that expect an answer
 * use a timeout of a few seconds, so that a slow runner warming up the client and the server does
 * not turn a success into a timeout; only the stall tests use [STALL_TIMEOUT], so that they end fast.
 */
class HttpImageSourceTest {
    private val server = IconServer()

    @AfterEach
    fun stopServer() = server.close()

    private fun source(
        maxBytes: DataSize = DataSize.ofKilobytes(4),
        readTimeout: Duration = TIMEOUT,
    ) = HttpImageSource(connectTimeout = TIMEOUT, readTimeout = readTimeout, maxBytes = maxBytes)

    private fun fetch(
        studentId: Int = ID,
        url: String = server.iconUrl(studentId),
        source: HttpImageSource = source(),
    ): IconFetch = source.fetch(studentId, url)

    private fun assertFailed(
        reason: StudentIconFailureReason,
        fetched: IconFetch,
    ): IconFetch.Failed {
        val failed = assertIs<IconFetch.Failed>(fetched)
        assertEquals(reason, failed.reason, failed.message)
        assertTrue(failed.requested, "a request went out")
        return failed
    }

    @Test
    fun `fetches the icon with the importer's User-Agent and asks for WebP`() {
        val fetched = assertIs<IconFetch.Fetched>(fetch())

        assertContentEquals(TestWebp.bytes(ID), fetched.bytes)
        assertTrue(fetched.requested)
        assertEquals(listOf(server.iconPath(ID)), server.requests)
        assertTrue(
            Regex(
                """mollu-archive-importer/\S+ \(\+https://mollu-archive\.app\)""",
            ).matches(server.userAgents.single()),
            server.userAgents.single(),
        )
        assertEquals("image/webp", server.accepts.single())
    }

    @Test
    fun `a content type with parameters is still WebP`() {
        server.answer(server.iconPath(ID), 200, "image/webp; charset=binary", TestWebp.bytes(ID))

        assertIs<IconFetch.Fetched>(fetch())
    }

    @Test
    fun `SchaleDB's web page for a missing icon is notWebp`() {
        server.answerPage(server.iconPath(ID))

        val failed = assertFailed(StudentIconFailureReason.NOT_WEBP, fetch())
        assertTrue("text/html" in failed.message, failed.message)

        server.answer(server.iconPath(ID), 200, null, TestWebp.bytes(ID))
        assertFailed(StudentIconFailureReason.NOT_WEBP, fetch())
    }

    @Test
    fun `WebP as the type but not as the bytes is badSignature`() {
        server.answer(server.iconPath(ID), 200, "image/webp", "<!doctype html>".toByteArray())

        assertFailed(StudentIconFailureReason.BAD_SIGNATURE, fetch())
    }

    @Test
    fun `404 and redirects are httpStatus, and a redirect is not followed`() {
        server.answer(server.iconPath(ID), 404, "text/plain", "missing".toByteArray())
        assertFailed(StudentIconFailureReason.HTTP_STATUS, fetch())

        server.answer(server.iconPath(ID)) {
            it.responseHeaders.add("Location", server.iconUrl(OTHER_ID))
            IconServer.respond(it, 302, null, ByteArray(0))
        }
        val failed = assertFailed(StudentIconFailureReason.HTTP_STATUS, fetch())
        assertTrue("302" in failed.message, failed.message)
        assertEquals(
            listOf(server.iconPath(ID), server.iconPath(ID)),
            server.requests,
            "the redirect target was not asked for",
        )
    }

    @Test
    fun `403, 429 and 5xx are httpBlocked`() {
        for (status in listOf(403, 429, 500, 503)) {
            server.answer(server.iconPath(ID), status, "text/plain", "blocked".toByteArray())
            val failed = assertFailed(StudentIconFailureReason.HTTP_BLOCKED, fetch())
            assertTrue("$status" in failed.message, failed.message)
        }
        // Other 4xx are no block signal.
        server.answer(server.iconPath(ID), 410, "text/plain", "gone".toByteArray())
        assertFailed(StudentIconFailureReason.HTTP_STATUS, fetch())
    }

    @Test
    fun `a response that does not start within the read timeout is timeout`() {
        server.answer(server.iconPath(ID)) {
            server.stall.await(STALL_SECONDS, TimeUnit.SECONDS)
            IconServer.respond(it, 200, "image/webp", TestWebp.bytes(ID))
        }

        val started = System.nanoTime()
        assertFailed(StudentIconFailureReason.TIMEOUT, fetch(source = source(readTimeout = STALL_TIMEOUT)))
        val elapsed = Duration.ofNanos(System.nanoTime() - started)
        assertTrue(elapsed < Duration.ofSeconds(STALL_SECONDS / 2), "took $elapsed")
    }

    @Test
    fun `a body that stops halfway is a block signal`() {
        val bytes = TestWebp.bytes(ID)
        server.answer(server.iconPath(ID)) {
            it.responseHeaders.add("Content-Type", "image/webp")
            it.sendResponseHeaders(200, bytes.size.toLong())
            it.responseBody.write(bytes, 0, bytes.size / 2)
            it.responseBody.flush()
            server.stall.await(STALL_SECONDS, TimeUnit.SECONDS)
        }

        val failed = assertIs<IconFetch.Failed>(fetch(source = source(readTimeout = STALL_TIMEOUT)))
        assertTrue(failed.reason.isBlockSignal, "${failed.reason}: ${failed.message}")
    }

    @Test
    fun `a closed port is ioError`() {
        val closedPort = ServerSocket(0, 1, InetAddress.getLoopbackAddress()).use { it.localPort }

        val failed =
            assertFailed(
                StudentIconFailureReason.IO_ERROR,
                fetch(url = "http://127.0.0.1:$closedPort/images/student/icon/$ID.webp"),
            )
        assertTrue("$closedPort" in failed.message, failed.message)
    }

    @Test
    fun `a picture larger than the limit is tooLarge, with or without a declared length`() {
        val big = TestWebp.bytes(ID) + ByteArray(8 * 1024)
        val limit = DataSize.ofKilobytes(4)

        server.answer(server.iconPath(ID), 200, "image/webp", big)
        assertFailed(StudentIconFailureReason.TOO_LARGE, fetch(source = source(limit)))

        server.answer(server.iconPath(ID)) { IconServer.respond(it, 200, "image/webp", big, chunked = true) }
        assertFailed(StudentIconFailureReason.TOO_LARGE, fetch(source = source(limit)))

        // Exactly the limit is still fine.
        val exact = big.copyOf(4 * 1024)
        server.answer(server.iconPath(ID)) { IconServer.respond(it, 200, "image/webp", exact, chunked = true) }
        assertContentEquals(exact, assertIs<IconFetch.Fetched>(fetch(source = source(limit))).bytes)
    }

    @Test
    fun `a rejected response is not read to its end`() {
        // A long body that trickles in: reading it to the end would take until the read timeout.
        val slow =
            HttpImageSource(
                connectTimeout = TIMEOUT,
                readTimeout = SLOW_READ_TIMEOUT,
                maxBytes = DataSize.ofKilobytes(4),
            )
        val cases =
            listOf(
                Triple(403, "text/plain", StudentIconFailureReason.HTTP_BLOCKED),
                Triple(200, "text/html", StudentIconFailureReason.NOT_WEBP),
                Triple(200, "image/webp", StudentIconFailureReason.TOO_LARGE),
            )
        val slowCases = mutableListOf<String>()
        for ((status, contentType, reason) in cases) {
            server.answer(server.iconPath(ID)) {
                it.responseHeaders.add("Content-Type", contentType)
                it.sendResponseHeaders(status, HUGE_LENGTH)
                val chunk = ByteArray(1024) { 'x'.code.toByte() }
                // Ends when the client goes away (the write fails) or the server closes.
                while (!server.stall.await(TRICKLE_MILLIS, TimeUnit.MILLISECONDS)) {
                    it.responseBody.write(chunk)
                    it.responseBody.flush()
                }
            }

            val started = System.nanoTime()
            assertFailed(reason, fetch(source = slow))
            val elapsed = Duration.ofNanos(System.nanoTime() - started)

            if (elapsed >= SLOW_READ_TIMEOUT.dividedBy(5)) slowCases += "$status $contentType took $elapsed"
        }
        assertEquals(emptyList(), slowCases)
    }

    @Test
    fun `an address that cannot be sent is sourceNotAllowed without a request`() {
        val urls = listOf("ftp://127.0.0.1/icon.webp", "http:///icon.webp", "mailto:icons@example.test", "http://a b/")
        for (url in urls) {
            val failed = assertIs<IconFetch.Failed>(fetch(url = url), url)

            assertEquals(StudentIconFailureReason.SOURCE_NOT_ALLOWED, failed.reason, "$url: ${failed.message}")
            assertEquals(false, failed.requested, url)
        }
        assertEquals(emptyList(), server.requests)
    }

    @Test
    fun `a malformed Content-Length is a block signal after the request went out`() {
        // Seen on JDK 25 and Spring 7.1: the JDK client fails to parse it when it starts on the
        // body (a NumberFormatException), and Spring's client throws that from exchange().
        val head =
            "HTTP/1.1 200 OK\r\nContent-Type: image/webp\r\nContent-Length: abc\r\nConnection: close\r\n\r\n"
        ServerSocket(0, 1, InetAddress.getLoopbackAddress()).use { listener ->
            val requestLine = AtomicReference<String>()
            val served =
                thread {
                    try {
                        listener.accept().use { socket ->
                            val input = socket.getInputStream().bufferedReader(Charsets.ISO_8859_1)
                            requestLine.set(input.readLine())
                            while (!input.readLine().isNullOrEmpty()) {
                                // The rest of the request head.
                            }
                            socket.getOutputStream().apply {
                                write(head.toByteArray(Charsets.ISO_8859_1))
                                write(TestWebp.bytes(ID))
                                flush()
                            }
                        }
                    } catch (_: IOException) {
                        // The listener closed before a request came; the assertions below say so.
                    }
                }

            val failed =
                assertIs<IconFetch.Failed>(
                    fetch(url = "http://127.0.0.1:${listener.localPort}/images/student/icon/$ID.webp"),
                )
            served.join(Duration.ofSeconds(STALL_SECONDS).toMillis())

            assertEquals("GET /images/student/icon/$ID.webp HTTP/1.1", requestLine.get())
            assertTrue(failed.requested, failed.message)
            assertTrue(failed.reason.isBlockSignal, "${failed.reason}: ${failed.message}")
        }
    }

    companion object {
        private const val ID = 91001
        private const val OTHER_ID = 91002

        /** For requests that should be answered: far above a slow runner's first request. */
        private val TIMEOUT: Duration = Duration.ofSeconds(5)

        /** For a handler that stalls on purpose: the read gives up quickly. */
        private val STALL_TIMEOUT: Duration = Duration.ofMillis(200)

        /** A stalled handler gives up after this long; a timeout must come far sooner. */
        private const val STALL_SECONDS = 10L

        /** Long enough that a body read to its end shows; a rejection must come far sooner. */
        private val SLOW_READ_TIMEOUT: Duration = Duration.ofSeconds(5)
        private const val HUGE_LENGTH = 50L * 1024 * 1024
        private const val TRICKLE_MILLIS = 20L
    }
}
