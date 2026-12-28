package mollu.archive.officialpicture

import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.extension.ExtendWith
import org.springframework.boot.test.system.CapturedOutput
import org.springframework.boot.test.system.OutputCaptureExtension
import java.io.OutputStream
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import java.net.URI
import java.net.UnknownHostException
import java.time.Duration
import java.util.concurrent.CopyOnWriteArrayList
import kotlin.concurrent.thread
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertIs
import kotlin.test.assertTrue

/**
 * The GET of plan section 4 against a made-up server on a local port, which answers each connection
 * with the raw bytes a test writes. The made-up host name resolves to what each test says; only the
 * local server's tests let the loopback address through (production never does, AddressGuardTest).
 * No outside address is ever contacted: [open] always connects to the local port.
 */
@ExtendWith(OutputCaptureExtension::class)
class OfficialPictureFetcherTest {
    private val server = ServerSocket(0, 50, InetAddress.getLoopbackAddress())
    private val requests = CopyOnWriteArrayList<String>()

    @Volatile
    private var answer: (OutputStream) -> Unit = {}

    init {
        thread(isDaemon = true) {
            while (!server.isClosed) {
                val socket =
                    try {
                        server.accept()
                    } catch (_: Exception) {
                        break
                    }
                thread(isDaemon = true) {
                    socket.use {
                        val head = StringBuilder()
                        val input = it.getInputStream()
                        while (!head.endsWith("\r\n\r\n")) {
                            val c = input.read()
                            if (c < 0) break
                            head.append(c.toChar())
                        }
                        requests += head.toString()
                        try {
                            answer(it.getOutputStream())
                        } catch (_: Exception) {
                            // The client hung up.
                        }
                    }
                }
            }
        }
    }

    @AfterEach
    fun stop() = server.close()

    private val opened = CopyOnWriteArrayList<InetAddress>()

    private val local: (Socket, InetAddress, String, Duration) -> Socket = { raw, address, _, _ ->
        opened += address
        raw.apply { connect(InetSocketAddress(InetAddress.getLoopbackAddress(), server.localPort)) }
    }

    private fun fetcher(
        addresses: List<String> = listOf("127.0.0.1"),
        allow: (InetAddress) -> Boolean = { true },
        readTimeout: Duration = Duration.ofSeconds(5),
        total: Duration = Duration.ofSeconds(10),
        maxBytes: Long = 1000,
    ) = OfficialPictureFetcher(
        resolve = { addresses.map(InetAddress::getByName) },
        allow = allow,
        open = local,
        readTimeout = readTimeout,
        totalTimeout = total,
        maxBytes = maxBytes,
    )

    private val uri = URI("https://img.example.test/media/a?name=orig")

    private fun respond(
        head: String,
        body: ByteArray = ByteArray(0),
    ) {
        answer = { out ->
            out.write(head.replace("\n", "\r\n").toByteArray())
            out.write(body)
            out.flush()
        }
    }

    @Test
    fun `a bare GET with fixed headers gets the picture`() {
        val body = byteArrayOf(1, 2, 3, 4)
        respond("HTTP/1.1 200 OK\nContent-Type: image/png\nContent-Length: 4\n\n", body)

        val outcome = assertIs<FetchOutcome.Fetched>(fetcher().fetch(uri))

        assertContentEquals(body, outcome.bytes)
        assertEquals("image/png", outcome.contentType)
        val request = requests.single()
        assertTrue(request.startsWith("GET /media/a?name=orig HTTP/1.1\r\nHost: img.example.test\r\n"), request)
        assertTrue("Connection: close" in request)
    }

    @Test
    fun `a chunked body and one that ends with the connection are read`() {
        respond(
            "HTTP/1.1 200 OK\nContent-Type: image/jpeg; x=y\nTransfer-Encoding: chunked\n\n",
            "3\r\nabc\r\n2\r\nde\r\n0\r\n\r\n".toByteArray(),
        )
        assertContentEquals("abcde".toByteArray(), assertIs<FetchOutcome.Fetched>(fetcher().fetch(uri)).bytes)

        respond("HTTP/1.1 200 OK\nContent-Type: image/jpeg\n\n", "xyz".toByteArray())
        assertContentEquals("xyz".toByteArray(), assertIs<FetchOutcome.Fetched>(fetcher().fetch(uri)).bytes)
    }

    @Test
    fun `a redirect is not followed`() {
        respond("HTTP/1.1 302 Found\nLocation: https://169.254.169.254/latest/meta-data/\nContent-Length: 0\n\n")

        assertEquals(OfficialPictureReason.REDIRECT, failed(fetcher().fetch(uri)).reason)
        assertEquals(1, requests.size)
    }

    @Test
    fun `403 and 429 carry their status, other statuses are a bad answer`() {
        respond("HTTP/1.1 403 Forbidden\nContent-Length: 0\n\n")
        failed(fetcher().fetch(uri)).let {
            assertEquals(OfficialPictureReason.REFUSED, it.reason)
            assertEquals(403, it.status)
        }
        respond("HTTP/1.1 429 Too Many Requests\nContent-Length: 0\n\n")
        failed(fetcher().fetch(uri)).let {
            assertEquals(OfficialPictureReason.RATE_LIMITED, it.reason)
            assertEquals(429, it.status)
        }
        respond("HTTP/1.1 500 Oops\nContent-Length: 0\n\n")
        assertEquals(OfficialPictureReason.BAD_ANSWER, failed(fetcher().fetch(uri)).reason)
        respond("SSH-2.0-not-http\n\n")
        assertEquals(OfficialPictureReason.BAD_ANSWER, failed(fetcher().fetch(uri)).reason)
    }

    @Test
    fun `a wrong type is refused`() {
        respond("HTTP/1.1 200 OK\nContent-Type: text/html\nContent-Length: 3\n\n", "<p>".toByteArray())
        assertEquals(OfficialPictureReason.WRONG_TYPE, failed(fetcher().fetch(uri)).reason)
        respond("HTTP/1.1 200 OK\nContent-Type: image/webp\nContent-Length: 3\n\n", "abc".toByteArray())
        assertEquals(OfficialPictureReason.WRONG_TYPE, failed(fetcher().fetch(uri)).reason)
    }

    @Test
    fun `a file over the limit is refused, by its stated length and while reading`() {
        respond("HTTP/1.1 200 OK\nContent-Type: image/png\nContent-Length: 1001\n\n", ByteArray(1001))
        assertEquals(OfficialPictureReason.TOO_LARGE, failed(fetcher().fetch(uri)).reason)

        respond("HTTP/1.1 200 OK\nContent-Type: image/png\n\n", ByteArray(5000))
        assertEquals(OfficialPictureReason.TOO_LARGE, failed(fetcher().fetch(uri)).reason)

        respond(
            "HTTP/1.1 200 OK\nContent-Type: image/png\nTransfer-Encoding: chunked\n\n",
            "7d0\r\n".toByteArray() + ByteArray(2000),
        )
        assertEquals(OfficialPictureReason.TOO_LARGE, failed(fetcher().fetch(uri)).reason)
    }

    @Test
    fun `a negative length, a chunk size that is empty, negative or not hex, or no CRLF is a bad answer`() {
        respond("HTTP/1.1 200 OK\nContent-Type: image/png\nContent-Length: -1\n\n", ByteArray(3))
        assertEquals(OfficialPictureReason.BAD_ANSWER, failed(fetcher().fetch(uri)).reason)

        respond("HTTP/1.1 200 OK\nContent-Type: image/png\nContent-Length: x\n\n", ByteArray(3))
        assertEquals(OfficialPictureReason.BAD_ANSWER, failed(fetcher().fetch(uri)).reason)

        respond(
            "HTTP/1.1 200 OK\nContent-Type: image/png\nTransfer-Encoding: chunked\n\n",
            "-3\r\nabc\r\n0\r\n\r\n".toByteArray(),
        )
        assertEquals(OfficialPictureReason.BAD_ANSWER, failed(fetcher().fetch(uri)).reason)

        respond(
            "HTTP/1.1 200 OK\nContent-Type: image/png\nTransfer-Encoding: chunked\n\n",
            "zz\r\nabc\r\n0\r\n\r\n".toByteArray(),
        )
        assertEquals(OfficialPictureReason.BAD_ANSWER, failed(fetcher().fetch(uri)).reason)

        // An empty size line.
        respond(
            "HTTP/1.1 200 OK\nContent-Type: image/png\nTransfer-Encoding: chunked\n\n",
            "\r\nabc\r\n0\r\n\r\n".toByteArray(),
        )
        assertEquals(OfficialPictureReason.BAD_ANSWER, failed(fetcher().fetch(uri)).reason)

        // A chunk not ended by CRLF.
        respond(
            "HTTP/1.1 200 OK\nContent-Type: image/png\nTransfer-Encoding: chunked\n\n",
            "3\r\nabcXY\r\n0\r\n\r\n".toByteArray(),
        )
        assertEquals(OfficialPictureReason.BAD_ANSWER, failed(fetcher().fetch(uri)).reason)
    }

    @Test
    fun `a body shorter than its length is a broken connection`() {
        respond("HTTP/1.1 200 OK\nContent-Type: image/png\nContent-Length: 10\n\n", ByteArray(3))
        assertEquals(OfficialPictureReason.CONNECTION_FAILED, failed(fetcher().fetch(uri)).reason)
    }

    @Test
    fun `a stalled answer times out on the read timeout`() {
        answer = { Thread.sleep(3000) }
        assertEquals(
            OfficialPictureReason.TIMEOUT,
            failed(fetcher(readTimeout = Duration.ofMillis(200)).fetch(uri)).reason,
        )
    }

    @Test
    fun `a slow trickle times out on the limit for the whole request`() {
        answer = { out ->
            out.write("HTTP/1.1 200 OK\r\nContent-Type: image/png\r\n\r\n".toByteArray())
            repeat(50) {
                out.write(0)
                out.flush()
                Thread.sleep(100)
            }
        }
        val started = System.nanoTime()

        val outcome = fetcher(readTimeout = Duration.ofSeconds(2), total = Duration.ofMillis(800)).fetch(uri)

        assertEquals(OfficialPictureReason.TIMEOUT, failed(outcome).reason)
        assertTrue(Duration.ofNanos(System.nanoTime() - started) < Duration.ofSeconds(3))
    }

    @Test
    fun `a name that resolves to a private or loopback address is refused before any connection`() {
        for (address in listOf(
            "127.0.0.1",
            "10.0.0.5",
            "192.168.0.10",
            "169.254.169.254",
            "fd00:ec2::254",
            "fe80::1",
            "::ffff:127.0.0.1",
        )) {
            val outcome = fetcher(listOf(address), allow = AddressGuard::allowed).fetch(uri)
            assertEquals(OfficialPictureReason.PRIVATE_ADDRESS, failed(outcome).reason, address)
        }
        assertEquals(0, requests.size)
    }

    @Test
    fun `a name with one public and one private address is refused`() {
        val outcome = fetcher(listOf("8.8.8.8", "10.0.0.5"), allow = AddressGuard::allowed).fetch(uri)

        assertEquals(OfficialPictureReason.PRIVATE_ADDRESS, failed(outcome).reason)
        assertEquals(0, requests.size)
    }

    @Test
    fun `a name without an address is refused and logged as a failed lookup`(output: CapturedOutput) {
        val none = OfficialPictureFetcher(resolve = { throw UnknownHostException(it) }, open = local)
        assertEquals(OfficialPictureReason.NAME_NOT_FOUND, failed(none.fetch(uri)).reason)
        val empty = OfficialPictureFetcher(resolve = { emptyList() }, open = local)
        assertEquals(OfficialPictureReason.NAME_NOT_FOUND, failed(empty.fetch(uri)).reason)
        assertTrue(output.out.contains("Name lookup failed for img.example.test: UnknownHostException"), output.out)
        assertTrue(output.out.contains("Name lookup failed for img.example.test: no address"), output.out)
        assertEquals(0, requests.size)
    }

    @Test
    fun `a lookup that does not answer is cut off at the limit for the whole request`(output: CapturedOutput) {
        val slow =
            OfficialPictureFetcher(
                resolve = {
                    Thread.sleep(5000)
                    listOf(InetAddress.getByName("8.8.8.8"))
                },
                open = local,
                totalTimeout = Duration.ofMillis(300),
            )
        val started = System.nanoTime()
        assertEquals(OfficialPictureReason.TIMEOUT, failed(slow.fetch(uri)).reason)
        assertTrue(Duration.ofNanos(System.nanoTime() - started) < Duration.ofSeconds(3))
        assertTrue(output.out.contains("Name lookup failed for img.example.test: no answer in time"), output.out)
    }

    @Test
    fun `the connection goes to the checked address`() {
        respond("HTTP/1.1 200 OK\nContent-Type: image/png\nContent-Length: 1\n\n", byteArrayOf(1))
        assertIs<FetchOutcome.Fetched>(fetcher(addresses = listOf("8.8.8.8")).fetch(uri))
        assertEquals(listOf(InetAddress.getByName("8.8.8.8")), opened.toList())
    }

    @Test
    fun `the production fetcher checks addresses with AddressGuard`() {
        val production = OfficialPictureFetcher(resolve = { listOf(InetAddress.getLoopbackAddress()) }, open = local)
        assertEquals(OfficialPictureReason.PRIVATE_ADDRESS, failed(production.fetch(uri)).reason)
        assertEquals(0, requests.size + opened.size)
    }

    @Test
    fun `too many header lines or one too long is a bad answer`() {
        val many = (1..OfficialPictureFetcher.MAX_HEADERS + 1).joinToString("") { "X-Same: $it\n" }
        respond("HTTP/1.1 200 OK\nContent-Type: image/png\n$many\n")
        assertEquals(OfficialPictureReason.BAD_ANSWER, failed(fetcher().fetch(uri)).reason)
        val long = "a".repeat(OfficialPictureFetcher.MAX_LINE)
        respond("HTTP/1.1 200 OK\nContent-Type: image/png\nX-Long: $long\n\n")
        assertEquals(OfficialPictureReason.BAD_ANSWER, failed(fetcher().fetch(uri)).reason)
        // At the limit, Content-Type and Content-Length included, it is read.
        val enough = (1..OfficialPictureFetcher.MAX_HEADERS - 2).joinToString("") { "X-Same: $it\n" }
        respond("HTTP/1.1 200 OK\nContent-Type: image/png\n${enough}Content-Length: 1\n\n", byteArrayOf(1))
        assertIs<FetchOutcome.Fetched>(fetcher().fetch(uri))
    }

    @Test
    fun `a host that cannot be reached is a connection failure`() {
        val closed =
            OfficialPictureFetcher(resolve = { listOf(InetAddress.getByName("8.8.8.8")) }, open = { raw, _, _, _ ->
                raw.apply {
                    connect(
                        InetSocketAddress(
                            InetAddress.getLoopbackAddress(),
                            ServerSocket(0, 1, InetAddress.getLoopbackAddress()).use { it.localPort },
                        ),
                    )
                }
            })
        assertEquals(OfficialPictureReason.CONNECTION_FAILED, failed(closed.fetch(uri)).reason)
    }

    private fun failed(outcome: FetchOutcome) = assertIs<FetchOutcome.Failed>(outcome)
}
