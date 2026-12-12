package mollu.archive.picture

import org.junit.jupiter.api.Assumptions.assumeTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows
import org.junit.jupiter.api.condition.DisabledOnOs
import org.junit.jupiter.api.condition.OS
import org.junit.jupiter.api.io.TempDir
import java.io.IOException
import java.nio.file.Files
import java.nio.file.LinkOption
import java.nio.file.Path
import java.nio.file.attribute.PosixFilePermissions
import kotlin.io.path.createDirectories
import kotlin.io.path.exists
import kotlin.io.path.writeBytes
import kotlin.io.path.writeText
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

/**
 * The spool as the worker reads it (card pictures plan 11.1 B: the spool is a trust boundary, the
 * web process may be the breached one). Only regular files directly inside the folder, never through
 * a link; a job is exactly what the web app writes, an ID and an action; picture files are size
 * capped. No database.
 */
class CardPictureSpoolTest {
    @TempDir
    lateinit var root: Path

    private val folder: Path get() = root.resolve("spool").also { it.createDirectories() }
    private val spool: CardPictureSpool get() = CardPictureSpool(folder)

    private val id = "p_0123456789abcdef"
    private val other = "p_fedcba9876543210"

    @Test
    fun `the jobs the web app writes are read back, one per file`() {
        spool.writeJob(id, SpoolAction.UPLOAD)
        spool.writeJob(other, SpoolAction.DELETE)
        spool.writeJob(other, SpoolAction.COPY)

        val scan = spool.scan()

        assertEquals(
            setOf(
                SpoolJob(id, SpoolAction.UPLOAD),
                SpoolJob(other, SpoolAction.DELETE),
                SpoolJob(other, SpoolAction.COPY),
            ),
            scan.jobs.toSet(),
        )
        assertEquals(0, scan.refused)
    }

    @Test
    fun `the files the web app writes are readable by the worker's group and no one else`() {
        assumeTrue("posix" in folder.fileSystem.supportedFileAttributeViews(), "no POSIX permissions here")
        val webp = byteArrayOf(1, 2, 3)
        spool.writePictures(id, CardPicture(StoredFormat.WEBP, EncodedPicture(webp, 1, 1), EncodedPicture(webp, 1, 1)))
        spool.writeJob(id, SpoolAction.UPLOAD)

        for (name in listOf("$id.large", "$id.thumb", CardPictureSpool.jobName(id, SpoolAction.UPLOAD))) {
            assertEquals(
                "rw-r-----",
                PosixFilePermissions.toString(Files.getPosixFilePermissions(folder.resolve(name))),
                name,
            )
        }
    }

    @Test
    @DisabledOnOs(OS.WINDOWS)
    fun `the temporary folder is mode 2770, and a spool whose folder is not refuses to write`() {
        // Plan 11.1 B: the web app and the worker (another user of the group) both write through it.
        spool.writeJob(id, SpoolAction.UPLOAD)
        assertEquals("2770", mode(folder.resolve(CardPictureSpool.TMP)))

        val wrong = root.resolve("wrong")
        wrong.resolve(CardPictureSpool.TMP).createDirectories()
        Files.setPosixFilePermissions(wrong.resolve(CardPictureSpool.TMP), PosixFilePermissions.fromString("rwxr-xr-x"))
        val error = assertThrows<IllegalStateException> { CardPictureSpool(wrong).writeJob(id, SpoolAction.UPLOAD) }
        assertTrue("2770" in error.message.orEmpty(), error.message)
        assertFalse(wrong.resolve(CardPictureSpool.jobName(id, SpoolAction.UPLOAD)).exists())
    }

    @Test
    fun `picture files and the temporary folder are not jobs`() {
        folder.resolve("$id.large").writeBytes(byteArrayOf(1))
        folder.resolve("$id.thumb").writeBytes(byteArrayOf(1))
        folder
            .resolve(".tmp")
            .createDirectories()
            .resolve("spool-1.part")
            .writeBytes(byteArrayOf(1))

        val scan = spool.scan()

        assertEquals(emptyList(), scan.jobs)
        assertEquals(0, scan.refused)
    }

    @Test
    fun `a job in a nested folder is never read`() {
        val nested = folder.resolve("nested").createDirectories()
        nested.resolve(CardPictureSpool.jobName(id, SpoolAction.UPLOAD)).writeBytes(
            CardPictureSpool.jobContent(id, SpoolAction.UPLOAD),
        )
        val inTmp = folder.resolve(".tmp").createDirectories()
        inTmp.resolve(CardPictureSpool.jobName(other, SpoolAction.UPLOAD)).writeBytes(
            CardPictureSpool.jobContent(other, SpoolAction.UPLOAD),
        )

        assertEquals(emptyList(), spool.scan().jobs)
    }

    @Test
    fun `a folder named like a job is refused`() {
        folder.resolve(CardPictureSpool.jobName(id, SpoolAction.UPLOAD)).createDirectories()

        val scan = spool.scan()

        assertEquals(emptyList(), scan.jobs)
        assertEquals(1, scan.refused)
    }

    @Test
    fun `a job that is a link is refused and its target is not read`() {
        val target = root.resolve("elsewhere.job")
        target.writeBytes(CardPictureSpool.jobContent(id, SpoolAction.DELETE))
        link(folder.resolve(CardPictureSpool.jobName(id, SpoolAction.DELETE)), target)

        val scan = spool.scan()

        assertEquals(emptyList(), scan.jobs)
        assertEquals(1, scan.refused)
    }

    @Test
    fun `a picture file that is a link is refused`() {
        val target = root.resolve("secret.webp")
        target.writeBytes(byteArrayOf(1, 2, 3))
        link(folder.resolve("$id${CardPictureSpool.LARGE}"), target)

        assertThrows<SpoolRefusedException> { spool.readFile(id, CardPictureSpool.LARGE, 1000) }
    }

    @Test
    fun `a job with any member besides the action and the ID is refused`() {
        val name = CardPictureSpool.jobName(id, SpoolAction.UPLOAD)
        val contents =
            listOf(
                """{"action":"upload","pictureId":"$id","key":"user/card-pictures/x.webp"}""",
                """{"action":"upload","pictureId":"$id","path":"/etc/passwd"}""",
                """{"action":"upload","pictureId":"$id","pictureId":"$other"}""",
                """{"action":"upload"}""",
                """{"pictureId":"$id"}""",
                "",
            )
        for (content in contents) {
            folder.resolve(name).writeText(content + "\n")

            val scan = spool.scan()

            assertEquals(emptyList(), scan.jobs, content)
            assertEquals(1, scan.refused, content)
        }
    }

    @Test
    fun `an unknown action or a malformed ID is refused`() {
        fun place(
            name: String,
            content: String,
        ) = folder.resolve(name).writeText(content + "\n")

        // An action the worker does not know, in the name and in the content.
        place("$id.move.job", """{"action":"move","pictureId":"$id"}""")
        // IDs not of the form p_ and 16 lowercase hex digits. The upper case one must not be another
        // ID here in upper case: on a case-insensitive file system it would be the same file.
        place("p_ABCDEFABCDEFABCD.upload.job", """{"action":"upload","pictureId":"p_ABCDEFABCDEFABCD"}""")
        place("p_0123.upload.job", """{"action":"upload","pictureId":"p_0123"}""")
        place("x_0123456789abcdef.upload.job", """{"action":"upload","pictureId":"x_0123456789abcdef"}""")
        // A name and a content that disagree.
        place(CardPictureSpool.jobName(id, SpoolAction.UPLOAD), """{"action":"delete","pictureId":"$id"}""")
        place(CardPictureSpool.jobName(other, SpoolAction.COPY), """{"action":"copy","pictureId":"$id"}""")

        val scan = spool.scan()

        assertEquals(emptyList(), scan.jobs)
        assertEquals(6, scan.refused)
    }

    @Test
    fun `a picture file is read up to its limit, and a missing one is null`() {
        folder.resolve("$id${CardPictureSpool.LARGE}").writeBytes(ByteArray(10) { it.toByte() })

        assertContentEquals(ByteArray(10) { it.toByte() }, spool.readFile(id, CardPictureSpool.LARGE, 10))
        assertThrows<SpoolRefusedException> { spool.readFile(id, CardPictureSpool.LARGE, 9) }
        assertNull(spool.readFile(id, CardPictureSpool.THUMB, 10))
    }

    @Test
    fun `a picture folder in place of a file is refused`() {
        folder.resolve("$id${CardPictureSpool.THUMB}").createDirectories()

        assertThrows<SpoolRefusedException> { spool.readFile(id, CardPictureSpool.THUMB, 10) }
    }

    @Test
    fun `finishing a job removes its file and its picture's files, and nothing else`() {
        spool.writeJob(id, SpoolAction.UPLOAD)
        spool.writeJob(other, SpoolAction.UPLOAD)
        for (name in listOf(id, other)) {
            folder.resolve("$name${CardPictureSpool.LARGE}").writeBytes(byteArrayOf(1))
            folder.resolve("$name${CardPictureSpool.THUMB}").writeBytes(byteArrayOf(1))
        }

        spool.finish(SpoolJob(id, SpoolAction.UPLOAD))

        assertFalse(folder.resolve(CardPictureSpool.jobName(id, SpoolAction.UPLOAD)).exists())
        assertFalse(folder.resolve("$id${CardPictureSpool.LARGE}").exists())
        assertFalse(folder.resolve("$id${CardPictureSpool.THUMB}").exists())
        assertTrue(folder.resolve(CardPictureSpool.jobName(other, SpoolAction.UPLOAD)).exists())
        assertTrue(folder.resolve("$other${CardPictureSpool.LARGE}").exists())
        assertEquals(listOf(SpoolJob(other, SpoolAction.UPLOAD)), spool.scan().jobs)
    }

    /** A symbolic link, or the test is skipped where links cannot be made (Windows without the right). */
    private fun link(
        link: Path,
        target: Path,
    ) {
        val made =
            try {
                Files.createSymbolicLink(link, target)
                true
            } catch (_: IOException) {
                false
            } catch (_: UnsupportedOperationException) {
                false
            }
        assumeTrue(made, "symbolic links cannot be made here")
    }

    /** The permission bits of [path], setgid included, in octal. */
    private fun mode(path: Path): String =
        Integer.toOctalString((Files.getAttribute(path, "unix:mode", LinkOption.NOFOLLOW_LINKS) as Int) and 0xFFF)
}
