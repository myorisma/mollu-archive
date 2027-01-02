package mollu.archive.assets

/**
 * The key prefixes the server may write, one per kind of asset, with the `Content-Type` each one
 * allows (plan step 4, section 3). A new kind comes in as one more entry here and one more line in
 * Terraform's `local.asset_writer_prefixes`; the IAM write permission, the takedown scope and the
 * CDN invalidation path all follow the prefix.
 *
 * `errors/` (the CDN's 404 body) is written by Terraform only, so it is not here and [AssetStore.put]
 * refuses it.
 */
object AssetPrefixes {
    /** Student face icons, copied from SchaleDB (step 4). */
    const val STUDENT_ICON = "students/icon/"

    /** Students' upper-body pictures, copied from SchaleDB (step 4b): the 미래시 and the 명함. */
    const val STUDENT_COLLECTION = "students/collection/"

    /** Students' full-body pictures, copied from SchaleDB (step 4b): the student detail (Step 12). */
    const val STUDENT_PORTRAIT = "students/portrait/"

    /** The terrain icons, copied from SchaleDB (step 11d). PNG. */
    const val UI_TERRAIN = "ui/terrain/"

    /** The attack and defense type icons, copied from SchaleDB (step 11d). PNG. */
    const val UI_TYPE = "ui/type/"

    /**
     * The striker and special lettering (step 11d, spec 11.1). PNG. Written only by the upload a person
     * runs ([ClassImageUpload]); the server role may only read and list it (Terraform's
     * `local.asset_read_only_prefixes`).
     */
    const val UI_CLASS = "ui/class/"

    /**
     * The game UI pictures of the formation card and the undo buttons (spec 11.1, direction.md 27).
     * PNG. Written only by the upload a person runs ([ClassImageUpload] with the sprite kind); the
     * server role may only read and list it (Terraform's `local.asset_read_only_prefixes`).
     */
    const val UI_SPRITE = "ui/sprite/"

    /**
     * The 준비 중 clip (spec 11.1 "준비 중 animation"): an MP4, uploaded and filled as the UI sprites
     * ([ClassImageUpload] with the coming-soon kind); the server role may only read and list it.
     */
    const val UI_COMING_SOON = "ui/coming-soon/"

    /**
     * The 미래시 pickup zone's "Pick Up!" and "New" (spec 11.1, design standard 55): PNG, uploaded and
     * filled as the UI sprites ([ClassImageUpload] with the gacha kind); the server role may only read
     * and list it.
     */
    const val UI_GACHA = "ui/gacha/"

    /**
     * The three gift-grade faces of the student detail's favourite gifts (design standard 68.8): PNG,
     * uploaded and filled as the UI sprites ([ClassImageUpload] with the gift-grade kind); the server
     * role may only read and list it.
     */
    const val UI_GIFT_GRADE = "ui/gift-grade/"

    /**
     * The six terrain aptitude faces of the student detail's 지형 적성 (design standard 68.17, spec 11.1):
     * PNG, uploaded and filled as the UI sprites ([ClassImageUpload] with the terrain-aptitude kind);
     * the server role may only read and list it.
     */
    const val UI_TERRAIN_APTITUDE = "ui/icons/terrain-aptitude/"

    /**
     * The 모집 기록 form's 스택 help pictures (spec 11.1 "Exception: the 스택 help picture", design
     * standard 94.2): four PNGs at fixed keys, with no row; `GET /icons` names them and the screen
     * draws its own gauge when one is missing or the prefix is taken down. The server only reads it.
     */
    const val UI_STACK_HELP = "ui/stack-help/"

    /**
     * The official X and YouTube marks of the home's 공식 링크 (spec 11.1, design standard 74): the
     * owners' files (PNG, and the X logo's SVG), unmodified, uploaded and filled as the UI sprites ([ClassImageUpload] with the
     * brand kind); the server role may only read and list it. Its own prefix, so that a takedown of
     * the marks touches no game picture and the other way round.
     */
    const val BRAND = "brand/"

    /**
     * The boss banners (step 11e, spec 11.1). WebP, the older PNG files beside them (banner WebP
     * plan). Written only by the upload a person runs ([BossBannerUpload]); the server role may only
     * read and list it (Terraform's `local.asset_read_only_prefixes`).
     */
    const val BOSS_BANNER = "bosses/banner/"

    /**
     * The bosses' Insane illustrations of the My tactics card (spec 11.1). WebP (older keys PNG).
     * Written only by the upload a person runs ([BossArtUpload]); the server role may only read and
     * list it.
     */
    const val BOSS_INSANE = "bosses/banner-insane/"

    /**
     * The bosses' lobby backgrounds by terrain of the My tactics card (spec 11.1), one folder per
     * boss. WebP (older keys PNG). Written only by the upload a person runs ([BossArtUpload]); the
     * server role may only read and list it.
     */
    const val BOSS_LOBBY_BG = "bosses/lobby-bg/"

    /**
     * The tall boss pictures of the boss page's head card (spec 11.1 "Boss page tall pictures"),
     * `raid_pictures` kind `boss-portrait`, flat: `<boss key>-<hash>.webp`. Lossy WebP. Written only by
     * the upload a person runs ([RaidPictureUpload]); the server role may only read and list them.
     */
    const val BOSS_PORTRAIT = "bosses/portrait/"

    /**
     * The 미래시 event banners (spec 6.2 `event_pictures`, 11.1), one per SchaleDB event ID. WebP,
     * the older PNG files beside them (banner WebP plan).
     * Written only by the upload a person runs ([EventPictureUpload]); the server role may only read
     * and list it.
     */
    const val EVENT_BANNER = "events/banner/"

    /**
     * The 미래시 round event pictures (spec 6.2 `event_pictures`, 11.1), one per SchaleDB event ID.
     * WebP (older keys PNG). Written only by the upload a person runs ([EventPictureUpload]); the
     * server role may only read and list it.
     */
    const val EVENT_ENTER = "events/enter/"

    /**
     * The home's event main pictures (spec 11.1, home plan 2a), one per SchaleDB event ID: the
     * event's main screen scenery, scaled to 1600px wide and encoded as WebP by the upload. Written
     * only by the upload a person runs ([EventPictureUpload]); the server role may only read and
     * list it.
     */
    const val EVENT_MAIN = "events/main/"

    /**
     * The home's event title logos (spec 11.1, home plan 2a), one per SchaleDB event ID. PNG,
     * unchanged. Written only by the upload a person runs ([EventPictureUpload]); the server role
     * may only read and list it.
     */
    const val EVENT_LOGO = "events/logo/"

    /**
     * The home's event key art (spec 11.1 v1.207), one per SchaleDB event ID: the picture of the
     * event's official Korean notice, scaled to at most 1600px wide and encoded as WebP by the upload
     * as [EVENT_MAIN]. Written by the upload a person runs ([EventPictureUpload]). The official picture upload step adds
     * here too; the server role may read, list and put, never delete (Terraform's
     * `local.asset_put_only_prefixes`).
     */
    const val EVENT_KEY_ART = "events/key-art/"

    /**
     * The home's main story volume banners (spec 11.1 v1.209), by our slug: lossless WebP at their own
     * size, converted by the upload. Written only by the upload a person runs ([RaidPictureUpload]);
     * the server role may only read and list it.
     */
    const val MAIN_VOLUME = "stories/main-volume/"

    /**
     * The home's main story chapter key art (spec 11.1 "Main story chapter key art"), by chapter
     * picture name: the picture of the chapter's official notice, as a WebP at most 1600px wide.
     * Written by the upload a person runs ([StoryPictureUpload]). The official picture upload step adds
     * here too; the server role may read, list and put, never delete (Terraform's
     * `local.asset_put_only_prefixes`).
     */
    const val STORY_MAIN_CHAPTER = "stories/main-chapter/"

    /**
     * The 보물찾기 treasure pictures (spec 11.1 "Exception: treasure names and pictures"),
     * `raid_pictures` kind `treasure`, flat: `<event ID>-<width>x<height>-<board|icon>-<hash>.webp`. Lossy
     * WebP. Written only by the upload a person runs ([RaidPictureUpload]); the server role may only
     * read and list them.
     */
    const val TREASURE = "events/treasure/"

    /**
     * The 미래시 card pictures (spec 11.1 v1.185, design standard 52.3), `raid_pictures`: the
     * 제약해제결전 boss pictures by `PathName` stem and their one background (pre-cropped WebP), the
     * drill enemy pictures by type, the drill rule icons by icon key, and the 전술 대회 maps. PNG
     * (the boss pictures and the background WebP, the bosses' older PNG files beside them). Written
     * only by the upload a person runs; the server role may only read and list them.
     */
    const val MULTI_FLOOR_RAID = "multi-floor-raids/"
    const val DRILL_ENEMY = "enemies/drill/"
    const val TIMEATTACK_RULE = "ui/timeattack-rules/"
    const val ARENA_MAP = "ui/arena-maps/"

    /**
     * The enemy pictures of the event page's stage enemy lists (spec 11.1 "Exception: enemy
     * pictures"), by SchaleDB's icon code in lower case. WebP (older keys PNG). Written only by the
     * upload a person runs ([EnemyPictureUpload]); the server role may only read and list them.
     */
    const val ENEMY_ICON = "enemies/icon/"

    /**
     * The official pickup pictures of 내 모집 기록 (spec 11.1 "Pickup pictures on 내 모집 기록"), by notice
     * number and first pickup student: a JPEG as the notice posted it, a PNG as WebP (older keys PNG).
     * Written only by the upload a person runs ([PickupPictureUpload]); the server role may only read
     * and list them.
     */
    const val RECRUITMENT_PICKUP = "recruitment/pickup/"

    /**
     * The student detail's pictures (Step 12 plan A8, `detail_pictures`): school emblems, weapon
     * pictures, skill icons, equipment icons, 애용품 pictures and gift icons, one prefix per kind so
     * that each can be taken down on its own (plan A7). PNG, but WebP for the kinds with a WebP setting
     * ([DetailPictureKind.webp]; older keys PNG). Written only by the upload a person runs
     * ([DetailPictureUpload]); the server role may only read and list them.
     */
    const val UI_SCHOOL = "ui/school/"
    const val STUDENT_WEAPON = "students/weapon/"
    const val STUDENT_SKILL_ICON = "students/skill-icon/"
    const val ITEM_EQUIPMENT = "items/equipment/"
    const val ITEM_GEAR = "items/gear/"
    const val ITEM_GIFT = "items/gift/"

    /**
     * The reward item pictures (spec 11.1 "Exception: reward item pictures"), one folder per SchaleDB
     * reward kind (`items/reward/<kind>/`), and the rank grade pictures of the 순위 보상 block. WebP for
     * every reward kind ([DetailPictureKind.webp]; older keys PNG), PNG for the grade pictures.
     * Uploaded and filled as the detail pictures ([DetailPictureUpload]); the server role may only read
     * and list them.
     */
    const val ITEM_REWARD = "items/reward/"
    const val UI_RAID_GRADE = "ui/raid-grade/"

    /**
     * The event page's currency pictures (spec 11.1 "Currency pictures"), at fixed keys
     * `<item ID>.webp` (older `.png`) with no row, converted by [EventCurrencyConvert] and uploaded by
     * hand; the server only reads it.
     */
    const val ITEM_CURRENCY = "items/currency/"

    /**
     * The 보스 스킬 icons (spec 11.1 "Boss skill pictures"), by the skill's `Icon`. PNG. Uploaded and
     * filled as the detail pictures ([DetailPictureUpload]); the server role may only read and list them.
     */
    const val BOSS_SKILL_ICON = "bosses/skill-icon/"

    /**
     * Pictures members put on tactic cards (Step 14b, card pictures plan 3.3): the large picture and,
     * under `thumb/`, its thumbnail. Unlike every other prefix the keys are random, not content
     * hashes, and still never rewritten. WebP; JPEG only on a host where the WebP encoder cannot load.
     */
    const val USER_CARD_PICTURES = "user/card-pictures/"

    /**
     * The 쿠폰 pictures (spec 11.1 "쿠폰 pictures"): each coupon notice's coupon picture, as a WebP at
     * most 1600px wide, keyed by the source file's hash. Written by the upload a person runs
     * ([CouponPictureUpload]); the coupon draft names the key. The official picture upload step adds
     * here too; the server role may read, list and put, never delete (Terraform's
     * `local.asset_put_only_prefixes`).
     */
    const val COUPON_PICTURE = "coupons/picture/"

    /**
     * Allowed types per prefix: the student pictures are WebP, the UI pictures (step 11d) and
     * the boss pictures (step 11e, spec 11.1) and the 미래시 event pictures PNG, the 준비 중 clip MP4.
     * No HTML. SVG only under brand/, for the owner's X logo: the guard is its SHA-256 pin (no other
     * bytes are stored), the CDN's Content-Security-Policy (`default-src 'none'; sandbox`) runs nothing
     * in it, and [SvgCheck] is only a second, incomplete net.
     */
    val contentTypes: Map<String, Set<String>> =
        mapOf(
            STUDENT_ICON to setOf("image/webp"),
            STUDENT_COLLECTION to setOf("image/webp"),
            STUDENT_PORTRAIT to setOf("image/webp"),
            UI_TERRAIN to setOf("image/png"),
            UI_TYPE to setOf("image/png"),
            UI_CLASS to setOf("image/png"),
            UI_SPRITE to setOf("image/png"),
            UI_COMING_SOON to setOf("video/mp4"),
            UI_GACHA to setOf("image/png"),
            UI_GIFT_GRADE to setOf("image/png"),
            UI_TERRAIN_APTITUDE to setOf("image/png"),
            UI_STACK_HELP to setOf("image/png"),
            // The X logo for the dark theme is the owner's SVG (spec 11.1); served only through <img>,
            // with the CDN's CSP that runs nothing, and checked by the upload (SvgCheck).
            BRAND to setOf("image/png", "image/svg+xml"),
            BOSS_BANNER to setOf("image/png", "image/webp"),
            BOSS_INSANE to setOf("image/png", "image/webp"),
            BOSS_LOBBY_BG to setOf("image/png", "image/webp"),
            BOSS_PORTRAIT to setOf("image/webp"),
            EVENT_BANNER to setOf("image/png", "image/webp"),
            EVENT_ENTER to setOf("image/png", "image/webp"),
            EVENT_MAIN to setOf("image/webp"),
            EVENT_LOGO to setOf("image/png"),
            EVENT_KEY_ART to setOf("image/webp"),
            MULTI_FLOOR_RAID to setOf("image/png", "image/webp"),
            // The drill background is a JPEG, stored as the file it is (52.3).
            DRILL_ENEMY to setOf("image/png", "image/jpeg"),
            TIMEATTACK_RULE to setOf("image/png"),
            ARENA_MAP to setOf("image/png", "image/webp"),
            MAIN_VOLUME to setOf("image/webp"),
            STORY_MAIN_CHAPTER to setOf("image/webp"),
            TREASURE to setOf("image/webp"),
            ENEMY_ICON to setOf("image/png", "image/webp"),
            RECRUITMENT_PICKUP to setOf("image/png", "image/jpeg", "image/webp"),
            UI_SCHOOL to setOf("image/png"),
            STUDENT_WEAPON to setOf("image/png", "image/webp"),
            STUDENT_SKILL_ICON to setOf("image/png"),
            ITEM_EQUIPMENT to setOf("image/png", "image/webp"),
            ITEM_GEAR to setOf("image/png", "image/webp"),
            ITEM_GIFT to setOf("image/png", "image/webp"),
            ITEM_CURRENCY to setOf("image/png", "image/webp"),
            ITEM_REWARD to setOf("image/png", "image/webp"),
            UI_RAID_GRADE to setOf("image/png"),
            BOSS_SKILL_ICON to setOf("image/png"),
            USER_CARD_PICTURES to setOf("image/webp", "image/jpeg"),
            COUPON_PICTURE to setOf("image/webp"),
        )

    /** The writable prefix [key] falls under, or null. */
    fun prefixOf(key: String): String? = contentTypes.keys.firstOrNull { key.startsWith(it) }

    /** Throws [AssetStoreException] unless [key]'s prefix allows exactly [contentType]. */
    fun checkContentType(
        key: String,
        contentType: String,
    ) {
        val prefix =
            prefixOf(key)
                ?: throw AssetStoreException(
                    "no asset may be written under \"${key.take(MAX_QUOTED)}\": unknown prefix",
                )
        val allowed = contentTypes.getValue(prefix)
        if (contentType !in allowed) {
            throw AssetStoreException(
                "Content-Type \"${contentType.take(MAX_QUOTED)}\" is not allowed under $prefix (allowed: " +
                    "${allowed.joinToString()})",
            )
        }
    }

    private const val MAX_QUOTED = 200
}
