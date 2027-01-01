package mollu.archive.basedata.images

import mollu.archive.assets.AssetStore
import mollu.archive.assets.AssetStores
import mollu.archive.assets.AssetTakedown
import mollu.archive.assets.AssetsProperties
import mollu.archive.assets.ClassImageUpload
import mollu.archive.assets.DetailPicture
import mollu.archive.assets.DetailPictureKind
import mollu.archive.basedata.ImportResult
import mollu.archive.jooq.tables.references.DETAIL_PICTURES
import org.jooq.DSLContext
import org.jooq.impl.DSL
import org.slf4j.LoggerFactory
import org.springframework.stereotype.Service

/**
 * The server half of the student detail's pictures (Step 12 plan A8, `detail_pictures`): the
 * `fill-detail-pictures` command. The pictures are uploaded from a local folder first
 * (`detail-pictures <kind>`, [mollu.archive.assets.DetailPictureUpload]); this command then looks in
 * the store under each kind's prefix and records each key in its row, with
 * [ClassImageUpload.RECORDED_SOURCE] as `source_url` and `copied_from`. It sends no request to any
 * site and never writes to the store. Per kind, the rules of [RaidPictureFiller]: the codes looked at
 * are those the code knows, those with a row and those an object names; no object is `noSource`, more
 * than one `ambiguousFile`, a code the code does not know `sourceNotAllowed`; one is read back and
 * recorded only when it is in the format the code stores for it
 * ([mollu.archive.assets.DetailPicture.stored]: PNG, WebP, or a pickup picture's JPEG), at most the
 * kind's size (1 MB, a pickup picture 2 MB), and its bytes match the hash in its key and the SHA-256
 * in the code, with one statement that applies only when the row is not taken down and no takedown
 * flag covers the prefix.
 *
 * Keys carry the code in lower case; a key is matched to a known or stored code by that. Every kind
 * runs on its own: a takedown flag on one kind's prefix fails that kind only. The exit code is the
 * worst of the kinds'.
 */
@Service
class DetailPictureFiller(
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
        pictures: (DetailPictureKind) -> List<DetailPicture> = { it.pictures },
    ): DetailPictureFillResult {
        val opened by lazy { store ?: AssetStores.open(assets) }
        val runs = DetailPictureKind.entries.associateWith { run(it, { opened }, pictures(it)) }
        return DetailPictureFillResult(runs)
    }

    private fun run(
        kind: DetailPictureKind,
        store: () -> AssetStore,
        pictures: List<DetailPicture>,
    ): PictureFillRun<DetailPictureFailure> {
        val label = "${kind.label} fill"
        val known = pictures.associateBy { it.code }
        val run =
            fillPictures(
                dsl,
                log,
                label,
                kind.prefix,
                kind.maxBytes,
                "the ${kind.value} pictures are taken down (an operation_flags ${AssetTakedown.FLAG} row " +
                    "covers ${kind.prefix})",
                "picture",
                "picture",
                store,
                { listed ->
                    val rows = rows(kind)
                    // The pinned spelling wins: a row spelled in another case is not the picture's row.
                    val codes = (rows.keys + known.keys).associateBy { it.lowercase() }
                    val byCode =
                        listed.groupBy { key -> DetailPicture.nameOf(kind, key)?.let { codes[it] ?: it } }
                    (known.keys + rows.keys + byCode.keys.filterNotNull()).sorted().map { code ->
                        val row = rows[code]
                        FillPlace(
                            "${kind.value} $code",
                            // The pinned ending only: an older .png beside its .webp is not a second object.
                            byCode[code].orEmpty().filter { known[code]?.isFile(it) ?: true },
                            known[code]?.sha256,
                            row?.storageKey,
                            row?.sourceUrl,
                            row?.copiedFrom,
                            row?.takenDown == true,
                            { key -> record(kind, code, key) },
                            { reason, message -> DetailPictureFailure(kind, code, reason, message) },
                            // The stored format; a code the code does not know fails before its bytes are read.
                            known[code]?.stored ?: ImageFormat.PNG,
                        )
                    }
                },
                { log.debug("{}: no picture of {} in the store", label, it.name) },
            )
        run.log(label, log)
        return run
    }

    private fun rows(kind: DetailPictureKind): Map<String, Row> =
        dsl
            .selectFrom(DETAIL_PICTURES)
            .where(DETAIL_PICTURES.KIND.eq(kind.value))
            .fetch()
            .associate { it.code!! to Row(it.storageKey, it.sourceUrl, it.copiedFrom, it.takenDown!!) }

    /** Makes or updates the row; false when it is taken down or a flag covers the prefix. */
    private fun record(
        kind: DetailPictureKind,
        code: String,
        key: String,
    ): Boolean {
        val t = DETAIL_PICTURES
        val now = DSL.currentOffsetDateTime()
        return dsl
            .insertInto(t, t.KIND, t.CODE, t.STORAGE_KEY, t.SOURCE_URL, t.COPIED_FROM, t.CREATED_AT, t.UPDATED_AT)
            .select(
                DSL
                    .select(
                        DSL.value(kind.value),
                        DSL.value(code),
                        DSL.value(key),
                        DSL.value(SOURCE),
                        DSL.value(SOURCE),
                        now,
                        now,
                    ).where(AssetTakedown.notTakenDown(kind.prefix)),
            ).onConflict(t.KIND, t.CODE)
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

data class DetailPictureFailure(
    val kind: DetailPictureKind,
    val code: String,
    val reason: StudentIconFailureReason,
    val message: String,
)

/** What one fill of every kind did; [exitCode] is the worst kind's (0, 2 some picture failed, 1 a kind failed). */
class DetailPictureFillResult internal constructor(
    private val runs: Map<DetailPictureKind, PictureFillRun<DetailPictureFailure>>,
) {
    fun filled(kind: DetailPictureKind): Int = runs.getValue(kind).filled

    fun unchanged(kind: DetailPictureKind): Int = runs.getValue(kind).unchanged

    fun noSource(kind: DetailPictureKind): Int = runs.getValue(kind).noSource

    fun takenDown(kind: DetailPictureKind): Int = runs.getValue(kind).takenDown

    fun error(kind: DetailPictureKind): String? = runs.getValue(kind).error

    val failures: List<DetailPictureFailure> get() = runs.values.flatMap { it.failures }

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
