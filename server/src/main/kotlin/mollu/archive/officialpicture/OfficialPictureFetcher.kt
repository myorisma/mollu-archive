package mollu.archive.officialpicture

import org.slf4j.LoggerFactory
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.io.InputStream
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.Socket
import java.net.SocketTimeoutException
import java.net.URI
import java.net.UnknownHostException
import java.time.Duration
import java.util.concurrent.CompletableFuture
import java.util.concurrent.ExecutionException
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.TimeoutException
import java.util.concurrent.atomic.AtomicBoolean
import javax.net.ssl.SNIHostName
import javax.net.ssl.SSLSocket
import javax.net.ssl.SSLSocketFactory

/** What one fetch gave: the bytes and the answer's type, or the reason it failed. */
sealed interface FetchOutcome {
    class Fetched(
        val bytes: ByteArray,
        val contentType: String,
    ) : FetchOutcome

    class Failed(
        val reason: OfficialPictureReason,
        /** The status of a 403 or 429, which stops the host. */
        val status: Int? = null,
    ) : FetchOutcome
}

/**
 * One bare GET of an official picture address (plan section 4, "Connection"). The name is resolved
 * once and every address it gives must pass [allow], or nothing is sent; the connection goes to the
 * first checked address, and TLS is checked against the host name ([tls]). The method and the headers
 * are fixed here; nothing from the request row sets them. Redirects are not followed.
 *
 * Connect and read timeouts, and [totalTimeout] for the whole request, name lookup and TLS handshake
 * included: the lookup is waited for only until the deadline, and a watchdog armed before the connect
 * closes the raw socket at the deadline, which ends any read, so a slow trickle cannot hold the step
 * (a TLS read can wait for a whole record, each inner read with a fresh timeout). The body is cut off
 * past [maxBytes].
 *
 * [resolve] and [open] are for tests, which serve made-up files on a local port; [open] gets the raw
 * socket the watchdog closes and the checked address it must connect to.
 */
class OfficialPictureFetcher(
    private val resolve: (String) -> List<InetAddress> = { InetAddress.getAllByName(it).toList() },
    private val allow: (InetAddress) -> Boolean = AddressGuard::allowed,
    private val open: (raw: Socket, address: InetAddress, host: String, connectTimeout: Duration) -> Socket = ::tls,
    private val connectTimeout: Duration = Duration.ofSeconds(5),
    private val readTimeout: Duration = Duration.ofSeconds(20),
    private val totalTimeout: Duration = Duration.ofSeconds(60),
    private val maxBytes: Long = MAX_BYTES,
    private val userAgent: String = USER_AGENT,
) {
    private val log = LoggerFactory.getLogger(javaClass)

    /** [uri] must have passed [OfficialPictureSources.parse]. */
    fun fetch(uri: URI): FetchOutcome {
        val deadline = System.nanoTime() + totalTimeout.toNanos()
        val raw = Socket()
        val expired = AtomicBoolean(false)
        val watchdog =
            WATCHDOG.schedule(
                {
                    expired.set(true)
                    raw.close()
                },
                totalTimeout.toNanos(),
                TimeUnit.NANOSECONDS,
            )
        try {
            val addresses =
                when (val found = lookup(uri.host, deadline)) {
                    is Lookup.Found -> found.addresses
                    is Lookup.Failed -> return found.outcome
                }
            if (!addresses.all(allow)) return FetchOutcome.Failed(OfficialPictureReason.PRIVATE_ADDRESS)
            return open(raw, addresses.first(), uri.host, connectTimeout).use { socket ->
                val target = uri.rawPath + (uri.rawQuery?.let { "?$it" } ?: "")
                val request =
                    "GET $target HTTP/1.1\r\nHost: ${uri.host}\r\nUser-Agent: $userAgent\r\n" +
                        "Accept: image/png, image/jpeg\r\nAccept-Encoding: identity\r\nConnection: close\r\n\r\n"
                socket.getOutputStream().apply {
                    write(request.toByteArray(Charsets.US_ASCII))
                    flush()
                }
                read(DeadlineInput(socket, readTimeout, deadline))
            }
        } catch (e: SocketTimeoutException) {
            return FetchOutcome.Failed(OfficialPictureReason.TIMEOUT)
        } catch (e: IOException) {
            return FetchOutcome.Failed(
                if (expired.get()) OfficialPictureReason.TIMEOUT else OfficialPictureReason.CONNECTION_FAILED,
            )
        } finally {
            watchdog.cancel(false)
            raw.close()
        }
    }

    private sealed interface Lookup {
        class Found(
            val addresses: List<InetAddress>,
        ) : Lookup

        class Failed(
            val outcome: FetchOutcome.Failed,
        ) : Lookup
    }

    /**
     * The host's addresses, waited for until [deadline]. A failed lookup is logged as such, apart from
     * the refused, blocked and HTTP failures, since a blocked resolver looks like a missing name.
     */
    private fun lookup(
        host: String,
        deadline: Long,
    ): Lookup {
        val failed = { cause: String, reason: OfficialPictureReason ->
            log.warn("Name lookup failed for {}: {}", host, cause)
            Lookup.Failed(FetchOutcome.Failed(reason))
        }
        val addresses =
            try {
                CompletableFuture
                    .supplyAsync({ resolve(host) }, LOOKUPS)
                    .get(deadline - System.nanoTime(), TimeUnit.NANOSECONDS)
            } catch (e: TimeoutException) {
                return failed("no answer in time", OfficialPictureReason.TIMEOUT)
            } catch (e: ExecutionException) {
                val cause = e.cause
                if (cause !is UnknownHostException) throw cause ?: e
                return failed("${cause.javaClass.simpleName}: ${cause.message}", OfficialPictureReason.NAME_NOT_FOUND)
            }
        if (addresses.isEmpty()) return failed("no address", OfficialPictureReason.NAME_NOT_FOUND)
        return Lookup.Found(addresses)
    }

    private fun read(input: DeadlineInput): FetchOutcome {
        val status =
            input.line()?.let {
                STATUS
                    .matchEntire(it)
                    ?.groupValues
                    ?.get(1)
                    ?.toInt()
            }
        val headers = mutableMapOf<String, String>()
        var lines = 0
        while (true) {
            val line = input.line() ?: return FetchOutcome.Failed(OfficialPictureReason.BAD_ANSWER)
            if (line.isEmpty()) break
            if (++lines > MAX_HEADERS) return FetchOutcome.Failed(OfficialPictureReason.BAD_ANSWER)
            val colon = line.indexOf(':')
            if (colon > 0) headers[line.substring(0, colon).trim().lowercase()] = line.substring(colon + 1).trim()
        }
        when (status) {
            null -> return FetchOutcome.Failed(OfficialPictureReason.BAD_ANSWER)
            in 300..399 -> return FetchOutcome.Failed(OfficialPictureReason.REDIRECT)
            403 -> return FetchOutcome.Failed(OfficialPictureReason.REFUSED, 403)
            429 -> return FetchOutcome.Failed(OfficialPictureReason.RATE_LIMITED, 429)
            200 -> Unit
            else -> return FetchOutcome.Failed(OfficialPictureReason.BAD_ANSWER)
        }
        val type = headers["content-type"]?.substringBefore(';')?.trim()?.lowercase()
        if (type != "image/png" && type != "image/jpeg") return FetchOutcome.Failed(OfficialPictureReason.WRONG_TYPE)
        val length =
            headers["content-length"]?.let {
                it.toLongOrNull()
                    ?: return FetchOutcome.Failed(OfficialPictureReason.BAD_ANSWER)
            }
        if (length != null && length < 0) return FetchOutcome.Failed(OfficialPictureReason.BAD_ANSWER)
        if (length != null && length > maxBytes) return FetchOutcome.Failed(OfficialPictureReason.TOO_LARGE)
        val chunked = headers["transfer-encoding"]?.lowercase() == "chunked"
        val body = ByteArrayOutputStream()
        val complete =
            if (chunked) {
                try {
                    input.chunks(body, maxBytes)
                } catch (_: BadChunk) {
                    return FetchOutcome.Failed(OfficialPictureReason.BAD_ANSWER)
                }
            } else {
                input.copy(body, length ?: (maxBytes + 1), maxBytes)
            }
        if (body.size() > maxBytes) return FetchOutcome.Failed(OfficialPictureReason.TOO_LARGE)
        if (!complete) return FetchOutcome.Failed(OfficialPictureReason.CONNECTION_FAILED)
        return FetchOutcome.Fetched(body.toByteArray(), type)
    }

    /** A chunk whose size is not a hex number of at least zero, or that CRLF does not end. */
    private class BadChunk : RuntimeException()

    /** The socket's input, each read bounded by the read timeout and what is left of the whole request. */
    private class DeadlineInput(
        private val socket: Socket,
        private val readTimeout: Duration,
        private val deadline: Long,
    ) {
        private val input: InputStream = socket.getInputStream().buffered()

        private fun byte(): Int {
            arm()
            return input.read()
        }

        private fun arm() {
            val left = Duration.ofNanos(deadline - System.nanoTime())
            if (left <= Duration.ZERO) throw SocketTimeoutException("the request took too long")
            socket.soTimeout = minOf(left, readTimeout).toMillis().coerceAtLeast(1).toInt()
        }

        /** One header line without its CRLF; null at the end of the stream or past the line limit. */
        fun line(): String? {
            val out = StringBuilder()
            while (out.length <= MAX_LINE) {
                when (val c = byte()) {
                    -1 -> return null
                    '\n'.code -> return out.toString().removeSuffix("\r")
                    else -> out.append(c.toChar())
                }
            }
            return null
        }

        /** Copies up to [length] bytes, stopping once past [max]; whether the body ended as stated. */
        fun copy(
            out: ByteArrayOutputStream,
            length: Long,
            max: Long,
        ): Boolean {
            val buffer = ByteArray(BUFFER)
            var left = length
            while (left > 0 && out.size() <= max) {
                arm()
                val n = input.read(buffer, 0, minOf(left, BUFFER.toLong()).toInt())
                if (n < 0) return length > max
                out.write(buffer, 0, n)
                left -= n
            }
            return true
        }

        fun chunks(
            out: ByteArrayOutputStream,
            max: Long,
        ): Boolean {
            while (out.size() <= max) {
                val line = line() ?: return false
                val size = line.substringBefore(';').trim().toLongOrNull(HEX) ?: throw BadChunk()
                if (size < 0) throw BadChunk()
                if (size == 0L) return true
                if (!copy(out, size, max) || out.size() > max) return out.size() > max
                val end = line() ?: return false
                if (end != "") throw BadChunk()
            }
            return true
        }
    }

    companion object {
        const val MAX_BYTES = 16L * 1024 * 1024
        const val USER_AGENT = "mollu-archive-picture-fetch (+https://mollu-archive.app)"
        private val STATUS = Regex("^HTTP/1\\.[01] ([0-9]{3})(?: .*)?$")
        const val MAX_LINE = 8192
        const val MAX_HEADERS = 100
        private const val BUFFER = 8192
        private const val HEX = 16
        private const val HTTPS_PORT = 443

        /** Closes the raw socket of a request at its deadline. */
        private val WATCHDOG =
            Executors.newSingleThreadScheduledExecutor {
                Thread(
                    it,
                    "official-picture-watchdog",
                ).apply { isDaemon = true }
            }

        /** Runs the name lookups, which cannot be cut off, so a stuck one is only left behind. */
        private val LOOKUPS =
            Executors.newCachedThreadPool { Thread(it, "official-picture-lookup").apply { isDaemon = true } }

        /**
         * [raw] connected to [address] on 443 and wrapped in TLS, its certificate checked against [host] (SNI and
         * host name). [factory] is for tests, which trust a made-up certificate.
         */
        fun tls(
            raw: Socket,
            address: InetAddress,
            host: String,
            connectTimeout: Duration,
            factory: SSLSocketFactory = SSLSocketFactory.getDefault() as SSLSocketFactory,
            port: Int = HTTPS_PORT,
        ): Socket {
            try {
                raw.connect(InetSocketAddress(address, port), connectTimeout.toMillis().toInt())
                raw.soTimeout = connectTimeout.toMillis().toInt()
                val ssl =
                    factory.createSocket(raw, host, port, true) as SSLSocket
                ssl.sslParameters =
                    ssl.sslParameters.apply {
                        endpointIdentificationAlgorithm = "HTTPS"
                        serverNames = listOf(SNIHostName(host))
                    }
                ssl.startHandshake()
                return ssl
            } catch (e: IOException) {
                raw.close()
                throw e
            }
        }
    }
}
