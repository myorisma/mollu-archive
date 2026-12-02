package mollu.archive.basedata

import io.swagger.v3.oas.annotations.media.Schema
import io.swagger.v3.oas.annotations.responses.ApiResponse
import mollu.archive.assets.AssetTakedown
import mollu.archive.assets.AssetsProperties
import mollu.archive.assets.UiIconKind
import mollu.archive.jooq.tables.references.OPERATION_FLAGS
import mollu.archive.jooq.tables.references.UI_ICONS
import org.jooq.DSLContext
import org.jooq.impl.DSL
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RestController
import io.swagger.v3.oas.annotations.media.Content as MediaContent

/**
 * The addresses of the UI pictures (step 11d, spec 7 `GET /icons`): the terrain icons, the
 * attack and defense type icons and the class lettering; the member card marks and the start skill
 * pictures have their places but are always null until those pictures are stored. Made like a student's `imageUrl`; null
 * when the picture is not in the store yet or taken down (the row's flag, or a takedown flag on its
 * prefix). The screen then shows the name alone. Anyone may read it.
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
        val takenDownPrefixes =
            UiIconKind.entries
                .filter { kind ->
                    dsl.fetchExists(DSL.selectOne().from(OPERATION_FLAGS).where(AssetTakedown.covers(kind.prefix)))
                }.toSet()
        val urls =
            dsl.selectFrom(UI_ICONS).fetch().associate { r ->
                val kind = UiIconKind.of(r.kind!!)
                val shown = kind != null && kind !in takenDownPrefixes && !r.takenDown!!
                (r.kind!! to r.code!!) to if (shown) assets.urlOf(r.storageKey) else null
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
            // No picture is in the store yet: the screen draws text badges and number boxes.
            spec = SpecIcons(star = null, weaponStar = null),
            startSkill = StartSkillIcons(button = null, frameHand = null, frameNext = null),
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
    /** The star of the student's star grade (yellow). */
    val star: String?,
    /** The star of the unique weapon's grade (blue). */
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
