package mollu.archive.officialpicture

import org.slf4j.LoggerFactory
import java.io.IOException
import java.nio.file.FileAlreadyExistsException
import java.nio.file.Files
import java.nio.file.Path

/**
 * The empty files in the request folder (`mollu.official-pictures.request-folder`, production
 * `/var/spool/mollu-picture-requests`, never the picture folder) that tell the units whether a run has
 * work: each service starts its JVM only while its marker is there (`ExecCondition`), so an hourly
 * timer with nothing to do costs a `test`, not a JVM. A run clears its marker only at its end and sets
 * it again from the rows, so a run that is killed leaves it in place and the next timer tries again;
 * only a kill in the moment between that clear and set loses it, until the next request sets it.
 * A request sets [FETCH_PENDING] inside its transaction; if the commit then rolls back the marker stays,
 * which costs one fetch run that finds nothing. Clearing it on rollback could erase another request's.
 * [WAKE] is the web app's alone, empty: the fetch unit's path unit watches it. No folder (development and
 * tests by default): nothing is written.
 */
class OfficialPictureMarkers(
    private val folder: Path?,
) {
    /** Leaves [name] in the folder; one already there is enough (another user may own it). */
    fun set(name: String) {
        val file = folder?.resolve(name) ?: return
        try {
            Files.createFile(file)
        } catch (_: FileAlreadyExistsException) {
            // Already set.
        } catch (e: IOException) {
            // ERROR: without the marker no timer run takes the work.
            log.error("Official picture marker {} cannot be set: {}", name, e.toString())
        }
    }

    fun clear(name: String) {
        val file = folder?.resolve(name) ?: return
        try {
            Files.deleteIfExists(file)
        } catch (e: IOException) {
            // Left set: one run more, with nothing to do.
            log.warn("Official picture marker {} cannot be cleared: {}", name, e.toString())
        }
    }

    /**
     * Sets [FETCH_PENDING] and makes [WAKE] anew, which starts the fetch at once (the path unit). Removed
     * and created, never written through: the folder is shared with the fetch's user, which must not be
     * able to point it at another file (a link) or block the web app (a FIFO).
     */
    fun wakeFetch() {
        set(FETCH_PENDING)
        val file = folder?.resolve(WAKE) ?: return
        try {
            Files.deleteIfExists(file)
            Files.createFile(file)
        } catch (e: IOException) {
            // If FETCH_PENDING was set (an ERROR line says when not), the timer takes it within the hour.
            log.warn("The official picture fetch could not be woken: {}", e.toString())
        }
    }

    companion object {
        const val WAKE = "wake"
        const val FETCH_PENDING = "fetch-pending"
        const val UPLOAD_PENDING = "upload-pending"

        private val log = LoggerFactory.getLogger(OfficialPictureMarkers::class.java)

        fun of(properties: OfficialPicturesProperties) =
            OfficialPictureMarkers(properties.requestFolder?.takeIf { it.isNotBlank() }?.let(Path::of))
    }
}
