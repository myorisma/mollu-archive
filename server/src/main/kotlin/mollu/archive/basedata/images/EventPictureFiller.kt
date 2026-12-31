package mollu.archive.basedata.images

import mollu.archive.assets.AssetStore
import mollu.archive.assets.AssetStores
import mollu.archive.assets.AssetTakedown
import mollu.archive.assets.AssetsProperties
import mollu.archive.assets.ClassImageUpload
import mollu.archive.assets.EventPicture
import mollu.archive.assets.EventPictureKind
import mollu.archive.basedata.ImportResult
import mollu.archive.jooq.tables.references.EVENT_PICTURES
import mollu.archive.officialpicture.OfficialPictureKind
import mollu.archive.officialpicture.OfficialPicturePins
import org.jooq.DSLContext
import org.jooq.impl.DSL
import org.slf4j.LoggerFactory
import org.springframework.stereotype.Service

/**
 * The server half of the event pictures (spec 6.2 `event_pictures`, 11.1): the
 * `fill-event-banners`, `fill-event-enter`, `fill-event-main`, `fill-event-logo` and `fill-event-key-art` commands. The pictures are uploaded from a local
 * folder first (`event-pictures`, [mollu.archive.assets.EventPictureUpload]); this command then
 * looks in the store and records each key in the kind's row of `event_pictures`, with
 * [ClassImageUpload.RECORDED_SOURCE] as its source (key art: its notice address in the code). It sends no request to any site and never
 * writes to the store. The same rules as [BossArtFiller], per event:
 *
 * - the events looked at are those the code knows, those that already have a row of the kind, and
 *   those an object under the kind's prefix names (`<event ID>-<hash>.<the kind's ending>`); other keys,
 *   the old `.png` of a banner among them, are ignored;
 * - no object is `noSource` (the row stays as it is, or is not made); more than one is
 *   `ambiguousFile`; one for an event the code does not know is `sourceNotAllowed`; one is read
 *   back, and only a picture of the kind's stored format (PNG; a banner, main picture and key art:
 *   WebP) of at most 1 MB whose bytes match the hash in its key and the full SHA-256 in the code is
 *   recorded, with one statement that applies only when the row is not taken down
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
        val known = pictures.filter { it.kind == kind }.associateBy { it.eventId }
        val run =
            fillPictures(
                dsl,
                log,
                label,
                kind.prefix,
                EventPictureKind.MAX_BYTES,
                "the ${kind.value} pictures are taken down (an operation_flags ${AssetTakedown.FLAG} row " +
                    "covers ${kind.prefix})",
                "picture",
                "picture",
                { store ?: AssetStores.open(assets) },
                { listed ->
                    val byEvent = listed.groupBy { EventPicture.eventIdOf(kind, it) }
                    val rows = rows(kind)
                    // A fetched key art (official picture fetch plan, section 5) wins over the code's pin;
                    // only its own key is looked at, so the older object of the event is not a second match.
                    val fetched =
                        if (kind == EventPictureKind.KEY_ART) {
                            OfficialPicturePins
                                .of(dsl, OfficialPictureKind.KEY_ART)
                                .entries
                                .mapNotNull { (target, pin) -> target.toIntOrNull()?.let { it to pin } }
                                .toMap()
                        } else {
                            emptyMap()
                        }
                    (known.keys + fetched.keys + rows.keys + byEvent.keys.filterNotNull()).sorted().map { eventId ->
                        val row = rows[eventId]
                        val pin = fetched[eventId]
                        val source = pin?.pageUrl ?: known[eventId]?.sourceUrl ?: SOURCE
                        FillPlace(
                            "event $eventId",
                            byEvent[eventId].orEmpty().filter { pin == null || it == pin.key },
                            pin?.sha256 ?: known[eventId]?.sha256,
                            row?.storageKey,
                            row?.sourceUrl,
                            row?.copiedFrom,
                            row?.takenDown == true,
                            { key -> record(kind, eventId, key, source) },
                            { reason, message -> EventPictureFailure(eventId, reason, message) },
                            kind.stored,
                            source,
                            expectedKey = pin?.key,
                        )
                    }
                },
                { log.debug("{}: no picture of {} in the store", label, it.name) },
            )
        run.log(label, log)
        return EventPictureFillResult(run.filled, run.unchanged, run.noSource, run.takenDown, run.failures, run.error)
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
        source: String,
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
                        DSL.value(source),
                        DSL.value(SOURCE),
                        now,
                        now,
                    ).where(AssetTakedown.notTakenDown(kind.prefix)),
            ).onConflict(t.EVENT_ID, t.KIND)
            .doUpdate()
            .set(t.STORAGE_KEY, key)
            .set(t.SOURCE_URL, source)
            .set(t.COPIED_FROM, SOURCE)
            .set(t.UPDATED_AT, now)
            .where(t.TAKEN_DOWN.isFalse)
            .execute() == 1
    }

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
