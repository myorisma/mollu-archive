package mollu.archive.assets

import mollu.archive.basedata.images.ImageFormat
import org.springframework.util.unit.DataSize
import java.nio.file.Path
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
 * - Insane art: the file `<boss key>.png`, the key `bosses/banner-insane/<boss key>-<hash>.webp`.
 * - Lobby background: the file `<boss key>-<terrain>.png`, the key
 *   `bosses/lobby-bg/<boss key>/<terrain>-<hash>.webp`.
 *
 * Both kinds are stored as WebP at the banners' setting ([convert], banner WebP plan 6); the hash is
 * the WebP's.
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

    fun key(bytes: ByteArray): String = AssetKeys.uiIcon(prefix, code, bytes, ImageFormat.WEBP.extension)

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
        ): Boolean =
            AssetKeys.isUiIconFile(folderOf(kind, bossKey), terrain ?: bossKey, key, ImageFormat.WEBP.extension)

        /** What the upload stores in place of the PNG file. */
        val convert: (ByteArray) -> ByteArray = EventMainPicture::banner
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
    BINAH("binah", "05888b0f2fa414a3e180adaae01d0b981dc3e762f1d115a87ec6ce104d089573"),
    CHESED("chesed", "6ee9e3f0a1329dd7c33bdfdd11e30859c7ce6867c735db21c459ebc521db154b"),
    SHIROKURO("shirokuro", "9d634c05e8931c8a53ad9ba45c0d24d5228c3ec6056a2f625f713f46febe3685"),
    HIERONYMUS("hieronymus", "7a1026bb73ed0ad3e89ae9466d62b04ba565f12f67df9bda0785eb9f27513325"),
    KAITEN("kaiten", "6de3ed54d1a2039c56acf6a69c585f67c4470255626bb57906fd3ad2bea34090"),
    PERORODZILLA("perorodzilla", "ee5bd6f0693b12956849cd752af2d42ea213ebd4913771f4ca3495e0c17546bd"),
    HOD("hod", "51ad9066b7dda6a365c0e96ab004ba19a748236987e9964b1de3e5e1cdd303df"),
    GOZ("goz", "8ef2901bc9718210b60df5d0dca607b6731cff6ecd87b8a84764708fec9d298a"),
    GREGORIUS("gregorius", "b74d8a2ab6af527a611d4d868ab92900c20627b740bc47f6bfd7aefb35c11113"),
    HOVERCRAFT("hovercraft", "ac04e54ff08b0cf08ae86cf1f14d989f83fdb207ac03557d8e1ecea388db8fdf"),
    KUROKAGE("kurokage", "44d0b2cfdd1593a3bd54a0cadbde4ff82aa5f0d4b40bf87452d7dbc982404d7f"),
    GEBURAH("geburah", "89e7196bb0655eca0b8690d3ffd03249ba920f626e0d487d594d06006e35edfc"),
    YESOD("yesod", "68f9f3090f82b0f1d90d69f24adf76f844c037eae2448e43ae2b073c23f06a07"),
    DRUMBARKA("drumbarka", "6cff2d52e834afae2ecde4dabba5ab346f480be7479bfd0e957bac9359f3472d"),
}

/**
 * The bosses' lobby backgrounds (spec 11.1): one per boss and terrain of its list, with the
 * SHA-256 of each file. The nightmare train has one (indoor) but no Insane illustration. A tactic
 * whose terrain has none (a new boss) gets the card's CSS gradient. The pictures themselves are never in the repository.
 */
enum class BossLobbyBackground(
    /** `bosses.key`. */
    val bossKey: String,
    /** The terrain code (`street`, `outdoor`, `indoor`). */
    val terrain: String,
    /** The SHA-256 of the file: the upload and the fill refuse any other bytes. */
    val sha256: String,
) {
    BINAH_OUTDOOR("binah", "outdoor", "c1adaa5d26bf6b11fd26d026236f26f0df15e709aa4e3e4633342df82879e4b0"),
    BINAH_STREET("binah", "street", "50f2ba6188b763cfe0f684d41b3048ccb481cf5cdaab19931de2a9234d2f3050"),
    CHESED_INDOOR("chesed", "indoor", "ef10eeae5279d78cf5a5819140460f9a3ff2a9245c2c0583b1881e224421c866"),
    CHESED_OUTDOOR("chesed", "outdoor", "6ae06550374aa693afe30d5cde062c6d8a60dfcbca608cf99388c13f6b6f1dfc"),
    SHIROKURO_STREET("shirokuro", "street", "d7f37395be54da0b13a2b2800891d2cfd402721242c4bb0b94212e6cb64bc5d2"),
    SHIROKURO_INDOOR("shirokuro", "indoor", "1134ce8b8df49f505f89bf0a79d004b2d45bedb48018d4cff2225e295e89dbb5"),
    HIERONYMUS_INDOOR("hieronymus", "indoor", "a10426cbc0f6838e7881a745aaba5b2a06d7fb11b8e304a2d35e6ece1933bd9c"),
    HIERONYMUS_STREET("hieronymus", "street", "7a7dff9b68c87e8d5be45bcbc2033203909f1d6db04975629dd6b7ae80b35600"),
    KAITEN_OUTDOOR("kaiten", "outdoor", "bd825b349177d6d98c4a6deff26d57fb3f171856a28e9b608e2d59ddccd3b266"),
    KAITEN_STREET("kaiten", "street", "539a5b0d346a06ddeeb8e543a78be05e62921f9ba2f5ab9485c6bb835a6b93ad"),
    PERORODZILLA_INDOOR("perorodzilla", "indoor", "547233c44716c8cea22d0e453ec91bf87115d968b6ad7b62232a0fb088ebc8aa"),
    PERORODZILLA_OUTDOOR("perorodzilla", "outdoor", "44a3683e99e61924454f995916b5c5656598b20331677c7927e8824916905975"),
    HOD_STREET("hod", "street", "5936ac994a2e8db1fba4841b9ff18bc807285ecd998d9451d62bf2c5f4363c01"),
    HOD_INDOOR("hod", "indoor", "f3b10d4d092e923a08ce536fc03afbf6b700086a57415ffbb02afc75e522a9e6"),
    GOZ_INDOOR("goz", "indoor", "67f97dd1eee1d848a4e2081e53b0e65c405256c0eb26648270e2a4e1362a6b44"),
    GOZ_OUTDOOR("goz", "outdoor", "7338d74a480094ff50dd692b53d77b825045e01525aff8fe5413c1c48a1a601f"),
    GREGORIUS_INDOOR("gregorius", "indoor", "389d0aea7e9c6692e42965dfa1a815b6fcb08984f74b8a95fb143fc12a4a3282"),
    HOVERCRAFT_OUTDOOR("hovercraft", "outdoor", "2e614fe06706b1f2f76baf543cfd23158174171a501b1c005cfd66014f4c68ac"),
    KUROKAGE_STREET("kurokage", "street", "393183ba4943939d920f16bc6f4db6bd3477423f782d900ff9aca1065dbd90ca"),
    GEBURAH_OUTDOOR("geburah", "outdoor", "1672197c32ff1d5d30f9aa879f166b9ab9c5ecc8d5d4840710c9c51e6fc29158"),
    YESOD_STREET("yesod", "street", "e58587da2290ae9ca44e14121b44d324207b095a8f4f52a633aa7d32d481d030"),
    DRUMBARKA_STREET("drumbarka", "street", "1ac060d6c37e1d220119749cb6b188d457b0db6a75daaefa97f084830220d634"),
    NIGHTMARE_INDOOR("nightmare", "indoor", "806f2e92d1e9c881beed6b4d488d9c2cee68eae71330d4c2132e0c5b927eb7a2"),
}

/**
 * The upload half of the My tactics card's boss pictures (spec 11.1): uploads every picture of one
 * [BossArtKind] from a local folder into the asset store (`mollu boss-art insane|lobby-bg`). The
 * folder is outside the repository and outside the server; the server half (`fill-boss-insane`,
 * `fill-boss-lobby-bg`) then records the keys. No Spring context and no database.
 *
 * As [BossBannerUpload]: each picture is [BossArtPicture.fileName] at the top of the folder, must
 * be a PNG of at most 1 MB and hold no chunk but the picture and its color information ([PngChunks]),
 * and the WebP made of it must have the SHA-256 in the code. A bad or missing file stops before
 * anything is written. Its key carries its content hash, so uploading again writes nothing new.
 * Nothing is ever removed here.
 */
object BossArtUpload {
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
    ): Int =
        PictureUpload.run(
            "${kind.label} upload",
            kind.prefix,
            BossArtKind.MAX_BYTES,
            pictures.map {
                UploadPicture(
                    it.toString(),
                    it.fileName,
                    it.sha256,
                    it::key,
                    it::isFile,
                    convert = BossArtPicture.convert,
                    stored = ImageFormat.WEBP,
                )
            },
            folder,
            store,
            out,
            "Now run ${kind.fillCommand} on the server (mollu boss-art-fill ${kind.value} here).",
        )
}

/**
 * `java -cp … mollu.archive.assets.BossArtUploadKt --kind=insane|lobby-bg --source=<folder>
 * [--store=<location>] [--region=<region>]`, through `mollu boss-art <kind> <source> [store]`. The
 * store is opened as for the class lettering ([PictureUpload.openStore]).
 */
fun main(args: Array<String>) {
    val options = PictureUpload.options(args)
    val unknown = options.keys - setOf("kind", "source", "store", "region")
    val kind = options["kind"]?.let { BossArtKind.of(it) }
    val source = options["source"]?.takeIf { it.isNotBlank() && it != "file:" }
    if (unknown.isNotEmpty() || kind == null || source == null) {
        System.err.println(
            "Usage: --kind=insane|lobby-bg --source=file:<local folder with <boss key>.png or " +
                "<boss key>-<terrain>.png files> [--store=file:storage/assets/|s3://<bucket>/] [--region=ap-northeast-2]",
        )
        exitProcess(PictureUpload.EXIT_FAILED)
    }
    PictureUpload.exit(options, "${kind.label} upload failed") {
        BossArtUpload.run(kind, PictureUpload.folderOf(source), it)
    }
}
