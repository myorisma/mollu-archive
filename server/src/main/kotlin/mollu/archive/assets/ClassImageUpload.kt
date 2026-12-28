package mollu.archive.assets

import mollu.archive.basedata.images.ImageFormat
import java.nio.file.Path
import kotlin.system.exitProcess

/**
 * The upload half of the class lettering (step 11d, spec 11.1): uploads the two pictures from a
 * local folder into the asset store under `ui/class/` (`mollu class-images`). The folder is
 * outside the repository and outside the server; the server half (`fill-class-images`) then
 * records the keys. No Spring context and no database: only the files and the store.
 *
 * Each picture is `<code>.png` at the top of the folder (`striker.png`, `special.png`). It must
 * have the SHA-256 in the code ([ClassImage.sha256]), be a PNG of at most 64 KB and hold no chunk
 * but the picture and its color information ([PngChunks]). Its key is content-hashed like every
 * asset key ([AssetKeys.uiIcon]), so uploading again writes nothing new. Nothing is ever removed
 * here.
 *
 * The game UI pictures of the formation card and the undo buttons (spec 11.1, direction.md 27) go
 * the same way under `ui/sprite/` (`--kind=sprite`, `mollu ui-sprites`, [SpriteImage]); their
 * server half is `fill-ui-sprites`. The 준비 중 clip (spec 11.1) goes the same way under
 * `ui/coming-soon/` as `soon-video.mp4` (`--kind=coming-soon`, `mollu coming-soon`), filled by
 * `fill-ui-sprites` too, and the 미래시 pickup zone's "Pick Up!" and "New" under `ui/gacha/`
 * (`--kind=gacha`, `mollu ui-gacha`), and the three gift-grade faces under `ui/gift-grade/`
 * (`--kind=gift-grade`, `mollu ui-gift-grade`), the six terrain aptitude faces under
 * `ui/icons/terrain-aptitude/` (`--kind=terrain-aptitude`, `mollu ui-terrain-aptitude`), and the official
 * X and YouTube marks under `brand/` (`--kind=brand`, `mollu brand-marks`).
 */
object ClassImageUpload {
    /** One picture to upload: the row's code and the SHA-256 its file must have. */
    data class Picture(
        val code: String,
        val sha256: String,
        val format: ImageFormat = ImageFormat.PNG,
    )

    val PICTURES: List<Picture> = ClassImage.entries.map { Picture(it.code, it.sha256) }

    /** The game UI pictures of the formation card and the undo buttons ([UiIconKind.SPRITE]). */
    val SPRITES: List<Picture> = spritesUnder(AssetPrefixes.UI_SPRITE)

    /** The 준비 중 files pinned in the code ([UiIconKind.COMING_SOON]): the clip, for now. */
    val COMING_SOON: List<Picture> = spritesUnder(AssetPrefixes.UI_COMING_SOON)

    /** The 미래시 pickup zone's "Pick Up!" and "New", and 내 모집 기록's 초회 ([UiIconKind.GACHA]). */
    val GACHA: List<Picture> = spritesUnder(AssetPrefixes.UI_GACHA)

    /** The three gift-grade faces ([UiIconKind.GIFT_GRADE]). */
    val GIFT_GRADE: List<Picture> = spritesUnder(AssetPrefixes.UI_GIFT_GRADE)

    /** The six terrain aptitude faces ([UiIconKind.TERRAIN_APTITUDE]). */
    val TERRAIN_APTITUDE: List<Picture> = spritesUnder(AssetPrefixes.UI_TERRAIN_APTITUDE)

    /** The official X and YouTube marks ([UiIconKind.BRAND]). */
    val BRAND: List<Picture> = spritesUnder(AssetPrefixes.BRAND)

    private fun spritesUnder(prefix: String): List<Picture> =
        SpriteImage.entries.filter { it.prefix == prefix }.map { Picture(it.code, it.sha256, it.format) }

    /** The pictures a run of [kind] uploads: the class lettering or the UI sprites. */
    fun picturesOf(kind: UiIconKind): List<Picture> =
        when (kind) {
            UiIconKind.CLASS -> PICTURES
            UiIconKind.SPRITE -> SPRITES
            UiIconKind.COMING_SOON -> COMING_SOON
            UiIconKind.GACHA -> GACHA
            UiIconKind.GIFT_GRADE -> GIFT_GRADE
            UiIconKind.TERRAIN_APTITUDE -> TERRAIN_APTITUDE
            UiIconKind.BRAND -> BRAND
            else -> throw IllegalArgumentException("${kind.value} pictures are copied, not uploaded")
        }

    /** The words that start each line of a run of [kind]. */
    private fun labelOf(kind: UiIconKind): String =
        when (kind) {
            UiIconKind.SPRITE -> SPRITE_LABEL
            UiIconKind.COMING_SOON -> COMING_SOON_LABEL
            UiIconKind.GACHA -> GACHA_LABEL
            UiIconKind.GIFT_GRADE -> GIFT_GRADE_LABEL
            UiIconKind.TERRAIN_APTITUDE -> TERRAIN_APTITUDE_LABEL
            UiIconKind.BRAND -> BRAND_LABEL
            else -> CLASS_LABEL
        }

    /** The server command that records what a run of [kind] uploaded: the sprite fill also takes the clip. */
    fun fillCommandOf(kind: UiIconKind): String = if (kind == UiIconKind.CLASS) CLASS_FILL else SPRITE_FILL

    /**
     * What the fills write as the source of an uploaded picture (`ui_icons.source_url` and
     * `copied_from`, `bosses.banner_source_url` and `banner_copied_from`).
     */
    const val RECORDED_SOURCE = "upload"

    /** The file of a picture or banner in the local folder: `<name>.png` (or the [format]'s ending) at its top. */
    fun fileName(
        name: String,
        format: ImageFormat = ImageFormat.PNG,
    ): String = "$name.${format.extension}"

    /**
     * Uploads [pictures] from [folder] into [store] under the prefix of [kind] and returns the exit
     * code: 0 done, 1 nothing or not all could be uploaded. Every line goes to [out]. A bad file
     * stops before anything is written, so a run either uploads every picture or none.
     */
    fun run(
        folder: Path,
        store: AssetStore,
        out: (String) -> Unit = ::println,
        pictures: List<Picture> = PICTURES,
        kind: UiIconKind = UiIconKind.CLASS,
    ): Int {
        val prefix = kind.prefix
        val local = if (kind == UiIconKind.CLASS) "class-images-fill" else "ui-sprites-fill"
        return PictureUpload.run(
            labelOf(kind),
            prefix,
            kind.maxBytes,
            pictures.map { picture ->
                UploadPicture(
                    picture.code,
                    fileName(picture.code, picture.format),
                    picture.sha256,
                    { AssetKeys.uiIcon(prefix, picture.code, it, picture.format.extension) },
                    { AssetKeys.isUiIconFile(prefix, picture.code, it, picture.format.extension) },
                    picture.format,
                )
            },
            folder,
            store,
            out,
            "Now run ${fillCommandOf(kind)} on the server (mollu $local here).",
        )
    }

    private const val CLASS_LABEL = "Class image upload"
    private const val SPRITE_LABEL = "UI sprite upload"
    private const val COMING_SOON_LABEL = "Coming-soon clip upload"
    private const val GACHA_LABEL = "Gacha picture upload"
    private const val GIFT_GRADE_LABEL = "Gift-grade face upload"
    private const val TERRAIN_APTITUDE_LABEL = "Terrain aptitude face upload"
    private const val BRAND_LABEL = "Brand mark upload"
    private const val CLASS_FILL = "fill-class-images"
    private const val SPRITE_FILL = "fill-ui-sprites"
}

/**
 * `java -cp … mollu.archive.assets.ClassImageUploadKt --folder=<folder>
 * [--kind=class|sprite|coming-soon|gacha|gift-grade|terrain-aptitude|brand]
 * [--store=<location>] [--region=<region>]`, through `mollu class-images <folder> [store]`,
 * `mollu ui-sprites <folder> [store]`, `mollu coming-soon <folder> [store]`, `mollu ui-gacha <folder> [store]`
 * `mollu ui-gift-grade <folder> [store]`, `mollu ui-terrain-aptitude <folder> [store]` and `mollu brand-marks <folder> [store]`.
 */
fun main(args: Array<String>) {
    val options = PictureUpload.options(args)
    val unknown = options.keys - setOf("folder", "kind", "store", "region")
    val folder = options["folder"]?.takeIf { it.isNotBlank() }
    val kind =
        when (options["kind"]?.takeIf { it.isNotBlank() } ?: UiIconKind.CLASS.value) {
            UiIconKind.CLASS.value -> UiIconKind.CLASS
            UiIconKind.SPRITE.value -> UiIconKind.SPRITE
            UiIconKind.COMING_SOON.value -> UiIconKind.COMING_SOON
            UiIconKind.GACHA.value -> UiIconKind.GACHA
            UiIconKind.GIFT_GRADE.value -> UiIconKind.GIFT_GRADE
            UiIconKind.TERRAIN_APTITUDE.value -> UiIconKind.TERRAIN_APTITUDE
            UiIconKind.BRAND.value -> UiIconKind.BRAND
            else -> null
        }
    if (unknown.isNotEmpty() || folder == null || kind == null) {
        System.err.println(
            "Usage: --folder=<local folder with a <code>.png per picture> " +
                "[--kind=class|sprite|coming-soon|gacha|gift-grade|terrain-aptitude|brand] " +
                "[--store=file:storage/assets/|s3://<bucket>/] [--region=ap-northeast-2]",
        )
        exitProcess(PictureUpload.EXIT_FAILED)
    }
    PictureUpload.exit(options, "Upload failed") {
        ClassImageUpload.run(Path.of(folder), it, pictures = ClassImageUpload.picturesOf(kind), kind = kind)
    }
}
