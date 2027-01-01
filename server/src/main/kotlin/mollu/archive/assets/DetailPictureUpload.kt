package mollu.archive.assets

import mollu.archive.basedata.images.ImageFormat
import org.springframework.util.unit.DataSize
import java.nio.file.Path
import kotlin.system.exitProcess

/**
 * The kinds of `detail_pictures` (V57; Step 12 plan A8): the student detail's school emblems, weapon
 * pictures, skill icons, equipment icons, 애용품 pictures and gift icons, all PNG. [value] is the
 * `kind` column and the upload command's argument (`mollu detail-pictures <kind>`), [code] the
 * shape of the code the row is keyed by: the code SchaleDB uses, as it spells it.
 */
enum class DetailPictureKind(
    val value: String,
    val prefix: String,
    val label: String,
    val code: Regex,
) {
    /** A school emblem by SchaleDB's `School` code (`Abydos`). */
    SCHOOL("school", AssetPrefixes.UI_SCHOOL, "School emblem", Regex("[A-Za-z0-9]{1,32}")),

    /** A weapon picture by the student's `WeaponImg`. */
    WEAPON("weapon", AssetPrefixes.STUDENT_WEAPON, "Weapon picture", Regex("[A-Za-z0-9_]{1,100}")),

    /** A skill icon by the skill's `Icon`. */
    SKILL("skill", AssetPrefixes.STUDENT_SKILL_ICON, "Skill icon", Regex("[A-Za-z0-9_]{1,100}")),

    /** An equipment icon by category and tier: `<Category>_T<tier>` (`Hat_T1` … `Hat_T10`). */
    EQUIPMENT("equipment", AssetPrefixes.ITEM_EQUIPMENT, "Equipment icon", Regex("[A-Za-z]{1,32}_T(10|[1-9])")),

    /** An 애용품 picture by the ID of the student it belongs to (SchaleDB's `Gear` has no ID of its own). */
    GEAR("gear", AssetPrefixes.ITEM_GEAR, "애용품 picture", Regex("[1-9][0-9]{0,8}")),

    /** A gift icon by its SchaleDB item ID. */
    GIFT("gift", AssetPrefixes.ITEM_GIFT, "Gift icon", Regex("[1-9][0-9]{0,8}")),

    /** The reward pictures (spec 11.1 "Exception: reward item pictures"), by SchaleDB reward kind and id. */
    REWARD_ITEM("reward_item", AssetPrefixes.ITEM_REWARD + "item/", "Reward item picture", Regex("[1-9][0-9]{0,8}")),
    REWARD_EQUIPMENT(
        "reward_equipment",
        AssetPrefixes.ITEM_REWARD + "equipment/",
        "Reward equipment picture",
        Regex("[1-9][0-9]{0,8}"),
    ),
    REWARD_CURRENCY(
        "reward_currency",
        AssetPrefixes.ITEM_REWARD + "currency/",
        "Reward currency picture",
        Regex("[1-9][0-9]{0,8}"),
    ),
    REWARD_FURNITURE(
        "reward_furniture",
        AssetPrefixes.ITEM_REWARD + "furniture/",
        "Reward trophy picture",
        Regex("[1-9][0-9]{0,8}"),
    ),

    /** The 순위 보상 grade pictures by grade (`platinum`, `gold`, `silver`, `bronze`). */
    RAID_GRADE("raid_grade", AssetPrefixes.UI_RAID_GRADE, "Rank grade picture", Regex("platinum|gold|silver|bronze")),

    /** A 보스 스킬 icon by the skill's `Icon` in lower case (V84). */
    BOSS_SKILL("boss_skill", AssetPrefixes.BOSS_SKILL_ICON, "Boss skill icon", Regex("[a-z0-9_]{1,100}")),

    /**
     * An event stage enemy's picture by its `Icon` in lower case (V85), some with a hyphen. Uploaded by
     * [EnemyPictureUpload], which keeps SchaleDB's spelling for the file name; filled here.
     */
    ENEMY("enemy", AssetPrefixes.ENEMY_ICON, "Enemy picture", Regex("[a-z0-9_-]{1,100}")),

    /**
     * A banner's official pickup picture by `<notice number>-<first pickup student ID>` (V86; spec 11.1
     * "Pickup pictures on 내 모집 기록"): JPEG as posted, PNG stored as WebP. Uploaded by [PickupPictureUpload]; filled here.
     */
    PICKUP("pickup", AssetPrefixes.RECRUITMENT_PICKUP, "Pickup picture", Regex("[1-9][0-9]{0,9}-[1-9][0-9]{0,8}")),
    ;

    /** Every picture of this kind the code knows ([DetailPictureHashes]). */
    val pictures: List<DetailPicture>
        get() =
            when (this) {
                SCHOOL -> DetailPictureHashes.SCHOOL

                WEAPON -> DetailPictureHashes.WEAPON

                SKILL -> DetailPictureHashes.SKILL

                EQUIPMENT -> DetailPictureHashes.EQUIPMENT

                GEAR -> DetailPictureHashes.GEAR

                GIFT -> DetailPictureHashes.GIFT

                REWARD_ITEM -> RewardPictureHashes.ITEM

                REWARD_EQUIPMENT -> RewardPictureHashes.EQUIPMENT

                REWARD_CURRENCY -> RewardPictureHashes.CURRENCY

                REWARD_FURNITURE -> RewardPictureHashes.FURNITURE

                RAID_GRADE -> RewardPictureHashes.RAID_GRADE

                BOSS_SKILL -> BossSkillPictureHashes.ICON

                ENEMY -> EnemyPictureHashes.ICON.mapKeys { it.key.lowercase() }

                PICKUP -> return PickupPictureHashes.FILE.map { (file, sha256) ->
                    DetailPicture.ofFile(this, file, sha256)
                }
            }.map { (code, sha256) -> DetailPicture(this, code, sha256) }

    /**
     * What a PNG of this kind is stored as (banner WebP plan, 6; design per kind, 2027-01-01): the
     * larger pictures at the banners' setting, the small flat icons at the icons'. Null: the PNG as it
     * is (the emblems, skill and grade icons are a few KB).
     */
    val webp: ((ByteArray) -> ByteArray)?
        get() {
            val icon = EventMainPicture::icon
            return when (this) {
                WEAPON, ENEMY, PICKUP -> EventMainPicture::banner
                EQUIPMENT, GEAR, GIFT, REWARD_ITEM, REWARD_EQUIPMENT, REWARD_CURRENCY, REWARD_FURNITURE -> icon
                SCHOOL, SKILL, RAID_GRADE, BOSS_SKILL -> null
            }
        }

    /** The largest file: the notices' pickup pictures are posted at up to about 1.8 MB, the rest 1 MB (spec 11.1). */
    val maxBytes: DataSize get() = if (this == PICKUP) DataSize.ofMegabytes(2) else MAX_BYTES

    companion object {
        /** The largest picture accepted (spec 11.1: each file at most 1 MB). */
        val MAX_BYTES: DataSize = DataSize.ofMegabytes(1)

        fun of(value: String): DetailPictureKind? = entries.firstOrNull { it.value == value }
    }
}

/**
 * One detail picture: the kind, the code as SchaleDB spells it (the row's `code`) and the SHA-256 its
 * stored bytes must have. The file is `<code>.png` at the top of the upload folder, the key
 * `<prefix><code in lower case>-<first 12 hex digits of SHA-256>.<stored ending>`: keys are lower case only, so
 * two codes of one kind that differ only in case cannot both be pinned. A pickup picture may be a
 * JPEG, `.jpg` in both ([format]). A kind with a WebP setting ([DetailPictureKind.webp]) stores its
 * PNG as WebP, `.webp` in the key ([stored]).
 */
data class DetailPicture(
    val kind: DetailPictureKind,
    val code: String,
    val sha256: String,
    val format: ImageFormat = ImageFormat.PNG,
) {
    init {
        require(kind.code.matches(code)) { "${kind.value} code $code does not match ${kind.code}" }
    }

    /** The file at the top of the upload folder. */
    val fileName: String get() = "$code.${format.extension}"

    /** What the store keeps: a PNG of a kind with a WebP setting as WebP, anything else as its file. */
    val stored: ImageFormat
        get() = if (format == ImageFormat.PNG && kind.webp != null) ImageFormat.WEBP else format

    /** What the upload stores in place of the file; null: the file as it is. */
    val convert: ((ByteArray) -> ByteArray)? get() = if (stored != format) kind.webp else null

    fun key(bytes: ByteArray): String = AssetKeys.uiIcon(kind.prefix, code.lowercase(), bytes, stored.extension)

    /** Whether [key] is a picture of exactly this kind and code, with any hash, in the stored format. */
    fun isFile(key: String): Boolean = AssetKeys.isUiIconFile(kind.prefix, code.lowercase(), key, stored.extension)

    override fun toString(): String = "${kind.value} $code"

    companion object {
        private val KEY_NAME = Regex("^([a-z0-9_-]{1,100})-[0-9a-f]{12}\\.(png|jpg|webp)$")

        /** A picture pinned by its file name, `<code>.png` or `<code>.jpg`. */
        fun ofFile(
            kind: DetailPictureKind,
            file: String,
            sha256: String,
        ): DetailPicture =
            DetailPicture(
                kind,
                file.substringBeforeLast('.'),
                sha256,
                if (file.endsWith(".jpg")) ImageFormat.JPEG else ImageFormat.PNG,
            )

        /** The lower case code a key under [kind]'s prefix carries, or null for any other key. */
        fun nameOf(
            kind: DetailPictureKind,
            key: String,
        ): String? {
            val rest = key.removePrefix(kind.prefix)
            if (rest.length == key.length) return null
            return KEY_NAME.matchEntire(rest)?.groupValues?.get(1)
        }
    }
}

/**
 * The upload half of the detail pictures (Step 12 plan A8): uploads every picture of one
 * [DetailPictureKind] from a local folder into the asset store (`mollu detail-pictures <kind>
 * <folder>`). The folder is outside the repository and outside the server; the server half
 * (`fill-detail-pictures`) then records the keys. No Spring context and no database.
 *
 * As [EventPictureUpload]: each picture is [DetailPicture.fileName] at the top of the folder, must have
 * the SHA-256 in the code ([DetailPictureHashes]), be a PNG of at most 1 MB and hold no chunk but the
 * picture and its colour information. A bad or missing file stops before anything is written; a kind
 * with no pin yet uploads nothing. Nothing is ever removed here.
 */
object DetailPictureUpload {
    fun run(
        kind: DetailPictureKind,
        folder: Path,
        store: AssetStore,
        out: (String) -> Unit = ::println,
        pictures: List<DetailPicture> = kind.pictures,
    ): Int {
        // The enemy files keep SchaleDB's spelling (EnemyInfo_….png); this upload would read them in lower case.
        if (kind == DetailPictureKind.ENEMY) {
            out("${kind.label} upload failed: upload the enemy pictures with mollu enemy-pictures <folder> [store]")
            return PictureUpload.EXIT_FAILED
        }
        // The pickup pictures are the notices' files (PNG stored as WebP, or JPEG), with their own check.
        if (kind == DetailPictureKind.PICKUP) {
            out("${kind.label} upload failed: upload the pickup pictures with mollu pickup-pictures <folder> [store]")
            return PictureUpload.EXIT_FAILED
        }
        return PictureUpload.run(
            "${kind.label} upload",
            kind.prefix,
            DetailPictureKind.MAX_BYTES,
            pictures.map {
                UploadPicture(
                    it.toString(),
                    it.fileName,
                    it.sha256,
                    it::key,
                    it::isFile,
                    convert = it.convert,
                    stored = it.stored,
                )
            },
            folder,
            store,
            out,
            "Now run fill-detail-pictures on the server (mollu detail-pictures-fill here).",
        )
    }
}

/**
 * `java -cp … mollu.archive.assets.DetailPictureUploadKt --kind=<kind> --source=<folder>
 * [--store=<location>] [--region=<region>]`, through `mollu detail-pictures <kind> <folder> [store]`.
 */
fun main(args: Array<String>) {
    val options = PictureUpload.options(args)
    val unknown = options.keys - setOf("kind", "source", "store", "region")
    // enemy and pickup are not listed in the usage, but run() refuses them with a pointer to their own command.
    val kind = options["kind"]?.let { DetailPictureKind.of(it) }
    val source = options["source"]?.takeIf { it.isNotBlank() && it != "file:" }
    if (unknown.isNotEmpty() || kind == null || source == null) {
        val kinds = DetailPictureKind.entries - DetailPictureKind.ENEMY - DetailPictureKind.PICKUP
        System.err.println(
            "Usage: --kind=${kinds.joinToString("|") { it.value }} --source=<local folder with " +
                "<code>.png files> [--store=file:storage/assets/|s3://<bucket>/] [--region=ap-northeast-2]",
        )
        exitProcess(PictureUpload.EXIT_FAILED)
    }
    PictureUpload.exit(options, "${kind.label} upload failed") {
        DetailPictureUpload.run(kind, PictureUpload.folderOf(source), it)
    }
}
