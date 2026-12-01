package mollu.archive.basedata.images

import com.sun.net.httpserver.HttpExchange
import com.sun.net.httpserver.HttpServer
import mollu.archive.assets.StudentArtKind
import mollu.archive.assets.TestWebp
import java.net.InetAddress
import java.net.InetSocketAddress
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.CountDownLatch
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

/**
 * A stand-in for SchaleDB's picture addresses on 127.0.0.1, for the copy tests. No internet, no game
 * image: `/images/student/{icon|collection|portrait}/{id}.webp` answers [TestWebp] bytes, other
 * bytes for each kind, unless a path has its own answer. Every request is recorded.
 */
class IconServer : AutoCloseable {
    private val executor: ExecutorService = Executors.newCachedThreadPool()
    private val server: HttpServer = HttpServer.create(InetSocketAddress(InetAddress.getLoopbackAddress(), 0), 0)

    /** Released by [close], so that stalled handlers finish. */
    val stall = CountDownLatch(1)

    /** Request paths, in order. */
    val requests = CopyOnWriteArrayList<String>()
    val userAgents = CopyOnWriteArrayList<String>()
    val accepts = CopyOnWriteArrayList<String>()

    private val answers = ConcurrentHashMap<String, (HttpExchange) -> Unit>()

    /** The picture variant per student; changing it changes the bytes (and so the key). */
    val variants = ConcurrentHashMap<Int, Int>()

    /** Runs before each answer, with the request path and its number (from 1). */
    @Volatile
    var onRequest: (String, Int) -> Unit = { _, _ -> }

    init {
        server.executor = executor
        server.createContext("/") { exchange ->
            exchange.use {
                val path = it.requestURI.path
                requests += path
                it.requestHeaders.getFirst("User-Agent")?.let(userAgents::add)
                it.requestHeaders.getFirst("Accept")?.let(accepts::add)
                onRequest(path, requests.size)
                val answer = answers[path]
                when {
                    answer != null -> {
                        answer(it)
                    }

                    PICTURE.matches(path) -> {
                        val (kind, id) = PICTURE.matchEntire(path)!!.destructured
                        serveArt(it, StudentArtKind.entries.single { k -> k.value == kind }, id.toInt())
                    }

                    else -> {
                        respond(it, 404, "text/plain", "not here".toByteArray())
                    }
                }
            }
        }
        server.start()
    }

    val baseUrl: String get() = "http://127.0.0.1:${server.address.port}"

    fun artPath(
        kind: StudentArtKind,
        studentId: Int,
    ) = "/images/student/${kind.value}/$studentId.webp"

    fun artUrl(
        kind: StudentArtKind,
        studentId: Int,
    ) = baseUrl + artPath(kind, studentId)

    /** The bytes [artPath] serves now. */
    fun artBytes(
        kind: StudentArtKind,
        studentId: Int,
    ): ByteArray = TestWebp.bytes(studentId, (variants[studentId] ?: 0) + kind.ordinal * KIND_VARIANTS)

    fun iconPath(studentId: Int) = artPath(StudentArtKind.ICON, studentId)

    fun iconUrl(studentId: Int) = baseUrl + iconPath(studentId)

    /** The bytes [iconPath] serves now. */
    fun iconBytes(studentId: Int): ByteArray = artBytes(StudentArtKind.ICON, studentId)

    fun answer(
        path: String,
        handler: (HttpExchange) -> Unit,
    ) {
        answers[path] = handler
    }

    fun answer(
        path: String,
        status: Int,
        contentType: String?,
        body: ByteArray,
    ) = answer(path) { respond(it, status, contentType, body) }

    /** Answers [path] as SchaleDB answers a missing one: its web page, `200 text/html`. */
    fun answerPage(path: String) = answer(path, 200, "text/html; charset=utf-8", PAGE)

    /** Answers every icon path with [status]. */
    fun answerAll(
        studentIds: Iterable<Int>,
        status: Int,
    ) = studentIds.forEach { answer(iconPath(it), status, "text/plain", "no".toByteArray()) }

    fun serveIcon(
        exchange: HttpExchange,
        studentId: Int,
    ) = serveArt(exchange, StudentArtKind.ICON, studentId)

    fun serveArt(
        exchange: HttpExchange,
        kind: StudentArtKind,
        studentId: Int,
    ) = respond(exchange, 200, "image/webp", artBytes(kind, studentId))

    fun reset() {
        answers.clear()
        variants.clear()
        requests.clear()
        userAgents.clear()
        accepts.clear()
        onRequest = { _, _ -> }
    }

    override fun close() {
        stall.countDown()
        server.stop(0)
        executor.shutdownNow()
        executor.awaitTermination(5, TimeUnit.SECONDS)
    }

    companion object {
        private val PICTURE = Regex("^/images/student/(icon|collection|portrait)/([0-9]+)\\.webp$")
        private const val KIND_VARIANTS = 1000
        val PAGE = "<!doctype html><title>SchaleDB</title>".toByteArray()

        fun respond(
            exchange: HttpExchange,
            status: Int,
            contentType: String?,
            body: ByteArray,
            chunked: Boolean = false,
        ) {
            contentType?.let { exchange.responseHeaders.add("Content-Type", it) }
            exchange.sendResponseHeaders(
                status,
                if (chunked) {
                    0
                } else if (body.isEmpty()) {
                    -1
                } else {
                    body.size.toLong()
                },
            )
            if (body.isNotEmpty()) exchange.responseBody.write(body)
        }
    }
}
