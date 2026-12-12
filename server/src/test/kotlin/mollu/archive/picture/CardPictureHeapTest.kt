package mollu.archive.picture

import org.junit.jupiter.api.Test
import java.awt.Color
import java.awt.image.BufferedImage
import java.io.File
import java.nio.file.Files
import java.util.Random
import java.util.concurrent.TimeUnit
import kotlin.system.exitProcess
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/**
 * Heap room (card pictures plan 9, research 2026-12-12): pictures at the pixel cap go through the
 * codec in a JVM of its own with the web unit's heap flags, `-Xmx384m -XX:+UseSerialGC
 * -XX:+ExitOnOutOfMemoryError`. The child is [CardPictureHeapProbe] on this test's classpath; an
 * out-of-memory error ends it with a non-zero code.
 */
class CardPictureHeapTest {
    @Test
    fun `pictures at the cap decode and encode in a 384 MB heap`() {
        val java = File(System.getProperty("java.home"), "bin/java").path
        // An argument file: the test classpath is longer than a Windows command line allows.
        val args = Files.createTempFile("card-picture-heap-", ".args")
        try {
            val classpath = System.getProperty("java.class.path").replace('\\', '/')
            Files.writeString(args, "-cp \"$classpath\"\n")
            val process =
                ProcessBuilder(
                    java,
                    "-Xmx384m",
                    "-XX:+UseSerialGC",
                    "-XX:+ExitOnOutOfMemoryError",
                    "--enable-native-access=ALL-UNNAMED",
                    "-Djava.awt.headless=true",
                    "@$args",
                    CardPictureHeapProbe::class.java.name,
                ).redirectErrorStream(true).start()
            val output = StringBuilder()
            val reader = Thread { process.inputStream.bufferedReader().forEachLine { output.appendLine(it) } }
            reader.start()
            assertTrue(process.waitFor(3, TimeUnit.MINUTES), "the probe did not finish: $output")
            reader.join(5_000)
            assertEquals(0, process.exitValue(), output.toString())
            assertTrue("done" in output, output.toString())
        } finally {
            Files.deleteIfExists(args)
        }
    }
}

/** The child of [CardPictureHeapTest]: each input at 4096 × 2048 = the cap, made here, then the codec. */
object CardPictureHeapProbe {
    @JvmStatic
    fun main(args: Array<String>) {
        val codec = CardPictureCodec()
        val inputs =
            listOf(
                "png" to { TestPictures.png(screen(noise = 0)) },
                "jpeg" to { TestPictures.jpeg(screen(noise = 6)) },
                "lossy webp" to { TestPictures.webp(screen(noise = 6), lossless = false, quality = 0.9f) },
            )
        for ((name, make) in inputs) {
            val bytes = make()
            if (bytes.size > CardPictureCodec.MAX_BYTES) {
                println("$name input is ${bytes.size} bytes, over the upload limit")
                exitProcess(2)
            }
            val started = System.nanoTime()
            val picture = codec.process(bytes)
            val millis = (System.nanoTime() - started) / 1_000_000
            val heap = Runtime.getRuntime().let { (it.totalMemory() - it.freeMemory()) / (1024 * 1024) }
            println(
                "$name ${bytes.size} bytes -> ${picture.large.width}x${picture.large.height}: " +
                    "$millis ms, heap $heap MB",
            )
        }
        println("done")
    }

    /** A screen-like picture at the cap: gradients and panels, with [noise] of grain. */
    private fun screen(noise: Int): BufferedImage {
        val width = 4096
        val height = 2048
        check(width.toLong() * height == CardPictureCodec.MAX_PIXELS)
        val image = BufferedImage(width, height, BufferedImage.TYPE_INT_RGB)
        val random = Random(1)
        val row = IntArray(width)
        for (y in 0 until height) {
            for (x in 0 until width) {
                val grain = if (noise > 0) random.nextInt(2 * noise + 1) - noise else 0
                val r = (x * 255 / width + grain).coerceIn(0, 255)
                val g = (y * 255 / height + grain).coerceIn(0, 255)
                val b = (128 + grain).coerceIn(0, 255)
                row[x] = (r shl 16) or (g shl 8) or b
            }
            image.setRGB(0, y, width, 1, row, 0, width)
        }
        val g = image.createGraphics()
        for (i in 0 until 200) {
            g.color = Color(random.nextInt(0xFFFFFF))
            g.fillRect(
                random.nextInt(width),
                random.nextInt(height),
                40 + random.nextInt(400),
                20 + random.nextInt(200),
            )
        }
        g.dispose()
        return image
    }
}
