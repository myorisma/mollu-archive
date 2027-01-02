package mollu.archive.assets

import org.springframework.util.unit.DataSize

/**
 * The kinds of `raid_pictures` (V37, V46, V98, V100) and the prefix each is stored under (spec 11.1 v1.185,
 * v1.209, treasure pictures, boss page tall pictures). [value] is the `kind` column and the upload command's argument
 * (`mollu raid-pictures <kind>`).
 */
enum class RaidPictureKind(
    val value: String,
    val prefix: String,
    val label: String,
) {
    /** A 제약해제결전 boss by its `PathName` stem, and [LOBBY_BG], the one background. */
    MULTI_FLOOR_RAID("multi-floor-raid", AssetPrefixes.MULTI_FLOOR_RAID, "제약해제결전 picture"),

    /** A drill's enemy picture by its dungeon type code, and [DRILL_GROUND], the one background. */
    DRILL_ENEMY("drill-enemy", AssetPrefixes.DRILL_ENEMY, "Drill enemy picture"),

    /** A drill rule icon by its icon key. */
    TIMEATTACK_RULE("timeattack-rule", AssetPrefixes.TIMEATTACK_RULE, "Drill rule icon"),

    /** A 전술 대회 map by its key in lower case, and [ARENA_OBSCURED] and [ARENA_TILE]. */
    ARENA_MAP("arena-map", AssetPrefixes.ARENA_MAP, "전술 대회 map"),

    /**
     * A main story volume banner of the home by our slug (spec 11.1 v1.209): uploaded as `<slug>.png`
     * and stored as lossless WebP at its own size.
     */
    MAIN_VOLUME("main-volume", AssetPrefixes.MAIN_VOLUME, "Main story volume picture"),

    /**
     * A 보물찾기 treasure picture (spec 11.1 "Exception: treasure names and pictures"), by
     * `<event ID>-<width>x<height>-<board|icon>` ([TREASURE_NAME]): uploaded as `<name>.png` and stored
     * as lossy WebP with sharp YUV at its own size.
     */
    TREASURE("treasure", AssetPrefixes.TREASURE, "Treasure picture"),

    /**
     * A tall boss picture of the boss page's head card (spec 11.1 "Boss page tall pictures"), by boss
     * key: uploaded as `<boss key>.png` (the crop made before) and stored as lossy WebP with sharp YUV.
     */
    BOSS_PORTRAIT("boss-portrait", AssetPrefixes.BOSS_PORTRAIT, "Boss tall picture"),
    ;

    /** Every picture of this kind the code knows ([RaidPictureHashes]). */
    val pictures: List<RaidPicture>
        get() =
            when (this) {
                MULTI_FLOOR_RAID -> RaidPictureHashes.MULTI_FLOOR_RAID
                DRILL_ENEMY -> RaidPictureHashes.DRILL_ENEMY
                TIMEATTACK_RULE -> RaidPictureHashes.TIMEATTACK_RULE
                ARENA_MAP -> RaidPictureHashes.ARENA_MAP
                MAIN_VOLUME -> RaidPictureHashes.MAIN_VOLUME
                TREASURE -> RaidPictureHashes.TREASURE
                BOSS_PORTRAIT -> RaidPictureHashes.BOSS_PORTRAIT
            }.map { (name, sha256) -> RaidPicture(this, name, sha256) }

    companion object {
        const val LOBBY_BG = "lobby-bg"

        /** The one background every drill card shares (spec 8 `groundUrl`, 11.1 v1.190), a JPEG. */
        const val DRILL_GROUND = "ground"
        const val ARENA_OBSCURED = "obscured"
        const val ARENA_TILE = "contents_image_arena"

        /** A [TREASURE] name: event ID, width, height and which picture (the board's or the list's). */
        val TREASURE_NAME = Regex("^([0-9]{1,9})-([0-9]{1,3})x([0-9]{1,3})-(board|icon)$")

        /** The largest picture accepted (spec 11.1: each file at most 1 MB). */
        val MAX_BYTES: DataSize = DataSize.ofMegabytes(1)

        fun of(value: String): RaidPictureKind? = entries.firstOrNull { it.value == value }
    }
}
