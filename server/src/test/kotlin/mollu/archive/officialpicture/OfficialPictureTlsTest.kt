package mollu.archive.officialpicture

import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.BeforeAll
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.Timeout
import org.junit.jupiter.api.assertThrows
import org.junit.jupiter.api.io.TempDir
import java.io.File
import java.io.IOException
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.net.URI
import java.nio.file.Path
import java.security.KeyStore
import java.time.Duration
import java.util.concurrent.TimeUnit
import javax.net.ssl.KeyManagerFactory
import javax.net.ssl.SSLContext
import javax.net.ssl.SSLServerSocket
import javax.net.ssl.SSLSocketFactory
import javax.net.ssl.TrustManagerFactory
import kotlin.concurrent.thread
import kotlin.test.assertEquals
import kotlin.test.assertIs
import kotlin.test.assertTrue

/**
 * The TLS side of the fetch (plan section 4, "Connection") against local servers only: the
 * certificate is checked against the host name, and the limit for the whole request holds over the
 * handshake. The certificate is made up for `good.test` when the tests start (the JDK's keytool) and
 * trusted only here.
 */
class OfficialPictureTlsTest {
    private val servers = mutableListOf<ServerSocket>()

    @AfterEach
    fun stop() = servers.forEach { it.close() }

    /** A TLS server for `good.test` that answers each connection with a small PNG answer. */
    private fun tlsServer(): Int {
        val server =
            context(keys = true).serverSocketFactory.createServerSocket(0, 50, InetAddress.getLoopbackAddress())
                as SSLServerSocket
        servers += server
        thread(isDaemon = true) {
            while (!server.isClosed) {
                val socket =
                    try {
                        server.accept()
                    } catch (_: IOException) {
                        break
                    }
                thread(isDaemon = true) {
                    try {
                        socket.use {
                            val input = it.getInputStream()
                            val head = StringBuilder()
                            while (!head.endsWith("\r\n\r\n")) {
                                head.append(input.read().takeIf { c -> c >= 0 }?.toChar() ?: break)
                            }
                            it.getOutputStream().write(
                                "HTTP/1.1 200 OK\r\nContent-Type: image/png\r\nContent-Length: 1\r\n\r\n\u0001"
                                    .toByteArray(),
                            )
                        }
                    } catch (_: IOException) {
                        // The client refused the certificate.
                    }
                }
            }
        }
        return server.localPort
    }

    private fun open(
        port: Int,
        host: String,
    ): (Socket, InetAddress, String, Duration) -> Socket =
        { raw, _, _, timeout ->
            OfficialPictureFetcher.tls(raw, InetAddress.getLoopbackAddress(), host, timeout, clientFactory, port)
        }

    @Test
    fun `the certificate must name the host`() {
        val port = tlsServer()
        val good =
            OfficialPictureFetcher(
                resolve = { listOf(InetAddress.getByName("8.8.8.8")) },
                open = open(port, "good.test"),
            )
        assertIs<FetchOutcome.Fetched>(good.fetch(URI("https://good.test/media/a")))

        assertThrows<IOException> {
            OfficialPictureFetcher.tls(
                Socket(),
                InetAddress.getLoopbackAddress(),
                "bad.test",
                Duration.ofSeconds(2),
                clientFactory,
                port,
            )
        }
        val bad =
            OfficialPictureFetcher(
                resolve = { listOf(InetAddress.getByName("8.8.8.8")) },
                open = open(port, "bad.test"),
            )
        assertEquals(
            OfficialPictureReason.CONNECTION_FAILED,
            assertIs<FetchOutcome.Failed>(bad.fetch(URI("https://bad.test/media/a"))).reason,
        )
    }

    @Test
    @Timeout(10)
    fun `a handshake that trickles is cut off at the limit for the whole request`() {
        // A TLS record header that states 16000 bytes, then one byte every 200 ms: each read of the
        // handshake gets a byte well inside its own timeout, so only the whole-request limit ends it.
        val server = ServerSocket(0, 50, InetAddress.getLoopbackAddress())
        servers += server
        thread(isDaemon = true) {
            try {
                server.accept().use {
                    val out = it.getOutputStream()
                    out.write(byteArrayOf(0x16, 0x03, 0x03, 0x3e, 0x80.toByte()))
                    while (true) {
                        out.write(0)
                        out.flush()
                        Thread.sleep(200)
                    }
                }
            } catch (_: Exception) {
                // The client hung up.
            }
        }
        val trickled =
            OfficialPictureFetcher(
                resolve = { listOf(InetAddress.getByName("8.8.8.8")) },
                open = open(server.localPort, "good.test"),
                totalTimeout = Duration.ofSeconds(1),
            )

        val started = System.nanoTime()
        val outcome = assertIs<FetchOutcome.Failed>(trickled.fetch(URI("https://good.test/media/a")))

        assertEquals(OfficialPictureReason.TIMEOUT, outcome.reason)
        assertTrue(Duration.ofNanos(System.nanoTime() - started) < Duration.ofSeconds(4))
    }

    companion object {
        private const val PASSWORD = "made-up-only"
        private lateinit var keyStore: KeyStore
        private lateinit var clientFactory: SSLSocketFactory

        private fun context(keys: Boolean): SSLContext =
            SSLContext.getInstance("TLS").apply {
                if (keys) {
                    val kmf = KeyManagerFactory.getInstance(KeyManagerFactory.getDefaultAlgorithm())
                    kmf.init(keyStore, PASSWORD.toCharArray())
                    init(kmf.keyManagers, null, null)
                } else {
                    val tmf = TrustManagerFactory.getInstance(TrustManagerFactory.getDefaultAlgorithm())
                    tmf.init(keyStore)
                    init(null, tmf.trustManagers, null)
                }
            }

        @BeforeAll
        @JvmStatic
        fun makeCertificate(
            @TempDir dir: Path,
        ) {
            val file = dir.resolve("made-up.p12").toFile()
            val keytool = File(System.getProperty("java.home"), "bin/keytool").path
            val process =
                ProcessBuilder(
                    keytool,
                    "-genkeypair",
                    "-alias",
                    "good",
                    "-keyalg",
                    "EC",
                    "-groupname",
                    "secp256r1",
                    "-dname",
                    "CN=good.test",
                    "-ext",
                    "SAN=dns:good.test",
                    "-validity",
                    "2",
                    "-keystore",
                    file.path,
                    "-storetype",
                    "PKCS12",
                    "-storepass",
                    PASSWORD,
                    "-keypass",
                    PASSWORD,
                ).redirectErrorStream(true).start()
            val output = process.inputStream.readAllBytes().toString(Charsets.UTF_8)
            check(process.waitFor(60, TimeUnit.SECONDS) && process.exitValue() == 0) { output }
            keyStore =
                KeyStore.getInstance("PKCS12").apply { file.inputStream().use { load(it, PASSWORD.toCharArray()) } }
            clientFactory = context(keys = false).socketFactory
        }
    }
}
