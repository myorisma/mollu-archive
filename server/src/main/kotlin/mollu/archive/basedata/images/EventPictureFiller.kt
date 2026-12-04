package mollu.archive.basedata.images

import mollu.archive.assets.AssetKeys
import mollu.archive.assets.AssetStore
import mollu.archive.assets.AssetStoreException
import mollu.archive.assets.AssetStores
import mollu.archive.assets.AssetTakedown
import mollu.archive.assets.AssetsProperties
import mollu.archive.assets.ClassImageUpload
import mollu.archive.assets.EventPicture
import mollu.archive.assets.EventPictureKind
import mollu.archive.basedata.ImportResult
import mollu.archive.jooq.tables.references.EVENT_PICTURES
import org.jooq.DSLContext
import org.jooq.impl.DSL
import org.slf4j.LoggerFactory
import org.springframework.stereotype.Service
import java.security.MessageDigest
import java.util.HexFormat

/**
 * The server half of the 미래시 event pictures (spec 6.2 `event_pictures`, 11.1): the
 * `fill-event-banners` and `fill-event-enter` commands. The pictures are uploaded from a local
 * folder first (`event-pictures`, [mollu.archive.assets.EventPictureUpload]); this command then
 * looks in the store and records each key in the kind's row of `event_pictures`, with
 * [ClassImageUpload.RECORDED_SOURCE] as its source. It sends no request to any site and never
 * writes to the store. The same rules as [BossArtFiller], per event:
 *
 * - the events looked at are those the code knows, those that already have a row of the kind, and
 *   those an object under the kind's prefix names (`<event ID>-<hash>.png`); other keys are ignored;
 * - no object is `noSource` (the row stays as it is, or is not made); more than one is
 *   `ambiguousFile`; one for an event the code does not know is `sourceNotAllowed`; one is read
 *   back, and only a PNG of at most 1 MB whose bytes match the hash in its key and the full SHA-256
 *   in the code is recorded, with one statement that applies only when the row is not taken down
 *   and no takedown flag covers the kind's prefix.
 *
 * A takedown flag on the prefix (`events/banner/`, `events/enter/`, `events/` or all assets) fails
 * the run before the store is opened (exit code 1). The store's `STOP` too.
 */
@Service
class EventPictureFiller(
    private val dsl: DSLContext,
    private val assets: AssetsProperties,
) {
    private val log = LoggerFactory.getLogger(javaClass)

    /** What one event's row of the kind holds now. */
    private data class Row(
        val storageKey: String?,
        val sourceUrl: String?,
        val copiedFrom: String?,
        val takenDown: Boolean,
    )

    fun run(
        kind: EventPictureKind,
        store: AssetStore? = null,
        pictures: List<EventPicture> = kind.pictures,
    ): EventPictureFillResult {
        val label = "${kind.label} fill"
        var filled = 0
        var unchanged = 0
        var missing = 0
        var takenDown = 0
        val failures = mutableListOf<EventPictureFailure>()
        val known = pictures.filter { it.kind == kind }.associateBy { it.eventId }
        val error =
            try {
                if (AssetTakedown.isTakenDown(dsl, kind.prefix)) {
                    throw FillStopped(
                        "the ${kind.value} pictures are taken down (an operation_flags ${AssetTakedown.FLAG} row " +
                            "covers ${kind.prefix})",
                    )
                }
                val opened = store ?: AssetStores.open(assets)
                if (opened.isStopped()) throw FillStopped("the asset store ($opened) holds a STOP file")
                log.info("{} started (store {})", label, opened)
                val listed = opened.list(kind.prefix)
                val byEvent = listed.groupBy { EventPicture.eventIdOf(kind, it) }
                val rows = rows(kind)
                val eventIds = (known.keys + rows.keys + byEvent.keys.filterNotNull()).sorted()
                for (eventId in eventIds) {
                    val row = rows[eventId]
                    if (row?.takenDown == true) {
                        takenDown++
                        continue
                    }
                    val fail = { reason: StudentIconFailureReason, message: String ->
                        failures += EventPictureFailure(eventId, reason, message)
                        log.warn("{}: event {} failed ({}): {}", label, eventId, reason.code, message)
                    }
                    val matches = byEvent[eventId].orEmpty()
                    val sha256 = known[eventId]?.sha256
                    when {
                        matches.isEmpty() -> {
                            missing++
                            log.debug("{}: no picture of event {} in the store", label, eventId)
                        }

                        matches.size > 1 -> {
                            fail(StudentIconFailureReason.AMBIGUOUS_FILE, "${matches.size} objects: $matches")
                        }

                        sha256 == null -> {
                            fail(
                                StudentIconFailureReason.SOURCE_NOT_ALLOWED,
                                "${matches.single()} is not one of the known pictures",
                            )
                        }

                        else -> {
                            val key = matches.single()
                            val bytes = opened.read(key)
                            val problem =
                                when {
                                    bytes == null -> StudentIconFailureReason.FILE_MISSING
                                    else -> ImageCheck.check(bytes, EventPictureKind.MAX_BYTES, ImageFormat.PNG)
                                }
                            val current =
                                row != null &&
                                    row.storageKey == key &&
                                    row.sourceUrl == SOURCE &&
                                    row.copiedFrom == SOURCE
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

                                sha256(bytes) != sha256 -> {
                                    fail(
                                        StudentIconFailureReason.CONTENT_MISMATCH,
                                        "$key is not the picture of event $eventId (SHA-256 differs)",
                                    )
                                }

                                current -> {
                                    unchanged++
                                }

                                record(kind, eventId, key) -> {
                                    filled++
                                }

                                else -> {
                                    fail(
                                        StudentIconFailureReason.SOURCE_CHANGED,
                                        "the picture was taken down during the run",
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
        val result = EventPictureFillResult(filled, unchanged, missing, takenDown, failures.toList(), error)
        val counts =
            "filled ${result.filled}, unchanged ${result.unchanged}, noSource ${result.noSource}, " +
                "takenDown ${result.takenDown}, failed ${result.failed}, exit code ${result.exitCode}"
        if (result.error == null) {
            log.info("{} finished ({})", label, counts)
        } else {
            log.error("{} failed: {} ({})", label, result.error, counts)
        }
        return result
    }

    /** The rows of [kind], by event ID. */
    private fun rows(kind: EventPictureKind): Map<Int, Row> =
        dsl
            .selectFrom(EVENT_PICTURES)
            .where(EVENT_PICTURES.KIND.eq(kind.value))
            .fetch()
            .associate { it.eventId!! to Row(it.storageKey, it.sourceUrl, it.copiedFrom, it.takenDown!!) }

    /** Makes or updates the row; false when it is taken down or a flag covers the prefix. */
    private fun record(
        kind: EventPictureKind,
        eventId: Int,
        key: String,
    ): Boolean {
        val t = EVENT_PICTURES
        val now = DSL.currentOffsetDateTime()
        return dsl
            .insertInto(t, t.EVENT_ID, t.KIND, t.STORAGE_KEY, t.SOURCE_URL, t.COPIED_FROM, t.CREATED_AT, t.UPDATED_AT)
            .select(
                DSL
                    .select(
                        DSL.value(eventId),
                        DSL.value(kind.value),
                        DSL.value(key),
                        DSL.value(SOURCE),
                        DSL.value(SOURCE),
                        now,
                        now,
                    ).where(AssetTakedown.notTakenDown(kind.prefix)),
            ).onConflict(t.EVENT_ID, t.KIND)
            .doUpdate()
            .set(t.STORAGE_KEY, key)
            .set(t.SOURCE_URL, SOURCE)
            .set(t.COPIED_FROM, SOURCE)
            .set(t.UPDATED_AT, now)
            .where(t.TAKEN_DOWN.isFalse)
            .execute() == 1
    }

    private fun sha256(bytes: ByteArray): String =
        HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes))

    private class FillStopped(
        message: String,
    ) : RuntimeException(message)

    companion object {
        private const val SOURCE = ClassImageUpload.RECORDED_SOURCE
    }
}

data class EventPictureFailure(
    val eventId: Int,
    val reason: StudentIconFailureReason,
    val message: String,
)

/**
 * What one event picture fill did. [exitCode] means what the boss banner fill's means: 0, 2 some
 * pictures failed (their rows stay as they were), 1 the run failed ([error]).
 */
data class EventPictureFillResult(
    val filled: Int,
    val unchanged: Int,
    /** Events without a picture in the store (never a failure). */
    val noSource: Int,
    /** Events skipped because their picture of the kind is taken down. */
    val takenDown: Int,
    val failures: List<EventPictureFailure>,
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
