package mollu.archive.assets

import mollu.archive.basedata.images.ImageFormat
import org.springframework.util.unit.DataSize
import java.nio.file.Path
import kotlin.system.exitProcess

/**
 * The boss banners (step 11e, spec 11.1): the boss key and the SHA-256 of each stored banner, the
 * WebP the upload ([BossBannerUpload]) makes from `<boss key>.png` in the local folder
 * ([EventMainPicture.banner]; banner WebP plan). A boss
 * that is not listed here (a new boss) shows its name alone. The pictures
 * themselves are never in the repository.
 */
enum class BossBanner(
    /** `bosses.key`. */
    val bossKey: String,
    /** The SHA-256 of the WebP: the upload and the fill refuse any other bytes. */
    val sha256: String,
) {
    BINAH("binah", "7397a68ecb907ee3f3ea9983c7533da4c8fc102113905850f64c80ebc10293f3"),
    CHESED("chesed", "81a85f1e15859e322799ccdc86ba9f1e1f72b4c015039de4c6548e2286a05c7e"),
    SHIROKURO("shirokuro", "bd555754237365cd0d5440b1cdeb9dbee653bb98aa24d238ed10808ed97debb5"),
    HIERONYMUS("hieronymus", "906abf5e5a807d49020d9bef6febf0c2c116ffe157e6e3c98c9e263111739f86"),
    KAITEN("kaiten", "834da1a24b2c5d7e039b4df01b0b9e75a3e7261b58f34cf2f6e716c803464482"),
    PERORODZILLA("perorodzilla", "a0aab3fc9b641788dd54e5360436fd99db07a310b12419afc1759dba3f56db19"),
    HOD("hod", "2e4ba7c2223f42b4bc9515cc361743dff231275c8c7f0a83bc958457e6cd265e"),
    GOZ("goz", "8c106101cfc4f03200c816c6c96c37896141f8a7a6952c2d1bf132b98ea57293"),
    GREGORIUS("gregorius", "1e88a6ba86dba9283a4132968d46ba00ca4f273610a6f9fa48b0c593c13c377c"),
    HOVERCRAFT("hovercraft", "eab8c4f8e4ce875769d05e93616ce63f5b45ae77d71f70e79bbbc89530e27e35"),
    KUROKAGE("kurokage", "2f897431e1935a27747ff75a13a473b70ceccdda7c57cfd152c8e9c347af2eba"),
    GEBURAH("geburah", "656337f736b3cf25e820fa3c50988e4a057d17f81db17a751432ec157309020b"),
    YESOD("yesod", "f2a6819d7edd4d9cf2d1c3a375ebae0b2b30aa16b2125b31fe119eaa2d71b796"),
    DRUMBARKA("drumbarka", "d749e64ccd703ec71f1aa9096000264fbdd778d5912bcb9d1fcadfc776db61dd"),
    NIGHTMARE("nightmare", "f94e4b964c61e5931064c15d8ecc31524a3a6f7822b5c6575db962f41066051a"),
    ;

    companion object {
        /** The largest banner accepted (spec 10 step 11e: 1 MB; the largest measured about 400 KB). */
        val MAX_BYTES: DataSize = DataSize.ofMegabytes(1)
    }
}

/**
 * The upload half of the boss banners (step 11e, spec 11.1): uploads every [BossBanner] from a local
 * folder into the asset store under `bosses/banner/` (`mollu boss-banners`). The folder is outside
 * the repository and outside the server; the server half (`fill-boss-banners`) then records the
 * keys in `bosses`. No Spring context and no database.
 *
 * Like the class lettering ([ClassImageUpload]): each banner is `<boss key>.png` at the top of the
 * folder (`binah.png`). It must be a PNG of at most 1 MB that holds no chunk but the picture and its
 * color information ([PngChunks]); it is stored as WebP ([EventMainPicture.banner]), which must have
 * the SHA-256 in the code. Its key is `bosses/banner/{boss key}-<hash>.webp` ([AssetKeys.bossBanner]),
 * so uploading again writes nothing new. Nothing is ever removed here: the old `.png` stays.
 */
object BossBannerUpload {
    /** One banner to upload: the boss key and the SHA-256 its file must have. */
    data class Banner(
        val bossKey: String,
        val sha256: String,
    )

    val BANNERS: List<Banner> = BossBanner.entries.map { Banner(it.bossKey, it.sha256) }

    /**
     * Uploads [banners] from [folder] into [store] and returns the exit code: 0 done, 1 nothing or
     * not all could be uploaded. Every line goes to [out]. A bad file stops before anything is
     * written, so a run either uploads every banner or none.
     */
    fun run(
        folder: Path,
        store: AssetStore,
        out: (String) -> Unit = ::println,
        banners: List<Banner> = BANNERS,
    ): Int =
        PictureUpload.run(
            LABEL,
            AssetPrefixes.BOSS_BANNER,
            BossBanner.MAX_BYTES,
            banners.map { banner ->
                UploadPicture(
                    banner.bossKey,
                    ClassImageUpload.fileName(banner.bossKey),
                    banner.sha256,
                    { AssetKeys.bossBanner(banner.bossKey, it) },
                    { AssetKeys.isBossBannerFile(banner.bossKey, it) },
                    convert = EventMainPicture::banner,
                    stored = ImageFormat.WEBP,
                )
            },
            folder,
            store,
            out,
            "Now run fill-boss-banners on the server (mollu boss-banners-fill here).",
        )

    const val LABEL = "Boss banner upload"
}

/**
 * `java -cp … mollu.archive.assets.BossBannerUploadKt --folder=<folder> [--store=<location>]
 * [--region=<region>]`, through `mollu boss-banners <folder> [store]`. The store is opened as for
 * the class lettering ([PictureUpload.openStore]).
 */
fun main(args: Array<String>) {
    val options = PictureUpload.options(args)
    val unknown = options.keys - setOf("folder", "store", "region")
    val folder = options["folder"]?.takeIf { it.isNotBlank() }
    if (unknown.isNotEmpty() || folder == null) {
        System.err.println(
            "Usage: --folder=<local folder with <boss key>.png files> [--store=file:storage/assets/|s3://<bucket>/] " +
                "[--region=ap-northeast-2]",
        )
        exitProcess(PictureUpload.EXIT_FAILED)
    }
    PictureUpload.exit(options, "${BossBannerUpload.LABEL} failed") { BossBannerUpload.run(Path.of(folder), it) }
}
