package mollu.archive.basedata.images

import mollu.archive.assets.AssetKeys
import mollu.archive.assets.AssetStore
import mollu.archive.assets.AssetStoreException
import mollu.archive.assets.AssetTakedown
import mollu.archive.assets.ClassImageUpload
import mollu.archive.basedata.ImportResult
import org.jooq.DSLContext
import org.slf4j.Logger
import org.springframework.util.unit.DataSize

/**
 * One place a fill can record an uploaded picture in (a `ui_icons` row, a boss, a boss and a
 * terrain, an event): what it holds now, the store keys that name it, and how to record one.
 */
internal class FillPlace<F>(
    /** How log lines and failures name it (`binah`, `binah street`, `event 801`). */
    val name: String,
    val matches: List<String>,
    /** The full SHA-256 the code knows for it; null when the code knows no picture for it. */
    val sha256: String?,
    val currentKey: String?,
    val currentSource: String?,
    val currentCopiedFrom: String?,
    val takenDown: Boolean,
    /** Records [key] in one statement; false when the place or the prefix was taken down meanwhile. */
    val record: (key: String) -> Boolean,
    val failure: (reason: StudentIconFailureReason, message: String) -> F,
    /** PNG but for the 준비 중 clip, an MP4 (spec 11.1). */
    val format: ImageFormat = ImageFormat.PNG,
    /** The row's source address: the neutral value, but the notice address of an event's key art. */
    val source: String = SOURCE,
    /**
     * The one key the code allows, for a kind pinned by its uploaded file rather than the stored bytes
     * (the main story chapter key art): the key is checked instead of the bytes' hashes. Null: the
     * bytes must match the hash in their key and [sha256].
     */
    val expectedKey: String? = null,
)

/** What one fill did; each kind turns it into its own result. */
internal class PictureFillRun<F>(
    val filled: Int,
    val unchanged: Int,
    val noSource: Int,
    val takenDown: Int,
    val failures: List<F>,
    val error: String?,
) {
    val exitCode: Int
        get() =
            when {
                error != null -> ImportResult.EXIT_FAILED
                failures.isNotEmpty() -> ImportResult.EXIT_ATTENTION
                else -> ImportResult.EXIT_OK
            }

    fun log(
        label: String,
        log: Logger,
    ) {
        val counts =
            "filled $filled, unchanged $unchanged, noSource $noSource, " +
                "takenDown $takenDown, failed ${failures.size}, exit code $exitCode"
        if (error == null) {
            log.info("{} finished ({})", label, counts)
        } else {
            log.error("{} failed: {} ({})", label, error, counts)
        }
    }
}

/**
 * The loop every fill of uploaded pictures shares (class lettering and UI sprites, boss banners,
 * boss art, event pictures). A takedown flag on [prefix] or the store's `STOP` fails the run; then
 * for every place: no key is `noSource`, more than one `ambiguousFile`, one the code does not know
 * `sourceNotAllowed`; one is read back, and only a PNG of at most [maxBytes] whose bytes match the
 * hash in its key and the place's full SHA-256 is recorded. [noun] and [holder] only word the
 * failures ("not the banner of …", "the row was taken down …").
 */
internal fun <F> fillPictures(
    dsl: DSLContext,
    log: Logger,
    label: String,
    prefix: String,
    maxBytes: DataSize,
    takenDownMessage: String,
    noun: String,
    holder: String,
    openStore: () -> AssetStore,
    places: (listed: List<String>) -> List<FillPlace<F>>,
    logMissing: (FillPlace<F>) -> Unit,
): PictureFillRun<F> {
    var filled = 0
    var unchanged = 0
    var missing = 0
    var takenDown = 0
    val failures = mutableListOf<F>()
    val error =
        try {
            if (AssetTakedown.isTakenDown(dsl, prefix)) throw FillStopped(takenDownMessage)
            val store = openStore()
            if (store.isStopped()) throw FillStopped("the asset store ($store) holds a STOP file")
            log.info("{} started (store {})", label, store)
            for (place in places(store.list(prefix))) {
                if (place.takenDown) {
                    takenDown++
                    continue
                }
                val fail = { reason: StudentIconFailureReason, message: String ->
                    failures += place.failure(reason, message)
                    log.warn("{}: {} failed ({}): {}", label, place.name, reason.code, message)
                }
                val matches = place.matches
                when {
                    matches.isEmpty() -> {
                        missing++
                        logMissing(place)
                    }

                    matches.size > 1 -> {
                        fail(StudentIconFailureReason.AMBIGUOUS_FILE, "${matches.size} objects: $matches")
                    }

                    place.sha256 == null -> {
                        fail(
                            StudentIconFailureReason.SOURCE_NOT_ALLOWED,
                            "${matches.single()} is not one of the known ${noun}s",
                        )
                    }

                    else -> {
                        val key = matches.single()
                        val bytes = store.read(key)
                        val problem =
                            when {
                                bytes == null -> StudentIconFailureReason.FILE_MISSING
                                else -> ImageCheck.check(bytes, maxBytes, place.format)
                            }
                        val current =
                            place.currentKey == key && place.currentSource == place.source &&
                                place.currentCopiedFrom == SOURCE
                        when {
                            problem != null -> {
                                fail(problem, "$key failed the ${problem.code} check")
                            }

                            place.expectedKey != null -> {
                                if (key != place.expectedKey) {
                                    fail(
                                        StudentIconFailureReason.CONTENT_MISMATCH,
                                        "$key is not the $noun of ${place.name} (expected ${place.expectedKey})",
                                    )
                                } else if (current) {
                                    unchanged++
                                } else if (place.record(key)) {
                                    filled++
                                } else {
                                    fail(
                                        StudentIconFailureReason.SOURCE_CHANGED,
                                        "the $holder was taken down during the run",
                                    )
                                }
                            }

                            !AssetKeys.matchesContent(key, bytes!!) -> {
                                fail(
                                    StudentIconFailureReason.CONTENT_MISMATCH,
                                    "$key does not hold the bytes its name says",
                                )
                            }

                            AssetKeys.sha256(bytes) != place.sha256 -> {
                                fail(
                                    StudentIconFailureReason.CONTENT_MISMATCH,
                                    "$key is not the $noun of ${place.name} (SHA-256 differs)",
                                )
                            }

                            current -> {
                                unchanged++
                            }

                            place.record(key) -> {
                                filled++
                            }

                            else -> {
                                fail(
                                    StudentIconFailureReason.SOURCE_CHANGED,
                                    "the $holder was taken down during the run",
                                )
                            }
                        }
                    }
                }
            }
            null
        } catch (e: FillStopped) {
            e.message.orEmpty()
        } catch (e: AssetStoreException) {
            "asset store: ${e.message}"
        }
    return PictureFillRun(filled, unchanged, missing, takenDown, failures.toList(), error)
}

/** What the fills write as the source of an uploaded picture. */
private const val SOURCE = ClassImageUpload.RECORDED_SOURCE

private class FillStopped(
    message: String,
) : RuntimeException(message)
