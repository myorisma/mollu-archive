package mollu.archive.basedata.images

import mollu.archive.basedata.BaseDataCode
import mollu.archive.basedata.ImportResult

/** Why one student's picture (icon or step 4b art) was not copied (plan step 4, section 7 "실패 사유 코드"). Its row stays as it was. */
enum class StudentIconFailureReason(
    override val code: String,
    /** Counts toward `max-consecutive-failures`: the source may be blocking this server. */
    val isBlockSignal: Boolean = false,
) : BaseDataCode {
    /** HTTP 403, 429 or 5xx. */
    HTTP_BLOCKED("httpBlocked", isBlockSignal = true),

    /** No response within the connect or read timeout. */
    TIMEOUT("timeout", isBlockSignal = true),

    /** The connection failed or broke off (including a body that stalled past the read timeout). */
    IO_ERROR("ioError", isBlockSignal = true),

    /** Any other status than 200, such as a redirect (never followed) or 404. */
    HTTP_STATUS("httpStatus"),

    /** A 200 whose Content-Type is not `image/webp`: SchaleDB answers a missing path with its web page. */
    NOT_WEBP("notWebp"),

    /** A 200 whose Content-Type is not `image/png`, for the UI pictures (step 11d). */
    NOT_PNG("notPng"),

    /** The bytes do not start with the format's signature (`RIFF` … `WEBP`, or PNG's eight bytes). */
    BAD_SIGNATURE("badSignature"),

    /** Larger than the run's `http.max-bytes` (`mollu.student-icons.*` or `mollu.student-art.*`). */
    TOO_LARGE("tooLarge"),

    /** The source address is not on the scheme, host and port of `mollu.import.schaledb.base-url`. No request. */
    SOURCE_NOT_ALLOWED("sourceNotAllowed"),

    /** The `file:` source has no file for the student. */
    FILE_MISSING("fileMissing"),

    /** The `file:` source has more than one file for the student. */
    AMBIGUOUS_FILE("ambiguousFile"),

    /** The student's row changed while the picture was fetched (an import or an SQL edit). Not written. */
    SOURCE_CHANGED("sourceChanged"),

    /**
     * A class lettering object whose bytes do not match the hash in its key, or are not the picture
     * (step 11d fill). Not recorded.
     */
    CONTENT_MISMATCH("contentMismatch"),
}

data class StudentIconFailure(
    val studentId: Int,
    val reason: StudentIconFailureReason,
    val message: String,
)

/**
 * What one copy run did. [exitCode] is the command's exit code, with the meaning of the import's
 * ([ImportResult]): 0 no student failed, 2 some students failed (each keeps its previous state),
 * 1 the run failed ([error]); students done before that stay done.
 */
data class StudentIconCopyResult(
    /** Students whose object was written or whose `image_key` changed. */
    val copied: Int,
    /** Students whose copy was already current (with or without a request). */
    val unchanged: Int,
    /** Students without a source address; for the step 4b art, every student who is no target. Not a failure. */
    val noSource: Int,
    val failures: List<StudentIconFailure>,
    /** HTTP requests sent. */
    val requests: Int,
    /** Other objects of a student removed after its row was current. */
    val pruned: Int,
    val error: String?,
    /** The run stopped on the block-signal limit: the source may be blocking this server. */
    val blocked: Boolean = false,
) {
    val failed: Int get() = failures.size

    val exitCode: Int
        get() =
            when {
                error != null -> ImportResult.EXIT_FAILED
                failures.isNotEmpty() -> ImportResult.EXIT_ATTENTION
                else -> ImportResult.EXIT_OK
            }
}
