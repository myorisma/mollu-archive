package mollu.archive.basedata

import java.io.InputStream

// Helpers shared by the HTTP sources of the base data: the SchaleDB files (step 3) and the student
// icons (step 4).

/** The whole stream, or null when it holds more than [limit] bytes. Reads at most [limit] + 1 bytes. */
internal fun readAtMost(
    input: InputStream,
    limit: Long,
): ByteArray? {
    val bytes = input.readNBytes(Math.addExact(limit, 1L).coerceAtMost(Int.MAX_VALUE.toLong()).toInt())
    return if (bytes.size > limit) null else bytes
}

/** The type and message of the innermost cause, for a one-line log or error message. */
internal fun Throwable.rootMessage(): String {
    var cause: Throwable = this
    while (cause.cause != null && cause.cause !== cause) cause = cause.cause!!
    return listOfNotNull(cause.javaClass.simpleName, cause.message).joinToString(": ")
}
