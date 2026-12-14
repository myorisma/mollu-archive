package mollu.archive.basedata

import mollu.archive.assets.BossInsaneArt
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows
import java.math.BigDecimal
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
    fun `the real file holds a banner and an Insane point for each of the 14 bosses, and 악몽 열차's banner`() {
        val points = BossArtFile.read(BossArtFile.DEFAULT_LOCATION)

        assertEquals(29, points.size)
        assertEquals(BossInsaneArt.entries.map { it.bossKey }.toSet() + "nightmare", points.map { it.boss }.toSet())
        assertEquals(15, points.count { it.variant == BossArtVariant.NORMAL })
        assertEquals(14, points.count { it.variant == BossArtVariant.INSANE })
        // Design standard 52.3: 악몽 열차 (EN0023) gains its banner.
        assertEquals(
            FileBossFacePoint("nightmare", BossArtVariant.NORMAL, 38, 42, BigDecimal("1.25")),
            points.single { it.boss == "nightmare" },
        )
        assertEquals(FileBossFacePoint("binah", BossArtVariant.INSANE, 27, 60), points[1])
        assertEquals(FileBossFacePoint("drumbarka", BossArtVariant.NORMAL, 43, 55), points[26])
        // Every picture is drawn at its full size; Perorodzilla's close-ups are placed by their
        // face point alone (direction.md 5.8).
        assertEquals(
            listOf(
                FileBossFacePoint("perorodzilla", BossArtVariant.NORMAL, 34, 45),
                FileBossFacePoint("perorodzilla", BossArtVariant.INSANE, 36, 45),
            ),
            points.filter { it.boss == "perorodzilla" },
        )
        assertEquals(listOf("nightmare"), points.filter { it.scale != null }.map { it.boss })

        // Design standard 52.3: the 제약해제결전 bosses by their PathName stem.
        assertEquals(
            mapOf(
                "chokmah" to MultiFloorRaidFace(30, 52, BigDecimal("2.00")),
                "tiphareth" to MultiFloorRaidFace(46, 50, BigDecimal("1.40")),
                "set" to MultiFloorRaidFace(50, 55, BigDecimal("1.00")),
            ),
            BossArtFile.readMultiFloorRaids(BossArtFile.DEFAULT_LOCATION),
        )
    }

    @Test
    fun `a 제약해제결전 face point is read by stem, with a scale up to 2`() {
        val text = """{"points": [], "multiFloorRaids": {"set": {"x": 50, "y": 55, "scale": 2}}}"""
        assertEquals(
            mapOf("set" to MultiFloorRaidFace(50, 55, BigDecimal("2.00"))),
            BossArtFile.parseMultiFloorRaids(text.toByteArray()),
        )
        assertEquals(emptyList(), parse(text), "the points are read as before")
        fails(
            """{"points": [], "multiFloorRaids": {"set": {"x": 50, "y": 55, "scale": 2.5}}}""",
            "multiFloorRaids.set: scale 2.5 is outside",
        )
        fails(
            """{"points": [], "multiFloorRaids": {"Set": {"x": 50, "y": 55, "scale": 1}}}""",
            "multiFloorRaids: \"Set\" is not a stem",
        )
        fails(
            """{"points": [], "multiFloorRaids": {"set": {"x": 50, "y": 101, "scale": 1}}}""",
            "y 101 is outside 0..100",
        )
        fails("""{"points": [], "multiFloorRaids": {"set": {"x": 50, "y": 5}}}""", "scale is missing")
        fails("""{"points": [], "multiFloorRaids": []}""", "multiFloorRaids is not an object")
    }

    @Test
    fun `a scale is optional, a number from 0_5 to 1_5 kept with two decimals`() {
        assertEquals(
            listOf(BigDecimal("0.75"), BigDecimal("1.00"), BigDecimal("0.50"), BigDecimal("1.50"), null),
            parse(
                file(
                    """{"boss": "alpha", "variant": "normal", "faceX": 1, "faceY": 2, "scale": 0.75}""",
                    """{"boss": "bravo", "variant": "normal", "faceX": 1, "faceY": 2, "scale": 1}""",
                    """{"boss": "charlie", "variant": "normal", "faceX": 1, "faceY": 2, "scale": 0.5}""",
                    """{"boss": "delta", "variant": "normal", "faceX": 1, "faceY": 2, "scale": 1.50}""",
                    """{"boss": "echo", "variant": "normal", "faceX": 1, "faceY": 2}""",
                ),
            ).map { it.scale },
        )
        fails(
            file("""{"boss": "alpha", "variant": "normal", "faceX": 1, "faceY": 2, "scale": "0.75"}"""),
            "scale is not a number",
        )
        fails(
            file("""{"boss": "alpha", "variant": "normal", "faceX": 1, "faceY": 2, "scale": null}"""),
            "scale is not a number",
        )
        fails(
            file("""{"boss": "alpha", "variant": "normal", "faceX": 1, "faceY": 2, "scale": 0.49}"""),
            "scale 0.49 is outside 0.50..1.50",
        )
        fails(
            file("""{"boss": "alpha", "variant": "normal", "faceX": 1, "faceY": 2, "scale": 2}"""),
            "scale 2 is outside 0.50..1.50",
        )
        fails(
            file("""{"boss": "alpha", "variant": "normal", "faceX": 1, "faceY": 2, "scale": 0.755}"""),
            "scale 0.755 has more than two decimals",
        )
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
