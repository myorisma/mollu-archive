package mollu.archive.assets

import mollu.archive.basedata.images.ImageFormat
import org.springframework.util.unit.DataSize

/**
 * A kind of the UI pictures (step 11d, spec 6.2 `ui_icons`): [value] is the `kind` column
 * and the API's group, [prefix] the kind's part of the asset store, [codes] the rows it has. All
 * are PNG files; the one-color ones are painted by the screen with a CSS mask.
 */
enum class UiIconKind(
    val value: String,
    val prefix: String,
    val codes: List<String>,
) {
    /** The three terrain icons, copied from SchaleDB. */
    TERRAIN("terrain", AssetPrefixes.UI_TERRAIN, listOf("street", "outdoor", "indoor")),

    /** The attack and defense type icons, copied from SchaleDB. */
    TYPE("type", AssetPrefixes.UI_TYPE, listOf("attack", "defense")),

    /** The striker and special lettering (spec 11.1), uploaded from a local folder ([ClassImage]). */
    CLASS("class", AssetPrefixes.UI_CLASS, listOf("striker", "special")),

    /**
     * The game UI pictures of the formation card and the undo buttons (spec 11.1, direction.md 27),
     * uploaded from a local folder ([SpriteImage]).
     */
    SPRITE(
        "sprite",
        AssetPrefixes.UI_SPRITE,
        SpriteImage.entries
            .filter {
                it.prefix == AssetPrefixes.UI_SPRITE
            }.map { it.code },
    ),

    /**
     * The 준비 중 clip and its optional still (spec 11.1 "준비 중 animation"), uploaded like the sprites
     * and filled by `fill-ui-sprites`. Only the files pinned in [SpriteImage] are uploaded; a row with
     * no pin (the poster for now) stays null.
     */
    COMING_SOON("coming-soon", AssetPrefixes.UI_COMING_SOON, listOf("soon-video", "soon-poster")),

    /**
     * The 미래시 pickup zone's "Pick Up!" tab and "New" sticker (spec 11.1, design standard 55), and
     * 내 모집 기록's 초회 mark (design standard 103: the 「초회!」 lettering `first-word` from 2026-12-28; the
     * clock `first` stays in the store unused), uploaded like the sprites and filled by `fill-ui-sprites`.
     */
    GACHA("gacha", AssetPrefixes.UI_GACHA, listOf("pickup", "new", "first", "first-word")),

    /**
     * The three gift-grade faces of the favourite gifts (design standard 68.8), uploaded like the
     * sprites and filled by `fill-ui-sprites`.
     */
    GIFT_GRADE("gift-grade", AssetPrefixes.UI_GIFT_GRADE, listOf("best", "love", "like")),

    /**
     * The six terrain aptitude faces, D to SS, of the student detail's 지형 적성 (design standard 68.17),
     * uploaded like the sprites and filled by `fill-ui-sprites`.
     */
    TERRAIN_APTITUDE("terrain-aptitude", AssetPrefixes.UI_TERRAIN_APTITUDE, listOf("d", "c", "b", "a", "s", "ss")),

    /**
     * The official X marks (black and white) and the YouTube icon of the home's 공식 링크 (spec 11.1,
     * design standard 74), uploaded like the sprites and filled by `fill-ui-sprites`.
     */
    BRAND("brand", AssetPrefixes.BRAND, listOf("x-black", "x-white", "youtube")),
    ;

    /**
     * The largest file of the kind: the clip may be 256 KB (spec 11.1, it measured 121 KB), an owner's
     * mark 128 KB (the X files are 101 KB as shipped).
     */
    val maxBytes: DataSize
        get() =
            when (this) {
                COMING_SOON -> DataSize.ofKilobytes(256)
                BRAND -> DataSize.ofKilobytes(128)
                else -> MAX_BYTES
            }

    companion object {
        /** The largest UI picture accepted (spec 12: 64 KB; the pictures measured 1 to 33 KB). */
        val MAX_BYTES: DataSize = DataSize.ofKilobytes(64)

        fun of(value: String): UiIconKind? = entries.firstOrNull { it.value == value }
    }
}

/**
 * The two class lettering pictures (spec 11.1): the code and the SHA-256 of each file. The upload
 * ([ClassImageUpload]) reads `<code>.png` from the local folder and checks it against this
 * SHA-256. The pictures themselves are never in the repository.
 */
enum class ClassImage(
    val code: String,
    /** The SHA-256 of the file: the upload and the fill refuse any other bytes. */
    val sha256: String,
) {
    STRIKER("striker", "4bb6618057d4bfcfc29b109046fd985a399b714b1152999554b88597ff483a3a"),
    SPECIAL("special", "555629732851a4b2affb458d2eabe72cf562a16c7c07175c51d1f5f5f3412057"),
}

/**
 * The game UI pictures of the formation card, the undo buttons, the in-game button patterns, the like heart and the manual-control hand (spec
 * 11.1, direction.md 27): the code and the SHA-256 of each file, as [ClassImage]. Uploaded with the sprite kind of
 * [ClassImageUpload]; the pictures themselves are never in the repository.
 */
enum class SpriteImage(
    val code: String,
    /** The SHA-256 of the file: the upload and the fill refuse any other bytes. */
    val sha256: String,
    /** The kind's prefix the file goes under: `ui/sprite/` but for the 준비 중 clip. */
    val prefix: String = AssetPrefixes.UI_SPRITE,
    val format: ImageFormat = ImageFormat.PNG,
) {
    /** The student's star grade star (gold), `spec.star`. */
    CARD_STAR("card-star", "601e6c525b9872d49bbe66c8b8ab2a327b58821df11d9fe103cd1d4045e01c39"),

    /** The unique weapon's star grade star (sky), `spec.weaponStar`. */
    CARD_WEAPON_STAR("card-weapon-star", "bfb8de421a85dd942cad4644b8df2939513641c6490d7f6db138ad4c99e035e3"),

    /** The digit sheet, 0 to 4 on the top row and 5 to 9 below, `card.digits`. */
    CARD_DIGITS("card-digits", "4f568c59b295a05351b4947b2b6103d26f605280f035ad9d416b99036564f7ca"),

    /** The role tab shape, `card.roleTab`. */
    CARD_ROLE_TAB("card-role-tab", "3c08eeaef120ff03327cfc28d32ac67221eeb1267fc2f5c052a32ec91b57e7e1"),

    /** The hanging assist badge, `card.assist`. */
    CARD_ASSIST("card-assist", "f24d592556f4442eb1a1000f4d6b51a202dcd75a81198d0d340db0123547ed17"),

    /** The portrait ground, the same pale sky plate for every attack type, `card.ground`. */
    CARD_GROUND("card-ground", "21c6d829ab0bd515c3fa5771775d194625030d50b966fb9733d97089f0b265f0"),

    /** The role icons, by the student's `tacticRole` code, `tacticRole.*`. */
    ROLE_DEALER("role-dealer", "71bd56a3f9bc19461e978a8efbc24a85020273c0c02b7f4ec97f9c328940253d"),
    ROLE_TANKER("role-tanker", "c01f6bdcceb420d2de76e84ac2d173a019db5e9b5a6a520ce8ec8d745a989db0"),
    ROLE_HEALER("role-healer", "f79de73b3555740d028ad8228dbaf5a420a32987b18ba4ba26398a647411c2dd"),
    ROLE_SUPPORTER("role-supporter", "46e8f3c2ce42d8669b449a3ddd0bf6834d4e07bcff785f11e7359e5f7eb2cf3e"),
    ROLE_VEHICLE("role-vehicle", "acf0a56929e734b71178691430a2dc7b614540a32ee757f48dc9eb8794405097"),

    /** The undo icon before the words of the undo buttons, `common.undo`. */
    UNDO("undo", "574e72877ae5df14f2175b920080427154afd14fbdbd4cdda3f2bdf5537a1771"),

    /** The pattern of the white secondary button (the read screen's 편집), `button.subPattern`. */
    BUTTON_SUB_PATTERN("btn-sub-pattern", "c7c1e164bb2740fab1f07d7ebddebac62df3688c81216b3d4d76c25aeef1f2b4"),

    /** The pattern of the blue confirm button (the login popup's 로그인), `button.okPattern`. */
    BUTTON_OK_PATTERN("btn-ok-pattern", "0c9b24ce08d8affdfb128b9622c852f9d219791dc18db09d8336fd6b6117fc18"),

    /** The pattern of the yellow final button (the sign-up's 가입하기), `button.finalPattern`. */
    BUTTON_FINAL_PATTERN("btn-fin-pattern", "c40d5213f1ed5d79d0bc04ea4f9c80e053b600256500a7b677c3800268cc443c"),

    /** The pattern of the red danger button (삭제, 탈퇴, 버리기), `button.dangerPattern`. */
    BUTTON_DANGER_PATTERN("btn-red-pattern", "4b240bc5b248176021e9784bb936f10554fb42cee1f69ae5ab842b5e376d8d10"),

    /** The like heart (the pressed like button and the tactic list card's like mark), `common.heart`. */
    HEART("heart", "91a1e3ac900c9da7b206acb5f928723442c65b5368a2bb4f9b6c548995352624"),

    /** The hand before a player-controlled gimmick or common block, `block.manualControl`. */
    MANUAL_CONTROL("manual-control", "e8ed86675e89b995b5840a0feefaf744402899fd52853c35f697dca49e2bf624"),

    /**
     * The 준비 중 clip (spec 11.1 "준비 중 animation"): 200×200, 3.6 s, 123,757 bytes, `comingSoon.video`.
     * Its still (`soon-poster`) gets a line here only when one is made.
     */
    SOON_VIDEO(
        "soon-video",
        "b1828cb8bba279a8b179e045fc1aa2951c49c245050d5d552b1f17f368faf86a",
        AssetPrefixes.UI_COMING_SOON,
        ImageFormat.MP4,
    ),

    /** "Pick Up!" (`ImgFont_Pickup`, 201×78), the 미래시 pickup zone's tab, `gacha.pickup`. */
    GACHA_PICKUP("pickup", "d20964142d2790e4fa5b2d4aa7267709f7feba9bb7c663afef3eae6e18567c58", AssetPrefixes.UI_GACHA),

    /** "New" (`Gacha_New`, 110×48), the sticker on a 신규 pickup student, `gacha.new`. */
    GACHA_NEW("new", "da53995a3726462914581b27410c8c259eb104204fdbf3e744e3bb22f05e481b", AssetPrefixes.UI_GACHA),

    /** 초회 (40×41), the clock mark until 2026-12-28 (design standard 103); kept in the store, served no more. */
    GACHA_FIRST("first", "de6e3143575ea609f3773f1ff1c5866716ecba7af380753b3b3087024287f9ea", AssetPrefixes.UI_GACHA),

    /** 「초회!」 (201×78), the 초회 mark from 2026-12-28 (design standard 103), `gacha.first`. */
    GACHA_FIRST_WORD(
        "first-word",
        "b9daf1ee789a4a65caf5f0a49a20e4ba36df0c9ee5eb8f812085ac007b98c9cc",
        AssetPrefixes.UI_GACHA,
    ),

    /** The gift-grade faces, best to like, `giftGrade.*`. */
    GIFT_GRADE_BEST(
        "best",
        "b7aa842850d557e77179d7c532e136eacc4ab7394d736414868c1ac74cf0d650",
        AssetPrefixes.UI_GIFT_GRADE,
    ),
    GIFT_GRADE_LOVE(
        "love",
        "d9ec15a445175cb41d0b11821c26c1c22478e130fed39a817d419765bf274aff",
        AssetPrefixes.UI_GIFT_GRADE,
    ),
    GIFT_GRADE_LIKE(
        "like",
        "c2efda16adb2e7a286a9af540a339cb64ad2e6857e7cf5928e6f302f5f570af7",
        AssetPrefixes.UI_GIFT_GRADE,
    ),

    /** The terrain aptitude faces (76 × 76, spec 11.1), D to SS, `terrainAptitude.*`. */
    TERRAIN_APTITUDE_D(
        "d",
        "51e24a948482251abd98844b183015a4787317de362cffa1d45fb5cf9f37ebaa",
        AssetPrefixes.UI_TERRAIN_APTITUDE,
    ),
    TERRAIN_APTITUDE_C(
        "c",
        "d3c1af4767148b637588c2ae86d33ab818b13f5f6eaec68d3211c4f66f73418b",
        AssetPrefixes.UI_TERRAIN_APTITUDE,
    ),
    TERRAIN_APTITUDE_B(
        "b",
        "b7ef279a3c82eb9fb744a6e165566cbbabe4bcdd3c373d122dd1b2f23784c771",
        AssetPrefixes.UI_TERRAIN_APTITUDE,
    ),
    TERRAIN_APTITUDE_A(
        "a",
        "db860fca8f6e3371b915a09f940c729330501c06eb2d202270e68b410649cd0f",
        AssetPrefixes.UI_TERRAIN_APTITUDE,
    ),
    TERRAIN_APTITUDE_S(
        "s",
        "134cfeaa86e4407a06536fefbab69517d1c4994e1f5b1529230fe4bfc8ab6fe4",
        AssetPrefixes.UI_TERRAIN_APTITUDE,
    ),
    TERRAIN_APTITUDE_SS(
        "ss",
        "457fab9b6bc37c215a24d71c05ec42cc1b791217881c501fb59999ede82dcc33",
        AssetPrefixes.UI_TERRAIN_APTITUDE,
    ),

    /**
     * The owners' marks of the home's 공식 링크 (spec 11.1), not game pictures: the X logo in black
     * (`logo-black.png` of the X brand toolkit's logo package) and in white (its `logo.svg`, an SVG
     * with a white fill, for the dark theme), and the red
     * YouTube icon (`yt_icon_red_digital.png` of its Core YouTube icon package), each unmodified.
     */
    BRAND_X_BLACK("x-black", "391a3a86f40e253b584defa5f284c7402a2175a705ebb2b4b9460112fc92dc77", AssetPrefixes.BRAND),
    BRAND_X_WHITE(
        "x-white",
        "dd46f96b6f47fcd33683b79ddfaf3daca1d4f8aeba3c0f2bde1584c69cc699d4",
        AssetPrefixes.BRAND,
        ImageFormat.SVG,
    ),
    BRAND_YOUTUBE("youtube", "1027b1b0517727adb9697155a270744381c3ce9b047b1c8bd8a9389dc7d07a83", AssetPrefixes.BRAND),
}
