package mollu.archive.basedata

import io.swagger.v3.oas.annotations.media.Schema
import io.swagger.v3.oas.annotations.responses.ApiResponse
import mollu.archive.assets.AssetPrefixes
import mollu.archive.assets.AssetTakedown
import mollu.archive.assets.AssetsProperties
import mollu.archive.assets.DetailPictureKind
import mollu.archive.assets.UiIconKind
import mollu.archive.jooq.tables.references.DETAIL_PICTURES
import mollu.archive.jooq.tables.references.STUDENTS
import mollu.archive.jooq.tables.references.UI_ICONS
import org.jooq.DSLContext
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RestController
import io.swagger.v3.oas.annotations.media.Content as MediaContent

/**
 * The addresses of the UI pictures (step 11d, spec 7 `GET /icons`): the terrain icons, the
 * attack and defense type icons and the class lettering, and the game UI pictures of the formation
 * card and the undo buttons (the `sprite` rows, spec 11.1, direction.md 27); the start skill
 * pictures have their places but are always null until those pictures are stored. Made like a
 * student's `imageUrl`; null when the picture is not in the store yet or taken down (the row's
 * flag, or a takedown flag on its prefix). The screen then draws its stand-in or shows the name
 * alone. Anyone may read it.
 */
@RestController
@RequestMapping("/api/v1")
class IconsController(
    private val dsl: DSLContext,
    private val assets: AssetsProperties,
) {
    @GetMapping("/icons")
    @ApiResponse(
        responseCode = "200",
        description = "Every UI picture's address, null where there is none.",
        content = [MediaContent(schema = Schema(implementation = IconsResponse::class))],
    )
    fun icons(): IconsResponse {
        val school = DetailPictureKind.SCHOOL
        val takenDown =
            AssetTakedown.takenDownOf(
                dsl,
                UiIconKind.entries.map { it.prefix } + school.prefix + AssetPrefixes.UI_STACK_HELP,
            )
        // Every school a student has or a picture row names; null without a shown picture.
        val emblems =
            dsl
                .select(DETAIL_PICTURES.CODE, DETAIL_PICTURES.STORAGE_KEY, DETAIL_PICTURES.TAKEN_DOWN)
                .from(DETAIL_PICTURES)
                .where(DETAIL_PICTURES.KIND.eq(school.value))
                .fetch()
                .associate { r ->
                    r.value1()!! to if (school.prefix in takenDown || r.value3()!!) null else assets.urlOf(r.value2())
                }
        val schools =
            dsl
                .selectDistinct(STUDENTS.SCHOOL)
                .from(STUDENTS)
                .where(STUDENTS.SCHOOL.isNotNull)
                .fetch(STUDENTS.SCHOOL)
                .filterNotNull()
        val urls =
            dsl.selectFrom(UI_ICONS).fetch().associate { r ->
                val kind = UiIconKind.of(r.kind!!)
                val shown = kind != null && kind.prefix !in takenDown && !r.takenDown!!
                (r.kind!! to r.code!!) to if (shown) assets.urlOf(r.storageKey) else null
            }

        // Fixed keys with no row (spec 11.1): a file not uploaded yet answers 404, and the screen
        // draws its own gauge.
        fun stackHelp(name: String) =
            if (AssetPrefixes.UI_STACK_HELP in takenDown) {
                null
            } else {
                assets.urlOf("${AssetPrefixes.UI_STACK_HELP}$name.png")
            }

        fun url(
            kind: UiIconKind,
            code: String,
        ) = urls[kind.value to code]
        return IconsResponse(
            terrain =
                TerrainIcons(
                    street = url(UiIconKind.TERRAIN, "street"),
                    outdoor = url(UiIconKind.TERRAIN, "outdoor"),
                    indoor = url(UiIconKind.TERRAIN, "indoor"),
                ),
            type =
                TypeIcons(
                    attack = url(UiIconKind.TYPE, "attack"),
                    defense = url(UiIconKind.TYPE, "defense"),
                ),
            role =
                RoleIcons(
                    striker = url(UiIconKind.CLASS, "striker"),
                    special = url(UiIconKind.CLASS, "special"),
                ),
            spec =
                SpecIcons(
                    star = url(UiIconKind.SPRITE, "card-star"),
                    weaponStar = url(UiIconKind.SPRITE, "card-weapon-star"),
                ),
            // No picture is in the store yet: the screen draws the toggle's icon and number boxes.
            startSkill = StartSkillIcons(button = null, frameHand = null, frameNext = null),
            tacticRole =
                TacticRoleIcons(
                    dealer = url(UiIconKind.SPRITE, "role-dealer"),
                    tanker = url(UiIconKind.SPRITE, "role-tanker"),
                    healer = url(UiIconKind.SPRITE, "role-healer"),
                    supporter = url(UiIconKind.SPRITE, "role-supporter"),
                    vehicle = url(UiIconKind.SPRITE, "role-vehicle"),
                ),
            card =
                CardIcons(
                    roleTab = url(UiIconKind.SPRITE, "card-role-tab"),
                    assist = url(UiIconKind.SPRITE, "card-assist"),
                    digits = url(UiIconKind.SPRITE, "card-digits"),
                    ground = url(UiIconKind.SPRITE, "card-ground"),
                ),
            common =
                CommonIcons(
                    undo = url(UiIconKind.SPRITE, "undo"),
                    heart = url(UiIconKind.SPRITE, "heart"),
                ),
            block = BlockIcons(manualControl = url(UiIconKind.SPRITE, "manual-control")),
            button =
                ButtonIcons(
                    subPattern = url(UiIconKind.SPRITE, "btn-sub-pattern"),
                    okPattern = url(UiIconKind.SPRITE, "btn-ok-pattern"),
                    finalPattern = url(UiIconKind.SPRITE, "btn-fin-pattern"),
                    dangerPattern = url(UiIconKind.SPRITE, "btn-red-pattern"),
                ),
            comingSoon =
                ComingSoonIcons(
                    video = url(UiIconKind.COMING_SOON, "soon-video"),
                    poster = url(UiIconKind.COMING_SOON, "soon-poster"),
                ),
            school = (schools + emblems.keys).toSortedSet().associateWith { emblems[it] },
            gacha =
                GachaIcons(
                    pickup = url(UiIconKind.GACHA, "pickup"),
                    new = url(UiIconKind.GACHA, "new"),
                    first = url(UiIconKind.GACHA, "first-word"),
                ),
            giftGrade =
                GiftGradeIcons(
                    best = url(UiIconKind.GIFT_GRADE, "best"),
                    love = url(UiIconKind.GIFT_GRADE, "love"),
                    like = url(UiIconKind.GIFT_GRADE, "like"),
                ),
            terrainAptitude =
                TerrainAptitudeIcons(
                    d = url(UiIconKind.TERRAIN_APTITUDE, "d"),
                    c = url(UiIconKind.TERRAIN_APTITUDE, "c"),
                    b = url(UiIconKind.TERRAIN_APTITUDE, "b"),
                    a = url(UiIconKind.TERRAIN_APTITUDE, "a"),
                    s = url(UiIconKind.TERRAIN_APTITUDE, "s"),
                    ss = url(UiIconKind.TERRAIN_APTITUDE, "ss"),
                ),
            stackHelp =
                StackHelpIcons(
                    normal = stackHelp("normal"),
                    limited = stackHelp("limited"),
                    normalNarrow = stackHelp("normal-narrow"),
                    limitedNarrow = stackHelp("limited-narrow"),
                ),
        )
    }
}

data class IconsResponse(
    /** The terrain icons, by the terrain code of the API. */
    val terrain: TerrainIcons,
    /** The type icons: one picture for every attack type and one for every defense type. */
    val type: TypeIcons,
    /** The class lettering, by the student `role` code (spec 11.1). */
    val role: RoleIcons,
    /** The marks of a member card: the star grade and the unique weapon's star grade. */
    val spec: SpecIcons,
    /** The start skill picker: its button and the number frames of the order. */
    val startSkill: StartSkillIcons,
    /** The role icons of a formation card's role tab, by the student `tacticRole` code. */
    val tacticRole: TacticRoleIcons,
    /** The other parts of a formation card: the role tab shape, the assist badge, the digits, the ground. */
    val card: CardIcons,
    /** Pictures used across screens: the undo icon and the like heart. */
    val common: CommonIcons,
    /** The marks on step blocks and palette pieces: the manual-control hand. */
    val block: BlockIcons,
    /** The parts of the in-game buttons: the patterns of the white, blue, yellow and red buttons. */
    val button: ButtonIcons,
    /** The 준비 중 page's clip and its still (spec 11.1 "준비 중 animation"). */
    val comingSoon: ComingSoonIcons,
    /** The 미래시 pickup zone's "Pick Up!" tab and "New" sticker (design standard 55). */
    val gacha: GachaIcons,
    /**
     * The school emblems (학생부's 학교 filter), by SchaleDB `School` code as stored: every school a student
     * has or a picture row names. Null without a picture, while its row is taken down, or while
     * `ui/school/` is taken down.
     */
    val school: Map<String, String?>,
    /** The favourite gifts' grade faces, best to like (design standard 68.8). */
    val giftGrade: GiftGradeIcons,
    /** The 지형 적성 faces, by the aptitude code of the API (design standard 68.17). */
    val terrainAptitude: TerrainAptitudeIcons,
    /** The 모집 기록 form's 스택 help pictures, 통상 and 한정, wide and narrow (spec 11.1, design standard 94.2). */
    val stackHelp: StackHelpIcons,
)

data class TerrainIcons(
    val street: String?,
    val outdoor: String?,
    val indoor: String?,
)

data class TypeIcons(
    val attack: String?,
    val defense: String?,
)

data class RoleIcons(
    val striker: String?,
    val special: String?,
)

data class SpecIcons(
    /** The star of the student's star grade (gold). */
    val star: String?,
    /** The star of the unique weapon's grade (sky). */
    val weaponStar: String?,
)

data class StartSkillIcons(
    /** The start skill toggle button. */
    val button: String?,
    /** The frame of an order number in hand at the start (1 to 3). */
    val frameHand: String?,
    /** The frame of an order number that comes in after (4 and 5). */
    val frameNext: String?,
)

data class TacticRoleIcons(
    val dealer: String?,
    val tanker: String?,
    val healer: String?,
    val supporter: String?,
    /** Vehicle, the tactical support role. */
    val vehicle: String?,
)

data class CardIcons(
    /** The white role tab at the card's bottom right; the role icon goes inside it. */
    val roleTab: String?,
    /** The assist badge that hangs from the card's top. */
    val assist: String?,
    /** The digit sheet of the star's number: 0 to 4 on the top row, 5 to 9 below, in equal cells. */
    val digits: String?,
    /** The ground behind the face: one pale sky plate for every attack type, already leaning like the card. */
    val ground: String?,
)

data class CommonIcons(
    /** The undo icon before the words of an undo button. */
    val undo: String?,
    /**
     * The like heart: the pressed like button of the read screen and the like mark of the tactic
     * list card (spec 11.1). The screen draws a filled heart when it is null or fails to load.
     */
    val heart: String?,
)

data class BlockIcons(
    /**
     * The hand before a player-controlled gimmick or common block, on the palette pieces and the step
     * blocks (spec 11.1). The screen draws its SVG hand when it is null or fails to load.
     */
    val manualControl: String?,
)

data class ButtonIcons(
    /** The pattern laid over the white secondary button (the read screen's 편집). */
    val subPattern: String?,
    /** The pattern laid over the blue confirm button (the login popup's 로그인 and 동의하고 로그인). */
    val okPattern: String?,
    /** The pattern laid over the yellow final button (the sign-up's 가입하기). */
    val finalPattern: String?,
    /** The pattern laid over the red danger button (삭제, 탈퇴, 버리기). */
    val dangerPattern: String?,
)

data class ComingSoonIcons(
    /** The looping MP4 of the 준비 중 page; the page is text only when it is null or fails to load. */
    val video: String?,
    /** Its still first frame, optional: drawn instead of the clip under reduced motion. */
    val poster: String?,
)

data class GachaIcons(
    /** "Pick Up!", the label of a row's pickup zone; the text "Pick Up!" when it is null or fails. */
    val pickup: String?,
    /** "New", the sticker on a 신규 pickup student; the text "New" when it is null or fails. */
    val new: String?,
    /** 초회, the 「초회!」 lettering on a pickup's first copy in 내 모집 기록; the text 「초회!」 when it is null or fails. */
    val first: String?,
)

/** The three gift-grade faces: each is null without a picture or under a takedown. */
data class GiftGradeIcons(
    val best: String?,
    val love: String?,
    val like: String?,
)

/** The six terrain aptitude faces: each is null without a picture or under a takedown. */
data class TerrainAptitudeIcons(
    val d: String?,
    val c: String?,
    val b: String?,
    val a: String?,
    val s: String?,
    val ss: String?,
)

/**
 * The 스택 help pictures (spec 11.1 "Exception: the 스택 help picture"): fixed keys under
 * `ui/stack-help/`, null while the prefix is taken down. A file not uploaded yet still has its
 * address; the screen draws its own gauge when the picture fails to load.
 */
data class StackHelpIcons(
    /** 통상, for a bubble whose content is 21.5rem or wider. */
    val normal: String?,
    /** 한정, wide. */
    val limited: String?,
    /** 통상, narrow, with larger labels. */
    val normalNarrow: String?,
    /** 한정, narrow. */
    val limitedNarrow: String?,
)
