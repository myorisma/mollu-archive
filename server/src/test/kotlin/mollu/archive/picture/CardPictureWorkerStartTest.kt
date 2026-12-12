package mollu.archive.picture

import org.junit.jupiter.api.Assumptions.assumeTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import java.io.File
import java.nio.file.Files
import java.nio.file.Path
import java.util.concurrent.TimeUnit
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/**
 * How long the worker command takes from a cold JVM to its exit (card pictures plan 11.1 B: a
 * path-triggered worker adds its start time to every upload's way to the CDN). The command runs as
 * production runs it, `MolluArchiveApplicationKt card-picture-worker`, in a JVM of its own on this
 * test run's classpath, against the test database ([mollu.archive.TestDatabase] hands its settings
 * over as environment variables), in an empty folder so no `.env` is read, on an empty spool.
 *
 * The times go to `build/test-db/worker-start.txt` and the test output: the wall time to the exit
 * and Spring's own "Started … in" figure.
 */
class CardPictureWorkerStartTest {
    @TempDir
    lateinit var folder: Path

    @Test
    fun `the worker command starts cold, runs an empty spool and exits 0`() {
        val classPath = System.getProperty("java.class.path")
        assumeTrue(classPath.contains("spring-boot"), "the test JVM's class path is not the full one")
        val java = Path.of(System.getProperty("java.home"), "bin", "java").toString()
        val output = folder.resolve("output.txt")
        // An argument file: the test classpath is longer than a Windows command line allows.
        val args = folder.resolve("java.args")
        Files.writeString(args, "-cp \"${classPath.replace('\\', '/')}\"\n")
        val process =
            ProcessBuilder(
                java,
                "@$args",
                "mollu.archive.MolluArchiveApplicationKt",
                "card-picture-worker",
                "--mollu.card-pictures.spool=${folder.resolve("spool")}",
                "--mollu.assets.store=${folder.resolve("store").toUri()}",
            ).directory(folder.toFile())
                .redirectErrorStream(true)
                .redirectOutput(output.toFile())
                .apply {
                    // The test database settings, as the environment (not the command line, which
                    // other processes can read).
                    for (name in System.getProperties().stringPropertyNames().filter { it.startsWith("spring.") }) {
                        environment()[environmentName(name)] = System.getProperty(name)
                    }
                }
        val started = System.nanoTime()
        val running = process.start()
        val exited = running.waitFor(3, TimeUnit.MINUTES)
        val wallMillis = (System.nanoTime() - started) / 1_000_000
        if (!exited) running.destroyForcibly()
        val text = Files.readString(output)

        assertTrue(exited, text)
        assertEquals(0, running.exitValue(), text)
        val spring = Regex("""Started \w+ in ([0-9.]+) seconds""").find(text)?.groupValues?.get(1)
        val report = "wallMillis=$wallMillis\nspringStartedSeconds=$spring\n"
        File("build/test-db").apply { mkdirs() }.resolve("worker-start.txt").writeText(report)
        println("Card picture worker cold run: $report")
    }

    /** Spring's environment form of a property: upper case, `.` to `_`, `-` dropped. */
    private fun environmentName(property: String): String = property.replace("-", "").replace('.', '_').uppercase()
}
