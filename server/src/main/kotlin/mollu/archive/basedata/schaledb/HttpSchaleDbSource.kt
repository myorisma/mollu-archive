package mollu.archive.basedata.schaledb

import mollu.archive.basedata.readAtMost
import mollu.archive.basedata.rootMessage
import org.springframework.http.HttpHeaders
import org.springframework.http.HttpStatus
import org.springframework.http.InvalidMediaTypeException
import org.springframework.http.MediaType
import org.springframework.http.client.ClientHttpResponse
import org.springframework.http.client.JdkClientHttpRequestFactory
import org.springframework.util.unit.DataSize
import org.springframework.web.client.RestClient
import org.springframework.web.client.RestClientException
import java.io.IOException
import java.io.UncheckedIOException
import java.net.http.HttpClient
import java.time.Duration

/**
 * Fetches the SchaleDB files over HTTP (plan step 3, section 5 "네트워크"), the default
 * source. One GET per file and no retries: the import is run by hand, so running it again is the
 * retry.
 *
 * A response counts only when it is `200` with `Content-Type: application/json` and at most
 * [maxBytes] long. SchaleDB answers unknown paths with its web page as `200 text/html`, so a
 * wrong content type means the data address may have changed.
 *
 * @param baseUrl the SchaleDB base address (`mollu.import.schaledb.base-url`).
 * @param readTimeout how long one response may take (`mollu.import.http.read-timeout`).
 */
class HttpSchaleDbSource(
    baseUrl: String,
    connectTimeout: Duration,
    readTimeout: Duration,
    private val maxBytes: DataSize,
    private val userAgent: String = defaultUserAgent(),
) : SchaleDbSource {
    private val baseUrl = baseUrl.trim().trimEnd('/')

    private val client: RestClient =
        RestClient
            .builder()
            .requestFactory(
                JdkClientHttpRequestFactory(
                    HttpClient
                        .newBuilder()
                        .connectTimeout(connectTimeout)
                        .followRedirects(HttpClient.Redirect.NORMAL)
                        .build(),
                ).apply { setReadTimeout(readTimeout) },
            ).defaultHeader(HttpHeaders.USER_AGENT, userAgent)
            .defaultHeader(HttpHeaders.ACCEPT, MediaType.APPLICATION_JSON_VALUE)
            .build()

    override fun fetch(): SchaleDbFiles {
        val config = get("$baseUrl/data/${SchaleDbSource.CONFIG_FILE}")
        val students = get("$baseUrl/data/kr/${SchaleDbSource.STUDENTS_FILE}")
        val raids = get("$baseUrl/data/kr/${SchaleDbSource.RAIDS_FILE}")
        val events = getOptional("$baseUrl/data/kr/${SchaleDbSource.EVENTS_FILE}")
        // After a failed events file no more requests go out: the failure may be a block signal
        // (403, 429, 5xx, a timeout; spec 11.2), and the names have no events to go to.
        val localization =
            when (events) {
                is OptionalFile.Read -> getOptional("$baseUrl/data/kr/${SchaleDbSource.LOCALIZATION_FILE}")
                is OptionalFile.Unavailable -> OptionalFile.Unavailable(SKIPPED_AFTER_EVENTS)
            }
        // The items file only after the names came: a refused names file may be a block signal too.
        val items =
            when (localization) {
                is OptionalFile.Read -> getOptional("$baseUrl/data/kr/${SchaleDbSource.ITEMS_FILE}")
                is OptionalFile.Unavailable -> OptionalFile.Unavailable(SKIPPED_AFTER_LOCALIZATION)
            }
        // Last, and only after the items file came: one more request per run (spec 11.2), and a
        // failure before it may be a block signal.
        val equipment =
            when (items) {
                is OptionalFile.Read -> getOptional("$baseUrl/data/kr/${SchaleDbSource.EQUIPMENT_FILE}")
                is OptionalFile.Unavailable -> OptionalFile.Unavailable(SKIPPED_AFTER_ITEMS)
            }
        // After it, and only after the equipment file came, by the same rule.
        val enemies =
            when (equipment) {
                is OptionalFile.Read -> getOptional("$baseUrl/data/kr/${SchaleDbSource.ENEMIES_FILE}")
                is OptionalFile.Unavailable -> OptionalFile.Unavailable(SKIPPED_AFTER_EQUIPMENT)
            }
        // Then the reward names, each only after the one before came, by the same rule.
        val currency =
            when (enemies) {
                is OptionalFile.Read -> getOptional("$baseUrl/data/kr/${SchaleDbSource.CURRENCY_FILE}")
                is OptionalFile.Unavailable -> OptionalFile.Unavailable(SKIPPED_AFTER_ENEMIES)
            }
        val furniture =
            when (currency) {
                is OptionalFile.Read -> getOptional("$baseUrl/data/kr/${SchaleDbSource.FURNITURE_FILE}")
                is OptionalFile.Unavailable -> OptionalFile.Unavailable(SKIPPED_AFTER_CURRENCY)
            }
        // Last, only after the furniture file came, by the same rule, so that a failed groups file
        // costs no reward names; not under `kr/` (spec 11.2).
        val groups =
            when (furniture) {
                is OptionalFile.Read -> getOptional("$baseUrl/data/${SchaleDbSource.GROUPS_FILE}")
                is OptionalFile.Unavailable -> OptionalFile.Unavailable(SKIPPED_AFTER_FURNITURE)
            }
        return SchaleDbFiles(
            config,
            students,
            raids,
            events,
            localization,
            items,
            equipment,
            enemies,
            groups,
            currency,
            furniture,
        )
    }

    /** The same checks as [get]; a failure is kept as [OptionalFile.Unavailable] and the run goes on. */
    private fun getOptional(url: String): OptionalFile =
        try {
            OptionalFile.Read(get(url))
        } catch (e: SchaleDbSourceException) {
            OptionalFile.Unavailable(e.message.orEmpty())
        }

    private fun get(url: String): ByteArray =
        try {
            client
                .get()
                .uri(url)
                .exchange { _, response -> read(url, response) }
        } catch (e: SchaleDbSourceException) {
            throw e
        } catch (e: RestClientException) {
            throw SchaleDbSourceException("GET $url failed: ${e.rootMessage()}", e)
        } catch (e: UncheckedIOException) {
            throw SchaleDbSourceException("GET $url failed: ${e.rootMessage()}", e)
        } catch (e: IllegalArgumentException) {
            // A base URL that is not a URL, or a response header the JDK client cannot parse (e.g. a
            // malformed Content-Length, which surfaces after the request went out).
            throw SchaleDbSourceException("GET $url failed: ${e.message}", e)
        }

    /**
     * Reads one response. The body is closed before a rejection is thrown: Spring's client would
     * otherwise read a rejected body to its end (up to the read timeout) when it closes the
     * response.
     */
    private fun read(
        url: String,
        response: ClientHttpResponse,
    ): ByteArray =
        try {
            response.body.use { body ->
                val status = response.statusCode
                if (status.value() != HttpStatus.OK.value()) {
                    throw SchaleDbSourceException("GET $url answered HTTP ${status.value()}, expected 200")
                }
                val contentType =
                    try {
                        response.headers.contentType
                    } catch (_: InvalidMediaTypeException) {
                        null
                    }
                if (contentType == null || !MediaType.APPLICATION_JSON.equalsTypeAndSubtype(contentType)) {
                    val received = response.headers.getFirst(HttpHeaders.CONTENT_TYPE) ?: "no content type"
                    throw SchaleDbSourceException(
                        "GET $url answered $received instead of ${MediaType.APPLICATION_JSON_VALUE}: " +
                            "the data address may have changed",
                    )
                }
                val limit = maxBytes.toBytes()
                val declared = response.headers.contentLength
                if (declared > limit) throw tooLarge(url)
                readAtMost(body, limit) ?: throw tooLarge(url)
            }
        } catch (e: IOException) {
            throw SchaleDbSourceException("GET $url failed while reading the body: ${e.rootMessage()}", e)
        }

    private fun tooLarge(url: String) =
        SchaleDbSourceException("GET $url is larger than $maxBytes (mollu.import.http.max-bytes)")

    override fun toString(): String = baseUrl

    companion object {
        /** Why the names were not asked for. */
        const val SKIPPED_AFTER_EVENTS = "not fetched: the events file could not be had"

        /** Why the items file was not asked for. */
        const val SKIPPED_AFTER_LOCALIZATION = "not fetched: the localization file could not be had"

        /** Why the equipment file was not asked for. */
        const val SKIPPED_AFTER_ITEMS = "not fetched: the items file could not be had"

        /** Why the enemies file was not asked for. */
        const val SKIPPED_AFTER_EQUIPMENT = "not fetched: the equipment file could not be had"

        /** Why the currency file was not asked for. */
        const val SKIPPED_AFTER_ENEMIES = "not fetched: the enemies file could not be had"

        /** Why the furniture file was not asked for. */
        const val SKIPPED_AFTER_CURRENCY = "not fetched: the currency file could not be had"

        /** Why the groups file was not asked for. */
        const val SKIPPED_AFTER_FURNITURE = "not fetched: the furniture file could not be had"

        /**
         * `mollu-archive-importer/<app version> (+https://mollu-archive.app)`: the site's public
         * address only, nothing personal. The version is the JAR's `Implementation-Version`, `dev`
         * when not run from the JAR.
         */
        fun defaultUserAgent(): String {
            val version = HttpSchaleDbSource::class.java.`package`?.implementationVersion ?: "dev"
            return "mollu-archive-importer/$version (+https://mollu-archive.app)"
        }
    }
}
