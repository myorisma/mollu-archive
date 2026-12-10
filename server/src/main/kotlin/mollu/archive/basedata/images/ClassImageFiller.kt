package mollu.archive.basedata.images

import mollu.archive.assets.AssetKeys
import mollu.archive.assets.AssetStore
import mollu.archive.assets.AssetStores
import mollu.archive.assets.AssetTakedown
import mollu.archive.assets.AssetsProperties
import mollu.archive.assets.ClassImageUpload
import mollu.archive.assets.UiIconKind
import mollu.archive.jooq.tables.references.UI_ICONS
import org.jooq.DSLContext
import org.slf4j.LoggerFactory
import org.springframework.stereotype.Service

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
 *
 * With [UiIconKind.SPRITE] it is the `fill-ui-sprites` command: the same steps for the game UI
 * pictures of the formation card and the undo buttons under `ui/sprite/` (spec 11.1,
 * direction.md 27).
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
        kind: UiIconKind = UiIconKind.CLASS,
    ): UiIconCopyResult {
        val prefix = kind.prefix
        val label = if (kind == UiIconKind.SPRITE) SPRITE_LABEL else LABEL
        val run =
            fillPictures(
                dsl,
                log,
                label,
                prefix,
                UiIconKind.MAX_BYTES,
                "${kind.value} pictures are taken down (an operation_flags ${AssetTakedown.FLAG} row covers $prefix)",
                "picture",
                "row",
                { store ?: AssetStores.open(assets) },
                { listed ->
                    pictures.map { image ->
                        val row =
                            dsl
                                .selectFrom(UI_ICONS)
                                .where(UI_ICONS.KIND.eq(kind.value), UI_ICONS.CODE.eq(image.code))
                                .fetchSingle()
                        FillPlace(
                            image.code,
                            listed.filter { AssetKeys.isUiIconFile(prefix, image.code, it) },
                            image.sha256,
                            row.storageKey,
                            row.sourceUrl,
                            row.copiedFrom,
                            row.takenDown!!,
                            { key -> record(kind, image.code, key) },
                            { reason, message -> UiIconFailure(kind, image.code, reason, message) },
                        )
                    }
                },
                { log.info("{}: no {}{}-<hash>.png in the store yet", label, prefix, it.name) },
            )
        val result =
            UiIconCopyResult(run.filled, run.unchanged, run.noSource, run.takenDown, run.failures, 0, 0, run.error)
        logResult(label, result, log)
        return result
    }

    private fun record(
        kind: UiIconKind,
        code: String,
        key: String,
    ): Boolean =
        dsl
            .update(UI_ICONS)
            .set(UI_ICONS.STORAGE_KEY, key)
            .set(UI_ICONS.SOURCE_URL, SOURCE)
            .set(UI_ICONS.COPIED_FROM, SOURCE)
            .where(UI_ICONS.KIND.eq(kind.value), UI_ICONS.CODE.eq(code))
            .and(UI_ICONS.TAKEN_DOWN.isFalse)
            .and(AssetTakedown.notTakenDown(kind.prefix))
            .execute() == 1

    companion object {
        const val LABEL = "Class image fill"
        const val SPRITE_LABEL = "UI sprite fill"
        private const val SOURCE = ClassImageUpload.RECORDED_SOURCE
    }
}
