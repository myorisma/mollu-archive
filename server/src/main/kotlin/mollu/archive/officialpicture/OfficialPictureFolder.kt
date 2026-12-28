package mollu.archive.officialpicture

import org.slf4j.LoggerFactory
import java.io.IOException
import java.nio.ByteBuffer
import java.nio.channels.FileChannel
import java.nio.file.Files
import java.nio.file.LinkOption
import java.nio.file.NoSuchFileException
import java.nio.file.Path
import java.nio.file.StandardCopyOption
import java.nio.file.StandardOpenOption
import java.nio.file.attribute.BasicFileAttributes
import java.nio.file.attribute.PosixFilePermission
import java.time.Duration
import java.time.Instant

/**
 * The folder between the fetch step and the upload step (plan section 3): a trust boundary like the
 * card picture spool. The fetch step leaves `<request ID>.source` (the file as fetched) and
 * `<request ID>.webp` (its conversion); the upload step reads both, trusting nothing, and removes
 * them. In production it is one folder with one group shared by the two units (infra/server/install.sh).
 * Each file is written into `.tmp/` and moved in, so a half-written file never shows.
 */
class OfficialPictureFolder(
    val folder: Path,
) {
    private val tmp = folder.resolve(".tmp")

    fun source(id: Long): Path = folder.resolve("$id.source")

    fun converted(id: Long): Path = folder.resolve("$id.webp")

    fun write(
        target: Path,
        bytes: ByteArray,
    ) {
        Files.createDirectories(tmp)
        val part = Files.createTempFile(tmp, "picture-", ".part")
        try {
            Files.write(part, bytes)
            // A temporary file is rw------- on POSIX; the upload step runs as another user of the
            // folder's group.
            if ("posix" in part.fileSystem.supportedFileAttributeViews()) {
                Files.setPosixFilePermissions(part, GROUP_READABLE)
            }
            Files.move(part, target, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING)
        } finally {
            Files.deleteIfExists(part)
        }
    }

    /**
     * The bytes of [path] when it is a regular file (no link followed) of at most [maxBytes]; null when
     * it is missing, is something else or is larger.
     */
    fun read(
        path: Path,
        maxBytes: Long,
    ): ByteArray? {
        // Any error (missing, unreadable, swapped while read) is null: the request fails alone, and the
        // queue behind it goes on. Logged but for a missing file, so that a folder every run fails on
        // (a lost group, say) shows in the log.
        val attributes =
            try {
                Files.readAttributes(path, BasicFileAttributes::class.java, LinkOption.NOFOLLOW_LINKS)
            } catch (e: IOException) {
                unreadable(path, e)
                return null
            }
        if (!attributes.isRegularFile || attributes.size() > maxBytes) return null
        val buffer = ByteBuffer.allocate((maxBytes + 1).toInt())
        try {
            FileChannel.open(path, StandardOpenOption.READ, LinkOption.NOFOLLOW_LINKS).use { channel ->
                while (buffer.hasRemaining() && channel.read(buffer) >= 0) Unit
            }
        } catch (e: IOException) {
            unreadable(path, e)
            return null
        }
        return buffer.array().copyOf(buffer.position()).takeIf { it.size <= maxBytes }
    }

    /** Removes the parts in `.tmp/` older than [age]: a run that died while writing left them. */
    fun removeParts(age: Duration) {
        if (!Files.isDirectory(tmp, LinkOption.NOFOLLOW_LINKS)) return
        val before = Instant.now().minus(age)
        Files.list(tmp).use { parts ->
            for (part in parts.toList()) {
                val attributes =
                    try {
                        Files.readAttributes(part, BasicFileAttributes::class.java, LinkOption.NOFOLLOW_LINKS)
                    } catch (_: NoSuchFileException) {
                        continue // removed while listed
                    }
                if (attributes.isRegularFile &&
                    attributes.lastModifiedTime().toInstant() < before
                ) {
                    Files.deleteIfExists(part)
                }
            }
        }
    }

    /** The request IDs of the files here (`<ID>.source`, `<ID>.webp`) older than [age]. */
    fun ids(age: Duration): Set<Long> {
        if (!Files.isDirectory(folder, LinkOption.NOFOLLOW_LINKS)) return emptySet()
        val before = Instant.now().minus(age)
        return Files.list(folder).use { files ->
            files
                .toList()
                .mapNotNull { file ->
                    val id =
                        FILE
                            .matchEntire(file.fileName.toString())
                            ?.groupValues
                            ?.get(1)
                            ?.toLongOrNull()
                    val modified =
                        try {
                            Files
                                .readAttributes(file, BasicFileAttributes::class.java, LinkOption.NOFOLLOW_LINKS)
                                .lastModifiedTime()
                        } catch (_: NoSuchFileException) {
                            return@mapNotNull null // removed while listed (the upload step)
                        }
                    id?.takeIf { modified.toInstant() < before }
                }.toSet()
        }
    }

    /** Removes the two files of [id]; true when there was one to remove. */
    fun remove(id: Long): Boolean {
        val source = Files.deleteIfExists(source(id))
        val converted = Files.deleteIfExists(converted(id))
        return source || converted
    }

    private fun unreadable(
        path: Path,
        e: IOException,
    ) {
        if (e !is NoSuchFileException) {
            log.warn(
                "Official picture file {} cannot be read: {}",
                path.fileName,
                e.toString(),
            )
        }
    }

    override fun toString(): String = "official picture folder $folder"

    private companion object {
        val log = LoggerFactory.getLogger(OfficialPictureFolder::class.java)

        val FILE = Regex("""([1-9][0-9]{0,18})\.(source|webp)""")

        val GROUP_READABLE =
            setOf(PosixFilePermission.OWNER_READ, PosixFilePermission.OWNER_WRITE, PosixFilePermission.GROUP_READ)
    }
}
