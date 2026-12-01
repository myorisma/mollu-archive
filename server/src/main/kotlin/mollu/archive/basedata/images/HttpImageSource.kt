package mollu.archive.basedata.images

import mollu.archive.basedata.readAtMost
import mollu.archive.basedata.rootMessage
import mollu.archive.basedata.schaledb.HttpSchaleDbSource
import org.springframework.http.HttpHeaders
import org.springframework.http.client.ClientHttpResponse
import org.springframework.http.client.JdkClientHttpRequestFactory
import org.springframework.util.unit.DataSize
import org.springframework.web.client.RestClient
import org.springframework.web.client.RestClientException
import java.io.IOException
import java.io.UncheckedIOException
import java.net.SocketTimeoutException
import java.net.URI
import java.net.URISyntaxException
import java.net.http.HttpClient
import java.net.http.HttpTimeoutException
import java.time.Duration
import java.util.concurrent.TimeoutException

/**
 * Fetches each student's picture from the address the copy gives (plan step 4, section 7 "네트워크";
 * an icon's is the student's `image_source_url`), the default source. The same frame as the SchaleDB files of step 3 (RestClient on the JDK client, no
 * retries, the importer's User-Agent), but:
 *
 * - redirects are not followed: a 3xx is a failure, so that a redirect cannot lead past the
 *   allowed host check;
 * - `Accept` of the [format], and only `200` of its type with its signature, at most [maxBytes]
 *   (`image/webp` for the student pictures, `image/png` for the UI pictures);
 *   a rejected response's body is closed without reading the rest;
 * - every outcome is a [StudentIconFailureReason], so that the copy can tell block signals
 *   (403, 429, 5xx, timeout, connection error) from content failures; an address that is not
 *   http(s) with a host is [StudentIconFailureReason.SOURCE_NOT_ALLOWED] without a request.
 *
 * A body that stalls past the read timeout is cut off by Spring's client and shows as
 * [StudentIconFailureReason.IO_ERROR]; both are block signals.
 */
class HttpImageSource(
    connectTimeout: Duration,
    readTimeout: Duration,
    private val maxBytes: DataSize,
    userAgent: String = HttpSchaleDbSource.defaultUserAgent(),
    /** The name of the settings [maxBytes] comes from, for the message. */
    private val settingsName: String = "mollu.student-icons",
    /** The one format accepted: WebP for the student pictures, PNG for the UI pictures (step 11d). */
    private val format: ImageFormat = ImageFormat.WEBP,
) : StudentIconSource {
    private val client: RestClient =
        RestClient
            .builder()
            .requestFactory(
                JdkClientHttpRequestFactory(
                    HttpClient
                        .newBuilder()
                        .connectTimeout(connectTimeout)
                        .followRedirects(HttpClient.Redirect.NEVER)
                        .build(),
                ).apply { setReadTimeout(readTimeout) },
            ).defaultHeader(HttpHeaders.USER_AGENT, userAgent)
            .defaultHeader(HttpHeaders.ACCEPT, format.contentType)
            .build()

    override val sendsRequests: Boolean = true

    override fun fetch(
        studentId: Int,
        sourceUrl: String,
    ): IconFetch {
        // Addresses the client cannot send to are turned away here, before any request: past this
        // point every failure means a request went out.
        val uri =
            try {
                URI(sourceUrl)
            } catch (e: URISyntaxException) {
                return notSent("not an address: ${e.message}")
            }
        val scheme = uri.scheme?.lowercase()
        if ((scheme != "http" && scheme != "https") || uri.host == null) {
            return notSent("not an http(s) address with a host: $sourceUrl")
        }
        return try {
            client
                .get()
                .uri(uri)
                .exchange { _, response -> read(sourceUrl, response) }
        } catch (e: RestClientException) {
            broken(sourceUrl, e)
        } catch (e: UncheckedIOException) {
            broken(sourceUrl, e)
        } catch (e: IllegalArgumentException) {
            // The request went out: e.g. a Content-Length the JDK client cannot parse.
            broken(sourceUrl, e)
        }
    }

    /**
     * Reads one response. The body is closed before returning on every path: Spring's client
     * would otherwise read a rejected body to its end (up to the read timeout) when it closes the
     * response.
     */
    private fun read(
        url: String,
        response: ClientHttpResponse,
    ): IconFetch =
        try {
            response.body.use { body ->
                val status = response.statusCode.value()
                if (status != OK) {
                    val reason =
                        if (status == FORBIDDEN || status == TOO_MANY_REQUESTS || status >= SERVER_ERROR) {
                            StudentIconFailureReason.HTTP_BLOCKED
                        } else {
                            StudentIconFailureReason.HTTP_STATUS
                        }
                    return answered(reason, "GET $url answered HTTP $status")
                }
                val contentType = response.headers.getFirst(HttpHeaders.CONTENT_TYPE)
                if (!format.isContentType(contentType)) {
                    return answered(
                        format.wrongType,
                        "GET $url answered ${contentType ?: "no content type"} instead of ${format.contentType}",
                    )
                }
                val limit = maxBytes.toBytes()
                if (response.headers.contentLength > limit) return tooLarge(url)
                val bytes = readAtMost(body, limit) ?: return tooLarge(url)
                if (!format.hasSignature(bytes)) {
                    return answered(
                        StudentIconFailureReason.BAD_SIGNATURE,
                        if (format == ImageFormat.WEBP) {
                            "GET $url is not a WebP file (no RIFF…WEBP)"
                        } else {
                            "GET $url does not start with ${format.signatureText}"
                        },
                    )
                }
                IconFetch.Fetched(bytes, requested = true)
            }
        } catch (e: IOException) {
            broken(url, e)
        }

    private fun tooLarge(url: String) =
        answered(
            StudentIconFailureReason.TOO_LARGE,
            "GET $url is larger than $maxBytes ($settingsName.http.max-bytes)",
        )

    private fun answered(
        reason: StudentIconFailureReason,
        message: String,
    ) = IconFetch.Failed(reason, message, requested = true)

    private fun notSent(message: String) =
        IconFetch.Failed(StudentIconFailureReason.SOURCE_NOT_ALLOWED, message, requested = false)

    /** No answer: a timeout, or a connection that failed or broke off. */
    private fun broken(
        url: String,
        e: Exception,
    ): IconFetch.Failed {
        val timedOut =
            generateSequence(e as Throwable) { it.cause?.takeIf { cause -> cause !== it } }.any {
                it is HttpTimeoutException || it is SocketTimeoutException || it is TimeoutException
            }
        val reason = if (timedOut) StudentIconFailureReason.TIMEOUT else StudentIconFailureReason.IO_ERROR
        return answered(reason, "GET $url failed: ${e.rootMessage()}")
    }

    override fun toString(): String = "HTTP"

    private companion object {
        const val OK = 200
        const val FORBIDDEN = 403
        const val TOO_MANY_REQUESTS = 429
        const val SERVER_ERROR = 500
    }
}
