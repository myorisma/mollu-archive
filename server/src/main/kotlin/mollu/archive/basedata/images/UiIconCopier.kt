package mollu.archive.basedata.images

import mollu.archive.assets.AssetKeys
import mollu.archive.assets.AssetStore
import mollu.archive.assets.AssetStoreException
import mollu.archive.assets.AssetStores
import mollu.archive.assets.AssetTakedown
import mollu.archive.assets.AssetsProperties
import mollu.archive.assets.UiIconKind
import mollu.archive.basedata.BaseDataCode
import mollu.archive.basedata.ImportProperties
import mollu.archive.basedata.ImportResult
import mollu.archive.jooq.tables.references.UI_ICONS
import org.slf4j.LoggerFactory
import org.springframework.stereotype.Service
import org.springframework.util.ResourceUtils
import org.springframework.util.unit.DataSize
import java.io.FileNotFoundException
import java.io.IOException
import java.nio.file.Files
import java.nio.file.Path
import kotlin.io.path.isDirectory
import kotlin.io.path.isRegularFile
import kotlin.io.path.name

/**
 * Copies the terrain and type icons from SchaleDB into the asset store (step 11d, spec 10
 * and 12): the `ui_icons` rows of kind `terrain` and `type`, five PNG files under `ui/terrain/` and
 * `ui/type/`. The `copy-student-icons` command runs it after the student icons, so production runs
 * it in the same unit. The rules are the student icons' ([StudentArtCopier]):
 *
 * 1. Start checks before any request (exit code 1): the store's `STOP`, whether each prefix with
 *    work can be written. A prefix that the takedown flag covers, and a row whose `taken_down` is
 *    set, are skipped without a request (`takenDown`).
 * 2. One icon after the other, a pause between requests: the allowed host; the takedown flag read
 *    again right before the request; the fetch with its checks (`200 image/png`, the PNG signature,
 *    at most `mollu.ui-icons.http.max-bytes`); the content-hashed key; the object written unless it
 *    is there; one compare-and-set update; then the icon's other objects removed.
 * 3. Block signals that come `max-consecutive-failures` times in a row (1) stop the run.
 *
 * A row with no `source_url` is `noSource`: emptying it stops the copy of that icon. A failure
 * leaves the row as it was.
 */
@Service
class UiIconCopier(
    private val dsl: org.jooq.DSLContext,
    private val assets: AssetsProperties,
    private val properties: UiIconsProperties,
    importProperties: ImportProperties,
) {
    private val log = LoggerFactory.getLogger(javaClass)

    private val allowedOrigin: StudentArtCopier.HostOrigin? =
        StudentArtCopier.HostOrigin.of(importProperties.schaledb.baseUrl)

    /** Runs one copy; [store] and [source] replace the ones the settings name (tests). */
    fun run(
        all: Boolean = properties.all,
        store: AssetStore? = null,
        source: UiIconSource? = null,
    ): UiIconCopyResult {
        val run = Run(properties.copySettings(), all)
        val error =
            try {
                run.execute(store, source)
                null
            } catch (e: RuntimeException) {
                if (e !is CopyStopped && e !is AssetStoreException && e !is StudentIconSourceException) {
                    log.debug("UI icon copy failure", e)
                }
                describe(e)
            }
        val result = run.result(error)
        logResult(LABEL, result, log)
        return result
    }

    private inner class Run(
        private val settings: CopySettings,
        private val all: Boolean,
    ) {
        private var copied = 0
        private var unchanged = 0
        private var noSource = 0
        private var takenDown = 0
        private var requests = 0
        private var pruned = 0
        private var blockSignalsInARow = 0
        private val failures = mutableListOf<UiIconFailure>()

        private lateinit var store: AssetStore
        private lateinit var source: UiIconSource
        private val listed = mutableSetOf<String>()

        fun execute(
            givenStore: AssetStore?,
            givenSource: UiIconSource?,
        ) {
            store = givenStore ?: AssetStores.open(assets)
            if (store.isStopped()) throw CopyStopped("the asset store ($store) holds a STOP file")
            val rows =
                dsl
                    .selectFrom(UI_ICONS)
                    .where(UI_ICONS.KIND.`in`(COPIED.map { it.value }))
                    .orderBy(UI_ICONS.KIND, UI_ICONS.CODE)
                    .fetch()
                    .map { r ->
                        Snapshot(
                            UiIconKind.of(r.kind!!)!!,
                            r.code!!,
                            r.sourceUrl,
                            r.storageKey,
                            r.copiedFrom,
                            r.takenDown!!,
                        )
                    }
            val open = COPIED.filter { !AssetTakedown.isTakenDown(dsl, it.prefix) }
            for (kind in open) store.checkWritable(kind.prefix)
            source = givenSource ?: UiIconSources.open(settings)
            log.info("{} started (source {}, store {}, all {})", LABEL, source, store, all)
            for (kind in open) listed += store.list(kind.prefix)

            rows.forEach { if (it.kind in open && !it.takenDown) copy(it) else takenDown++ }
        }

        private fun copy(icon: Snapshot) {
            val url = icon.sourceUrl
            if (url == null) {
                noSource++
                return
            }
            if (allowedOrigin == null || StudentArtCopier.HostOrigin.of(url) != allowedOrigin) {
                fail(
                    icon,
                    StudentIconFailureReason.SOURCE_NOT_ALLOWED,
                    "$url is not on ${allowedOrigin ?: "a valid base URL"}",
                )
                return
            }
            val key = icon.key
            if (!all && key != null && key in listed && icon.copiedFrom == url) {
                unchanged++
                prune(icon, key)
                return
            }

            if (source.sendsRequests && requests > 0) pause()
            if (AssetTakedown.isTakenDown(dsl, icon.kind.prefix)) {
                throw CopyStopped("${icon.kind.value} icons were taken down during the run (${icon.kind.prefix})")
            }
            val fetched = source.fetch(icon.kind, icon.code, url)
            if (fetched.requested) requests++
            when (fetched) {
                is IconFetch.Failed -> {
                    fail(icon, fetched.reason, fetched.message)
                    if (fetched.requested) countAnswer(fetched.reason)
                }

                is IconFetch.Fetched -> {
                    if (fetched.requested) countAnswer(null)
                    save(icon, url, fetched.bytes)
                }
            }
        }

        private fun save(
            icon: Snapshot,
            url: String,
            bytes: ByteArray,
        ) {
            val key = AssetKeys.uiIcon(icon.kind.prefix, icon.code, bytes)
            val sameObject = key == icon.key && key in listed
            if (!sameObject) {
                val existing = if (key in listed) store.read(key) else null
                if (existing == null || !existing.contentEquals(bytes)) {
                    store.put(key, bytes, ImageFormat.PNG.contentType)
                    listed += key
                }
            }
            val update = !sameObject || url != icon.copiedFrom
            if (update && !compareAndSet(icon, key, url)) {
                fail(icon, StudentIconFailureReason.SOURCE_CHANGED, "the row changed while its icon was fetched")
                return
            }
            if (sameObject) unchanged++ else copied++
            prune(icon, key)
        }

        private fun compareAndSet(
            icon: Snapshot,
            key: String,
            url: String,
        ): Boolean =
            dsl
                .update(UI_ICONS)
                .set(UI_ICONS.STORAGE_KEY, key)
                .set(UI_ICONS.COPIED_FROM, url)
                .where(UI_ICONS.KIND.eq(icon.kind.value))
                .and(UI_ICONS.CODE.eq(icon.code))
                .and(UI_ICONS.SOURCE_URL.eq(url))
                .and(UI_ICONS.TAKEN_DOWN.isFalse)
                .and(UI_ICONS.STORAGE_KEY.isNotDistinctFrom(icon.key))
                .and(UI_ICONS.COPIED_FROM.isNotDistinctFrom(icon.copiedFrom))
                .and(AssetTakedown.notTakenDown(icon.kind.prefix))
                .execute() == 1

        /** Removes the icon's other objects once its row names [current]; a failure is a warning. */
        private fun prune(
            icon: Snapshot,
            current: String,
        ) {
            val others = listed.filter { it != current && AssetKeys.isUiIconFile(icon.kind.prefix, icon.code, it) }
            for (other in others) {
                try {
                    store.delete(other)
                    listed -= other
                    pruned++
                } catch (e: AssetStoreException) {
                    log.warn("{}: could not remove {}: {}", LABEL, other, e.message)
                }
            }
        }

        private fun countAnswer(reason: StudentIconFailureReason?) {
            if (reason == null || !reason.isBlockSignal) {
                blockSignalsInARow = 0
                return
            }
            blockSignalsInARow++
            if (blockSignalsInARow >= settings.maxConsecutiveFailures) {
                throw CopyStopped(
                    "$blockSignalsInARow block signal(s) in a row (403, 429, 5xx, timeout or connection error; " +
                        "${settings.name}.max-consecutive-failures): the source may be blocking this server",
                )
            }
        }

        private fun pause() {
            val delay = settings.delay
            if (delay.isZero) return
            try {
                Thread.sleep(delay)
            } catch (e: InterruptedException) {
                Thread.currentThread().interrupt()
                throw CopyStopped("interrupted")
            }
        }

        private fun fail(
            icon: Snapshot,
            reason: StudentIconFailureReason,
            message: String,
        ) {
            failures += UiIconFailure(icon.kind, icon.code, reason, message)
            log.warn("{}: {} {} failed ({}): {}", LABEL, icon.kind.value, icon.code, reason.code, message)
        }

        fun result(error: String?) =
            UiIconCopyResult(copied, unchanged, noSource, takenDown, failures.toList(), requests, pruned, error)
    }

    private data class Snapshot(
        val kind: UiIconKind,
        val code: String,
        val sourceUrl: String?,
        val key: String?,
        val copiedFrom: String?,
        val takenDown: Boolean,
    )

    private class CopyStopped(
        message: String,
    ) : RuntimeException(message)

    private fun describe(e: RuntimeException): String {
        val text =
            when (e) {
                is AssetStoreException -> "asset store: ${e.message}"
                is CopyStopped, is StudentIconSourceException -> e.message.orEmpty()
                else -> "${e.javaClass.simpleName}: ${e.message}"
            }
        return text.replace(Regex("\\s*\\R\\s*"), " ").take(MAX_ERROR_MESSAGE)
    }

    companion object {
        const val LABEL = "UI icon copy"

        /** The kinds this copy fetches from SchaleDB. The class lettering is uploaded ([ClassImageFiller]). */
        val COPIED = listOf(UiIconKind.TERRAIN, UiIconKind.TYPE)

        private const val MAX_ERROR_MESSAGE = 2000
    }
}

/** One UI picture that was not copied or filled; its row stays as it was. */
data class UiIconFailure(
    val kind: UiIconKind,
    val code: String,
    val reason: BaseDataCode,
    val message: String,
)

/**
 * What one UI icon run did (the copy, or the class fill). [exitCode] means what the student icon
 * copy's means ([StudentIconCopyResult]): 0, 2 some icons failed, 1 the run failed ([error]).
 */
data class UiIconCopyResult(
    val copied: Int,
    val unchanged: Int,
    /** Rows without a source address (copy), or without a picture in the store (never a failure). */
    val noSource: Int,
    /** Rows skipped because the row or its prefix is taken down. */
    val takenDown: Int,
    val failures: List<UiIconFailure>,
    val requests: Int,
    val pruned: Int,
    val error: String?,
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

internal fun logResult(
    label: String,
    result: UiIconCopyResult,
    log: org.slf4j.Logger,
) {
    val counts =
        "copied ${result.copied}, unchanged ${result.unchanged}, noSource ${result.noSource}, " +
            "takenDown ${result.takenDown}, failed ${result.failed}, requests ${result.requests}, " +
            "pruned ${result.pruned}, exit code ${result.exitCode}"
    if (result.error ==
        null
    ) {
        log.info("{} finished ({})", label, counts)
    } else {
        log.error("{} failed: {} ({})", label, result.error, counts)
    }
}

/** Where one UI icon copy gets each picture from: HTTP, or files saved by hand. */
interface UiIconSource {
    val sendsRequests: Boolean

    fun fetch(
        kind: UiIconKind,
        code: String,
        sourceUrl: String,
    ): IconFetch
}

/**
 * Pictures saved by hand in the local store's layout, `<folder>/ui/{kind}/{code}-<hash>.png`, for a
 * server that SchaleDB blocks. Only the signature and the size are checked; nothing is a request.
 */
class UiIconFileSource(
    private val folder: Path,
    private val maxBytes: DataSize,
) : UiIconSource {
    override val sendsRequests: Boolean = false

    override fun fetch(
        kind: UiIconKind,
        code: String,
        sourceUrl: String,
    ): IconFetch {
        val pictures = folder.resolve(kind.prefix)
        val names =
            try {
                if (!pictures.isDirectory()) {
                    return failed(
                        StudentIconFailureReason.FILE_MISSING,
                        "$pictures is not a folder",
                    )
                }
                Files.list(pictures).use { paths -> paths.filter { it.isRegularFile() }.map { it.name }.toList() }
            } catch (e: IOException) {
                return failed(StudentIconFailureReason.IO_ERROR, "$pictures cannot be listed: ${e.message}")
            }
        val matches = names.filter { AssetKeys.isUiIconFile(kind.prefix, code, kind.prefix + it) }
        if (matches.isEmpty()) return failed(StudentIconFailureReason.FILE_MISSING, "no $code-<hash>.png in $pictures")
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
            when (val problem = ImageCheck.check(bytes, maxBytes, ImageFormat.PNG)) {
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

    override fun toString(): String = "files in $folder"
}

/** Picks the source for `mollu.ui-icons.source` when a run starts, like [StudentIconSources]. */
object UiIconSources {
    fun open(settings: CopySettings): UiIconSource {
        val location = settings.source?.trim().orEmpty()
        return when {
            location.isEmpty() -> {
                val http =
                    HttpImageSource(
                        connectTimeout = settings.connectTimeout,
                        readTimeout = settings.readTimeout,
                        maxBytes = settings.maxBytes,
                        settingsName = settings.name,
                        format = ImageFormat.PNG,
                    )
                object : UiIconSource {
                    override val sendsRequests = true

                    override fun fetch(
                        kind: UiIconKind,
                        code: String,
                        sourceUrl: String,
                    ) = http.fetch(0, sourceUrl)

                    override fun toString() = "HTTP"
                }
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
                UiIconFileSource(folder, settings.maxBytes)
            }

            else -> {
                throw StudentIconSourceException(
                    "unknown ${settings.name}.source \"${location.take(MAX_QUOTED)}\": expected file:<folder> or " +
                        "nothing (HTTP from each icon's source address)",
                )
            }
        }
    }

    private const val MAX_QUOTED = 100
}
