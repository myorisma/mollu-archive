package mollu.archive.basedata.schaledb

import mollu.archive.basedata.ImportProperties
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows
import org.junit.jupiter.api.io.TempDir
import java.nio.file.Path
import kotlin.io.path.writeBytes
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertIs
import kotlin.test.assertTrue

/** The folder source and the choice of source at run time (plan step 3, section 5). */
class SchaleDbSourceTest {
    @Test
    fun `a classpath folder gives the five files, with or without the trailing slash`() {
        val expected = SchaleDbFixtures.files()
        for (location in listOf("classpath:basedata/schaledb/", "classpath:basedata/schaledb")) {
            val files = DirectorySchaleDbSource(location).fetch()
            assertContentEquals(expected.config, files.config)
            assertContentEquals(expected.students, files.students)
            assertContentEquals(expected.raids, files.raids)
            assertContentEquals(
                assertIs<OptionalFile.Read>(expected.events).bytes,
                assertIs<OptionalFile.Read>(files.events).bytes,
            )
            assertIs<OptionalFile.Read>(files.localization)
        }
    }

    @Test
    fun `a file folder gives the three files`(
        @TempDir folder: Path,
    ) {
        val expected = SchaleDbFixtures.files()
        folder.resolve(SchaleDbSource.CONFIG_FILE).writeBytes(expected.config)
        folder.resolve(SchaleDbSource.STUDENTS_FILE).writeBytes(expected.students)
        folder.resolve(SchaleDbSource.RAIDS_FILE).writeBytes(expected.raids)

        val files = SchaleDbSources.open(ImportProperties(source = folder.toUri().toString())).fetch()

        assertContentEquals(expected.students, files.students)
        // A folder saved before the schedule files: the run goes on without them (and logs an ERROR).
        assertTrue(SchaleDbSource.EVENTS_FILE in assertIs<OptionalFile.Unavailable>(files.events).reason)
        assertTrue(SchaleDbSource.LOCALIZATION_FILE in assertIs<OptionalFile.Unavailable>(files.localization).reason)
    }

    @Test
    fun `a missing file is a source error that names the file`(
        @TempDir folder: Path,
    ) {
        folder.resolve(SchaleDbSource.CONFIG_FILE).writeBytes("{}".toByteArray())

        val error = assertThrows<SchaleDbSourceException> { DirectorySchaleDbSource(folder.toUri().toString()).fetch() }

        assertTrue(SchaleDbSource.STUDENTS_FILE in error.message!!)
    }

    @Test
    fun `the source is chosen from the setting when a run starts`() {
        fun open(source: String?) = SchaleDbSources.open(ImportProperties(source = source))

        assertIs<DirectorySchaleDbSource>(open("classpath:basedata/schaledb/"))
        assertIs<DirectorySchaleDbSource>(open(" file:C:/tmp/schaledb "))
        // Nothing set is the default: HTTP from mollu.import.schaledb.base-url. Nothing is fetched here.
        assertIs<HttpSchaleDbSource>(open(null))
        assertIs<HttpSchaleDbSource>(open(" "))
        assertEquals("https://schaledb.com", open("").toString())
        val unknown = assertThrows<SchaleDbSourceException> { open("ftp:somewhere") }
        assertTrue("ftp:somewhere" in unknown.message!!)
    }
}
