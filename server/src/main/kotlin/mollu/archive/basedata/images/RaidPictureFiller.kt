package mollu.archive.basedata.images

import mollu.archive.assets.AssetStore
import mollu.archive.assets.AssetStores
import mollu.archive.assets.AssetTakedown
import mollu.archive.assets.AssetsProperties
import mollu.archive.assets.ClassImageUpload
import mollu.archive.assets.RaidPicture
import mollu.archive.assets.RaidPictureKind
import mollu.archive.basedata.ImportResult
import mollu.archive.jooq.tables.references.RAID_PICTURES
import org.jooq.DSLContext
import org.jooq.impl.DSL
import org.slf4j.LoggerFactory
import org.springframework.stereotype.Service

/**
 * The server half of the 미래시 card pictures (spec 6.2 `raid_pictures`, 11.1 v1.185): the
 * `fill-raid-pictures` command. The pictures are uploaded from a local folder first
 * (`raid-pictures <kind>`, [mollu.archive.assets.RaidPictureUpload]); this command then looks in the
 * store under each kind's prefix and records each key in its row, with
 * [ClassImageUpload.RECORDED_SOURCE] as its source. It sends no request to any site and never writes
 * to the store. Per kind, the rules of [EventPictureFiller]: the names looked at are those the code
 * knows, those with a row and those an object names; no object is `noSource`, more than one
 * `ambiguousFile`, a name the code does not know `sourceNotAllowed`; one is read back and recorded
 * only when it is a picture of its format of at most 1 MB whose bytes match the hash in its key and
 * the SHA-256 in the code, with one statement that applies only when the row is not taken down and no
 * takedown flag covers the prefix.
 *
 * Every kind runs, each on its own: a takedown flag on one kind's prefix fails that kind only. The
 * exit code is the worst of the kinds'.
 */
@Service
class RaidPictureFiller(
    private val dsl: DSLContext,
    private val assets: AssetsProperties,
) {
    private val log = LoggerFactory.getLogger(javaClass)

    private data class Row(
        val storageKey: String?,
        val sourceUrl: String?,
        val copiedFrom: String?,
        val takenDown: Boolean,
    )

    /** Fills every kind; [pictures] stands in for the code's list in tests. */
    fun run(
        store: AssetStore? = null,
        pictures: (RaidPictureKind) -> List<RaidPicture> = { it.pictures },
    ): RaidPictureFillResult {
        val opened by lazy { store ?: AssetStores.open(assets) }
        val runs = RaidPictureKind.entries.associateWith { run(it, { opened }, pictures(it)) }
        return RaidPictureFillResult(runs)
    }

    private fun run(
        kind: RaidPictureKind,
        store: () -> AssetStore,
        pictures: List<RaidPicture>,
    ): PictureFillRun<RaidPictureFailure> {
        val label = "${kind.label} fill"
        val known = pictures.associateBy { it.name }
        val run =
            fillPictures(
                dsl,
                log,
                label,
                kind.prefix,
                RaidPictureKind.MAX_BYTES,
                "the ${kind.value} pictures are taken down (an operation_flags ${AssetTakedown.FLAG} row " +
                    "covers ${kind.prefix})",
                "picture",
                "picture",
                store,
                { listed ->
                    val byName = listed.groupBy { RaidPicture.nameOf(kind, it) }
                    val rows = rows(kind)
                    (known.keys + rows.keys + byName.keys.filterNotNull()).sorted().map { name ->
                        val row = rows[name]
                        FillPlace(
                            "${kind.value} $name",
                            // A known name looks only at its own ending, so the old `.png` beside a
                            // converted picture's `.webp` is not a second object (banner WebP plan).
                            byName[name].orEmpty().filter { known[name]?.isFile(it) ?: true },
                            known[name]?.sha256,
                            row?.storageKey,
                            row?.sourceUrl,
                            row?.copiedFrom,
                            row?.takenDown == true,
                            { key -> record(kind, name, key) },
                            { reason, message -> RaidPictureFailure(kind, name, reason, message) },
                            known[name]?.format ?: formatOf(byName[name].orEmpty()),
                        )
                    }
                },
                { log.debug("{}: no picture of {} in the store", label, it.name) },
            )
        run.log(label, log)
        return run
    }

    /** A name the code does not know is refused before its bytes are read; any format will do. */
    private fun formatOf(keys: List<String>): ImageFormat =
        when {
            keys.singleOrNull()?.endsWith(".webp") == true -> ImageFormat.WEBP
            keys.singleOrNull()?.endsWith(".jpg") == true -> ImageFormat.JPEG
            else -> ImageFormat.PNG
        }

    private fun rows(kind: RaidPictureKind): Map<String, Row> =
        dsl
            .selectFrom(RAID_PICTURES)
            .where(RAID_PICTURES.KIND.eq(kind.value))
            .fetch()
            .associate { it.name!! to Row(it.storageKey, it.sourceUrl, it.copiedFrom, it.takenDown!!) }

    /** Makes or updates the row; false when it is taken down or a flag covers the prefix. */
    private fun record(
        kind: RaidPictureKind,
        name: String,
        key: String,
    ): Boolean {
        val t = RAID_PICTURES
        val now = DSL.currentOffsetDateTime()
        return dsl
            .insertInto(t, t.KIND, t.NAME, t.STORAGE_KEY, t.SOURCE_URL, t.COPIED_FROM, t.CREATED_AT, t.UPDATED_AT)
            .select(
                DSL
                    .select(
                        DSL.value(kind.value),
                        DSL.value(name),
                        DSL.value(key),
                        DSL.value(SOURCE),
                        DSL.value(SOURCE),
                        now,
                        now,
                    ).where(AssetTakedown.notTakenDown(kind.prefix)),
            ).onConflict(t.KIND, t.NAME)
            .doUpdate()
            .set(t.STORAGE_KEY, key)
            .set(t.SOURCE_URL, SOURCE)
            .set(t.COPIED_FROM, SOURCE)
            .set(t.UPDATED_AT, now)
            .where(t.TAKEN_DOWN.isFalse)
            .execute() == 1
    }

    companion object {
        private const val SOURCE = ClassImageUpload.RECORDED_SOURCE
    }
}

data class RaidPictureFailure(
    val kind: RaidPictureKind,
    val name: String,
    val reason: StudentIconFailureReason,
    val message: String,
)

/** What one fill of every kind did; [exitCode] is the worst kind's (0, 2 some picture failed, 1 a kind failed). */
class RaidPictureFillResult internal constructor(
    private val runs: Map<RaidPictureKind, PictureFillRun<RaidPictureFailure>>,
) {
    fun filled(kind: RaidPictureKind): Int = runs.getValue(kind).filled

    fun unchanged(kind: RaidPictureKind): Int = runs.getValue(kind).unchanged

    fun noSource(kind: RaidPictureKind): Int = runs.getValue(kind).noSource

    fun takenDown(kind: RaidPictureKind): Int = runs.getValue(kind).takenDown

    fun error(kind: RaidPictureKind): String? = runs.getValue(kind).error

    val failures: List<RaidPictureFailure> get() = runs.values.flatMap { it.failures }

    val exitCode: Int
        get() =
            when {
                runs.values.any { it.error != null } -> ImportResult.EXIT_FAILED
                failures.isNotEmpty() -> ImportResult.EXIT_ATTENTION
                else -> ImportResult.EXIT_OK
            }

    override fun toString(): String =
        runs.entries.joinToString { (kind, run) ->
            "${kind.value}: filled ${run.filled}, unchanged ${run.unchanged}, noSource ${run.noSource}, " +
                "takenDown ${run.takenDown}, failed ${run.failures.size}, error ${run.error}"
        }
}
