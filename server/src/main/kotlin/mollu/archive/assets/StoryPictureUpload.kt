package mollu.archive.assets

import mollu.archive.basedata.images.ImageFormat
import org.springframework.util.unit.DataSize
import java.nio.file.Path
import kotlin.io.path.isRegularFile
import kotlin.system.exitProcess

/**
 * The kinds of story pictures (spec 6.2 `story_pictures`, 11.1 "Main story chapter key art"). [value]
 * is the command's argument (`mollu story-pictures main_chapter`) and the `kind` column, [prefix] the
 * kind's part of the asset store, [fillCommand] the server half.
 */
enum class StoryPictureKind(
    val value: String,
    val prefix: String,
    val fillCommand: String,
    val label: String,
) {
    /**
     * The home's main story chapter key art: the picture of the chapter's official notice, whole, as a
     * WebP at most 1600px wide ([EventMainPicture.webp], as the event key art). Its row's source is the
     * notice's address.
     */
    MAIN_CHAPTER(
        "main_chapter",
        AssetPrefixes.STORY_MAIN_CHAPTER,
        "fill-story-main-chapter",
        "Main story chapter key art",
    ),
    ;

    /** Every picture of this kind the code knows, by name. */
    val pictures: List<StoryPicture>
        get() =
            when (this) {
                MAIN_CHAPTER -> StoryPictureHashes.MAIN_CHAPTER
            }.map { (name, pin) -> StoryPicture(this, name, pin.sha256, pin.noticeUrl) }

    companion object {
        /** The largest stored WebP, as the event pictures. */
        val MAX_BYTES: DataSize = DataSize.ofMegabytes(1)

        /** The largest source file before its conversion, as the event key art. */
        val MAX_SOURCE_BYTES: DataSize = DataSize.ofMegabytes(16)

        fun of(value: String): StoryPictureKind? = entries.firstOrNull { it.value == value }
    }
}

/**
 * One story picture: its [name] (`<region>-p<part>-<volume slug>-c<chapter>[-first|-second]`, V61
 * `story_pictures_name_check`), the SHA-256 of the file the person uploads (the notice's picture
 * stripped of its metadata, PNG or JPEG; spec 11.1), and the notice's address. The file is
 * `<name>.png` or `<name>.jpg` at the top of the upload folder; the key is
 * `<the kind's prefix><name>-<first 12 hex digits of [sha256]>.webp`. The pin is the uploaded file's,
 * not the WebP's, so the fill checks the key's hash and the WebP's signature and size, not its bytes.
 */
data class StoryPicture(
    val kind: StoryPictureKind,
    val name: String,
    val sha256: String,
    val sourceUrl: String,
) {
    init {
        require(
            name.length <= MAX_NAME && NAME.matches(name),
        ) { "\"${name.take(MAX_NAME)}\" is not a chapter picture name" }
        require(SHA256.matches(sha256)) { "$name: the SHA-256 is not 64 hex digits" }
        require(sourceUrl.startsWith("https://")) { "$name: the notice address is not https" }
    }

    /** The stored WebP's key. */
    val key: String get() = "${kind.prefix}$name-${sha256.take(HASH_LENGTH)}.webp"

    /** Whether [key] is a picture of exactly this name and kind, with any hash. */
    fun isFile(key: String): Boolean = nameOf(kind, key) == name

    override fun toString(): String = name

    companion object {
        const val MAX_NAME = 100
        private const val HASH_LENGTH = 12

        /** `story_pictures_name_check` (V61; chapter 0, a prologue, from V90). */
        val NAME = Regex("^(kr|jp)-p[1-9][0-9]{0,2}-[a-z0-9]+(-[a-z0-9]+)*-c(0|[1-9][0-9]{0,2})(-first|-second)?$")
        private val SHA256 = Regex("^[0-9a-f]{64}$")
        private val KEY_NAME = Regex("^([a-z0-9-]+)-[0-9a-f]{$HASH_LENGTH}\\.webp$")

        /** The picture name a key under [kind]'s prefix carries, or null for any other key. */
        fun nameOf(
            kind: StoryPictureKind,
            key: String,
        ): String? {
            val rest = key.removePrefix(kind.prefix)
            if (rest.length == key.length) return null
            val name = KEY_NAME.matchEntire(rest)?.groupValues?.get(1) ?: return null
            return name.takeIf { NAME.matches(it) }
        }
    }
}

/**
 * The upload half of the story pictures (spec 11.1 "Main story chapter key art"): uploads every
 * picture of one [StoryPictureKind] from a local folder into the asset store (`mollu story-pictures
 * main_chapter`); the server half (`fill-story-main-chapter`) then records the keys. No Spring context
 * and no database. Each picture is `<name>.png` or `<name>.jpg` (not both), at most 16 MB, holds no
 * metadata ([PngChunks], [JpegSegments]) and has the SHA-256 in the code; it is then scaled and
 * encoded as the event key art ([EventMainPicture.webp]), and the WebP must be at most 1 MB. A bad or
 * missing file stops before anything is written. Nothing is ever removed here.
 */
object StoryPictureUpload {
    /**
     * Uploads [pictures] (by default every one of [kind]) from [folder] into [store] and returns the
     * exit code: 0 done, 1 nothing or not all could be uploaded. Every line goes to [out].
     */
    fun run(
        kind: StoryPictureKind,
        folder: Path,
        store: AssetStore,
        out: (String) -> Unit = ::println,
        pictures: List<StoryPicture> = kind.pictures,
    ): Int {
        val label = "${kind.label} upload"
        val uploads =
            pictures.map { picture ->
                val png = "${picture.name}.png"
                val jpg = "${picture.name}.jpg"
                val hasPng = folder.resolve(png).isRegularFile()
                val hasJpg = folder.resolve(jpg).isRegularFile()
                val format =
                    when {
                        hasPng && hasJpg -> {
                            out("$label failed: ${folder.resolve(png)} and $jpg are both there (keep one)")
                            return PictureUpload.EXIT_FAILED
                        }

                        hasPng -> {
                            ImageFormat.PNG
                        }

                        hasJpg -> {
                            ImageFormat.JPEG
                        }

                        else -> {
                            out(
                                "$label failed: ${folder.resolve(
                                    png,
                                )} or $jpg is missing (is $folder the right folder?)",
                            )
                            return PictureUpload.EXIT_FAILED
                        }
                    }
                UploadPicture(
                    picture.toString(),
                    if (format == ImageFormat.PNG) png else jpg,
                    picture.sha256,
                    { picture.key },
                    picture::isFile,
                    format = format,
                    convert = EventMainPicture::webp,
                    stored = ImageFormat.WEBP,
                    check = if (format == ImageFormat.JPEG) JpegSegments::problem else null,
                    pinsSource = true,
                )
            }
        return PictureUpload.run(
            label,
            kind.prefix,
            StoryPictureKind.MAX_SOURCE_BYTES,
            uploads,
            folder,
            store,
            out,
            "Now run ${kind.fillCommand} on the server (mollu-${kind.fillCommand} unit).",
            StoryPictureKind.MAX_BYTES,
        )
    }
}

/**
 * `java -cp … mollu.archive.assets.StoryPictureUploadKt --kind=main_chapter --source=<folder>
 * [--store=<location>] [--region=<region>]`, through `mollu story-pictures <kind> <folder> [store]`.
 */
fun main(args: Array<String>) {
    val options = PictureUpload.options(args)
    val unknown = options.keys - setOf("kind", "source", "store", "region")
    val kind = options["kind"]?.let { StoryPictureKind.of(it) }
    val source = options["source"]?.takeIf { it.isNotBlank() && it != "file:" }
    if (unknown.isNotEmpty() || kind == null || source == null) {
        System.err.println(
            "Usage: --kind=main_chapter --source=<local folder with <name>.png or <name>.jpg files> " +
                "[--store=file:storage/assets/|s3://<bucket>/] [--region=ap-northeast-2]",
        )
        exitProcess(PictureUpload.EXIT_FAILED)
    }
    PictureUpload.exit(options, "${kind.label} upload failed") {
        StoryPictureUpload.run(kind, PictureUpload.folderOf(source), it)
    }
}
