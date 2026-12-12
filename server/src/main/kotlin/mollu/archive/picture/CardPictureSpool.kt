package mollu.archive.picture

import java.io.IOException
import java.nio.ByteBuffer
import java.nio.channels.FileChannel
import java.nio.file.FileAlreadyExistsException
import java.nio.file.Files
import java.nio.file.LinkOption
import java.nio.file.NoSuchFileException
import java.nio.file.Path
import java.nio.file.StandardCopyOption
import java.nio.file.StandardOpenOption
import java.nio.file.attribute.BasicFileAttributes
import java.nio.file.attribute.PosixFilePermissions

/** What a spool job asks the worker to do. */
enum class SpoolAction(
    val code: String,
) {
    /** Put the spool's two files under the row's keys. */
    UPLOAD("upload"),

    /** Delete the row's two keys and invalidate their paths (a removed picture). */
    DELETE("delete"),

    /** Copy the family's stored objects to the row's keys (a fork, card pictures plan 7). */
    COPY("copy"),
}

/**
 * The hand-over folder between the web app and the card picture worker (card pictures plan 11.1 B).
 * The web app has no AWS rights; it leaves the files here and the worker, running as another user,
 * puts them in the asset store.
 *
 * ```
 * <folder>/<picture ID>.large        the large picture, as stored
 * <folder>/<picture ID>.thumb        the thumbnail
 * <folder>/<picture ID>.<action>.job {"action":"upload","pictureId":"p_…"} (upload, delete or copy)
 * <folder>/.tmp/                     files being written, moved into place when complete
 * ```
 *
 * Both the web app and the worker's user write through `.tmp/`, so on a Unix file system it must
 * be mode 2770 (group-writable, setgid): a write refuses any other mode, and a spool that has no
 * `.tmp/` yet makes it so.
 *
 * Every file is written whole and then moved into place, and the job comes last, so the worker never
 * sees a job before its files. A job holds only the picture ID and the action: the worker finds the
 * keys from the picture's row itself, never from the spool.
 */
class CardPictureSpool(
    folder: Path,
) {
    private val folder: Path = folder.toAbsolutePath().normalize()
    private val tmp: Path = this.folder.resolve(TMP)

    fun writePictures(
        pictureId: String,
        picture: CardPicture,
    ) {
        checkId(pictureId)
        write("$pictureId$LARGE", picture.large.bytes)
        write("$pictureId$THUMB", picture.thumb.bytes)
    }

    /** Removes the two picture files of [pictureId] when no job will name them. */
    fun discardPictures(pictureId: String) {
        checkId(pictureId)
        Files.deleteIfExists(folder.resolve("$pictureId$LARGE"))
        Files.deleteIfExists(folder.resolve("$pictureId$THUMB"))
    }

    fun writeJob(
        pictureId: String,
        action: SpoolAction,
    ) {
        checkId(pictureId)
        write(jobName(pictureId, action), jobContent(pictureId, action))
    }

    /**
     * The jobs in the folder, for the worker. The spool is a trust boundary (plan 11.1 B): the web
     * process that writes it may be the breached one. So only the folder's own entries are looked
     * at, never a subfolder, and an entry whose name ends in `.job` is a job only when
     * - its name is `<picture ID>.<action>.job`, with an ID of the form [PICTURE_ID] and a known
     *   action;
     * - it is a regular file and not a link, read without following one ([readRegular]), and at
     *   most [MAX_JOB_BYTES];
     * - its content is exactly what [writeJob] writes for that ID and action: no other member, so no
     *   key and no path.
     *
     * Any other `.job` entry is counted as refused and left where it is. Picture files and `.tmp/`
     * are not jobs. The jobs come in ID order, then action.
     */
    fun scan(): SpoolScan {
        if (!Files.isDirectory(folder)) return SpoolScan(emptyList(), 0)
        val jobs = mutableListOf<SpoolJob>()
        var refused = 0
        Files.newDirectoryStream(folder).use { entries ->
            for (entry in entries) {
                val name = entry.fileName.toString()
                if (!name.endsWith(JOB)) continue
                val job = accept(entry, name)
                if (job == null) refused++ else jobs += job
            }
        }
        return SpoolScan(jobs.sortedWith(compareBy({ it.pictureId }, { it.action })), refused)
    }

    /**
     * The spool file [suffix] ([LARGE] or [THUMB]) of [pictureId], or null when there is none. The
     * name is built here from a checked ID, so it is always directly in the folder. Throws
     * [SpoolRefusedException] for a link, anything but a regular file, or more than [maxBytes].
     */
    fun readFile(
        pictureId: String,
        suffix: String,
        maxBytes: Int,
    ): ByteArray? {
        checkId(pictureId)
        require(suffix == LARGE || suffix == THUMB) { "not a picture file suffix" }
        return readRegular(folder.resolve("$pictureId$suffix"), maxBytes)
    }

    /**
     * Removes [job]'s file and its picture's two spool files, whatever is left of them. A link is
     * removed as a link: its target is never touched.
     */
    fun finish(job: SpoolJob) {
        checkId(job.pictureId)
        for (name in listOf(jobName(job.pictureId, job.action), "${job.pictureId}$LARGE", "${job.pictureId}$THUMB")) {
            Files.deleteIfExists(folder.resolve(name))
        }
    }

    private fun accept(
        entry: Path,
        name: String,
    ): SpoolJob? {
        val match = JOB_NAME.matchEntire(name) ?: return null
        val pictureId = match.groupValues[1]
        val action = SpoolAction.entries.firstOrNull { it.code == match.groupValues[2] } ?: return null
        val content =
            try {
                readRegular(entry, MAX_JOB_BYTES)
            } catch (_: SpoolRefusedException) {
                return null
            } ?: return null
        return SpoolJob(pictureId, action).takeIf { content.contentEquals(jobContent(pictureId, action)) }
    }

    /**
     * The bytes of [path] when it is a regular file and not a link, of at most [maxBytes]; null when
     * it does not exist. The attributes are read without following a link, and the file is opened
     * without following one too (`O_NOFOLLOW`), so a file swapped for a link after the check fails
     * at the open. The open channel is checked again, so nothing swapped in between is read: it must
     * seek (a FIFO, a socket or a terminal cannot) and be at most [maxBytes] long. An open that
     * blocks on a FIFO nobody writes is bounded by the worker unit's start timeout.
     */
    private fun readRegular(
        path: Path,
        maxBytes: Int,
    ): ByteArray? {
        val attributes =
            try {
                Files.readAttributes(path, BasicFileAttributes::class.java, LinkOption.NOFOLLOW_LINKS)
            } catch (_: NoSuchFileException) {
                return null
            }
        if (attributes.isSymbolicLink || !attributes.isRegularFile) throw SpoolRefusedException("not a regular file")
        if (attributes.size() > maxBytes) throw SpoolRefusedException("larger than $maxBytes bytes")
        val buffer = ByteBuffer.allocate(maxBytes + 1)
        try {
            FileChannel.open(path, StandardOpenOption.READ, LinkOption.NOFOLLOW_LINKS).use { channel ->
                try {
                    channel.position(0)
                } catch (_: IOException) {
                    throw SpoolRefusedException("not a regular file")
                }
                if (channel.size() > maxBytes) throw SpoolRefusedException("larger than $maxBytes bytes")
                while (buffer.hasRemaining()) {
                    if (channel.read(buffer) < 0) break
                }
            }
        } catch (_: NoSuchFileException) {
            return null
        }
        if (buffer.position() > maxBytes) throw SpoolRefusedException("larger than $maxBytes bytes")
        return buffer.array().copyOf(buffer.position())
    }

    private fun write(
        name: String,
        bytes: ByteArray,
    ) {
        checkTmp()
        val part = Files.createTempFile(tmp, "spool-", ".part")
        try {
            Files.write(part, bytes)
            // A temporary file is rw------- on POSIX; the worker runs as another user of the
            // folder's group. Set after the write, so the process umask cannot take the bit away.
            if (POSIX in part.fileSystem.supportedFileAttributeViews()) {
                Files.setPosixFilePermissions(part, GROUP_READABLE)
            }
            // Same folder tree, so the move is a rename: a half-written file never shows.
            Files.move(part, folder.resolve(name), StandardCopyOption.ATOMIC_MOVE)
        } finally {
            Files.deleteIfExists(part)
        }
    }

    /** Makes `.tmp/` (mode 2770 on Unix) when there is none, and checks its mode on Unix. */
    private fun checkTmp() {
        Files.createDirectories(folder)
        val unix = UNIX in folder.fileSystem.supportedFileAttributeViews()
        try {
            Files.createDirectory(tmp)
            if (unix) Files.setAttribute(tmp, UNIX_MODE, TMP_MODE)
        } catch (_: FileAlreadyExistsException) {
            // Made by the other writer or the infrastructure.
        }
        if (!unix) return
        val mode = (Files.getAttribute(tmp, UNIX_MODE, LinkOption.NOFOLLOW_LINKS) as Int) and MODE_BITS
        check(mode == TMP_MODE) {
            "The card picture spool's .tmp folder must be mode 2770 (group-writable, setgid), " +
                "not ${Integer.toOctalString(mode)}"
        }
    }

    private fun checkId(pictureId: String) {
        require(PICTURE_ID.matches(pictureId)) { "not a picture ID" }
    }

    override fun toString(): String = "card picture spool $folder"

    companion object {
        const val TMP = ".tmp"
        const val LARGE = ".large"
        const val THUMB = ".thumb"
        const val JOB = ".job"

        /** `p_` and 16 hex digits, the form of `card_pictures.id`. */
        val PICTURE_ID = Regex("^p_[0-9a-f]{16}$")

        /** A job file's name: the picture ID and the action. */
        private val JOB_NAME = Regex("""^(p_[0-9a-f]{16})\.([a-z]+)\.job$""")

        private const val POSIX = "posix"
        private const val UNIX = "unix"
        private const val UNIX_MODE = "unix:mode"

        /** 2770 in octal. */
        private const val TMP_MODE = 0x5F8
        private const val MODE_BITS = 0xFFF

        /** The writer reads and writes, the worker's group reads, nobody else. */
        private val GROUP_READABLE = PosixFilePermissions.fromString("rw-r-----")

        /** A job is about 50 bytes. */
        const val MAX_JOB_BYTES = 256

        fun jobName(
            pictureId: String,
            action: SpoolAction,
        ): String = "$pictureId.${action.code}$JOB"

        /** The only content a job file may have: exactly what [writeJob] writes. */
        fun jobContent(
            pictureId: String,
            action: SpoolAction,
        ): ByteArray =
            ("""{"action":"${action.code}","pictureId":"$pictureId"}""" + "\n").toByteArray(Charsets.US_ASCII)
    }
}

/** A job the worker accepted: a well-formed picture ID and a known action, and nothing else. */
data class SpoolJob(
    val pictureId: String,
    val action: SpoolAction,
)

/** The jobs of one look into the spool, and how many job files were refused. */
class SpoolScan(
    val jobs: List<SpoolJob>,
    val refused: Int,
)

/** A spool file the worker will not read: a link, not a regular file, or too large. */
class SpoolRefusedException(
    message: String,
) : RuntimeException(message)
