package mollu.archive.assets

import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import java.nio.file.Path
import kotlin.io.path.exists
import kotlin.io.path.listDirectoryEntries
import kotlin.io.path.name
import kotlin.io.path.readBytes
import kotlin.io.path.writeBytes
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/** `mollu currency-webp` (banner WebP plan 6.2): the event currencies converted on this PC, from made-up pictures. */
class EventCurrencyConvertTest {
    @TempDir
    lateinit var source: Path

    @TempDir
    lateinit var out: Path

    private val lines = mutableListOf<String>()

    @Test
    fun `each item ID picture becomes its WebP at the icons' setting, and other files are not read`() {
        source.resolve("80001.png").writeBytes(TestPng.bytes(1))
        source.resolve("80002.png").writeBytes(TestPng.bytes(2))
        source.resolve("notes.txt").writeBytes("not a picture".toByteArray())

        assertEquals(0, EventCurrencyConvert.run(source, out) { lines += it }, lines.toString())

        assertEquals(listOf("80001.webp", "80002.webp"), out.listDirectoryEntries().map { it.name }.sorted())
        for (id in listOf(1, 2)) {
            val webp = out.resolve("8000$id.webp").readBytes()
            assertTrue(webp.contentEquals(EventMainPicture.icon(TestPng.bytes(id))), "8000$id")
        }
    }

    @Test
    fun `a broken PNG, a folder without pictures or a WebP already there writes nothing`() {
        source.resolve("80001.png").writeBytes(TestPng.bytes(1))
        source.resolve("80002.png").writeBytes(TestPng.bytes(2).let { it.copyOf(it.size - 3) })
        assertEquals(1, EventCurrencyConvert.run(source, out) { lines += it })
        assertTrue(!out.resolve("80001.webp").exists(), lines.toString())

        assertEquals(1, EventCurrencyConvert.run(out, source) { lines += it })

        source.resolve("80002.png").writeBytes(TestPng.bytes(2))
        out.resolve("80002.webp").writeBytes(byteArrayOf(1))
        assertEquals(1, EventCurrencyConvert.run(source, out) { lines += it })
        assertTrue(!out.resolve("80001.webp").exists(), lines.toString())
    }

    @Test
    fun `a PNG not named as a plain item ID stops the run before anything is written`() {
        source.resolve("80001.png").writeBytes(TestPng.bytes(1))
        for (name in listOf("80002.PNG", "080002.png", "80002 (1).png")) {
            val odd = source.resolve(name)
            odd.writeBytes(TestPng.bytes(2))
            assertEquals(1, EventCurrencyConvert.run(source, out) { lines += it }, name)
            assertTrue(out.listDirectoryEntries().isEmpty(), name)
            odd.toFile().delete()
        }
    }
}
