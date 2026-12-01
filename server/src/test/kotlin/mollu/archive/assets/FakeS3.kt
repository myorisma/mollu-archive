package mollu.archive.assets

import com.sun.net.httpserver.HttpExchange
import com.sun.net.httpserver.HttpServer
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.URLDecoder
import java.net.URLEncoder
import java.security.MessageDigest
import java.util.Base64
import java.util.concurrent.ConcurrentSkipListMap
import java.util.concurrent.CopyOnWriteArrayList

/**
 * A fake S3 on 127.0.0.1 for the S3 store's tests (plan step 4, section 14, test 1), reached as
 * `localhost` ([endpoint]). No internet, no AWS. It answers the path-style calls [S3AssetStore]
 * makes on one bucket: `PUT`, `GET`, `HEAD`
 * and `DELETE` of `/<bucket>/<key>`, and `ListObjectsV2` (`GET /<bucket>?list-type=2`) cut into
 * pages of [pageSize] keys, so that paging is exercised.
 *
 * Like S3 it checks the `x-amz-checksum-sha256` of a `PUT` against the bytes it got (400
 * `BadDigest` on a mismatch), answers a missing key with 404 and a `NoSuchKey` XML body, and
 * deletes a missing key without error. It checks no signature. Every request is recorded with its
 * headers and body, so that the tests can see exactly what the SDK sent.
 */
class FakeS3(
    val bucket: String = "test-bucket",
    private val pageSize: Int = 2,
) : AutoCloseable {
    class StoredObject(
        val bytes: ByteArray,
        val contentType: String?,
        val cacheControl: String?,
        /** The `x-amz-meta-<name>` headers of the `PUT`, by name. */
        val metadata: Map<String, String> = emptyMap(),
    )

    class Request(
        val method: String,
        /** The raw path, such as `/test-bucket/students/icon/91001-0123456789ab.webp`. */
        val path: String,
        val query: Map<String, String>,
        /** Header names in lowercase, first value only. */
        val headers: Map<String, String>,
        val body: ByteArray,
    ) {
        /** The object key of a path-style request, or null for a bucket-level one. */
        fun key(bucket: String): String? =
            path
                .removePrefix("/$bucket")
                .removePrefix("/")
                .takeIf { it.isNotEmpty() }
                ?.let { URLDecoder.decode(it.replace("+", "%2B"), Charsets.UTF_8) }
    }

    /** Key to object, in key order (S3 lists in key order). */
    val objects = ConcurrentSkipListMap<String, StoredObject>()
    val requests = CopyOnWriteArrayList<Request>()

    /** Every request is answered 403 `AccessDenied`, as S3 does for a role without permission. */
    @Volatile
    var forbidden = false

    /** The next `PUT` arrives with one byte changed, so its checksum no longer matches (400 `BadDigest`). */
    @Volatile
    var damageNextPut = false

    /** A missing key is answered 404 with no body, as a proxy or a `HEAD` would. */
    @Volatile
    var bareNotFound = false

    private val server: HttpServer = HttpServer.create(InetSocketAddress(InetAddress.getByName(HOST), 0), 0)

    init {
        server.createContext("/") { exchange -> exchange.use { handle(it) } }
        server.start()
    }

    /**
     * The address the tests give the client: the name `localhost`, not the IP the server listens
     * on (Java tries IPv4 first, so the name reaches it). The SDK's endpoint rules send path-style
     * requests to an IP endpoint on their own; with a name, only the store's path-style setting
     * does, so the tests' path assertions guard that setting. Without it, the SDK would address
     * `<bucket>.localhost`.
     */
    val endpoint: String get() = "http://localhost:${server.address.port}"

    fun requests(method: String): List<Request> = requests.filter { it.method == method }

    private fun handle(exchange: HttpExchange) {
        val request =
            Request(
                method = exchange.requestMethod,
                path = exchange.requestURI.rawPath,
                query = query(exchange.requestURI.rawQuery),
                headers = exchange.requestHeaders.entries.associate { it.key.lowercase() to it.value.first() },
                body = exchange.requestBody.readAllBytes(),
            )
        requests += request
        if (forbidden) return error(exchange, 403, "AccessDenied", "Access Denied")
        if (request.path != "/$bucket" && !request.path.startsWith("/$bucket/")) {
            return error(exchange, 404, "NoSuchBucket", "The specified bucket does not exist")
        }
        val key = request.key(bucket)
        when {
            key == null && request.method == "GET" && request.query["list-type"] == "2" -> list(exchange, request)
            key == null -> error(exchange, 405, "MethodNotAllowed", "Not supported by the fake")
            request.method == "PUT" -> put(exchange, request, key)
            request.method == "GET" || request.method == "HEAD" -> get(exchange, request, key)
            request.method == "DELETE" -> delete(exchange, key)
            else -> error(exchange, 405, "MethodNotAllowed", "Not supported by the fake")
        }
    }

    private fun put(
        exchange: HttpExchange,
        request: Request,
        key: String,
    ) {
        val bytes = request.body.copyOf()
        if (damageNextPut && bytes.isNotEmpty()) {
            damageNextPut = false
            bytes[bytes.size - 1] = (bytes[bytes.size - 1] + 1).toByte()
        }
        val checksum = request.headers["x-amz-checksum-sha256"]
        if (checksum != null && checksum != sha256Base64(bytes)) {
            return error(exchange, 400, "BadDigest", "The SHA256 you specified did not match the calculated checksum.")
        }
        val metadata =
            request.headers
                .filterKeys { it.startsWith(META) }
                .mapKeys { it.key.removePrefix(META) }
        objects[key] = StoredObject(bytes, request.headers["content-type"], request.headers["cache-control"], metadata)
        exchange.responseHeaders.add("ETag", "\"${bytes.contentHashCode()}\"")
        checksum?.let { exchange.responseHeaders.add("x-amz-checksum-sha256", it) }
        exchange.sendResponseHeaders(200, -1)
    }

    private fun get(
        exchange: HttpExchange,
        request: Request,
        key: String,
    ) {
        val stored =
            objects[key]
                ?: return if (bareNotFound || request.method == "HEAD") {
                    exchange.sendResponseHeaders(404, -1)
                } else {
                    error(exchange, 404, "NoSuchKey", "The specified key does not exist.")
                }
        stored.contentType?.let { exchange.responseHeaders.add("Content-Type", it) }
        stored.cacheControl?.let { exchange.responseHeaders.add("Cache-Control", it) }
        stored.metadata.forEach { (name, value) -> exchange.responseHeaders.add("$META$name", value) }
        exchange.responseHeaders.add("ETag", "\"${stored.bytes.contentHashCode()}\"")
        if (request.method == "HEAD") {
            exchange.responseHeaders.add("Content-Length", stored.bytes.size.toString())
            exchange.sendResponseHeaders(200, -1)
        } else {
            send(exchange, 200, stored.bytes)
        }
    }

    private fun delete(
        exchange: HttpExchange,
        key: String,
    ) {
        objects.remove(key)
        exchange.sendResponseHeaders(204, -1)
    }

    /** ListObjectsV2: the continuation token is the index of the next key. */
    private fun list(
        exchange: HttpExchange,
        request: Request,
    ) {
        val prefix = request.query["prefix"].orEmpty()
        val urlEncoded = request.query["encoding-type"] == "url"
        val keys = objects.keys.filter { it.startsWith(prefix) }
        val start = request.query["continuation-token"]?.toInt() ?: 0
        val page = keys.drop(start).take(pageSize)
        val next = start + page.size
        val truncated = next < keys.size

        fun name(text: String) = if (urlEncoded) URLEncoder.encode(text, Charsets.UTF_8) else xml(text)
        val xml =
            buildString {
                append("""<?xml version="1.0" encoding="UTF-8"?>""")
                append("""<ListBucketResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/">""")
                append("<Name>").append(bucket).append("</Name>")
                append("<Prefix>").append(name(prefix)).append("</Prefix>")
                append("<KeyCount>").append(page.size).append("</KeyCount>")
                append("<MaxKeys>").append(pageSize).append("</MaxKeys>")
                if (urlEncoded) append("<EncodingType>url</EncodingType>")
                append("<IsTruncated>").append(truncated).append("</IsTruncated>")
                for (key in page) {
                    append("<Contents><Key>").append(name(key)).append("</Key>")
                    append("<Size>").append(objects[key]?.bytes?.size ?: 0).append("</Size>")
                    append("<StorageClass>STANDARD</StorageClass></Contents>")
                }
                request.query["continuation-token"]?.let {
                    append("<ContinuationToken>").append(it).append("</ContinuationToken>")
                }
                if (truncated) append("<NextContinuationToken>").append(next).append("</NextContinuationToken>")
                append("</ListBucketResult>")
            }
        exchange.responseHeaders.add("Content-Type", "application/xml")
        send(exchange, 200, xml.toByteArray(Charsets.UTF_8))
    }

    private fun error(
        exchange: HttpExchange,
        status: Int,
        code: String,
        message: String,
    ) {
        exchange.responseHeaders.add("Content-Type", "application/xml")
        val body =
            """<?xml version="1.0" encoding="UTF-8"?><Error><Code>$code</Code><Message>${xml(message)}</Message>""" +
                "<RequestId>FAKE</RequestId></Error>"
        send(exchange, status, body.toByteArray(Charsets.UTF_8))
    }

    private fun send(
        exchange: HttpExchange,
        status: Int,
        body: ByteArray,
    ) {
        exchange.sendResponseHeaders(status, if (body.isEmpty()) -1 else body.size.toLong())
        if (body.isNotEmpty()) exchange.responseBody.write(body)
    }

    override fun close() = server.stop(0)

    companion object {
        private const val HOST = "127.0.0.1"
        private const val META = "x-amz-meta-"

        fun sha256(bytes: ByteArray): ByteArray = MessageDigest.getInstance("SHA-256").digest(bytes)

        fun sha256Base64(bytes: ByteArray): String = Base64.getEncoder().encodeToString(sha256(bytes))

        private fun query(raw: String?): Map<String, String> =
            raw
                ?.split('&')
                ?.filter { it.isNotEmpty() }
                ?.associate {
                    val name = it.substringBefore('=')
                    val value = it.substringAfter('=', "")
                    URLDecoder.decode(name, Charsets.UTF_8) to URLDecoder.decode(value, Charsets.UTF_8)
                }.orEmpty()

        private fun xml(text: String): String =
            text
                .replace("&", "&amp;")
                .replace("<", "&lt;")
                .replace(">", "&gt;")
    }
}
