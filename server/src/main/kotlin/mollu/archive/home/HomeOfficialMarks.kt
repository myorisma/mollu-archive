package mollu.archive.home

import mollu.archive.assets.AssetTakedown
import mollu.archive.assets.AssetsProperties
import mollu.archive.assets.UiIconKind
import mollu.archive.jooq.tables.references.UI_ICONS
import org.jooq.DSLContext

/**
 * The addresses of the official X and YouTube marks of the home's 공식 링크 (spec 8 `officialMarks`,
 * 11.1, design standard 74.2). Always present; each is null on its own while its file is not in the
 * store or its row is taken down, and all are null while an `assets_taken_down` flag covers `brand/`.
 * The screen shows a text link for each null one.
 */
data class HomeOfficialMarks(
    /** The black X logo, for the light theme. */
    val xBlackUrl: String?,
    /** The white X logo, for the dark theme. */
    val xWhiteUrl: String?,
    /** The red YouTube icon. */
    val youtubeUrl: String?,
)

/** Reads the `ui_icons` rows of kind `brand` and the `brand/` takedown flag, per request. */
internal fun officialMarks(
    dsl: DSLContext,
    assets: AssetsProperties,
): HomeOfficialMarks {
    val kind = UiIconKind.BRAND
    if (AssetTakedown.isTakenDown(dsl, kind.prefix)) return HomeOfficialMarks(null, null, null)
    val urls =
        dsl
            .select(UI_ICONS.CODE, UI_ICONS.STORAGE_KEY)
            .from(UI_ICONS)
            .where(UI_ICONS.KIND.eq(kind.value), UI_ICONS.TAKEN_DOWN.isFalse)
            .fetch()
            .associate { it.value1()!! to assets.urlOf(it.value2()) }
    return HomeOfficialMarks(urls["x-black"], urls["x-white"], urls["youtube"])
}
