package mollu.archive.basedata

import mollu.archive.jooq.tables.references.BOSSES
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import java.nio.file.Path
import kotlin.io.path.writeText
import kotlin.test.assertContains
import kotlin.test.assertEquals

/**
 * The import writes the face points of the boss pictures to the boss rows (spec 6.2, 11.1). Unless
 * a test says otherwise the file is `boss-art-test.json`: alpha has both pictures' points, bravo the
 * Insane one's, charlie none.
 */
class BossArtImportTest : BaseDataDbTest() {
    @TempDir
    lateinit var folder: Path

    /** banner x, banner y, Insane x, Insane y of [key]. */
    private fun points(key: String): List<Short?> =
        dsl
            .select(BOSSES.BANNER_FACE_X, BOSSES.BANNER_FACE_Y, BOSSES.INSANE_FACE_X, BOSSES.INSANE_FACE_Y)
            .from(BOSSES)
            .where(BOSSES.KEY.eq(key))
            .fetchSingle()
            .intoList()
            .map { it as Short? }

    private fun importerWithFile(text: String): BaseDataImporter {
        val file = folder.resolve("boss-art.json")
        file.writeText(text)
        return BaseDataImporter(dsl, transactionManager, importProperties.copy(bossArt = file.toUri().toString()))
    }

    @Test
    fun `the points go to the boss rows after the bosses, and a second run writes nothing`() {
        val first = runImport()

        assertEquals(listOf<Short?>(25, 60, 27, 55), points("alpha"))
        assertEquals(listOf<Short?>(null, null, 70, 10), points("bravo"))
        assertEquals(listOf<Short?>(null, null, null, null), points("charlie"))
        assertEquals(BossArtCounts(changed = 2, unchanged = 1), first.details!!.bossArt)

        val second = runImport()
        assertEquals(BossArtCounts(unchanged = 3), second.details!!.bossArt)
        // Not one of the base data entities, and not in the five counts.
        assertEquals(setOf("boss", "student", "season"), second.details.entities.keys)
    }

    @Test
    fun `the file wins - a point it changes or leaves out is written, the banner key stays`() {
        runImport()
        dsl.execute("update bosses set banner_key = 'bosses/banner/alpha-0123456789ab.png' where key = 'alpha'")

        val result =
            importerWithFile(
                """{"points": [{"boss": "alpha", "variant": "normal", "faceX": 10, "faceY": 20}]}""",
            ).run(ImportTrigger.COMMAND)

        assertEquals(ImportStatus.SUCCEEDED, result.status, result.errorMessage)
        assertEquals(listOf<Short?>(10, 20, null, null), points("alpha"))
        assertEquals(listOf<Short?>(null, null, null, null), points("bravo"))
        assertEquals(
            "bosses/banner/alpha-0123456789ab.png",
            dsl
                .select(BOSSES.BANNER_KEY)
                .from(BOSSES)
                .where(BOSSES.KEY.eq("alpha"))
                .fetchSingle()
                .value1(),
        )
    }

    @Test
    fun `a point for a boss that does not exist fails the whole import`() {
        runImport()

        val result =
            importerWithFile(
                """{"points": [
                  {"boss": "alpha", "variant": "normal", "faceX": 10, "faceY": 20},
                  {"boss": "zulu", "variant": "insane", "faceX": 1, "faceY": 2}]}""",
            ).run(ImportTrigger.COMMAND)

        assertEquals(ImportStatus.FAILED, result.status)
        assertContains(result.errorMessage.orEmpty(), "no boss has the key zulu")
        // Rolled back: alpha keeps the points of the first run.
        assertEquals(listOf<Short?>(25, 60, 27, 55), points("alpha"))
    }
}
