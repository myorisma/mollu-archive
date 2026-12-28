package mollu.archive.officialpicture

import mollu.archive.assets.EventMainPicture
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import java.awt.image.BufferedImage
import java.io.File
import java.lang.management.ManagementFactory
import java.lang.management.MemoryType
import java.nio.file.Files
import java.nio.file.Path
import java.util.concurrent.TimeUnit
import javax.imageio.ImageIO
import kotlin.test.assertEquals

/**
 * The fetch step's pixel limit against its unit's heap (plan section 4; review of PR 615): the check
 * and the conversion of a made-up picture at the limit run in a JVM with the unit's flags
 * (`-Xmx256m`, serial GC, as in infra/server/mollu-fetch-official-pictures.service) and must end
 * there; the peak heap is printed. The shapes are the ones the 1600px scale costs most for: just over
 * 1600 wide (the most rows), square, and wide.
 */
class OfficialPictureHeapTest {
    /** A picture of [width]×[height] that compresses well, so its file stays under 16 MB. */
    private fun picture(
        width: Int,
        height: Int,
        to: Path,
    ): Path {
        val image = BufferedImage(width, height, BufferedImage.TYPE_INT_ARGB)
        for (y in 0 until height) {
            for (x in 0 until width) {
                image.setRGB(
                    x,
                    y,
                    (0xff shl 24) or ((x and 0xff) shl 16) or (y and 0xff),
                )
            }
        }
        ImageIO.write(image, "png", to.toFile())
        return to
    }

    /** This JVM's class path as a `java` argument file, forward slashes so the file needs no escapes. */
    private fun classPathFile(to: Path): Path {
        val path = System.getProperty("java.class.path").replace('\\', '/')
        return Files.writeString(to, "-cp \"$path\"")
    }

    /** Runs [HeapProbe] on [file] in a JVM like the unit's; its exit code and output. */
    private fun probe(file: Path): Pair<Int, String> {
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
            ).redirectErrorStream(true).start()
        val output = process.inputStream.readAllBytes().toString(Charsets.UTF_8)
        check(process.waitFor(5, TimeUnit.MINUTES))
        return process.exitValue() to output
    }

    @Test
    fun `a picture at the 6 million pixel limit converts inside the unit's 256 MB heap`(
        @TempDir dir: Path,
    ) {
        val shapes = listOf(1601 to 3747, 2449 to 2449, 6000 to 1000)
        for ((width, height) in shapes) {
            check(width.toLong() * height <= OfficialPictureFetchStep.MAX_PIXELS)
            val file = picture(width, height, dir.resolve("${width}x$height.png"))
            check(Files.size(file) <= OfficialPictureFetcher.MAX_BYTES)
            val (code, output) = probe(file)
            println("official picture heap ${width}x$height: $output")
            assertEquals(0, code, "${width}x$height: $output")
        }
    }
}

/**
 * Reads a picture as the fetch step holds it (the fetched bytes, and their copy out of the buffer),
 * checks and converts it, and prints the peak heap in MB.
 */
object HeapProbe {
    @JvmStatic
    fun main(args: Array<String>) {
        val read = Files.readAllBytes(Path.of(args[0]))
        val bytes = read.copyOf()
        val pools = ManagementFactory.getMemoryPoolMXBeans().filter { it.type == MemoryType.HEAP }
        pools.forEach { it.resetPeakUsage() }
        check(OfficialPictureFetchStep.checkFile(bytes, "image/png") == null) { "refused before the decode" }
        val webp = EventMainPicture.webp(bytes)
        val peak = pools.sumOf { it.peakUsage.used } / (1024 * 1024)
        println("peak heap $peak MB, WebP ${webp.size} bytes, source ${read.size} bytes")
    }
}
