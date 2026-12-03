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
 * The two kinds of boss pictures of the My tactics card (spec 11.1 "My tactics card boss
 * pictures"): [value] is the command's argument (`mollu boss-art insane|lobby-bg`), [prefix] the
 * kind's part of the asset store, [fillCommand] the server half.
 */
enum class BossArtKind(
    val value: String,
    val prefix: String,
    val fillCommand: String,
    val label: String,
) {
    /** The Insane illustration, one per boss: the card shows it for INSANE, TORMENT and LUNATIC. */
    INSANE("insane", AssetPrefixes.BOSS_INSANE, "fill-boss-insane", "Boss Insane art"),

    /** The lobby background, one per boss and terrain: the card shows it behind the illustration. */
    LOBBY_BG("lobby-bg", AssetPrefixes.BOSS_LOBBY_BG, "fill-boss-lobby-bg", "Boss lobby background"),
    ;

    /** Every picture of this kind the code knows. */
    val pictures: List<BossArtPicture>
        get() =
            when (this) {
                INSANE -> BossInsaneArt.entries.map { BossArtPicture(this, it.bossKey, null, it.sha256) }
                LOBBY_BG -> BossLobbyBackground.entries.map { BossArtPicture(this, it.bossKey, it.terrain, it.sha256) }
            }

    companion object {
        /** The largest picture accepted (as the banners: 1 MB; the largest measured about 420 KB). */
        val MAX_BYTES: DataSize = DataSize.ofMegabytes(1)

        fun of(value: String): BossArtKind? = entries.firstOrNull { it.value == value }
    }
}

/**
 * One boss picture: the boss, the terrain for a lobby background (null for the Insane art) and the
 * SHA-256 its file must have.
 *
 * - Insane art: the file `<boss key>.png`, the key `bosses/banner-insane/<boss key>-<hash>.png`.
 * - Lobby background: the file `<boss key>-<terrain>.png`, the key
 *   `bosses/lobby-bg/<boss key>/<terrain>-<hash>.png`.
 */
data class BossArtPicture(
    val kind: BossArtKind,
    val bossKey: String,
    val terrain: String?,
    val sha256: String,
) {
    /** The file at the top of the upload folder. */
    val fileName: String get() = if (terrain == null) "$bossKey.png" else "$bossKey-$terrain.png"

    /** The folder of the store the key goes in, and the name before the hash. */
    val prefix: String get() = folderOf(kind, bossKey)
    val code: String get() = terrain ?: bossKey

    fun key(bytes: ByteArray): String = AssetKeys.uiIcon(prefix, code, bytes)

    /** Whether [key] is a picture of exactly this boss (and terrain), with any hash. */
    fun isFile(key: String): Boolean = isFile(kind, bossKey, terrain, key)

    override fun toString(): String = if (terrain == null) bossKey else "$bossKey $terrain"

    companion object {
        fun folderOf(
            kind: BossArtKind,
            bossKey: String,
        ): String = if (kind == BossArtKind.LOBBY_BG) "${kind.prefix}$bossKey/" else kind.prefix

        /** As [BossArtPicture.isFile], for a boss (and terrain) the code may not know. */
        fun isFile(
            kind: BossArtKind,
            bossKey: String,
            terrain: String?,
            key: String,
        ): Boolean = AssetKeys.isUiIconFile(folderOf(kind, bossKey), terrain ?: bossKey, key)
    }
}

/**
 * The bosses' Insane illustrations (spec 11.1): the boss key and the SHA-256 of each file. The
 * nightmare train and a new boss have none; the card then shows the banner. The pictures themselves
 * are never in the repository.
 */
enum class BossInsaneArt(
    /** `bosses.key`. */
    val bossKey: String,
    /** The SHA-256 of the file: the upload and the fill refuse any other bytes. */
    val sha256: String,
) {
    BINAH("binah", "671ec39210d2d1a67896f9edc3eb08e43de047958dc848bb0b83dc518c0d0ed7"),
    CHESED("chesed", "384d88826ae4bfeffba14cc112c125d80365dedd157f0ab1e9cc2ba328cedce6"),
    SHIROKURO("shirokuro", "6ffc9961b37e88e23870a062d1762adfabcb287aba8c000d5000dcca086e8449"),
    HIERONYMUS("hieronymus", "51f0102517eb31a5d993b626f0d5b823ccd8d273c54cc310f715be5124e7630f"),
    KAITEN("kaiten", "170687ccf40431940172ef9670762be70f2604a39402ed3a89dbd0cb9adc8766"),
    PERORODZILLA("perorodzilla", "2428404769deb8dd43af598548ac97a6ead4bdc551d112c336fddd1060bdba73"),
    HOD("hod", "374b8b86d12cd9b480ce8f40d877f7de501457e215c21e9586976cc65e9a7c25"),
    GOZ("goz", "4e4a4721dab1208395ff47ab50cac421509774f84adf7313279010aa5902ba85"),
    GREGORIUS("gregorius", "6e7ba35e0305006f45fca91f1bd9e4562b37691ec7c92a0a510ddf43c0e9e9c6"),
    HOVERCRAFT("hovercraft", "16cfc788269299287a45c2a661f74369ec15b62d3f579acac23e6f36931717a1"),
    KUROKAGE("kurokage", "997994a9f494caf372eef47ed0bbc3e0943fec03c03f8fd3fabd6cd2e5c82051"),
    GEBURAH("geburah", "c0ad82e466d0ef67019ec309c2c6c13a3d1421f14797c491f7127887d8581926"),
    YESOD("yesod", "45fc2e698a8ab9b6c28289b986c56839ba33c7bd2414b6137c3c6c94c4a87b82"),
    DRUMBARKA("drumbarka", "c1cf065e86b4d6034070ccbc1a067ad63f61d435157c4f7ba9b5bd0b6ef506fc"),
}

/**
 * The bosses' lobby backgrounds (spec 11.1): one per boss and terrain of its list, with the
 * SHA-256 of each file. A tactic whose terrain has none (the nightmare train, a new boss) gets the
 * card's CSS gradient. The pictures themselves are never in the repository.
 */
enum class BossLobbyBackground(
    /** `bosses.key`. */
    val bossKey: String,
    /** The terrain code (`street`, `outdoor`, `indoor`). */
    val terrain: String,
    /** The SHA-256 of the file: the upload and the fill refuse any other bytes. */
    val sha256: String,
) {
    BINAH_OUTDOOR("binah", "outdoor", "22751749c3f7f44e3efe4e217e47da37030c5ad3e0def45bc545338c605a6cf3"),
    BINAH_STREET("binah", "street", "be2e52e5e113c410dab4c701017b6d74e4a19ee497257af7ed1644d070e3c002"),
    CHESED_INDOOR("chesed", "indoor", "b1b866ac109ca7bab262d09e2d8dc6848cdef1cfd21b6cd09d9a0db245b625d5"),
    CHESED_OUTDOOR("chesed", "outdoor", "2cb4536bef25c2f51632d11095d7815131e2f614a748cf0263ad6485c12c95e4"),
    SHIROKURO_STREET("shirokuro", "street", "7252ee854c6774a332e3d5d64b91c1526c44660827c0b3f5229748fdd4086a0c"),
    SHIROKURO_INDOOR("shirokuro", "indoor", "bf0e9fc6fde3add9c2ca6aba598fbd6446104ff6f5b3810ebf9cf7b05ce202b2"),
    HIERONYMUS_INDOOR("hieronymus", "indoor", "20ceadb3cd9e8a456b2889195d32263ff021f41c7b42b237fd298a3505d8f426"),
    HIERONYMUS_STREET("hieronymus", "street", "1f86fe41d4cd024f8b84dd33b80a26536e47bf7aafd80f6937f3436fca775484"),
    KAITEN_OUTDOOR("kaiten", "outdoor", "7b01feebdc10e2ab734c4808638eadfab8cf861ac6d7aecad006ddec0b97e644"),
    KAITEN_STREET("kaiten", "street", "2d3311871ed2168380f4d85a1029cc5cb0576f4de2418f76091b1750e516fdca"),
    PERORODZILLA_INDOOR("perorodzilla", "indoor", "9e98ee594a2a68dff97a8460bbfb82f6ef30df47285c6824981bd8ad698e6b65"),
    PERORODZILLA_OUTDOOR("perorodzilla", "outdoor", "9d637db7fe34246683421f764c9c57e93a37ea201146c51b31c1e8743dbdd4da"),
    HOD_STREET("hod", "street", "a21043287d8363b3baed4f8e87fda48e270f6f0fa62d437d42a8efefb61e845c"),
    HOD_INDOOR("hod", "indoor", "e8b2aa32771cc6e87054ccf1979e8d8c77bcd211d8f3c34c6b5507e5b645ca9a"),
    GOZ_INDOOR("goz", "indoor", "ceaf2c95a53451f8988252ef4a214f57f1cb5356453c2839c78ca45c8c56d5a5"),
    GOZ_OUTDOOR("goz", "outdoor", "9f6c4f7125ca977ae36dc599e686c8546320a20712568d63db819254bc56b96d"),
    GREGORIUS_INDOOR("gregorius", "indoor", "d0635fc6ef750012bd89a37a0eb4a8e3349140f22938928e231ea1233b7f7eff"),
    HOVERCRAFT_OUTDOOR("hovercraft", "outdoor", "45e9b350781d8b06d45da77fdcc3b49e8f3562dbf1b74c9fc9663a7f190b8917"),
    KUROKAGE_STREET("kurokage", "street", "8238484bf6a50c8a9ab26f7d977e1de1aee3720a3c56c15e46416d9077fa7347"),
    GEBURAH_OUTDOOR("geburah", "outdoor", "98112e4fff73e66fb9d20827e55605ea08a2903e4e935678b2adbdea00fd2ef3"),
    YESOD_STREET("yesod", "street", "a50378844ed0398424ead7c1988d15af6aec8c5e6174226eaa8c87ebc2a861bd"),
    DRUMBARKA_STREET("drumbarka", "street", "7d17db9890d57527ed6a013ed4c7a3007b1150023453b9fd89193fc211a8adf6"),
}

/**
 * The upload half of the My tactics card's boss pictures (spec 11.1): uploads every picture of one
 * [BossArtKind] from a local folder into the asset store (`mollu boss-art insane|lobby-bg`). The
 * folder is outside the repository and outside the server; the server half (`fill-boss-insane`,
 * `fill-boss-lobby-bg`) then records the keys. No Spring context and no database.
 *
 * As [BossBannerUpload]: each picture is [BossArtPicture.fileName] at the top of the folder, must
 * have the SHA-256 in the code, be a PNG of at most 1 MB and hold no chunk but the picture and its
 * color information ([PngChunks]). A bad or missing file stops before anything is written. Its key
 * carries its content hash, so uploading again writes nothing new. Nothing is ever removed here.
 */
object BossArtUpload {
    private class Upload(
        val picture: BossArtPicture,
        val key: String,
        val bytes: ByteArray,
    )

    /**
     * Uploads [pictures] (by default every one of [kind]) from [folder] into [store] and returns the
     * exit code: 0 done, 1 nothing or not all could be uploaded. Every line goes to [out].
     */
    fun run(
        kind: BossArtKind,
        folder: Path,
        store: AssetStore,
        out: (String) -> Unit = ::println,
        pictures: List<BossArtPicture> = kind.pictures,
    ): Int {
        val label = "${kind.label} upload"
        val checked =
            pictures.map { picture ->
                val file = folder.resolve(picture.fileName)
                if (!file.isRegularFile()) {
                    out("$label failed: $file is missing (is $folder the right folder?)")
                    return EXIT_FAILED
                }
                val bytes =
                    try {
                        if (Files.size(file) > BossArtKind.MAX_BYTES.toBytes()) {
                            out("$label failed: $file is larger than ${BossArtKind.MAX_BYTES}")
                            return EXIT_FAILED
                        }
                        Files.readAllBytes(file)
                    } catch (e: IOException) {
                        out("$label failed: $file cannot be read: ${e.message}")
                        return EXIT_FAILED
                    }
                PngChunks.problem(bytes)?.let {
                    out("$label failed: $file $it")
                    return EXIT_FAILED
                }
                val hash = sha256(bytes)
                if (hash != picture.sha256) {
                    out("$label failed: $file was changed (SHA-256 $hash, expected ${picture.sha256})")
                    return EXIT_FAILED
                }
                Upload(picture, picture.key(bytes), bytes)
            }
        return try {
            if (store.isStopped()) {
                out("$label failed: the asset store ($store) holds a STOP file")
                return EXIT_FAILED
            }
            store.checkWritable(kind.prefix)
            val listed = store.list(kind.prefix).toSet()
            for (upload in checked) {
                val picture = upload.picture
                val same = upload.key in listed && store.read(upload.key)?.contentEquals(upload.bytes) == true
                if (same) {
                    out("$picture: ${upload.key} is already in $store")
                } else {
                    store.put(upload.key, upload.bytes, PNG)
                    out("$picture: uploaded ${upload.key} to $store")
                }
                val others = listed.filter { it != upload.key && picture.isFile(it) }
                if (others.isNotEmpty()) out("$picture: other objects stay and make the fill fail: $others")
            }
            out("$label finished. Now run ${kind.fillCommand} on the server (mollu boss-art-fill ${kind.value} here).")
            EXIT_OK
        } catch (e: AssetStoreException) {
            out("$label failed: asset store: ${e.message}")
            EXIT_FAILED
        }
    }

    /** `file:<folder>` or a bare folder. */
    fun folderOf(source: String): Path = Path.of(source.removePrefix("file:"))

    private fun sha256(bytes: ByteArray): String =
        HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes))

    const val EXIT_OK = 0
    const val EXIT_FAILED = 1
    private const val PNG = "image/png"
}

/**
 * `java -cp … mollu.archive.assets.BossArtUploadKt --kind=insane|lobby-bg --source=<folder>
 * [--store=<location>] [--region=<region>]`, through `mollu boss-art <kind> <source> [store]`. The
 * store is opened as for the class lettering ([ClassImageUpload.openStore]).
 */
fun main(args: Array<String>) {
    val options =
        args.associate { arg ->
            val (name, value) = arg.removePrefix("--").split('=', limit = 2).let { it[0] to it.getOrElse(1) { "" } }
            name to value
        }
    val unknown = options.keys - setOf("kind", "source", "store", "region")
    val kind = options["kind"]?.let { BossArtKind.of(it) }
    val source = options["source"]?.takeIf { it.isNotBlank() && it != "file:" }
    if (unknown.isNotEmpty() || kind == null || source == null) {
        System.err.println(
            "Usage: --kind=insane|lobby-bg --source=file:<local folder with <boss key>.png or " +
                "<boss key>-<terrain>.png files> [--store=file:storage/assets/|s3://<bucket>/] [--region=ap-northeast-2]",
        )
        exitProcess(BossArtUpload.EXIT_FAILED)
    }
    val code =
        try {
            val store =
                ClassImageUpload.openStore(
                    options["store"]?.takeIf { it.isNotBlank() } ?: "file:storage/assets/",
                    options["region"]?.takeIf { it.isNotBlank() } ?: "ap-northeast-2",
                )
            try {
                BossArtUpload.run(kind, BossArtUpload.folderOf(source), store)
            } finally {
                (store as? AutoCloseable)?.close()
            }
        } catch (e: IllegalArgumentException) {
            System.err.println("${kind.label} upload failed: ${e.message}")
            BossArtUpload.EXIT_FAILED
        } catch (e: AssetStoreException) {
            System.err.println("${kind.label} upload failed: asset store: ${e.message}")
            BossArtUpload.EXIT_FAILED
        }
    exitProcess(code)
}
