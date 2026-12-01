package mollu.archive.basedata.images

import mollu.archive.assets.AssetKeys
import mollu.archive.assets.AssetStore
import mollu.archive.assets.AssetStoreException
import mollu.archive.assets.AssetStores
import mollu.archive.assets.AssetTakedown
import mollu.archive.assets.AssetsProperties
import mollu.archive.assets.ClassImageUpload
import mollu.archive.assets.UiIconKind
import mollu.archive.jooq.tables.references.UI_ICONS
import org.jooq.DSLContext
import org.slf4j.LoggerFactory
import org.springframework.stereotype.Service
import java.security.MessageDigest
import java.util.HexFormat

/**
 * The server half of the class lettering (step 11d, spec 11.1): the `fill-class-images` command.
 * The two pictures are uploaded from a local folder first (`class-images`, [ClassImageUpload]);
 * this command then looks in the store and writes each `class` row's key, with
 * [ClassImageUpload.RECORDED_SOURCE] as its source. It sends no request to any site and never
 * writes to the store.
 *
 * For each of `striker` and `special`, under `ui/class/`:
 * - no `{code}-<hash>.png`: `noSource`, the row stays (not uploaded yet);
 * - more than one: `ambiguousFile`, the row stays (remove the wrong one);
 * - one: read back, and only a PNG of at most 64 KB whose bytes match the hash in its key and the
 *   picture's full SHA-256 ([mollu.archive.assets.ClassImage.sha256]) is recorded, with one update
 *   that applies only when the row is not taken down and no takedown flag covers `ui/class/`.
 *
 * A takedown flag on `ui/class/` fails the run before the store is opened (exit code 1). The store's
 * `STOP` too.
 */
@Service
class ClassImageFiller(
    private val dsl: DSLContext,
    private val assets: AssetsProperties,
) {
    private val log = LoggerFactory.getLogger(javaClass)

    fun run(
        store: AssetStore? = null,
        pictures: List<ClassImageUpload.Picture> = ClassImageUpload.PICTURES,
    ): UiIconCopyResult {
        var filled = 0
        var unchanged = 0
        var missing = 0
        var takenDown = 0
        val failures = mutableListOf<UiIconFailure>()
        val error =
            try {
                if (AssetTakedown.isTakenDown(dsl, PREFIX)) {
                    throw FillStopped(
                        "the class lettering is taken down (an operation_flags ${AssetTakedown.FLAG} row covers $PREFIX)",
                    )
                }
                val opened = store ?: AssetStores.open(assets)
                if (opened.isStopped()) throw FillStopped("the asset store ($opened) holds a STOP file")
                log.info("{} started (store {})", LABEL, opened)
                val listed = opened.list(PREFIX)
                for (image in pictures) {
                    val row =
                        dsl
                            .selectFrom(UI_ICONS)
                            .where(UI_ICONS.KIND.eq(UiIconKind.CLASS.value), UI_ICONS.CODE.eq(image.code))
                            .fetchSingle()
                    if (row.takenDown!!) {
                        takenDown++
                        continue
                    }
                    val fail = { reason: StudentIconFailureReason, message: String ->
                        failures += UiIconFailure(UiIconKind.CLASS, image.code, reason, message)
                        log.warn("{}: {} failed ({}): {}", LABEL, image.code, reason.code, message)
                    }
                    val matches = listed.filter { AssetKeys.isUiIconFile(PREFIX, image.code, it) }
                    when {
                        matches.isEmpty() -> {
                            missing++
                            log.info("{}: no {}{}-<hash>.png in the store yet", LABEL, PREFIX, image.code)
                        }

                        matches.size > 1 -> {
                            fail(StudentIconFailureReason.AMBIGUOUS_FILE, "${matches.size} objects: $matches")
                        }

                        else -> {
                            val key = matches.single()
                            val bytes = opened.read(key)
                            val problem =
                                when {
                                    bytes == null -> StudentIconFailureReason.FILE_MISSING
                                    else -> ImageCheck.check(bytes, UiIconKind.MAX_BYTES, ImageFormat.PNG)
                                }
                            val current =
                                row.storageKey == key && row.sourceUrl == SOURCE && row.copiedFrom == SOURCE
                            when {
                                problem != null -> {
                                    fail(problem, "$key failed the ${problem.code} check")
                                }

                                !AssetKeys.matchesContent(key, bytes!!) -> {
                                    fail(
                                        StudentIconFailureReason.CONTENT_MISMATCH,
                                        "$key does not hold the bytes its name says",
                                    )
                                }

                                sha256(bytes) != image.sha256 -> {
                                    fail(
                                        StudentIconFailureReason.CONTENT_MISMATCH,
                                        "$key is not the picture of ${image.code} (SHA-256 differs)",
                                    )
                                }

                                current -> {
                                    unchanged++
                                }

                                record(image.code, key) -> {
                                    filled++
                                }

                                else -> {
                                    fail(
                                        StudentIconFailureReason.SOURCE_CHANGED,
                                        "the row was taken down during the run",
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
        val result = UiIconCopyResult(filled, unchanged, missing, takenDown, failures.toList(), 0, 0, error)
        logResult(LABEL, result, log)
        return result
    }

    private fun record(
        code: String,
        key: String,
    ): Boolean =
        dsl
            .update(UI_ICONS)
            .set(UI_ICONS.STORAGE_KEY, key)
            .set(UI_ICONS.SOURCE_URL, SOURCE)
            .set(UI_ICONS.COPIED_FROM, SOURCE)
            .where(UI_ICONS.KIND.eq(UiIconKind.CLASS.value), UI_ICONS.CODE.eq(code))
            .and(UI_ICONS.TAKEN_DOWN.isFalse)
            .and(AssetTakedown.notTakenDown(PREFIX))
            .execute() == 1

    private fun sha256(bytes: ByteArray): String =
        HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes))

    private class FillStopped(
        message: String,
    ) : RuntimeException(message)

    companion object {
        const val LABEL = "Class image fill"
        private val PREFIX = UiIconKind.CLASS.prefix
        private const val SOURCE = ClassImageUpload.RECORDED_SOURCE
    }
}
