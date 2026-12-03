package mollu.archive.basedata

import mollu.archive.assets.BossInsaneArt
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows
import kotlin.test.assertContains
import kotlin.test.assertEquals

/** Reading the face point file of the My tactics card's boss pictures (spec 6.2, 11.1). */
class BossArtFileTest {
    private fun parse(text: String) = BossArtFile.parse(text.toByteArray(), "test file")

    private fun fails(
        text: String,
        message: String,
    ) {
        val error = assertThrows<BossArtFileException> { parse(text) }
        assertContains(error.message.orEmpty(), message)
    }

    private fun file(vararg entries: String) = """{"points": [${entries.joinToString()}]}"""

    @Test
    fun `the real file holds the 28 points, a banner and an Insane one for each of the 14 bosses`() {
        val points = BossArtFile.read(BossArtFile.DEFAULT_LOCATION)

        assertEquals(28, points.size)
        assertEquals(BossInsaneArt.entries.map { it.bossKey }.toSet(), points.map { it.boss }.toSet())
        for (variant in BossArtVariant.entries) {
            assertEquals(14, points.count { it.variant == variant }, variant.code)
        }
        assertEquals(FileBossFacePoint("binah", BossArtVariant.INSANE, 27, 60), points[1])
        assertEquals(FileBossFacePoint("drumbarka", BossArtVariant.NORMAL, 43, 55), points[26])
    }

    @Test
    fun `a good entry reads, in file order`() {
        assertEquals(
            listOf(
                FileBossFacePoint("alpha", BossArtVariant.NORMAL, 0, 100),
                FileBossFacePoint("alpha", BossArtVariant.INSANE, 50, 50),
            ),
            parse(
                """{"_comment": "x", "points": [
                  {"boss": "alpha", "variant": "normal", "faceX": 0, "faceY": 100},
                  {"boss": "alpha", "variant": "insane", "faceX": 50, "faceY": 50}]}""",
            ),
        )
    }

    @Test
    fun `a broken file fails as a whole`() {
        fails("[]", "not a JSON object")
        fails("""{"points": [], "more": 1}""", "unknown property \"more\"")
        fails("{}", "points is missing")
        fails(
            file("""{"boss": "alpha", "variant": "normal", "faceX": 1, "faceY": 2, "x": 1}"""),
            "unknown property \"x\"",
        )
        fails(file("""{"variant": "normal", "faceX": 1, "faceY": 2}"""), "boss is missing")
        fails(
            file("""{"boss": "alpha", "variant": "hard", "faceX": 1, "faceY": 2}"""),
            "variant is missing or not one of",
        )
        fails(
            file("""{"boss": "alpha", "variant": "normal", "faceX": 1.5, "faceY": 2}"""),
            "faceX is missing or not a whole number",
        )
        fails(
            file("""{"boss": "alpha", "variant": "normal", "faceX": 1, "faceY": "2"}"""),
            "faceY is missing or not a whole number",
        )
        fails(
            file("""{"boss": "alpha", "variant": "normal", "faceX": 101, "faceY": 2}"""),
            "faceX 101 is outside 0..100",
        )
        fails(file("""{"boss": "alpha", "variant": "normal", "faceX": 1, "faceY": -1}"""), "faceY -1 is outside 0..100")
        fails(
            file(
                """{"boss": "alpha", "variant": "normal", "faceX": 1, "faceY": 2}""",
                """{"boss": "alpha", "variant": "normal", "faceX": 3, "faceY": 4}""",
            ),
            "repeats the normal picture of boss alpha",
        )
        fails("""{"points": [], "points": []}""", "not valid JSON")
    }
}
