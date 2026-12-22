package mollu.archive.basedata.images

import mollu.archive.assets.AssetKeys
import mollu.archive.assets.AssetStore
import mollu.archive.assets.AssetStoreException
import mollu.archive.assets.AssetStores
import mollu.archive.assets.AssetTakedown
import mollu.archive.assets.AssetsProperties
import mollu.archive.assets.StudentArtKind
import mollu.archive.basedata.ImportProperties
import mollu.archive.basedata.Origin
import mollu.archive.jooq.tables.records.StudentsRecord
import mollu.archive.jooq.tables.references.STUDENTS
import org.jooq.DSLContext
import org.jooq.TableField
import org.slf4j.LoggerFactory
import org.springframework.stereotype.Service
import java.net.URI
import java.net.URISyntaxException

/**
 * Copies one kind of student picture ([StudentArtKind]) from SchaleDB into the asset store: the face
 * icons (plan step 4, section 7; the `copy-student-icons` command) and the upper-body and full-body
 * pictures (plan step 4b, section 4; `copy-student-art`). Separate from the import: it runs after
 * it, one kind and one student at a time, with its own exit code.
 *
 * What differs by kind is the prefix, the two columns, the settings, which students are a target and
 * the address their picture comes from, and the condition of the update:
 *
 * - icon: every student with an `image_source_url`, fetched from it.
 * - collection, portrait: students with `origin = 'schaledb'`, an `image_source_url` and no
 *   `source_missing_since` (others may be no SchaleDB ID, and would fail every run), fetched from
 *   `{mollu.import.schaledb.base-url}/images/student/{kind}/{id}.webp`. A correction that empties
 *   `image_source_url` therefore stops all three kinds. The rest count as `noSource`, and their
 *   objects stay.
 *
 * 1. Start checks, all before any request (exit code 1 when one fails): the takedown flag for the
 *    kind's prefix (the first fence), the store's `STOP` (the local second fence), whether the
 *    store can be written.
 * 2. A snapshot of every student's target state and the kind's key and copied-from columns, and one
 *    listing of the store under the prefix.
 * 3. One student after the other, a pause between requests: the allowed host; the takedown flag
 *    read again right before the request; the fetch and its checks; the content-hashed key; the
 *    object written unless it is there; then one compare-and-set update that only applies when
 *    the row is still the snapshot and no takedown covers the prefix (a full-body picture's
 *    [PortraitBox] goes into the same update); then the student's other
 *    objects of the kind removed, after reading the row's key again when no update just checked it.
 *    A failure leaves the row as it was: it never clears a key.
 * 4. Block signals (403, 429, 5xx, timeout, connection error) that come
 *    `max-consecutive-failures` times in a row stop the run. A response that is no block signal
 *    resets the count; a result without a request leaves it.
 *
 * Every student commits on its own, so a run that dies keeps what it did and the next run goes
 * on. Objects are content-addressed and updates compare-and-set, so overlapping runs never store
 * a wrong key, and an object left behind is removed by the next run. The pruning is weaker: an
 * overlapping run may remove an object the row has just started to name, in the short window
 * between reading the key and removing, or while the other run is between checking its object
 * and updating the row. The next default-mode run fetches that student again, as its object is
 * missing from the listing. No lock rules this out (plan section 7): production runs the copy as
 * a oneshot unit, which does not overlap.
 *
 * The result and failure types keep their icon names; they serve every kind.
 */
@Service
class StudentArtCopier(
    private val dsl: DSLContext,
    private val assets: AssetsProperties,
    private val iconProperties: StudentIconsProperties,
    importProperties: ImportProperties,
    private val artProperties: StudentArtProperties = StudentArtProperties(),
) {
    private val log = LoggerFactory.getLogger(javaClass)

    /** Pictures come from the scheme, host and port of `mollu.import.schaledb.base-url` only. */
    private val allowedOrigin: HostOrigin? = HostOrigin.of(importProperties.schaledb.baseUrl)

    /** The base of the addresses made for the kinds that have none in the student's row. */
    private val baseUrl: String =
        importProperties.schaledb.baseUrl
            .trim()
            .trimEnd('/')

    /**
     * Runs one copy of [kind] and returns what happened; [StudentIconCopyResult.exitCode] is the
     * command's exit code. [store] and [source] replace the ones the settings name (tests).
     */
    fun run(
        kind: StudentArtKind = StudentArtKind.ICON,
        all: Boolean = settingsOf(kind).all,
        store: AssetStore? = null,
        source: StudentIconSource? = null,
    ): StudentIconCopyResult {
        val run = Run(kind, settingsOf(kind), all)
        val error =
            try {
                run.execute(store, source)
                null
            } catch (e: RuntimeException) {
                if (!e.isExpected()) log.debug("{} failure", run.label, e)
                describe(e)
            }
        val result = run.result(error)
        log(run.label, result)
        return result
    }

    /**
     * The `copy-student-art` command: [run] of the kind in `mollu.student-art.kind`. The kind is
     * checked here and not when the settings are bound, as every context binds them. Without a
     * usable kind nothing runs (exit code 1).
     */
    fun runArtCommand(): StudentIconCopyResult {
        val kind = artProperties.artKind()
        if (kind != null) return run(kind)
        val given = artProperties.kind?.trim().orEmpty()
        val result =
            StudentIconCopyResult(
                copied = 0,
                unchanged = 0,
                noSource = 0,
                failures = emptyList(),
                requests = 0,
                pruned = 0,
                error =
                    "mollu.student-art.kind must be collection or portrait, " +
                        if (given.isEmpty()) "and is not set" else "not \"${given.take(MAX_QUOTED)}\"",
            )
        log("Student art copy", result)
        return result
    }

    private fun settingsOf(kind: StudentArtKind): CopySettings =
        if (kind == StudentArtKind.ICON) iconProperties.copySettings() else artProperties.copySettings()

    private inner class Run(
        private val kind: StudentArtKind,
        private val settings: CopySettings,
        private val all: Boolean,
    ) {
        /** How the log lines of this run begin. */
        val label = "Student ${kind.value} copy"

        private val columns = columnsOf(kind)

        private var copied = 0
        private var unchanged = 0
        private var noSource = 0
        private var requests = 0
        private var pruned = 0
        private var blockSignalsInARow = 0
        private var blocked = false
        private val failures = mutableListOf<StudentIconFailure>()

        private lateinit var store: AssetStore
        private lateinit var source: StudentIconSource

        /** The store's keys under the kind's prefix: read once, then kept up to date by this run. */
        private lateinit var listed: MutableSet<String>

        fun execute(
            givenStore: AssetStore?,
            givenSource: StudentIconSource?,
        ) {
            checkNotTakenDown()
            store = givenStore ?: AssetStores.open(assets)
            if (store.isStopped()) throw CopyStoppedException("the asset store ($store) holds a STOP file")
            store.checkWritable(kind.prefix)
            source = givenSource ?: StudentIconSources.open(settings, kind)
            log.info("{} started (source {}, store {}, all {})", label, source, store, all)

            val students =
                dsl
                    .select(
                        STUDENTS.ID,
                        STUDENTS.ORIGIN,
                        STUDENTS.SOURCE_MISSING_SINCE,
                        STUDENTS.IMAGE_SOURCE_URL,
                        columns.key,
                        columns.copiedFrom,
                    ).from(STUDENTS)
                    .orderBy(STUDENTS.ID)
                    .fetch { row ->
                        val id = row.get(STUDENTS.ID)!!
                        val imageSourceUrl = row.get(STUDENTS.IMAGE_SOURCE_URL)
                        val isArtTarget =
                            imageSourceUrl != null &&
                                row.get(STUDENTS.ORIGIN) == Origin.SCHALEDB &&
                                row.get(STUDENTS.SOURCE_MISSING_SINCE) == null
                        val sourceUrl =
                            when {
                                kind == StudentArtKind.ICON -> imageSourceUrl
                                isArtTarget -> "$baseUrl/images/student/${kind.value}/$id.webp"
                                else -> null
                            }
                        Snapshot(id, sourceUrl, row.get(columns.key), row.get(columns.copiedFrom))
                    }
            listed = store.list(kind.prefix).toMutableSet()

            students.forEach(::copy)
        }

        private fun copy(student: Snapshot) {
            val url = student.sourceUrl
            if (url == null) {
                noSource++
                return
            }
            if (allowedOrigin == null || HostOrigin.of(url) != allowedOrigin) {
                fail(
                    student,
                    StudentIconFailureReason.SOURCE_NOT_ALLOWED,
                    "$url is not on ${allowedOrigin ?: "a valid base URL"}",
                )
                return
            }
            val key = student.key
            if (!all && key != null && key in listed && student.copiedFrom == url) {
                unchanged++
                prune(student.id, key, rowChecked = false)
                return
            }

            if (source.sendsRequests && requests > 0) pause()
            checkNotTakenDown()
            val fetched = source.fetch(student.id, url)
            if (fetched.requested) requests++
            when (fetched) {
                is IconFetch.Failed -> {
                    fail(student, fetched.reason, fetched.message)
                    if (fetched.requested) countAnswer(fetched.reason)
                }

                is IconFetch.Fetched -> {
                    if (fetched.requested) countAnswer(null)
                    save(student, url, fetched.bytes)
                }
            }
        }

        private fun save(
            student: Snapshot,
            url: String,
            bytes: ByteArray,
        ) {
            val key = AssetKeys.studentArt(kind, student.id, bytes)
            val sameObject = key == student.key && key in listed
            if (!sameObject) {
                val existing = if (key in listed) store.read(key) else null
                if (existing == null || !existing.contentEquals(bytes)) {
                    // A new key, a missing object, or a damaged one rewritten with the content its hash names.
                    store.put(key, bytes, ImageCheck.CONTENT_TYPE)
                    listed += key
                }
            }
            // Same object and same source: the row is already right. Anything else is one update,
            // also when only the copied-from column moves.
            val update = !sameObject || url != student.copiedFrom
            if (update && !compareAndSet(student, key, url, boxOf(student.id, bytes))) {
                // Leave both objects: another run may point at the new one; the next run prunes.
                checkNotTakenDown()
                val picture = if (kind == StudentArtKind.ICON) "icon" else "${kind.value} picture"
                fail(student, StudentIconFailureReason.SOURCE_CHANGED, "the row changed while its $picture was fetched")
                return
            }
            if (sameObject) unchanged++ else copied++
            prune(student.id, key, rowChecked = update)
        }

        /**
         * The full-body picture's box (V59), written with its key; null for the other kinds. A picture
         * that cannot be measured gets no box and a warning: the copy itself goes on.
         */
        private fun boxOf(
            studentId: Int,
            bytes: ByteArray,
        ): PortraitBox? {
            if (kind != StudentArtKind.PORTRAIT) return null
            return try {
                PortraitBox.measure(bytes).also {
                    if (it == null) log.warn("{}: no box for student {}: no pixel is opaque enough", label, studentId)
                }
            } catch (e: PortraitBoxException) {
                log.warn("{}: no box for student {}: {}", label, studentId, e.message)
                null
            }
        }

        /**
         * One update, applied only when the row is still the snapshot and no takedown covers the
         * prefix. An icon's [url] is the row's `image_source_url`, which must not have changed. The
         * other kinds' [url] is made from the base URL and never equals it: there the row only has to
         * still have a source address (a correction that empties it stops the copy).
         */
        private fun compareAndSet(
            student: Snapshot,
            key: String,
            url: String,
            box: PortraitBox?,
        ): Boolean {
            val sourceStillAllows =
                if (kind == StudentArtKind.ICON) {
                    STUDENTS.IMAGE_SOURCE_URL.eq(url)
                } else {
                    STUDENTS.IMAGE_SOURCE_URL.isNotNull
                }
            val update =
                dsl
                    .update(STUDENTS)
                    .set(columns.key, key)
                    .set(columns.copiedFrom, url)
            // The box belongs to the key: a new key never keeps the old one.
            if (kind == StudentArtKind.PORTRAIT) update.set(STUDENTS.PORTRAIT_BOX, box?.toColumn())
            return update
                .where(STUDENTS.ID.eq(student.id))
                .and(sourceStillAllows)
                .and(columns.key.isNotDistinctFrom(student.key))
                .and(columns.copiedFrom.isNotDistinctFrom(student.copiedFrom))
                .and(AssetTakedown.notTakenDown(kind.prefix))
                .execute() == 1
        }

        /**
         * Removes the student's other objects once its row names [current]. A failure is only a
         * warning. Unless a compare-and-set just [rowChecked] the row, it is read again first: the
         * snapshot may be old, and another run may have pointed the row at one of those objects.
         */
        private fun prune(
            studentId: Int,
            current: String,
            rowChecked: Boolean,
        ) {
            val others = listed.filter { it != current && AssetKeys.isStudentArtFile(kind, studentId, it) }
            if (others.isEmpty()) return
            if (!rowChecked) {
                val now =
                    dsl
                        .select(columns.key)
                        .from(STUDENTS)
                        .where(STUDENTS.ID.eq(studentId))
                        .fetchOne(columns.key)
                if (now != current) {
                    log.debug("{}: student {} now names {}, not {}; no pruning", label, studentId, now, current)
                    return
                }
            }
            for (other in others) {
                try {
                    store.delete(other)
                    listed -= other
                    pruned++
                } catch (e: AssetStoreException) {
                    log.warn("{}: could not remove {}: {}", label, other, e.message)
                }
            }
        }

        /**
         * Counts one answered request: a block signal adds one and may stop the run, anything else
         * (a success or a content failure: the source did answer) starts the count again.
         */
        private fun countAnswer(reason: StudentIconFailureReason?) {
            if (reason == null || !reason.isBlockSignal) {
                blockSignalsInARow = 0
                return
            }
            blockSignalsInARow++
            if (blockSignalsInARow >= settings.maxConsecutiveFailures) {
                blocked = true
                throw CopyStoppedException(
                    "$blockSignalsInARow block signals in a row (403, 429, 5xx, timeout or connection error; " +
                        "${settings.name}.max-consecutive-failures): the source may be blocking this server",
                )
            }
        }

        private fun checkNotTakenDown() {
            if (AssetTakedown.isTakenDown(dsl, kind.prefix)) {
                val pictures = if (kind == StudentArtKind.ICON) "icons" else "${kind.value} pictures"
                throw CopyStoppedException(
                    "student $pictures are taken down (an operation_flags ${AssetTakedown.FLAG} row covers " +
                        "${kind.prefix})",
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
                throw CopyStoppedException("interrupted", e)
            }
        }

        private fun fail(
            student: Snapshot,
            reason: StudentIconFailureReason,
            message: String,
        ) {
            failures += StudentIconFailure(student.id, reason, message)
            log.warn("{}: student {} failed ({}): {}", label, student.id, reason.code, message)
        }

        fun result(error: String?) =
            StudentIconCopyResult(copied, unchanged, noSource, failures.toList(), requests, pruned, error, blocked)
    }

    private fun log(
        label: String,
        result: StudentIconCopyResult,
    ) {
        val counts =
            "copied ${result.copied}, unchanged ${result.unchanged}, noSource ${result.noSource}, " +
                "failed ${result.failed}, requests ${result.requests}, pruned ${result.pruned}, exit code ${result.exitCode}"
        if (result.error == null) {
            log.info("{} finished ({})", label, counts)
        } else {
            log.error("{} failed: {} ({})", label, result.error, counts)
        }
    }

    private fun RuntimeException.isExpected(): Boolean =
        this is CopyStoppedException || this is AssetStoreException || this is StudentIconSourceException

    /** One line: the message of an expected failure, the type and message of anything else. */
    private fun describe(e: RuntimeException): String {
        val text =
            when (e) {
                is AssetStoreException -> "asset store: ${e.message}"
                is CopyStoppedException, is StudentIconSourceException -> e.message.orEmpty()
                else -> "${e.javaClass.simpleName}: ${e.message}"
            }
        return text.replace(Regex("\\s*\\R\\s*"), " ").take(MAX_ERROR_MESSAGE)
    }

    /** The columns a kind's copy reads and writes: the stored key and the address it was copied from. */
    private class ArtColumns(
        val key: TableField<StudentsRecord, String?>,
        val copiedFrom: TableField<StudentsRecord, String?>,
    )

    private fun columnsOf(kind: StudentArtKind): ArtColumns =
        when (kind) {
            StudentArtKind.ICON -> ArtColumns(STUDENTS.IMAGE_KEY, STUDENTS.IMAGE_COPIED_FROM)
            StudentArtKind.COLLECTION -> ArtColumns(STUDENTS.COLLECTION_KEY, STUDENTS.COLLECTION_COPIED_FROM)
            StudentArtKind.PORTRAIT -> ArtColumns(STUDENTS.PORTRAIT_KEY, STUDENTS.PORTRAIT_COPIED_FROM)
        }

    /** One student's row as the run read it; [sourceUrl] is null when the student is no target. */
    private data class Snapshot(
        val id: Int,
        val sourceUrl: String?,
        val key: String?,
        val copiedFrom: String?,
    )

    /** Scheme, host and port, compared without case; the default port when none is written. */
    internal data class HostOrigin(
        val scheme: String,
        val host: String,
        val port: Int,
    ) {
        override fun toString(): String = "$scheme://$host:$port"

        companion object {
            fun of(url: String): HostOrigin? {
                val uri =
                    try {
                        URI(url.trim())
                    } catch (_: URISyntaxException) {
                        return null
                    }
                val scheme = uri.scheme?.lowercase() ?: return null
                val host = uri.host?.lowercase() ?: return null
                if (uri.rawUserInfo != null) return null
                val port =
                    when {
                        uri.port != -1 -> uri.port
                        scheme == "http" -> HTTP_PORT
                        scheme == "https" -> HTTPS_PORT
                        else -> return null
                    }
                if (scheme != "http" && scheme != "https") return null
                return HostOrigin(scheme, host, port)
            }

            private const val HTTP_PORT = 80
            private const val HTTPS_PORT = 443
        }
    }

    /** The run stops on purpose: a takedown, `STOP`, the block-signal limit. Exit code 1. */
    private class CopyStoppedException(
        message: String,
        cause: Throwable? = null,
    ) : RuntimeException(message, cause)

    companion object {
        private const val MAX_QUOTED = 100
        private const val MAX_ERROR_MESSAGE = 2000
    }
}
