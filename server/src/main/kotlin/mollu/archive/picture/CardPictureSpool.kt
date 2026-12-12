package mollu.archive.picture

import java.nio.file.Files
import java.nio.file.Path
import java.nio.file.StandardCopyOption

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

    fun writeJob(
        pictureId: String,
        action: SpoolAction,
    ) {
        checkId(pictureId)
        write(jobName(pictureId, action), jobContent(pictureId, action))
    }

    /** The jobs in the folder, read by the worker (stub). */
    fun scan(): SpoolScan = SpoolScan(emptyList(), 0)

    /** The spool file [suffix] of [pictureId], or null when there is none (stub). */
    fun readFile(
        pictureId: String,
        suffix: String,
        maxBytes: Int,
    ): ByteArray? = null

    /** Removes [job]'s file and its picture's spool files (stub). */
    fun finish(job: SpoolJob) = Unit

    private fun write(
        name: String,
        bytes: ByteArray,
    ) {
        Files.createDirectories(tmp)
        val part = Files.createTempFile(tmp, "spool-", ".part")
        try {
            Files.write(part, bytes)
            // Same folder tree, so the move is a rename: a half-written file never shows.
            Files.move(part, folder.resolve(name), StandardCopyOption.ATOMIC_MOVE)
        } finally {
            Files.deleteIfExists(part)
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
