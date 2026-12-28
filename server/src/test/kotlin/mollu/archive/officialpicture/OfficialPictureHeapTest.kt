package mollu.archive.officialpicture

import mollu.archive.assets.EventMainPicture
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import java.awt.Transparency
import java.awt.color.ColorSpace
import java.awt.image.BufferedImage
import java.awt.image.ComponentColorModel
import java.awt.image.DataBuffer
import java.io.ByteArrayOutputStream
import java.io.File
import java.lang.management.ManagementFactory
import java.lang.management.MemoryType
import java.nio.file.Files
import java.nio.file.Path
import java.util.concurrent.TimeUnit
import javax.imageio.ImageIO
import kotlin.test.assertEquals

/**
 * The fetch step's pixel limit against its unit's heap (plan section 4; reviews of PR 615). Each case
 * runs the step's own path, the fetched bytes out of their buffer, the header check and the
 * conversion, in a JVM with the unit's own JAVA_OPTS (read from
 * infra/server/mollu-fetch-official-pictures.service), beside a ballast of [APPLICATION_HEAP_MB], the
 * application's own live heap rounded up. It must end there; the peak heap is printed.
 *
 * The cases: just over 1600 wide (the most rows to scale), at most 1600 wide (no scaling: a whole
 * copy of the pixels), each in 8 and in 16 bits a channel with transparency (8 bytes a pixel when
 * decoded), a file near the 16 MB limit, and all at once: at most 1600 wide, 16 bits with
 * transparency and a file near 16 MB.
 */
class OfficialPictureHeapTest {
    /** A picture that compresses well; 16 bits a channel with a transparency of its own when [deep]. */
    private fun picture(
        width: Int,
        height: Int,
        deep: Boolean,
    ): BufferedImage {
        if (!deep) {
            val image = BufferedImage(width, height, BufferedImage.TYPE_INT_ARGB)
            for (y in 0 until height) {
                for (x in 0 until width) image.setRGB(x, y, (0xff shl 24) or ((x and 0xff) shl 16) or (y and 0xff))
            }
            return image
        }
        val model =
            ComponentColorModel(
                ColorSpace.getInstance(ColorSpace.CS_sRGB),
                intArrayOf(16, 16, 16, 16),
                true,
                false,
                Transparency.TRANSLUCENT,
                DataBuffer.TYPE_USHORT,
            )
        val raster = model.createCompatibleWritableRaster(width, height)
        val row = IntArray(width * 4)
        for (y in 0 until height) {
            for (x in 0 until width) {
                // Runs of 16 equal pixels, so that the file stays under the 16 MB limit.
                row[x * 4] = (y * 17) and 0xffff
                row[x * 4 + 1] = 0x8000
                row[x * 4 + 2] = (x / 16 * 600) and 0xffff
                row[x * 4 + 3] = 0x4000 + (x / 16 * 300) % 0xc000
            }
            raster.setPixels(0, y, width, 1, row)
        }
        return BufferedImage(model, raster, false, null)
    }

    /**
     * [picture] in 16 bits with transparency, with fixed noise in the top bits of red and green, so
     * that the file comes near the 16 MB limit.
     */
    private fun deepNoise(
        width: Int,
        height: Int,
    ): BufferedImage {
        val image = picture(width, height, deep = true)
        val raster = image.raster
        val row = IntArray(width * 4)
        var seed = 0x2545F491L
        for (y in 0 until height) {
            raster.getPixels(0, y, width, 1, row)
            for (x in 0 until width) {
                seed = seed * 6364136223846793005L + 1442695040888963407L
                row[x * 4] = ((seed ushr 56).toInt() shl 8) or 0x80
                row[x * 4 + 1] = ((seed ushr 32).toInt() and 0xc000) or 0x2000
            }
            raster.setPixels(0, y, width, 1, row)
        }
        return image
    }

    /** A picture of fixed noise, which hardly compresses: the file comes near its pixels' size. */
    private fun noise(
        width: Int,
        height: Int,
    ): BufferedImage {
        val image = BufferedImage(width, height, BufferedImage.TYPE_INT_RGB)
        var seed = 0x2545F491L
        for (y in 0 until height) {
            for (x in 0 until width) {
                seed = seed * 6364136223846793005L + 1442695040888963407L
                image.setRGB(x, y, (seed ushr 40).toInt())
            }
        }
        return image
    }

    /** This JVM's class path as a `java` argument file, forward slashes so the file needs no escapes. */
    private fun classPathFile(to: Path): Path {
        val path = System.getProperty("java.class.path").replace('\\', '/')
        return Files.writeString(to, "-cp \"$path\"")
    }

    /** The unit's JAVA_OPTS, so that the probe runs with whatever heap the unit has. */
    private fun unitOptions(): List<String> {
        // Gradle runs the tests in server/.
        val unit = Path.of("..", "infra", "server", "mollu-fetch-official-pictures.service")
        val line = Files.readAllLines(unit).single { it.startsWith("Environment=\"JAVA_OPTS=") }
        return line.removePrefix("Environment=\"JAVA_OPTS=").removeSuffix("\"").split(' ')
    }

    /** Runs [HeapProbe] on [file] beside [ballast] MB in a JVM like the unit's; its exit code and output. */
    private fun probe(
        file: Path,
        ballast: Long,
    ): Pair<Int, String> {
        val java = File(System.getProperty("java.home"), "bin/java").path
        val process =
            ProcessBuilder(
                listOf(java) + unitOptions() +
                    listOf(
                        "--enable-native-access=ALL-UNNAMED",
                        // The class path is too long for a Windows command line: an argument file.
                        "@" + classPathFile(file.resolveSibling("classpath.args")),
                        HeapProbe::class.java.name,
                        file.toString(),
                        ballast.toString(),
                    ),
            ).redirectErrorStream(true).start()
        val output = process.inputStream.readAllBytes().toString(Charsets.UTF_8)
        check(process.waitFor(5, TimeUnit.MINUTES))
        return process.exitValue() to output.trim()
    }

    @Test
    fun `a picture at the 6 million pixel limit converts inside the unit's heap beside the application`(
        @TempDir dir: Path,
    ) {
        val ballast = APPLICATION_HEAP_MB
        println("official picture heap: unit options ${unitOptions()}")
        val cases =
            listOf(
                "1601x3747 8-bit" to { picture(1601, 3747, deep = false) },
                "1601x3747 16-bit transparent" to { picture(1601, 3747, deep = true) },
                "1600x3750 8-bit" to { picture(1600, 3750, deep = false) },
                "1600x3750 16-bit transparent" to { picture(1600, 3750, deep = true) },
                "2300x2300 noise near 16 MB" to { noise(2300, 2300) },
                "1600x3750 16-bit transparent noise near 16 MB" to { deepNoise(1600, 3750) },
            )
        val failures = mutableListOf<String>()
        for ((name, draw) in cases) {
            val image = draw()
            check(image.width.toLong() * image.height <= OfficialPictureFetchStep.MAX_PIXELS)
            val file = dir.resolve("${name.replace(' ', '-')}.png")
            ImageIO.write(image, "png", file.toFile())
            check(Files.size(file) <= OfficialPictureFetcher.MAX_BYTES) { "$name: ${Files.size(file)} bytes" }
            val (code, output) = probe(file, ballast)
            println("official picture heap $name (${Files.size(file)} bytes): $output")
            if (code != 0) failures += "$name: $output"
        }
        assertEquals(emptyList(), failures)
    }

    private companion object {
        /**
         * The application's live heap after a full collection, measured once in a test JVM that had
         * loaded only the Spring context with the database (67 to 69 MB; the unit's context has no web
         * server and is smaller), rounded up. Measured here it would count every context the whole
         * test run caches.
         */
        const val APPLICATION_HEAP_MB = 80L
    }
}

/**
 * Holds the ballast (MB, the second argument), then reads a picture as the fetch step holds it (the
 * bytes in their buffer and their copy out of it), checks and converts it, and prints the peak heap in
 * MB: the sum of the heap pools' peaks, which is at least the real peak.
 */
object HeapProbe {
    @JvmStatic
    fun main(args: Array<String>) {
        val ballast = List(args[1].toInt()) { ByteArray(1024 * 1024) { 1 } }
        val pools = ManagementFactory.getMemoryPoolMXBeans().filter { it.type == MemoryType.HEAP }
        pools.forEach { it.resetPeakUsage() }
        val bytes =
            ByteArrayOutputStream().let { buffer ->
                Files.newInputStream(Path.of(args[0])).use { it.copyTo(buffer, 8192) }
                buffer.toByteArray()
            }
        check(OfficialPictureFetchStep.checkFile(bytes, "image/png") == null) { "refused before the decode" }
        val webp = EventMainPicture.webp(bytes)
        val peak = pools.sumOf { it.peakUsage.used } / (1024 * 1024)
        println("peak heap $peak MB with ${ballast.size} MB of ballast, WebP ${webp.size} bytes")
    }
}
