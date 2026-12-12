package mollu.archive.picture

import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows
import java.time.Duration
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.Future
import java.util.concurrent.TimeUnit
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/** The one decoding permit (card pictures plan 4 "Decoding"). */
class CardPictureGateTest {
    private val gate = CardPictureGate(wait = Duration.ofMillis(300), maxWaiting = 1)
    private val callers = Executors.newCachedThreadPool()

    @AfterEach
    fun stop() {
        callers.shutdownNow()
        gate.shutdown()
    }

    @Test
    fun `the work runs on the gate's own thread and its answer comes back`() {
        val caller = Thread.currentThread().name
        val ran = gate.run { Thread.currentThread().name }
        assertEquals("card-picture-codec", ran)
        assertTrue(caller != ran)
    }

    @Test
    fun `a request that waits too long is busy, and the stuck work keeps the permit until it ends`() {
        val release = CountDownLatch(1)
        val started = CountDownLatch(1)
        // The first request gives up after the wait, but its work goes on.
        val first =
            submit {
                gate.run {
                    started.countDown()
                    release.await()
                }
            }
        assertTrue(started.await(5, TimeUnit.SECONDS))
        assertTrue(runCatching { first.get(5, TimeUnit.SECONDS) }.exceptionOrNull()?.cause is PictureBusyException)

        // While it runs, a second request gets no permit within its wait.
        val at = System.nanoTime()
        assertThrows<PictureBusyException> { gate.run { "never" } }
        assertTrue(System.nanoTime() - at >= Duration.ofMillis(250).toNanos())

        release.countDown()
        assertEquals("after", gate.run { "after" })
    }

    @Test
    fun `with the waiting room full a request is busy at once`() {
        val release = CountDownLatch(1)
        val started = CountDownLatch(1)
        val holder = CardPictureGate(wait = Duration.ofSeconds(5), maxWaiting = 1)
        try {
            submit {
                holder.run {
                    started.countDown()
                    release.await()
                }
            }
            assertTrue(started.await(5, TimeUnit.SECONDS))
            val waiter = submit { holder.run { "waited" } }
            // Let the waiter take the one waiting place.
            Thread.sleep(200)
            val at = System.nanoTime()
            assertThrows<PictureBusyException> { holder.run { "never" } }
            assertTrue(System.nanoTime() - at < Duration.ofSeconds(1).toNanos())
            release.countDown()
            assertEquals("waited", waiter.get(5, TimeUnit.SECONDS))
        } finally {
            release.countDown()
            holder.shutdown()
        }
    }

    @Test
    fun `an error of the work reaches the caller and frees the permit`() {
        assertThrows<PictureRejectedException> { gate.run { throw PictureRejectedException(PictureRejection.FORMAT) } }
        assertEquals(1, gate.run { 1 })
    }

    private fun <T> submit(work: () -> T): Future<T> = callers.submit<T> { work() }
}
