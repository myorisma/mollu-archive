package mollu.archive.assets

import org.springframework.util.unit.DataSize
import java.io.IOException
import java.nio.file.Files
import java.nio.file.Path
import java.security.MessageDigest
import java.util.HexFormat
import kotlin.io.path.isRegularFile
import kotlin.system.exitProcess

/**
 * The boss banners (step 11e, spec 11.1): the boss key and the SHA-256 of each banner file. The
 * upload ([BossBannerUpload]) reads `<boss key>.png` from the local folder and checks it against
 * this SHA-256. A boss
 * that is not listed here (the nightmare train, a new boss) shows its name alone. The pictures
 * themselves are never in the repository.
 */
enum class BossBanner(
    /** `bosses.key`. */
    val bossKey: String,
    /** The SHA-256 of the file: the upload and the fill refuse any other bytes. */
    val sha256: String,
) {
    BINAH("binah", "5209db9e961dca83abfd53a963c2f2c3088876b4f8b1f13eca884b6796e1e0ac"),
    CHESED("chesed", "2be4374d4ad3e9cf467fa8cac23e0b4ba63fafc856a40e18094070191eb9d9ad"),
    SHIROKURO("shirokuro", "968dfa1e55ffb7763f2a3e293a6ad8dba42fafb82f183705b2a649d58693351b"),
    HIERONYMUS("hieronymus", "b8d4b21ffb227764507e525b212ff3ada45e91a1f76060727ed749e4ba3e421f"),
    KAITEN("kaiten", "535d5ec6464688ed66a060e44c157faac298772edd4ea12cd702a97580b1c1b8"),
    PERORODZILLA("perorodzilla", "92d6d4b79c1f8a20cf606ba92565eb83537306419b248062095b59b86d31bc42"),
    HOD("hod", "6862caa70966ada60c5bc7e11f510bb13950dbab028f96781bd5c19f665eafdc"),
    GOZ("goz", "e20a7fab239ba141ed098e474e778cf9f9a4bd9e0d69591dd83d323ab5bb7409"),
    GREGORIUS("gregorius", "b676078deeed0264b632f161d0f4c8c669d43c3a87dbf7d70f02b9ecb55984e6"),
    HOVERCRAFT("hovercraft", "db084e432af7fe3fe9f7f63cc262a8c2702f407d3311627ec25a1ab95e758ed5"),
    KUROKAGE("kurokage", "c10577bb4d1de835f9d5ccb653dfb387b8fd52c4420084c566f5a421f1c038f1"),
    GEBURAH("geburah", "f86ea9464db9d93525d45fc237fdd02b2e762457da059668cddcf286fdc29eb0"),
    YESOD("yesod", "ce30eae793cebbbdff82bc78edf8ba64afaa81a1eac722f5fa0f83068f5adcbc"),
    DRUMBARKA("drumbarka", "fd77018200f7e2651e5ab4c553d99d29c3dfccfbd58b40c991719da95adaced6"),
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
 * folder (`binah.png`). It must have the SHA-256 in the code, be a PNG of at most 1 MB and hold no
 * chunk but the picture and its color information ([PngChunks]). Its key is `bosses/banner/{boss key}-<hash>.png` ([AssetKeys.bossBanner]), so uploading again
 * writes nothing new. Nothing is ever removed here.
 */
object BossBannerUpload {
    /** One banner to upload: the boss key and the SHA-256 its file must have. */
    data class Banner(
        val bossKey: String,
        val sha256: String,
    )

    val BANNERS: List<Banner> = BossBanner.entries.map { Banner(it.bossKey, it.sha256) }

    private class Upload(
        val banner: Banner,
        val key: String,
        val bytes: ByteArray,
    )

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
    ): Int {
        val prefix = AssetPrefixes.BOSS_BANNER
        val checked =
            banners.map { banner ->
                val file = folder.resolve(ClassImageUpload.fileName(banner.bossKey))
                if (!file.isRegularFile()) {
                    out("$LABEL failed: $file is missing (is $folder the right folder?)")
                    return EXIT_FAILED
                }
                val bytes =
                    try {
                        if (Files.size(file) > BossBanner.MAX_BYTES.toBytes()) {
                            out("$LABEL failed: $file is larger than ${BossBanner.MAX_BYTES}")
                            return EXIT_FAILED
                        }
                        Files.readAllBytes(file)
                    } catch (e: IOException) {
                        out("$LABEL failed: $file cannot be read: ${e.message}")
                        return EXIT_FAILED
                    }
                PngChunks.problem(bytes)?.let {
                    out("$LABEL failed: $file $it")
                    return EXIT_FAILED
                }
                val hash = sha256(bytes)
                if (hash != banner.sha256) {
                    out("$LABEL failed: $file was changed (SHA-256 $hash, expected ${banner.sha256})")
                    return EXIT_FAILED
                }
                Upload(banner, AssetKeys.bossBanner(banner.bossKey, bytes), bytes)
            }
        return try {
            if (store.isStopped()) {
                out("$LABEL failed: the asset store ($store) holds a STOP file")
                return EXIT_FAILED
            }
            store.checkWritable(prefix)
            val listed = store.list(prefix).toSet()
            for (upload in checked) {
                val bossKey = upload.banner.bossKey
                val same =
                    upload.key in listed &&
                        store.read(upload.key)?.contentEquals(upload.bytes) == true
                if (same) {
                    out("$bossKey: ${upload.key} is already in $store")
                } else {
                    store.put(upload.key, upload.bytes, PNG)
                    out("$bossKey: uploaded ${upload.key} to $store")
                }
                val others = listed.filter { it != upload.key && AssetKeys.isBossBannerFile(bossKey, it) }
                if (others.isNotEmpty()) out("$bossKey: other objects stay and make the fill fail: $others")
            }
            out("$LABEL finished. Now run fill-boss-banners on the server (mollu boss-banners-fill here).")
            EXIT_OK
        } catch (e: AssetStoreException) {
            out("$LABEL failed: asset store: ${e.message}")
            EXIT_FAILED
        }
    }

    private fun sha256(bytes: ByteArray): String =
        HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes))

    const val LABEL = "Boss banner upload"
    const val EXIT_OK = 0
    const val EXIT_FAILED = 1
    private const val PNG = "image/png"
}

/**
 * `java -cp … mollu.archive.assets.BossBannerUploadKt --folder=<folder> [--store=<location>]
 * [--region=<region>]`, through `mollu boss-banners <folder> [store]`. The store is opened as for
 * the class lettering ([ClassImageUpload.openStore]).
 */
fun main(args: Array<String>) {
    val options =
        args.associate { arg ->
            val (name, value) = arg.removePrefix("--").split('=', limit = 2).let { it[0] to it.getOrElse(1) { "" } }
            name to value
        }
    val unknown = options.keys - setOf("folder", "store", "region")
    val folder = options["folder"]?.takeIf { it.isNotBlank() }
    if (unknown.isNotEmpty() || folder == null) {
        System.err.println(
            "Usage: --folder=<local folder with <boss key>.png files> [--store=file:storage/assets/|s3://<bucket>/] " +
                "[--region=ap-northeast-2]",
        )
        exitProcess(BossBannerUpload.EXIT_FAILED)
    }
    val code =
        try {
            val store =
                ClassImageUpload.openStore(
                    options["store"]?.takeIf { it.isNotBlank() } ?: "file:storage/assets/",
                    options["region"]?.takeIf { it.isNotBlank() } ?: "ap-northeast-2",
                )
            try {
                BossBannerUpload.run(Path.of(folder), store)
            } finally {
                (store as? AutoCloseable)?.close()
            }
        } catch (e: IllegalArgumentException) {
            System.err.println("${BossBannerUpload.LABEL} failed: ${e.message}")
            BossBannerUpload.EXIT_FAILED
        } catch (e: AssetStoreException) {
            System.err.println("${BossBannerUpload.LABEL} failed: asset store: ${e.message}")
            BossBannerUpload.EXIT_FAILED
        }
    exitProcess(code)
}
