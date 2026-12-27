package mollu.archive.officialpicture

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
 * are fixed here; nothing from the request row sets them. Redirects are not followed. Connect and read
 * timeouts and a limit on the whole request, so a slow trickle cannot hold the step. The body is cut off
 * past [maxBytes].
 *
 * [resolve], [allow] and [open] are for tests, which serve made-up files on a local port.
 */
class OfficialPictureFetcher(
    private val resolve: (String) -> List<InetAddress> = { InetAddress.getAllByName(it).toList() },
    private val allow: (InetAddress) -> Boolean = AddressGuard::allowed,
    private val open: (address: InetAddress, host: String, connectTimeout: Duration) -> Socket = ::tls,
    private val connectTimeout: Duration = Duration.ofSeconds(5),
    private val readTimeout: Duration = Duration.ofSeconds(20),
    private val totalTimeout: Duration = Duration.ofSeconds(60),
    private val maxBytes: Long = MAX_BYTES,
    private val userAgent: String = USER_AGENT,
) {
    /** [uri] must have passed [OfficialPictureSources.parse]. */
    fun fetch(uri: URI): FetchOutcome {
        val deadline = System.nanoTime() + totalTimeout.toNanos()
        val addresses =
            try {
                resolve(uri.host)
            } catch (e: UnknownHostException) {
                return FetchOutcome.Failed(OfficialPictureReason.NAME_NOT_FOUND)
            }
        if (addresses.isEmpty()) return FetchOutcome.Failed(OfficialPictureReason.NAME_NOT_FOUND)
        if (!addresses.all(allow)) return FetchOutcome.Failed(OfficialPictureReason.PRIVATE_ADDRESS)
        return try {
            open(addresses.first(), uri.host, connectTimeout).use { socket ->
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
            FetchOutcome.Failed(OfficialPictureReason.TIMEOUT)
        } catch (e: IOException) {
            FetchOutcome.Failed(OfficialPictureReason.CONNECTION_FAILED)
        }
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
        while (true) {
            val line = input.line() ?: return FetchOutcome.Failed(OfficialPictureReason.BAD_ANSWER)
            if (line.isEmpty()) break
            if (headers.size >= MAX_HEADERS) return FetchOutcome.Failed(OfficialPictureReason.BAD_ANSWER)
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
        val length = headers["content-length"]?.toLongOrNull()
        if (length != null && length > maxBytes) return FetchOutcome.Failed(OfficialPictureReason.TOO_LARGE)
        val chunked = headers["transfer-encoding"]?.lowercase() == "chunked"
        val body = ByteArrayOutputStream()
        val complete =
            if (chunked) {
                input.chunks(body, maxBytes)
            } else {
                input.copy(body, length ?: (maxBytes + 1), maxBytes)
            }
        if (body.size() > maxBytes) return FetchOutcome.Failed(OfficialPictureReason.TOO_LARGE)
        if (!complete) return FetchOutcome.Failed(OfficialPictureReason.CONNECTION_FAILED)
        return FetchOutcome.Fetched(body.toByteArray(), type)
    }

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
                val size = line()?.substringBefore(';')?.trim()?.toLongOrNull(HEX) ?: return false
                if (size == 0L) return true
                if (!copy(out, size, max) || out.size() > max) return out.size() > max
                if (line() != "") return false
            }
            return true
        }
    }

    companion object {
        const val MAX_BYTES = 16L * 1024 * 1024
        const val USER_AGENT = "mollu-archive-picture-fetch (+https://mollu-archive.app)"
        private val STATUS = Regex("^HTTP/1\\.[01] ([0-9]{3})(?: .*)?$")
        private const val MAX_LINE = 8192
        private const val MAX_HEADERS = 100
        private const val BUFFER = 8192
        private const val HEX = 16
        private const val HTTPS_PORT = 443

        /** A TLS socket to [address] on 443, its certificate checked against [host] (SNI and host name). */
        fun tls(
            address: InetAddress,
            host: String,
            connectTimeout: Duration,
        ): Socket {
            val raw = Socket()
            try {
                raw.connect(InetSocketAddress(address, HTTPS_PORT), connectTimeout.toMillis().toInt())
                raw.soTimeout = connectTimeout.toMillis().toInt()
                val ssl =
                    (SSLSocketFactory.getDefault() as SSLSocketFactory).createSocket(
                        raw,
                        host,
                        HTTPS_PORT,
                        true,
                    ) as SSLSocket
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
