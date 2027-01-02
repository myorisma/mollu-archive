package mollu.archive.assets

import mollu.archive.basedata.images.ImageFormat
import java.nio.file.Path
import kotlin.system.exitProcess

/**
 * One 미래시 card picture (spec 11.1 v1.185): the kind, the name (a stem, a type code, an icon key or a
 * map key, lower case) and the SHA-256 its file must have. The file is `<name>.png` at the top of the
 * upload folder (the 제약해제결전 background `lobby-bg.webp`, the one WebP; the drill background
 * `ground.jpg`, the one JPEG), the key `<prefix><name>-<first 12 hex digits of SHA-256>.<png|webp|jpg>`.
 */
data class RaidPicture(
    val kind: RaidPictureKind,
    val name: String,
    val sha256: String,
) {
    init {
        require(NAME.matches(name)) { "name $name is not lower case letters, digits, _ and -" }
    }

    /**
     * What is stored: PNG, but WebP for the pre-cropped 제약해제결전 background and JPEG for the drill
     * background, stored as the file it is (design standard 52.3), lossless WebP for a main story
     * volume banner, lossy WebP with sharp YUV for a treasure picture and a tall boss picture, and lossy WebP for a 제약해제결전 boss
     * picture and a 전술 대회 map (banner WebP plan),
     * all converted from their PNG by the upload ([converted]).
     */
    val format: ImageFormat
        get() =
            when {
                kind == RaidPictureKind.MULTI_FLOOR_RAID && name == RaidPictureKind.LOBBY_BG -> ImageFormat.WEBP
                kind == RaidPictureKind.DRILL_ENEMY && name == RaidPictureKind.DRILL_GROUND -> ImageFormat.JPEG
                converted -> ImageFormat.WEBP
                else -> ImageFormat.PNG
            }

    /** Whether the upload converts the PNG file to WebP ([convert]). */
    val converted: Boolean get() = convert != null

    /** What the upload stores in place of the file; null: the file as it is. */
    val convert: ((ByteArray) -> ByteArray)?
        get() =
            when {
                kind == RaidPictureKind.MAIN_VOLUME -> EventMainPicture::lossless
                kind == RaidPictureKind.TREASURE -> EventMainPicture::icon
                kind == RaidPictureKind.BOSS_PORTRAIT -> EventMainPicture::icon
                kind == RaidPictureKind.MULTI_FLOOR_RAID && !isLobbyBg -> EventMainPicture::banner
                kind == RaidPictureKind.ARENA_MAP -> EventMainPicture::banner
                else -> null
            }

    private val isLobbyBg: Boolean get() = name == RaidPictureKind.LOBBY_BG

    /** The format of the file at the top of the upload folder. */
    val sourceFormat: ImageFormat get() = if (converted) ImageFormat.PNG else format

    /** The file at the top of the upload folder. */
    val fileName: String get() = "$name.${sourceFormat.extension}"

    fun key(bytes: ByteArray): String = AssetKeys.uiIcon(kind.prefix, name, bytes, format.extension)

    /** Whether [key] is a picture of exactly this kind and name, with any hash. */
    fun isFile(key: String): Boolean = AssetKeys.isUiIconFile(kind.prefix, name, key, format.extension)

    override fun toString(): String = "${kind.value} $name"

    companion object {
        private val NAME = Regex("[a-z0-9_-]{1,100}")
        private val KEY_NAME = Regex("^([a-z0-9_-]{1,100})-[0-9a-f]{12}\\.(png|webp|jpg)$")

        /** The name a key under [kind]'s prefix carries, or null for any other key. */
        fun nameOf(
            kind: RaidPictureKind,
            key: String,
        ): String? {
            val rest = key.removePrefix(kind.prefix)
            if (rest.length == key.length) return null
            return KEY_NAME.matchEntire(rest)?.groupValues?.get(1)
        }
    }
}

/**
 * The upload half of the 미래시 card pictures (spec 11.1 v1.185): uploads every picture of one
 * [RaidPictureKind] from a local folder into the asset store (`mollu raid-pictures <kind> <folder>`).
 * The folder is outside the repository and outside the server; the server half
 * (`fill-raid-pictures`) then records the keys. No Spring context and no database.
 *
 * As [EventPictureUpload]: each picture is [RaidPicture.fileName] at the top of the folder, must have
 * the SHA-256 in the code and be at most 1 MB; a PNG holds no chunk but the picture and its colour
 * information, the WebP background starts with `RIFF…WEBP`. A main story volume banner is checked as
 * such a PNG, then stored as lossless WebP ([EventMainPicture.lossless]), a 제약해제결전 boss picture as
 * lossy WebP ([EventMainPicture.banner]), a treasure picture and a tall boss picture as lossy WebP with
 * sharp YUV ([EventMainPicture.icon]); the SHA-256 in the code is the WebP's, which must be at most
 * 1 MB too. A bad or missing file stops before anything is written.
 * Nothing is ever removed here.
 */
object RaidPictureUpload {
    fun run(
        kind: RaidPictureKind,
        folder: Path,
        store: AssetStore,
        out: (String) -> Unit = ::println,
        pictures: List<RaidPicture> = kind.pictures,
    ): Int =
        PictureUpload.run(
            "${kind.label} upload",
            kind.prefix,
            RaidPictureKind.MAX_BYTES,
            pictures.map {
                UploadPicture(
                    it.toString(),
                    it.fileName,
                    it.sha256,
                    it::key,
                    it::isFile,
                    it.sourceFormat,
                    convert = it.convert,
                    stored = it.format,
                )
            },
            folder,
            store,
            out,
            "Now run fill-raid-pictures on the server (mollu raid-pictures-fill here).",
        )
}

/**
 * `java -cp … mollu.archive.assets.RaidPictureUploadKt --kind=<kind> --source=<folder>
 * [--store=<location>] [--region=<region>]`, through `mollu raid-pictures <kind> <folder> [store]`.
 */
fun main(args: Array<String>) {
    val options = PictureUpload.options(args)
    val unknown = options.keys - setOf("kind", "source", "store", "region")
    val kind = options["kind"]?.let { RaidPictureKind.of(it) }
    val source = options["source"]?.takeIf { it.isNotBlank() && it != "file:" }
    if (unknown.isNotEmpty() || kind == null || source == null) {
        System.err.println(
            "Usage: --kind=${RaidPictureKind.entries.joinToString("|") { it.value }} --source=<local folder with " +
                "<name>.png files> [--store=file:storage/assets/|s3://<bucket>/] [--region=ap-northeast-2]",
        )
        exitProcess(PictureUpload.EXIT_FAILED)
    }
    PictureUpload.exit(options, "${kind.label} upload failed") {
        RaidPictureUpload.run(kind, PictureUpload.folderOf(source), it)
    }
}
