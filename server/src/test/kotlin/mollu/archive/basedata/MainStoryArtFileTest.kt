package mollu.archive.basedata

import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows
import kotlin.test.assertContains
import kotlin.test.assertEquals

/** Reading the main story volume picture file (spec 11.1 v1.209). Made-up labels but for the real file. */
class MainStoryArtFileTest {
    private fun parse(text: String) = MainStoryArtFile.parse(text.toByteArray(), "test file", setOf("vol-1", "vol-2"))

    private fun fails(
        text: String,
        message: String,
    ) {
        val error = assertThrows<MainStoryArtFileException> { parse(text) }
        assertContains(error.message.orEmpty(), message)
    }

    @Test
    fun `the real file maps its labels to pinned slugs`() {
        val art = MainStoryArtFile.read(MainStoryArtFile.DEFAULT_LOCATION)

        assertEquals("vol-4", art["Vol.4 카르바노그의 토끼 편"])
    }

    @Test
    fun `a label maps to a known slug, and anything else fails the whole file`() {
        assertEquals(
            mapOf("Vol.1 시험 편" to "vol-1", "Ex. 시험 편" to "vol-2"),
            parse("""{"_comment": "x", "volumes": {"Vol.1 시험 편": "vol-1", "Ex. 시험 편": "vol-2"}}"""),
        )
        fails("""{"volumes": {"Vol.1 시험 편": "vol-3"}}""", "no main story volume picture has the slug \"vol-3\"")
        fails("""{"volumes": {"Vol.1 시험 편": 1}}""", "is not text")
        fails("""{"volumes": {"Vol.1 시험 편": "vol-1", "Vol.1 시험 편": "vol-2"}}""", "not valid JSON")
        fails("""{"volumes": {}, "other": 1}""", "unknown property \"other\"")
        fails("""{"_comment": "x"}""", "volumes is missing")
        fails("""[]""", "top level")
    }

    @Test
    fun `the labels without an entry are listed once each`() {
        assertEquals(
            listOf("Vol.2 시험 편"),
            MainStoryArtFile.unmapped(listOf("Vol.1 시험 편", "Vol.2 시험 편", "Vol.2 시험 편"), mapOf("Vol.1 시험 편" to "vol-1")),
        )
    }
}
