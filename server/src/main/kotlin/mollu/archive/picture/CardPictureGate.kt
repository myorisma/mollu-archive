package mollu.archive.picture

import java.time.Duration
import java.util.concurrent.Callable
import java.util.concurrent.ExecutionException
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.RejectedExecutionException
import java.util.concurrent.Semaphore
import java.util.concurrent.TimeUnit
import java.util.concurrent.TimeoutException
import java.util.concurrent.atomic.AtomicInteger

/** No decoding permit within the wait, or too many uploads already waiting: answer 503. */
class PictureBusyException : RuntimeException("pictureBusy")

/**
 * One decode and encode at a time per server (card pictures plan 4 "Decoding"). An ImageIO decode
 * cannot be interrupted, so a timer alone would leave the permit held by a request that gave up:
 * the work runs on a thread of its own that holds the permit until the work ends, whatever the
 * request does. The request waits at most [wait] in all (for the permit, then for the work) and
 * then gets [PictureBusyException]; so does a request that finds [maxWaiting] others already
 * waiting for the permit. What bounds the time a permit stays held is the pixel cap, the scan cap
 * and the ignored metadata of [CardPictureCodec].
 */
class CardPictureGate(
    private val wait: Duration = Duration.ofSeconds(10),
    private val maxWaiting: Int = 4,
) {
    private val permit = Semaphore(1, true)
    private val waiting = AtomicInteger()

    // The permit lets one task in at a time, so this one thread never has a queue.
    private val worker: ExecutorService =
        Executors.newSingleThreadExecutor { task -> Thread(task, "card-picture-codec").apply { isDaemon = true } }

    fun <T> run(work: () -> T): T {
        val deadline = System.nanoTime() + wait.toNanos()
        acquire()
        val future =
            try {
                worker.submit(
                    Callable {
                        try {
                            work()
                        } finally {
                            permit.release()
                        }
                    },
                )
            } catch (e: RejectedExecutionException) {
                permit.release()
                throw PictureBusyException().apply { initCause(e) }
            }
        try {
            return future.get(maxOf(0L, deadline - System.nanoTime()), TimeUnit.NANOSECONDS)
        } catch (_: TimeoutException) {
            // The work goes on and gives the permit back when it ends.
            throw PictureBusyException()
        } catch (_: InterruptedException) {
            Thread.currentThread().interrupt()
            throw PictureBusyException()
        } catch (e: ExecutionException) {
            throw e.cause ?: e
        }
    }

    private fun acquire() {
        if (waiting.incrementAndGet() > maxWaiting) {
            waiting.decrementAndGet()
            throw PictureBusyException()
        }
        try {
            if (!permit.tryAcquire(wait.toNanos(), TimeUnit.NANOSECONDS)) throw PictureBusyException()
        } catch (_: InterruptedException) {
            Thread.currentThread().interrupt()
            throw PictureBusyException()
        } finally {
            waiting.decrementAndGet()
        }
    }

    /** Seconds for `Retry-After`. */
    val retryAfterSeconds: Long get() = wait.seconds

    fun shutdown() {
        worker.shutdown()
    }
}
