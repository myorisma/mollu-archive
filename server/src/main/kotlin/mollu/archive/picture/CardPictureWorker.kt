package mollu.archive.picture

import mollu.archive.assets.AssetStore
import mollu.archive.basedata.ImportResult
import org.springframework.stereotype.Service

/** The card picture worker (stub). */
@Service
class CardPictureWorker {
    fun run(
        store: AssetStore? = null,
        cdn: CdnInvalidator? = null,
    ): CardPictureWorkerResult = CardPictureWorkerResult(0, 0, 0, 0, 0, 0, null)
}

/**
 * What one worker run did. [exitCode]: 0, 2 when a job failed or was refused (failed jobs stay for
 * the next run), 1 when the run itself failed ([error]).
 */
data class CardPictureWorkerResult(
    val uploaded: Int,
    val copied: Int,
    val deleted: Int,
    /** Jobs with nothing left to do: no row, a removed row, or already stored. */
    val skipped: Int,
    val failed: Int,
    /** Job files that are not jobs the web app writes (a link, a stray member, an unknown action). */
    val refused: Int,
    val error: String?,
) {
    val exitCode: Int
        get() =
            when {
                error != null -> ImportResult.EXIT_FAILED
                failed > 0 || refused > 0 -> ImportResult.EXIT_ATTENTION
                else -> ImportResult.EXIT_OK
            }
}
