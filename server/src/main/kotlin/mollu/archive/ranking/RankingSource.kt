package mollu.archive.ranking

import org.brotli.dec.BrotliInputStream
import java.io.InputStream
import java.net.URI
import java.net.http.HttpClient
import java.net.http.HttpRequest
import java.net.http.HttpResponse
import java.nio.ByteBuffer
import java.nio.channels.FileChannel
import java.nio.file.Files
import java.nio.file.Path
import java.nio.file.StandardOpenOption
import java.time.Duration
import java.util.concurrent.CompletableFuture
import java.util.concurrent.CompletionStage
import java.util.concurrent.ExecutionException
import java.util.concurrent.Flow
import java.util.concurrent.TimeUnit
import java.util.concurrent.TimeoutException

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

        else -> throw RankingRunException(
            "an answer in '${RankingManifest.outside(encoding)}' cannot be read",
            counts = true,
        )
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
 * Redirects are not followed, so every request goes to this one host. Each request has one deadline,
 * [timeout], for the whole of it, body included: the body goes to a file as it arrives, at most
 * [maxFileBytes], and a request past its deadline is cancelled, so a source that stalls or drips
 * cannot hold the run. A file is decoded from that copy only once it has all arrived.
 */
class HttpRankingSource(
    base: String,
    private val maxFileBytes: Long = RankingSource.MAX_FILE_BYTES,
    private val timeout: Duration = Duration.ofMinutes(5),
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
        val raw = Files.createTempFile("mollu-ranking-manifest-", ".raw")
        try {
            val answer = send("manifest.json", null, raw, RankingSource.MAX_MANIFEST_BYTES)
            if (answer.statusCode() != 200) throw RankingRunException("manifest.json: HTTP ${answer.statusCode()}")
            val bytes =
                decodedFile("manifest.json", answer, raw).use {
                    it.readNBytes(RankingSource.MAX_MANIFEST_BYTES.toInt() + 1)
                }
            if (bytes.size >
                RankingSource.MAX_MANIFEST_BYTES
            ) {
                throw RankingRunException("manifest.json is larger than 1 MB")
            }
            return bytes
        } catch (e: RaidRefusedException) {
            val text = e.message.orEmpty()
            throw RankingRunException(if (text.startsWith("manifest.json")) text else "manifest.json: $text", e)
        } finally {
            Files.deleteIfExists(raw)
        }
    }

    override fun file(
        path: String,
        into: Path,
        since: RankingDownload?,
    ): Fetched {
        val raw = into.resolveSibling("${into.fileName}.raw")
        try {
            val answer = send(path, since, raw, maxFileBytes)
            return when (answer.statusCode()) {
                304 -> {
                    Fetched.NotModified
                }

                200 -> {
                    val bytes = decodedFile(path, answer, raw).use { copyCapped(it, into, maxFileBytes) }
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
                    throw RaidRefusedException("HTTP ${answer.statusCode()}")
                }

                // The source refuses us: the run ends at once.
                403, 429 -> {
                    throw SourceStopException("$path: HTTP ${answer.statusCode()}", answer.statusCode())
                }

                else -> {
                    throw RankingRunException("$path: HTTP ${answer.statusCode()}")
                }
            }
        } finally {
            Files.deleteIfExists(raw)
        }
    }

    /**
     * The answer's bytes from [raw], decoded. The whole body has arrived, so a stream that cannot be
     * decoded is the file's fault, not the network's.
     */
    private fun decodedFile(
        path: String,
        answer: HttpResponse<*>,
        raw: Path,
    ): InputStream {
        val file = Files.newInputStream(raw)
        val input =
            try {
                decoded(encoding(answer), file)
            } catch (e: Exception) {
                // Closed here, so that the raw copy can be deleted (Windows keeps an open file).
                file.close()
                if (e is java.io.IOException) {
                    throw RaidRefusedException("$path cannot be decoded: ${RankingManifest.outside(e.message)}")
                }
                throw e
            }
        return object : java.io.FilterInputStream(input) {
            override fun read(
                b: ByteArray,
                off: Int,
                len: Int,
            ): Int =
                try {
                    super.read(b, off, len)
                } catch (e: java.io.IOException) {
                    throw RaidRefusedException("$path cannot be decoded: ${RankingManifest.outside(e.message)}")
                }
        }
    }

    /** Sends one request; a 200's body goes into [raw], at most [max] bytes, any other is dropped. */
    private fun send(
        path: String,
        since: RankingDownload?,
        raw: Path,
        max: Long,
    ): HttpResponse<Unit> {
        val request =
            HttpRequest
                .newBuilder(base.resolve(path))
                .timeout(timeout)
                .header("Accept-Encoding", ACCEPTED_ENCODINGS)
                .GET()
        since?.etag?.let { request.header("If-None-Match", it) }
        since?.lastModified?.let { request.header("If-Modified-Since", it) }
        // Headers that come just as the deadline passes find it expired and write no file.
        val lock = Any()
        var expired = false
        var body: CappedFile? = null
        val handler =
            HttpResponse.BodyHandler { info ->
                synchronized(lock) {
                    if (info.statusCode() == 200 && !expired) {
                        CappedFile(raw, max).also { body = it }
                    } else {
                        HttpResponse.BodySubscribers.replacing(Unit)
                    }
                }
            }
        val answer = client.sendAsync(request.build(), handler)
        return try {
            answer.get(timeout.toMillis(), TimeUnit.MILLISECONDS)
        } catch (e: TimeoutException) {
            answer.cancel(true)
            val coming =
                synchronized(lock) {
                    expired = true
                    body?.close()
                    body != null
                }
            // Only a file that was coming in counts towards the raid's three; no answer in time does not.
            if (coming) {
                throw RankingRunException(
                    "$path took longer than ${timeout.toSeconds()} seconds",
                    counts = true,
                )
            }
            throw RankingRunException("$path had no answer within ${timeout.toSeconds()} seconds")
        } catch (e: ExecutionException) {
            val cause = e.cause
            if (cause is RaidRefusedException) throw cause
            // The client's own time limit, which ends with the headers: no answer in time.
            if (cause is java.net.http.HttpTimeoutException) {
                synchronized(lock) {
                    expired = true
                    body?.close()
                }
                throw RankingRunException("$path had no answer within ${timeout.toSeconds()} seconds", cause)
            }
            val text = cause?.message ?: cause?.javaClass?.simpleName
            throw RankingRunException("$path could not be fetched: ${RankingManifest.outside(text)}", cause)
        }
    }

    private fun encoding(answer: HttpResponse<*>) =
        answer
            .headers()
            .firstValue("Content-Encoding")
            .orElse("")
            .trim()

    /** Writes a body into [file] as it arrives; past [max] bytes it stops and refuses the raid. */
    private class CappedFile(
        private val file: Path,
        private val max: Long,
    ) : HttpResponse.BodySubscriber<Unit> {
        private val done = CompletableFuture<Unit>()
        private val channel =
            FileChannel.open(
                file,
                StandardOpenOption.CREATE,
                StandardOpenOption.WRITE,
                StandardOpenOption.TRUNCATE_EXISTING,
            )
        private lateinit var subscription: Flow.Subscription
        private var written = 0L

        override fun getBody(): CompletionStage<Unit> = done

        override fun onSubscribe(subscription: Flow.Subscription) {
            this.subscription = subscription
            subscription.request(1)
        }

        override fun onNext(item: List<ByteBuffer>) {
            try {
                for (buffer in item) {
                    written += buffer.remaining()
                    if (written >
                        max
                    ) {
                        throw RaidRefusedException(
                            "${file.fileName.toString().removeSuffix(".raw")} is larger than $max bytes",
                        )
                    }
                    synchronized(this) { while (buffer.hasRemaining()) channel.write(buffer) }
                }
                subscription.request(1)
            } catch (e: Exception) {
                subscription.cancel()
                onError(e)
            }
        }

        override fun onError(throwable: Throwable) {
            close()
            done.completeExceptionally(throwable)
        }

        /** Also from the caller at the deadline, so that the partial file can be deleted. */
        fun close() = synchronized(this) { channel.close() }

        override fun onComplete() {
            close()
            done.complete(Unit)
        }
    }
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
