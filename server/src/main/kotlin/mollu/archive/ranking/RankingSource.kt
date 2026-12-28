package mollu.archive.ranking

import org.brotli.dec.BrotliInputStream
import java.io.InputStream
import java.net.URI
import java.net.http.HttpClient
import java.net.http.HttpRequest
import java.net.http.HttpResponse
import java.nio.file.Files
import java.nio.file.Path
import java.time.Duration

/** What a request for one file came to. */
sealed interface Fetched {
    data class File(
        val download: RankingDownload,
        val bytes: Long,
    ) : Fetched

    /** The answer to a conditional request: the file did not change. */
    data object NotModified : Fetched
}

/** Where the manifest and the raids' files come from: the source's address, or a folder of copies. */
interface RankingSource {
    /** `manifest.json`, at most [RankingSource.MAX_MANIFEST_BYTES]. */
    fun manifest(): ByteArray

    /**
     * The file at [path] (as the manifest names it, `JP/20261216.db`) into [into], at most
     * [RankingSource.MAX_FILE_BYTES] as written. With [since], asked for only if it changed.
     */
    fun file(
        path: String,
        into: Path,
        since: RankingDownload? = null,
    ): Fetched

    companion object {
        const val MAX_MANIFEST_BYTES = 1L shl 20

        /** The largest file seen is 3.4 MB (plan 2); a decoded file is cut off past this. */
        const val MAX_FILE_BYTES = 64L shl 20
    }
}

/** What we ask for: what [decoded] can read. */
internal const val ACCEPTED_ENCODINGS = "br, identity"

/**
 * The file's bytes from an answer in [encoding] (its `Content-Encoding`): with no header or
 * `identity` the bytes as sent, with `br` decoded from Brotli. Any other fails the run, not the raid.
 */
internal fun decoded(
    encoding: String,
    body: InputStream,
): InputStream =
    when (encoding.lowercase()) {
        "", "identity" -> body
        "br" -> BrotliInputStream(body)
        else -> throw RankingRunException("an answer in '${RankingManifest.outside(encoding)}' cannot be read")
    }

/** Copies [input] into [into], at most [max] bytes: past it the file is deleted and the raid refused. */
internal fun copyCapped(
    input: InputStream,
    into: Path,
    max: Long,
): Long {
    var written = 0L
    try {
        Files.newOutputStream(into).use { out ->
            val buffer = ByteArray(64 * 1024)
            while (true) {
                val read = input.read(buffer)
                if (read < 0) break
                written += read
                if (written > max) throw RaidRefusedException("${into.fileName} is larger than $max bytes")
                out.write(buffer, 0, read)
            }
        }
    } catch (e: Exception) {
        Files.deleteIfExists(into)
        throw e
    }
    return written
}

/**
 * The source's own address (plan 2): HTTPS, or HTTP to this machine only (the tests' fake server).
 * Redirects are not followed, so every request goes to this one host.
 */
class HttpRankingSource(
    base: String,
    private val maxFileBytes: Long = RankingSource.MAX_FILE_BYTES,
    private val client: HttpClient =
        HttpClient
            .newBuilder()
            .followRedirects(HttpClient.Redirect.NEVER)
            .connectTimeout(Duration.ofSeconds(30))
            .build(),
) : RankingSource {
    private val base: URI = URI.create(if (base.endsWith("/")) base else "$base/")

    init {
        val local = this.base.host in setOf("localhost", "127.0.0.1")
        require(this.base.scheme == "https" || (this.base.scheme == "http" && local)) {
            "The ranking source must be an HTTPS address"
        }
    }

    override fun manifest(): ByteArray {
        val answer = send("manifest.json", null)
        if (answer.statusCode() != 200) throw RankingRunException("manifest.json: HTTP ${answer.statusCode()}")
        val body = decoded(encoding(answer), answer.body())
        val bytes = body.use { it.readNBytes(RankingSource.MAX_MANIFEST_BYTES.toInt() + 1) }
        if (bytes.size >
            RankingSource.MAX_MANIFEST_BYTES
        ) {
            throw RankingRunException("manifest.json is larger than 1 MB")
        }
        return bytes
    }

    override fun file(
        path: String,
        into: Path,
        since: RankingDownload?,
    ): Fetched {
        val answer = send(path, since)
        return when (answer.statusCode()) {
            304 -> {
                answer.body().close()
                Fetched.NotModified
            }

            200 -> {
                val bytes =
                    try {
                        decoded(encoding(answer), answer.body()).use { copyCapped(it, into, maxFileBytes) }
                    } catch (e: java.io.IOException) {
                        // A cut connection or a broken Brotli stream: tried again on the next run.
                        throw RankingRunException("$path could not be read: ${RankingManifest.outside(e.message)}", e)
                    }
                val headers = answer.headers()
                Fetched.File(
                    RankingDownload(
                        into,
                        headers.firstValue("ETag").orElse(null),
                        headers.firstValue("Last-Modified").orElse(null),
                    ),
                    bytes,
                )
            }

            // Gone at the source: kept as refused, tried again when the entry changes or by hand.
            404, 410 -> {
                answer.body().close()
                throw RaidRefusedException("HTTP ${answer.statusCode()}")
            }

            // The source refuses us: the run ends at once.
            403, 429 -> {
                answer.body().close()
                throw SourceStopException("$path: HTTP ${answer.statusCode()}", answer.statusCode())
            }

            else -> {
                answer.body().close()
                throw RankingRunException("$path: HTTP ${answer.statusCode()}")
            }
        }
    }

    private fun send(
        path: String,
        since: RankingDownload?,
    ): HttpResponse<InputStream> {
        val request =
            HttpRequest
                .newBuilder(base.resolve(path))
                .timeout(Duration.ofMinutes(2))
                .header("Accept-Encoding", ACCEPTED_ENCODINGS)
                .GET()
        since?.etag?.let { request.header("If-None-Match", it) }
        since?.lastModified?.let { request.header("If-Modified-Since", it) }
        return try {
            client.send(request.build(), HttpResponse.BodyHandlers.ofInputStream())
        } catch (e: java.io.IOException) {
            throw RankingRunException(
                "$path could not be fetched: ${RankingManifest.outside(e.message ?: e.javaClass.simpleName)}",
                e,
            )
        }
    }

    private fun encoding(answer: HttpResponse<*>) =
        answer
            .headers()
            .firstValue("Content-Encoding")
            .orElse("")
            .trim()
}

/** A folder with the source's layout (`manifest.json`, `JP/…`), for a run on a PC from copies. */
class FolderRankingSource(
    private val folder: Path,
) : RankingSource {
    override fun manifest(): ByteArray {
        val file = folder.resolve("manifest.json")
        if (Files.size(file) >
            RankingSource.MAX_MANIFEST_BYTES
        ) {
            throw RankingRunException("manifest.json is larger than 1 MB")
        }
        return Files.readAllBytes(file)
    }

    override fun file(
        path: String,
        into: Path,
        since: RankingDownload?,
    ): Fetched {
        val file = folder.resolve(path).normalize()
        if (!file.startsWith(folder.normalize())) throw RaidRefusedException("$path is outside the folder")
        if (!Files.exists(file)) throw RankingRunException("$path is not in the folder")
        val bytes = Files.newInputStream(file).use { copyCapped(it, into, RankingSource.MAX_FILE_BYTES) }
        return Fetched.File(RankingDownload(into, null, null), bytes)
    }
}
