package mollu.archive.assets

/** The kinds of `raid_pictures` (V37) and the prefix each is stored under (spec 11.1 v1.185). */
enum class RaidPictureKind(
    val value: String,
    val prefix: String,
) {
    /** A 제약해제결전 boss by its `PathName` stem, and [LOBBY_BG], the one background. */
    MULTI_FLOOR_RAID("multi-floor-raid", AssetPrefixes.MULTI_FLOOR_RAID),

    /** A drill's enemy picture by its dungeon type code. */
    DRILL_ENEMY("drill-enemy", AssetPrefixes.DRILL_ENEMY),

    /** A drill rule icon by its icon key. */
    TIMEATTACK_RULE("timeattack-rule", AssetPrefixes.TIMEATTACK_RULE),

    /** A 전술대항전 map by its key in lower case, and [ARENA_OBSCURED] and [ARENA_TILE]. */
    ARENA_MAP("arena-map", AssetPrefixes.ARENA_MAP),
    ;

    companion object {
        const val LOBBY_BG = "lobby-bg"
        const val ARENA_OBSCURED = "obscured"
        const val ARENA_TILE = "contents_image_arena"
    }
}
