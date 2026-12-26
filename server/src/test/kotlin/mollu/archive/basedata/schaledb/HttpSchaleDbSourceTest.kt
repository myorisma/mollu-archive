package mollu.archive.basedata.schaledb

import com.sun.net.httpserver.HttpExchange
import com.sun.net.httpserver.HttpServer
import mollu.archive.basedata.ImportProperties
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows
import org.springframework.boot.context.properties.bind.Binder
import org.springframework.boot.context.properties.source.MapConfigurationPropertySource
import org.springframework.util.unit.DataSize
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.time.Duration
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.CountDownLatch
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertIs
import kotlin.test.assertTrue

/**
 * The HTTP source against a local server on 127.0.0.1 (plan step 3, section 7, test 7). No
 * internet: the server hands out the made-up fixture files. Timeouts are 200 ms and the size limit
 * a few KB, so that the failures are quick.
 */
class HttpSchaleDbSourceTest {
    private lateinit var server: HttpServer
    private lateinit var executor: ExecutorService

    /** Released when the test ends, so that stalled handlers finish. */
    private val stall = CountDownLatch(1)
    private val userAgents = CopyOnWriteArrayList<String>()
    private val requests = ConcurrentHashMap<String, AtomicInteger>()
    private val answers = ConcurrentHashMap<String, (HttpExchange) -> Unit>()

    private val fixtures = SchaleDbFixtures.files()

    @BeforeEach
    fun startServer() {
        executor = Executors.newCachedThreadPool()
        server = HttpServer.create(InetSocketAddress(InetAddress.getLoopbackAddress(), 0), 0)
        server.executor = executor
        server.createContext("/") { exchange ->
            exchange.use {
                val path = it.requestURI.path
                requests.computeIfAbsent(path) { AtomicInteger() }.incrementAndGet()
                it.requestHeaders.getFirst("User-Agent")?.let(userAgents::add)
                val answer = answers[path]
                if (answer == null) respond(it, 404, "text/plain", "not here".toByteArray()) else answer(it)
            }
        }
        server.start()
        serveJson(CONFIG, fixtures.config)
        serveJson(STUDENTS, fixtures.students)
        serveJson(RAIDS, fixtures.raids)
        serveJson(EVENTS, fixtures.events.bytes())
        serveJson(LOCALIZATION, fixtures.localization.bytes())
        serveJson(ITEMS, fixtures.items.bytes())
        serveJson(EQUIPMENT, fixtures.equipment.bytes())
        serveJson(ENEMIES, fixtures.enemies.bytes())
        serveJson(GROUPS, fixtures.groups.bytes())
        serveJson(CURRENCY, fixtures.currency.bytes())
        serveJson(FURNITURE, fixtures.furniture.bytes())
    }

    @AfterEach
    fun stopServer() {
        stall.countDown()
        server.stop(0)
        executor.shutdownNow()
        executor.awaitTermination(5, TimeUnit.SECONDS)
    }

    private val baseUrl get() = "http://127.0.0.1:${server.address.port}"

    private fun source(
        maxBytes: DataSize = DataSize.ofKilobytes(64),
        url: String = baseUrl,
    ) = HttpSchaleDbSource(
        baseUrl = url,
        connectTimeout = TIMEOUT,
        readTimeout = TIMEOUT,
        maxBytes = maxBytes,
    )

    private fun serveJson(
        path: String,
        body: ByteArray,
        contentType: String = "application/json",
    ) {
        answers[path] = { respond(it, 200, contentType, body) }
    }

    private fun respond(
        exchange: HttpExchange,
        status: Int,
        contentType: String?,
        body: ByteArray,
        chunked: Boolean = false,
    ) {
        contentType?.let { exchange.responseHeaders.add("Content-Type", it) }
        exchange.sendResponseHeaders(status, if (chunked) 0 else body.size.toLong())
        exchange.responseBody.write(body)
    }

    @Test
    fun `fetches the eleven files with the importer's User-Agent`() {
        serveJson(STUDENTS, fixtures.students, "application/json; charset=utf-8")

        val files = source(url = "$baseUrl/").fetch()

        assertContentEquals(fixtures.config, files.config)
        assertContentEquals(fixtures.students, files.students)
        assertContentEquals(fixtures.raids, files.raids)
        assertContentEquals(fixtures.events.bytes(), files.events.bytes())
        assertContentEquals(fixtures.localization.bytes(), files.localization.bytes())
        assertContentEquals(fixtures.items.bytes(), files.items.bytes())
        assertContentEquals(fixtures.equipment.bytes(), files.equipment.bytes())
        assertContentEquals(fixtures.enemies.bytes(), files.enemies.bytes())
        assertContentEquals(fixtures.groups.bytes(), files.groups.bytes())
        assertContentEquals(fixtures.currency.bytes(), files.currency.bytes())
        assertContentEquals(fixtures.furniture.bytes(), files.furniture.bytes())
        assertEquals(11, userAgents.size)
        userAgents.forEach {
            assertTrue(
                Regex("""mollu-archive-importer/\S+ \(\+https://mollu-archive\.app\)""").matches(it),
                "User-Agent: $it",
            )
        }
        // The fetched files are what the parser reads.
        assertEquals(
            20,
            SchaleDbParser(baseUrl)
                .parse(files)
                .students.items.size,
        )
    }

    @Test
    fun `a schedule file that cannot be had is kept as unavailable, and the needed files still come`() {
        answers.remove(EVENTS)

        val files = source().fetch()

        assertContentEquals(fixtures.raids, files.raids)
        val events = assertIs<OptionalFile.Unavailable>(files.events)
        assertTrue("answered HTTP 404" in events.reason, events.reason)
        assertEquals(1, requests.getValue(EVENTS).get(), "no retry")
    }

    @Test
    fun `unreadable names are kept as unavailable, and the events still come`() {
        serveJson(LOCALIZATION, "<html></html>".toByteArray(), "text/html")

        val files = source().fetch()

        assertContentEquals(fixtures.events.bytes(), assertIs<OptionalFile.Read>(files.events).bytes)
        val names = assertIs<OptionalFile.Unavailable>(files.localization)
        assertTrue("the data address may have changed" in names.reason, names.reason)
    }

    @Test
    fun `after a refused events file the names and items are not asked for`() {
        answers[EVENTS] = { respond(it, 429, "application/json", "{}".toByteArray()) }

        val files = source().fetch()

        assertTrue("429" in assertIs<OptionalFile.Unavailable>(files.events).reason)
        assertEquals(
            HttpSchaleDbSource.SKIPPED_AFTER_EVENTS,
            assertIs<OptionalFile.Unavailable>(files.localization).reason,
        )
        assertEquals(1, requests.getValue(EVENTS).get(), "no retry")
        assertEquals(null, requests[LOCALIZATION], "no request after the refusal")
        assertEquals(
            HttpSchaleDbSource.SKIPPED_AFTER_LOCALIZATION,
            assertIs<OptionalFile.Unavailable>(files.items).reason,
        )
        assertEquals(null, requests[ITEMS])
        assertEquals(HttpSchaleDbSource.SKIPPED_AFTER_ITEMS, assertIs<OptionalFile.Unavailable>(files.equipment).reason)
        assertEquals(null, requests[EQUIPMENT])
        assertEquals(null, requests[ENEMIES])
    }

    @Test
    fun `no equipment request after a refused items file, and a refused equipment file is unavailable`() {
        answers[ITEMS] = { respond(it, 403, "application/json", "{}".toByteArray()) }

        val files = source().fetch()

        assertTrue("403" in assertIs<OptionalFile.Unavailable>(files.items).reason)
        assertEquals(HttpSchaleDbSource.SKIPPED_AFTER_ITEMS, assertIs<OptionalFile.Unavailable>(files.equipment).reason)
        assertEquals(null, requests[EQUIPMENT], "no request after the refusal")
        assertEquals(
            HttpSchaleDbSource.SKIPPED_AFTER_EQUIPMENT,
            assertIs<OptionalFile.Unavailable>(files.enemies).reason,
        )

        serveJson(ITEMS, fixtures.items.bytes())
        answers[EQUIPMENT] = { respond(it, 429, "application/json", "{}".toByteArray()) }
        val again = source().fetch()

        assertTrue("429" in assertIs<OptionalFile.Unavailable>(again.equipment).reason)
        assertEquals(1, requests.getValue(EQUIPMENT).get(), "no retry")
        assertContentEquals(fixtures.raids, again.raids)
    }

    @Test
    fun `no enemies request after a refused equipment file, and a refused enemies file is unavailable`() {
        answers[EQUIPMENT] = { respond(it, 403, "application/json", "{}".toByteArray()) }

        val files = source().fetch()

        assertEquals(
            HttpSchaleDbSource.SKIPPED_AFTER_EQUIPMENT,
            assertIs<OptionalFile.Unavailable>(files.enemies).reason,
        )
        assertEquals(null, requests[ENEMIES], "no request after the refusal")

        serveJson(EQUIPMENT, fixtures.equipment.bytes())
        answers[ENEMIES] = { respond(it, 429, "application/json", "{}".toByteArray()) }
        val again = source().fetch()

        assertTrue("429" in assertIs<OptionalFile.Unavailable>(again.enemies).reason)
        assertEquals(1, requests.getValue(ENEMIES).get(), "no retry")
        assertContentEquals(fixtures.equipment.bytes(), again.equipment.bytes())
    }

    @Test
    fun `a 403 or 429 on any file stops every request after it`() {
        // In the order they are asked for.
        val chain =
            listOf(
                CONFIG,
                STUDENTS,
                RAIDS,
                EVENTS,
                LOCALIZATION,
                ITEMS,
                EQUIPMENT,
                ENEMIES,
                CURRENCY,
                FURNITURE,
                GROUPS,
            )
        val served = chain.associateWith { answers.getValue(it) }
        for ((index, refused) in chain.withIndex()) {
            for (status in listOf(403, 429)) {
                requests.clear()
                answers.putAll(served)
                answers[refused] = { respond(it, status, "application/json", "{}".toByteArray()) }

                // A refused needed file (config, students, raids) fails the fetch.
                runCatching { source().fetch() }

                assertEquals(1, requests.getValue(refused).get(), "$refused $status")
                chain.drop(index + 1).forEach { assertEquals(null, requests[it], "$it after $refused $status") }
            }
        }
    }

    @Test
    fun `no groups request after a refused furniture file, and a refused groups file is unavailable`() {
        answers[FURNITURE] = { respond(it, 403, "application/json", "{}".toByteArray()) }

        val files = source().fetch()

        assertEquals(
            HttpSchaleDbSource.SKIPPED_AFTER_FURNITURE,
            assertIs<OptionalFile.Unavailable>(files.groups).reason,
        )
        assertEquals(null, requests[GROUPS], "no request after the refusal")

        serveJson(FURNITURE, fixtures.furniture.bytes())
        answers[GROUPS] = { respond(it, 429, "application/json", "{}".toByteArray()) }
        val again = source().fetch()

        assertTrue("429" in assertIs<OptionalFile.Unavailable>(again.groups).reason)
        assertEquals(1, requests.getValue(GROUPS).get(), "no retry")
        assertContentEquals(fixtures.furniture.bytes(), again.furniture.bytes())
    }

    @Test
    fun `each reward file is asked for only after the one before came`() {
        answers[ENEMIES] = { respond(it, 403, "application/json", "{}".toByteArray()) }

        val files = source().fetch()

        assertEquals(
            HttpSchaleDbSource.SKIPPED_AFTER_ENEMIES,
            assertIs<OptionalFile.Unavailable>(files.currency).reason,
        )
        assertEquals(
            HttpSchaleDbSource.SKIPPED_AFTER_CURRENCY,
            assertIs<OptionalFile.Unavailable>(files.furniture).reason,
        )
        assertEquals(null, requests[CURRENCY], "no request after the refusal")
        assertEquals(null, requests[FURNITURE])

        serveJson(ENEMIES, fixtures.enemies.bytes())
        answers[CURRENCY] = { respond(it, 429, "application/json", "{}".toByteArray()) }
        val again = source().fetch()

        assertTrue("429" in assertIs<OptionalFile.Unavailable>(again.currency).reason)
        assertEquals(
            HttpSchaleDbSource.SKIPPED_AFTER_CURRENCY,
            assertIs<OptionalFile.Unavailable>(again.furniture).reason,
        )
        assertEquals(null, requests[FURNITURE])
    }

    @Test
    fun `a status other than 200 fails, without retrying`() {
        answers[STUDENTS] = { respond(it, 503, "application/json", "{}".toByteArray()) }

        val error = assertThrows<SchaleDbSourceException> { source().fetch() }

        assertTrue("503" in error.message!!, error.message)
        assertTrue(STUDENTS in error.message!!, error.message)
        assertEquals(1, requests.getValue(STUDENTS).get())
        assertEquals(null, requests[RAIDS], "no request after the failure")
    }

    @Test
    fun `a 200 web page instead of JSON says the data address may have changed`() {
        // SchaleDB answers unknown paths with its web page, 200 text/html.
        serveJson(RAIDS, "<!doctype html><title>SPA</title>".toByteArray(), "text/html; charset=utf-8")

        val error = assertThrows<SchaleDbSourceException> { source().fetch() }

        assertTrue("text/html" in error.message!!, error.message)
        assertTrue("data address may have changed" in error.message!!, error.message)
        assertEquals(1, requests.getValue(RAIDS).get())
    }

    @Test
    fun `a 200 without a content type fails the same way`() {
        answers[CONFIG] = { respond(it, 200, null, fixtures.config) }

        val error = assertThrows<SchaleDbSourceException> { source().fetch() }

        assertTrue("data address may have changed" in error.message!!, error.message)
    }

    @Test
    fun `a response that does not start within the read timeout fails`() {
        answers[STUDENTS] = {
            stall.await(STALL_SECONDS, TimeUnit.SECONDS)
            respond(it, 200, "application/json", fixtures.students)
        }

        val error = assertTimesOut { source().fetch() }

        assertTrue(STUDENTS in error.message!!, error.message)
        assertEquals(1, requests.getValue(STUDENTS).get())
    }

    @Test
    fun `a body that stops halfway fails within the read timeout`() {
        answers[STUDENTS] = {
            it.responseHeaders.add("Content-Type", "application/json")
            it.sendResponseHeaders(200, fixtures.students.size.toLong())
            it.responseBody.write(fixtures.students, 0, fixtures.students.size / 2)
            it.responseBody.flush()
            stall.await(STALL_SECONDS, TimeUnit.SECONDS)
        }

        val error = assertTimesOut { source().fetch() }

        assertTrue(STUDENTS in error.message!!, error.message)
    }

    @Test
    fun `a file larger than the limit fails, with or without a declared length`() {
        val big = ByteArray(16 * 1024) { ' '.code.toByte() }
        val limit = DataSize.ofKilobytes(8)

        answers[STUDENTS] = { respond(it, 200, "application/json", big) }
        val declared = assertThrows<SchaleDbSourceException> { source(limit).fetch() }
        assertTrue("max-bytes" in declared.message!!, declared.message)

        answers[STUDENTS] = { respond(it, 200, "application/json", big, chunked = true) }
        val chunked = assertThrows<SchaleDbSourceException> { source(limit).fetch() }
        assertTrue("max-bytes" in chunked.message!!, chunked.message)

        // Exactly the limit is still fine.
        answers[STUDENTS] = { respond(it, 200, "application/json", big.copyOf(8 * 1024), chunked = true) }
        assertEquals(8 * 1024, source(limit).fetch().students.size)
    }

    @Test
    fun `a rejected response is not read to its end`() {
        // A long body that trickles in: reading it to the end would take until the read timeout.
        val slow =
            HttpSchaleDbSource(
                baseUrl = baseUrl,
                connectTimeout = TIMEOUT,
                readTimeout = SLOW_READ_TIMEOUT,
                maxBytes = DataSize.ofKilobytes(4),
            )
        val cases = listOf(503 to "application/json", 200 to "text/html", 200 to "application/json")
        val slowCases = mutableListOf<String>()
        for ((status, contentType) in cases) {
            answers[CONFIG] = {
                it.responseHeaders.add("Content-Type", contentType)
                it.sendResponseHeaders(status, HUGE_LENGTH)
                val chunk = ByteArray(1024) { ' '.code.toByte() }
                // Ends when the client goes away (the write fails) or the test ends.
                while (!stall.await(TRICKLE_MILLIS, TimeUnit.MILLISECONDS)) {
                    it.responseBody.write(chunk)
                    it.responseBody.flush()
                }
            }

            val started = System.nanoTime()
            assertThrows<SchaleDbSourceException> { slow.fetch() }
            val elapsed = Duration.ofNanos(System.nanoTime() - started)

            if (elapsed >= SLOW_READ_TIMEOUT.dividedBy(5)) slowCases += "$status $contentType took $elapsed"
        }
        assertEquals(emptyList(), slowCases)
    }

    @Test
    fun `a server that cannot be reached is a source error`() {
        val closedPort = ServerSocket(0, 1, InetAddress.getLoopbackAddress()).use { it.localPort }

        val error = assertThrows<SchaleDbSourceException> { source(url = "http://127.0.0.1:$closedPort").fetch() }

        assertTrue("$closedPort" in error.message!!, error.message)
    }

    @Test
    fun `the http settings bind from text and have the planned defaults`() {
        fun bind(values: Map<String, String>) =
            Binder(MapConfigurationPropertySource(values))
                .bindOrCreate("mollu.import", ImportProperties::class.java)
                .http

        val defaults = bind(emptyMap())
        assertEquals(Duration.ofSeconds(10), defaults.connectTimeout)
        assertEquals(Duration.ofSeconds(60), defaults.readTimeout)
        assertEquals(DataSize.ofMegabytes(32), defaults.maxBytes)

        val set =
            bind(
                mapOf(
                    "mollu.import.http.connect-timeout" to "200ms",
                    "mollu.import.http.read-timeout" to "300ms",
                    "mollu.import.http.max-bytes" to "4KB",
                ),
            )
        assertEquals(Duration.ofMillis(200), set.connectTimeout)
        assertEquals(Duration.ofMillis(300), set.readTimeout)
        assertEquals(DataSize.ofKilobytes(4), set.maxBytes)
    }

    private fun assertTimesOut(fetch: () -> Unit): SchaleDbSourceException {
        val started = System.nanoTime()
        val error = assertThrows<SchaleDbSourceException> { fetch() }
        val elapsed = Duration.ofNanos(System.nanoTime() - started)
        assertTrue(elapsed < Duration.ofSeconds(STALL_SECONDS / 2), "took $elapsed")
        return error
    }

    companion object {
        private const val CONFIG = "/data/config.min.json"
        private const val STUDENTS = "/data/kr/students.min.json"
        private const val RAIDS = "/data/kr/raids.min.json"
        private const val EVENTS = "/data/kr/events.min.json"
        private const val LOCALIZATION = "/data/kr/localization.min.json"
        private const val ITEMS = "/data/kr/items.min.json"
        private const val EQUIPMENT = "/data/kr/equipment.min.json"
        private const val ENEMIES = "/data/kr/enemies.min.json"
        private const val CURRENCY = "/data/kr/currency.min.json"
        private const val FURNITURE = "/data/kr/furniture.min.json"

        /** Not under kr/ (spec 11.2). */
        private const val GROUPS = "/data/groups.min.json"

        private fun OptionalFile.bytes(): ByteArray = assertIs<OptionalFile.Read>(this).bytes

        private val TIMEOUT: Duration = Duration.ofMillis(200)

        /** A stalled handler gives up after this long; a timeout must come far sooner. */
        private const val STALL_SECONDS = 10L

        /** Long enough that a body read to its end shows; a rejection must come far sooner. */
        private val SLOW_READ_TIMEOUT: Duration = Duration.ofSeconds(5)
        private const val HUGE_LENGTH = 50L * 1024 * 1024
        private const val TRICKLE_MILLIS = 20L
    }
}
