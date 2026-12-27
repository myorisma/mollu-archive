package mollu.archive.basedata.images

import mollu.archive.assets.AssetStore
import mollu.archive.assets.AssetStores
import mollu.archive.assets.AssetTakedown
import mollu.archive.assets.AssetsProperties
import mollu.archive.assets.ClassImageUpload
import mollu.archive.assets.StoryPicture
import mollu.archive.assets.StoryPictureKind
import mollu.archive.basedata.ImportResult
import mollu.archive.jooq.tables.references.STORY_PICTURES
import mollu.archive.officialpicture.OfficialPictureKind
import mollu.archive.officialpicture.OfficialPicturePins
import org.jooq.DSLContext
import org.jooq.impl.DSL
import org.slf4j.LoggerFactory
import org.springframework.stereotype.Service

/**
 * The server half of the story pictures (spec 6.2 `story_pictures`, 11.1 "Main story chapter key
 * art"): the `fill-story-main-chapter` command. The pictures are uploaded from a local folder first
 * (`story-pictures`, [mollu.archive.assets.StoryPictureUpload]); this command then looks in the store
 * and records each key in the picture's row, with its notice address in the code as the source. It
 * sends no request to any site and never writes to the store. The rules of [EventPictureFiller], per
 * name, but for the check of the stored bytes: the pin is the uploaded file's SHA-256, not the WebP's
 * ([StoryPicture]), so an object is recorded only when its key is exactly the pinned one
 * (`<name>-<first 12 hex digits of the pin>.webp`) and it is a WebP of at most 1 MB.
 *
 * A takedown flag on the prefix (`stories/main-chapter/`, `stories/` or all assets) fails the run
 * before the store is opened (exit code 1). The store's `STOP` too.
 */
@Service
class StoryPictureFiller(
    private val dsl: DSLContext,
    private val assets: AssetsProperties,
) {
    private val log = LoggerFactory.getLogger(javaClass)

    private data class Row(
        val storageKey: String?,
        val sourceUrl: String?,
        val takenDown: Boolean,
    )

    fun run(
        kind: StoryPictureKind,
        store: AssetStore? = null,
        pictures: List<StoryPicture> = kind.pictures,
    ): StoryPictureFillResult {
        val label = "${kind.label} fill"
        // A fetched chapter picture (official picture fetch plan, section 5) wins over the code's pin; its
        // key is the one the code would make from the same source hash.
        val fetched =
            OfficialPicturePins.of(dsl, OfficialPictureKind.MAIN_CHAPTER).mapValues { (name, pin) ->
                StoryPicture(kind, name, pin.sha256, pin.pageUrl)
            }
        val known = pictures.filter { it.kind == kind }.associateBy { it.name } + fetched
        val run =
            fillPictures(
                dsl,
                log,
                label,
                kind.prefix,
                StoryPictureKind.MAX_BYTES,
                "the ${kind.value} pictures are taken down (an operation_flags ${AssetTakedown.FLAG} row " +
                    "covers ${kind.prefix})",
                "picture",
                "picture",
                { store ?: AssetStores.open(assets) },
                { listed ->
                    val byName = listed.groupBy { StoryPicture.nameOf(kind, it) }
                    val rows = rows(kind)
                    (known.keys + rows.keys + byName.keys.filterNotNull()).sorted().map { name ->
                        val row = rows[name]
                        val pin = known[name]
                        FillPlace(
                            name,
                            byName[name].orEmpty().filter { name !in fetched || it == pin?.key },
                            pin?.sha256,
                            row?.storageKey,
                            row?.sourceUrl,
                            SOURCE,
                            row?.takenDown == true,
                            { key -> record(kind, name, key, pin!!.sourceUrl) },
                            { reason, message -> StoryPictureFailure(name, reason, message) },
                            ImageFormat.WEBP,
                            pin?.sourceUrl ?: SOURCE,
                            expectedKey = pin?.key,
                        )
                    }
                },
                { log.debug("{}: no picture of {} in the store", label, it.name) },
            )
        run.log(label, log)
        return StoryPictureFillResult(run.filled, run.unchanged, run.noSource, run.takenDown, run.failures, run.error)
    }

    /** The rows of [kind], by name. */
    private fun rows(kind: StoryPictureKind): Map<String, Row> =
        dsl
            .selectFrom(STORY_PICTURES)
            .where(STORY_PICTURES.KIND.eq(kind.value))
            .fetch()
            .associate { it.name!! to Row(it.storageKey, it.sourceUrl, it.takenDown!!) }

    /** Makes or updates the row; false when it is taken down or a flag covers the prefix. */
    private fun record(
        kind: StoryPictureKind,
        name: String,
        key: String,
        source: String,
    ): Boolean {
        val t = STORY_PICTURES
        val now = DSL.currentOffsetDateTime()
        return dsl
            .insertInto(t, t.NAME, t.KIND, t.STORAGE_KEY, t.SOURCE_URL, t.CREATED_AT, t.UPDATED_AT)
            .select(
                DSL
                    .select(DSL.value(name), DSL.value(kind.value), DSL.value(key), DSL.value(source), now, now)
                    .where(AssetTakedown.notTakenDown(kind.prefix)),
            ).onConflict(t.NAME, t.KIND)
            .doUpdate()
            .set(t.STORAGE_KEY, key)
            .set(t.SOURCE_URL, source)
            .set(t.UPDATED_AT, now)
            .where(t.TAKEN_DOWN.isFalse)
            .execute() == 1
    }

    companion object {
        private const val SOURCE = ClassImageUpload.RECORDED_SOURCE
    }
}

data class StoryPictureFailure(
    val name: String,
    val reason: StudentIconFailureReason,
    val message: String,
)

/** What one story picture fill did; [exitCode] as [EventPictureFillResult]'s. */
data class StoryPictureFillResult(
    val filled: Int,
    val unchanged: Int,
    /** Pictures the code knows without an object in the store (never a failure). */
    val noSource: Int,
    /** Pictures skipped because they are taken down. */
    val takenDown: Int,
    val failures: List<StoryPictureFailure>,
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
