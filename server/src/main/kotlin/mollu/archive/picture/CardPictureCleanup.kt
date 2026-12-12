package mollu.archive.picture

import mollu.archive.assets.AssetStore
import mollu.archive.basedata.ImportResult
import org.springframework.stereotype.Service

/** The daily card picture cleanup (stub). */
@Service
class CardPictureCleanup {
    fun run(store: AssetStore? = null): CardPictureCleanupResult = CardPictureCleanupResult(0, 0, 0, 0, null)
}

/** What one cleanup run did. [exitCode]: 0, or 1 when it failed ([error]). */
data class CardPictureCleanupResult(
    /** Pending pictures no document or draft names, past the grace window, now removed (`orphan`). */
    val orphaned: Int,
    /** Delete jobs written for removed pictures whose objects may still be in the store. */
    val deleteJobs: Int,
    /** Removed rows past the 30 days, deleted. */
    val purged: Int,
    /** Keys under the prefix with no row, past the grace window, deleted from the store. */
    val swept: Int,
    val error: String?,
) {
    val exitCode: Int get() = if (error == null) ImportResult.EXIT_OK else ImportResult.EXIT_FAILED
}
