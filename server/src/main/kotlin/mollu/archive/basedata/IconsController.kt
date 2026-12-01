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
 * attack and defense type icons and the class lettering. Made like a student's `imageUrl`; null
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
