package mollu.archive.assets

import java.io.IOException
import java.io.UncheckedIOException
import java.nio.file.FileAlreadyExistsException
import java.nio.file.Files
import java.nio.file.NoSuchFileException
import java.nio.file.Path
import java.nio.file.StandardCopyOption
import kotlin.io.path.isDirectory
import kotlin.io.path.isRegularFile
import kotlin.io.path.relativeTo

/**
 * The asset store in a local folder, for development and tests (plan step 4, section 3). Not used
 * in production; only the fallback source of the copy command reads the same layout.
 *
 * ```
 * <root>/objects/<key>   the assets; the app serves this folder only
 * <root>/metadata/<key>  the notes put with an asset, `name=value` lines (only when it has any)
 * <root>/.tmp/           files being written, moved into place when complete
 * <root>/STOP            when present, no copy runs (the second fence, [isStopped])
 * ```
 *
 * `STOP`, `metadata/` and `.tmp/` are outside `objects/`, so none can be listed or served.
 */
class LocalFolderAssetStore(
    root: Path,
) : AssetStore {
    private val root: Path = root.toAbsolutePath().normalize()
    private val objects: Path = this.root.resolve(OBJECTS)
    private val notesRoot: Path = this.root.resolve(METADATA)
    private val tmp: Path = this.root.resolve(TMP)
    private val stop: Path = this.root.resolve(STOP)

    override fun list(prefix: String): List<String> {
        AssetKeys.checkPrefix(prefix)
        val folder = objects.resolve(prefix)
        if (!folder.isDirectory()) return emptyList()
        return io("list $prefix") {
            Files.walk(folder).use { paths ->
                paths
                    .filter { it.isRegularFile() }
                    .map { it.relativeTo(objects).joinToString("/") }
                    .filter { AssetKeys.isValidKey(it) && it.startsWith(prefix) }
                    .sorted()
                    .toList()
            }
        }
    }

    override fun read(key: String): ByteArray? {
        val file = file(key)
        return io("read $key") {
            try {
                if (file.isRegularFile()) Files.readAllBytes(file) else null
            } catch (_: NoSuchFileException) {
                null
            }
        }
    }

    override fun put(
        key: String,
        bytes: ByteArray,
        contentType: String,
        metadata: Map<String, String>,
    ) {
        val file = file(key)
        val notes = metadataFile(key)
        AssetPrefixes.checkContentType(key, contentType)
        AssetMetadata.check(metadata)
        io("put $key") {
            // The notes first, so that an object never shows without the notes it was written with.
            if (metadata.isEmpty()) {
                Files.deleteIfExists(notes)
            } else {
                val text = metadata.toSortedMap().entries.joinToString("") { "${it.key}=${it.value}\n" }
                write(notes, text.toByteArray(Charsets.US_ASCII))
            }
            write(file, bytes)
        }
    }

    override fun metadata(key: String): Map<String, String>? {
        val file = file(key)
        val notes = metadataFile(key)
        return io("read the metadata of $key") {
            if (!file.isRegularFile()) {
                null
            } else if (!notes.isRegularFile()) {
                emptyMap()
            } else {
                Files
                    .readAllLines(notes, Charsets.US_ASCII)
                    .filter { '=' in it }
                    .associate { it.substringBefore('=') to it.substringAfter('=') }
            }
        }
    }

    override fun delete(key: String) {
        val file = file(key)
        val notes = metadataFile(key)
        io("delete $key") {
            Files.deleteIfExists(file)
            Files.deleteIfExists(notes)
        }
    }

    /** Writes [bytes] to a temporary file and moves it to [target]. */
    private fun write(
        target: Path,
        bytes: ByteArray,
    ) {
        Files.createDirectories(tmp)
        val part = Files.createTempFile(tmp, "put-", ".part")
        try {
            Files.write(part, bytes)
            Files.createDirectories(target.parent)
            // Same disk, so the move is a rename: a half-written file never shows in its place.
            Files.move(part, target, StandardCopyOption.ATOMIC_MOVE)
        } finally {
            Files.deleteIfExists(part)
        }
    }

    /** The notes file of [key] under `metadata/`, outside `objects/`. [key] is checked by [file] first. */
    private fun metadataFile(key: String): Path {
        val notes = notesRoot.resolve(key).normalize()
        if (!notes.startsWith(notesRoot) || notes == notesRoot) {
            throw AssetStoreException("asset key \"$key\" points outside $notesRoot")
        }
        return notes
    }

    override fun isStopped(): Boolean = Files.exists(stop)

    override fun checkWritable(prefix: String) {
        AssetKeys.checkPrefix(prefix)
        io("write to $root") {
            Files.createDirectories(objects.resolve(prefix))
            Files.createDirectories(tmp)
            val probe = Files.createTempFile(tmp, "probe-", ".part")
            Files.delete(probe)
        }
    }

    /** The file of [key], checked to be inside `objects/` once more after normalizing. */
    private fun file(key: String): Path {
        AssetKeys.checkKey(key)
        val file = objects.resolve(key).normalize()
        if (!file.startsWith(objects) || file == objects) {
            throw AssetStoreException("asset key \"$key\" points outside $objects")
        }
        return file
    }

    private fun <T> io(
        what: String,
        action: () -> T,
    ): T =
        try {
            action()
        } catch (e: FileAlreadyExistsException) {
            // A path segment that should be a folder is a file (or the root itself is a file).
            throw AssetStoreException("cannot $what in $root: ${e.file} is in the way", e)
        } catch (e: IOException) {
            throw failure(what, e)
        } catch (e: UncheckedIOException) {
            // Files.walk reports trouble met while walking this way; the cause is the IOException.
            throw failure(what, e.cause ?: e)
        }

    private fun failure(
        what: String,
        e: Exception,
    ) = AssetStoreException("cannot $what in $root: ${e.javaClass.simpleName}: ${e.message}", e)

    override fun toString(): String = "local folder $root"

    companion object {
        const val OBJECTS = "objects"
        const val METADATA = "metadata"
        const val TMP = ".tmp"
        const val STOP = "STOP"
    }
}
