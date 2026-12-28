package mollu.archive.officialpicture

import org.junit.jupiter.api.Assumptions.assumeTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import java.io.IOException
import java.nio.file.Files
import java.nio.file.LinkOption
import java.nio.file.Path
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class OfficialPictureMarkersTest {
    @Test
    fun `a link put in place of the wake file is replaced, never written through`(
        @TempDir folder: Path,
        @TempDir other: Path,
    ) {
        val victim = Files.writeString(other.resolve("victim"), "keep")
        val linked =
            try {
                Files.createSymbolicLink(folder.resolve(OfficialPictureMarkers.WAKE), victim)
                true
            } catch (_: IOException) {
                false
            } catch (_: UnsupportedOperationException) {
                false
            }
        assumeTrue(linked, "symbolic links need a right this machine does not give")

        OfficialPictureMarkers(folder).wakeFetch()

        assertEquals("keep", Files.readString(victim))
        assertTrue(Files.isRegularFile(folder.resolve(OfficialPictureMarkers.WAKE), LinkOption.NOFOLLOW_LINKS))
        assertTrue(Files.exists(folder.resolve(OfficialPictureMarkers.FETCH_PENDING)))
    }
}
