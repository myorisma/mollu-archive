package mollu.archive.basedata.images

import mollu.archive.assets.AssetKeys
import mollu.archive.assets.StudentArtKind
import org.springframework.util.ResourceUtils
import org.springframework.util.unit.DataSize
import java.io.FileNotFoundException
import java.io.IOException
import java.nio.file.Files
import java.nio.file.Path
import kotlin.io.path.isDirectory
import kotlin.io.path.isRegularFile
import kotlin.io.path.name

/** What fetching one student's picture gave. */
sealed interface IconFetch {
    /** A request went out (and was answered or broke off). Reading a file is no request. */
    val requested: Boolean

    class Fetched(
        val bytes: ByteArray,
        override val requested: Boolean,
    ) : IconFetch

    class Failed(
        val reason: StudentIconFailureReason,
        val message: String,
        override val requested: Boolean,
    ) : IconFetch
}

/** Where one copy run gets each student's picture of its kind from (plan step 4, section 7). */
interface StudentIconSource {
    /** Whether [fetch] sends a request, so that the copy pauses between them and re-reads the flag first. */
    val sendsRequests: Boolean

    /**
     * The picture of [studentId], whose source address is [sourceUrl] (an icon's is the student's
     * `image_source_url`). Never throws for one student's trouble.
     */
    fun fetch(
        studentId: Int,
        sourceUrl: String,
    ): IconFetch
}

/**
 * Pictures saved by hand, for a server that SchaleDB blocks (plan step 4, section 7 "받아 둔 파일로
 * 돌리기"): `<folder>/students/{kind}/{id}-<hash>.webp`, the layout of the local store's `objects/`.
 * The files carry no type, so only the signature and the size are checked. Nothing here is a
 * request, so no result moves the block-signal count.
 */
class FileImageSource(
    folder: Path,
    private val maxBytes: DataSize,
    private val kind: StudentArtKind = StudentArtKind.ICON,
) : StudentIconSource {
    private val pictures: Path = folder.resolve(kind.prefix)

    /** The file names, read once: a run looks for each student among them. */
    private val names: List<String> =
        try {
            if (!pictures.isDirectory()) {
                throw StudentIconSourceException("$pictures is not a folder (expected <folder>/${kind.prefix})")
            }
            Files.list(pictures).use { paths -> paths.filter { it.isRegularFile() }.map { it.name }.toList() }
        } catch (e: IOException) {
            throw StudentIconSourceException("$pictures cannot be listed: ${e.message}", e)
        }

    override val sendsRequests: Boolean = false

    override fun fetch(
        studentId: Int,
        sourceUrl: String,
    ): IconFetch {
        val matches = names.filter { AssetKeys.isStudentArtFile(kind, studentId, kind.prefix + it) }
        if (matches.isEmpty()) {
            return failed(
                StudentIconFailureReason.FILE_MISSING,
                "no $studentId-<hash>.webp in $pictures",
            )
        }
        if (matches.size > 1) {
            return failed(
                StudentIconFailureReason.AMBIGUOUS_FILE,
                "${matches.size} files in $pictures: ${matches.sorted()}",
            )
        }
        val file = pictures.resolve(matches.single())
        return try {
            if (Files.size(file) > maxBytes.toBytes()) {
                return failed(StudentIconFailureReason.TOO_LARGE, "$file is larger than $maxBytes")
            }
            val bytes = Files.readAllBytes(file)
            when (val problem = ImageCheck.check(bytes, maxBytes)) {
                null -> IconFetch.Fetched(bytes, requested = false)
                else -> failed(problem, "$file failed the ${problem.code} check")
            }
        } catch (e: IOException) {
            failed(StudentIconFailureReason.IO_ERROR, "$file cannot be read: ${e.message}")
        }
    }

    private fun failed(
        reason: StudentIconFailureReason,
        message: String,
    ) = IconFetch.Failed(reason, message, requested = false)

    override fun toString(): String = "files in $pictures"
}

/**
 * Picks the source for `mollu.student-icons.source` or `mollu.student-art.source` when a run
 * starts (like `SchaleDbSources` of step 3), so that a bad setting fails the run instead of the
 * application context.
 *
 * - empty: [HttpImageSource] with the same settings' `http.*`
 * - `file:<folder>`: [FileImageSource] of the run's kind
 */
object StudentIconSources {
    /** The icon copy's source. */
    fun open(properties: StudentIconsProperties): StudentIconSource =
        open(properties.copySettings(), StudentArtKind.ICON)

    fun open(
        settings: CopySettings,
        kind: StudentArtKind,
    ): StudentIconSource {
        val location = settings.source?.trim().orEmpty()
        return when {
            location.isEmpty() -> {
                HttpImageSource(
                    connectTimeout = settings.connectTimeout,
                    readTimeout = settings.readTimeout,
                    maxBytes = settings.maxBytes,
                    settingsName = settings.name,
                )
            }

            location.startsWith("file:") -> {
                val folder =
                    try {
                        ResourceUtils.getFile(location).toPath()
                    } catch (e: FileNotFoundException) {
                        throw StudentIconSourceException(
                            "\"$location\" is not a folder on this machine: ${e.message}",
                            e,
                        )
                    }
                FileImageSource(folder, settings.maxBytes, kind)
            }

            else -> {
                val http =
                    if (kind == StudentArtKind.ICON) {
                        "HTTP from each student's image source address"
                    } else {
                        "HTTP from the import base URL and the student ID"
                    }
                throw StudentIconSourceException(
                    "unknown ${settings.name}.source \"${location.take(MAX_QUOTED)}\": expected file:<folder> or " +
                        "nothing ($http)",
                )
            }
        }
    }

    private const val MAX_QUOTED = 100
}

/** The source cannot be used at all: the run fails before any student. */
class StudentIconSourceException(
    message: String,
    cause: Throwable? = null,
) : RuntimeException(message, cause)
