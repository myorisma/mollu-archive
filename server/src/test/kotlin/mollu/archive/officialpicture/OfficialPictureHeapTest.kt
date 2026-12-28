package mollu.archive.officialpicture

import mollu.archive.account.AccountDbTest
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
 * conversion, in a JVM with the unit's flags (`-Xmx256m`, serial GC, as in
 * infra/server/mollu-fetch-official-pictures.service), beside a ballast as large as the live heap
 * of the application measured here (this Spring context, after a full collection; the unit's
 * non-web context is smaller). It must end there; the peak heap is printed.
 *
 * The cases: just over 1600 wide (the most rows to scale), at most 1600 wide (no scaling: a whole
 * copy of the pixels), each in 8 and in 16 bits a channel with transparency (8 bytes a pixel when
 * decoded), and a file near the 16 MB limit.
 */
class OfficialPictureHeapTest : AccountDbTest() {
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

    /** The live heap of this JVM with the application loaded, in MB, after a full collection. */
    private fun applicationHeap(): Long {
        repeat(3) {
            System.gc()
            Thread.sleep(200)
        }
        return ManagementFactory.getMemoryMXBean().heapMemoryUsage.used / MB
    }

    /** This JVM's class path as a `java` argument file, forward slashes so the file needs no escapes. */
    private fun classPathFile(to: Path): Path {
        val path = System.getProperty("java.class.path").replace('\\', '/')
        return Files.writeString(to, "-cp \"$path\"")
    }

    /** Runs [HeapProbe] on [file] beside [ballast] MB in a JVM like the unit's; its exit code and output. */
    private fun probe(
        file: Path,
        ballast: Long,
    ): Pair<Int, String> {
        val java = File(System.getProperty("java.home"), "bin/java").path
        val process =
            ProcessBuilder(
                java,
                "-Xms64m",
                "-Xmx256m",
                "-Xss512k",
                "-XX:+UseSerialGC",
                "-XX:+ExitOnOutOfMemoryError",
                "--enable-native-access=ALL-UNNAMED",
                // The class path is too long for a Windows command line: an argument file.
                "@" + classPathFile(file.resolveSibling("classpath.args")),
                HeapProbe::class.java.name,
                file.toString(),
                ballast.toString(),
            ).redirectErrorStream(true).start()
        val output = process.inputStream.readAllBytes().toString(Charsets.UTF_8)
        check(process.waitFor(5, TimeUnit.MINUTES))
        return process.exitValue() to output.trim()
    }

    @Test
    fun `a picture at the 6 million pixel limit converts inside the unit's 256 MB heap beside the application`(
        @TempDir dir: Path,
    ) {
        val ballast = applicationHeap()
        println("official picture heap: application live heap $ballast MB")
        val cases =
            listOf(
                "1601x3747 8-bit" to { picture(1601, 3747, deep = false) },
                "1601x3747 16-bit transparent" to { picture(1601, 3747, deep = true) },
                "1600x3750 8-bit" to { picture(1600, 3750, deep = false) },
                "1600x3750 16-bit transparent" to { picture(1600, 3750, deep = true) },
                "2300x2300 noise near 16 MB" to { noise(2300, 2300) },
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
        const val MB = 1024L * 1024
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
