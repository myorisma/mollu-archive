package mollu.archive.basedata

import io.swagger.v3.oas.annotations.media.Schema
import io.swagger.v3.oas.annotations.responses.ApiResponse
import mollu.archive.jooq.tables.references.BOSSES
import mollu.archive.jooq.tables.references.GIMMICKS
import org.jooq.Condition
import org.jooq.DSLContext
import org.springframework.http.HttpStatus
import org.springframework.http.MediaType
import org.springframework.http.ProblemDetail
import org.springframework.transaction.annotation.Isolation
import org.springframework.transaction.annotation.Transactional
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PathVariable
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RestController
import org.springframework.web.server.ResponseStatusException
import io.swagger.v3.oas.annotations.media.Content as MediaContent

/** `gimmicks.category`: an admin grouping of boss gimmicks, never of common blocks (spec 6.2). */
enum class GimmickCategory(
    override val code: String,
) : BaseDataCode {
    GROGGY_GAUGE("groggy_gauge"),
    HP_PHASE("hp_phase"),
    FIELD_OBJECT("field_object"),
    PERIODIC_PATTERN("periodic_pattern"),
    STACK("stack"),
    POSITION("position"),
    TARGET_LIMIT("target_limit"),
    ;

    companion object {
        fun fromCode(code: String): GimmickCategory? = codeOf<GimmickCategory>(code)
    }
}

data class GimmickListResponse(
    /** By `displayOrder`, then `id`. Switched-off gimmicks included. */
    val gimmicks: List<GimmickResponse>,
)

data class GimmickResponse(
    val id: Long,
    val name: String,
    /** Null for every common block; optional for a boss gimmick. */
    val category: GimmickCategory?,
    /** The player does it (the crane, a pause cancel): the read screen marks it "조작". */
    val playerAction: Boolean,
    val displayOrder: Int,
    /** Off: no longer offered on the palette, but documents that use it keep its name. */
    val active: Boolean,
    /** The screen draws an arrow before the block (spec 6.2). */
    val arrowBefore: Boolean,
    /** Its block may name one student of the party (퇴각, spec 6.2, 6.3). */
    val studentTarget: Boolean,
)

/**
 * The palette's two lists (plan step 8, section 3.3; spec 8): a boss's own gimmicks and the common
 * blocks. They sit with the base data lists, as in spec 8, and anyone may read them
 * (SecurityConfig). Switched-off gimmicks come too, with `active`, so that the editor names the
 * ones a document already uses (decision 2); the palette offers only the active ones. A tactic points only at the common blocks and its boss's gimmicks (spec 6.5-2), so
 * these two lists name every gimmick of a document or a draft.
 */
@RestController
@RequestMapping("/api/v1")
class GimmickController(
    private val dsl: DSLContext,
) {
    @GetMapping("/bosses/{key}/gimmicks")
    @ApiResponse(
        responseCode = "200",
        description = "The boss's own gimmicks, switched-off ones included.",
        content = [MediaContent(schema = Schema(implementation = GimmickListResponse::class))],
    )
    @ApiResponse(
        responseCode = "404",
        description = "No such boss.",
        content = [
            MediaContent(
                mediaType = MediaType.APPLICATION_PROBLEM_JSON_VALUE,
                schema = Schema(implementation = ProblemDetail::class),
            ),
        ],
    )
    // The boss check and the list under one snapshot, as in BaseDataController.
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    fun bossGimmicks(
        @PathVariable key: String,
    ): GimmickListResponse {
        if (!dsl.fetchExists(BOSSES, BOSSES.KEY.eq(key))) {
            throw ResponseStatusException(HttpStatus.NOT_FOUND, "No such boss.")
        }
        return list(GIMMICKS.BOSS_KEY.eq(key))
    }

    @GetMapping("/gimmicks/common")
    @ApiResponse(
        responseCode = "200",
        description = "The common blocks, good for any boss, switched-off ones included.",
        content = [MediaContent(schema = Schema(implementation = GimmickListResponse::class))],
    )
    fun commonGimmicks(): GimmickListResponse = list(GIMMICKS.BOSS_KEY.isNull)

    private fun list(owner: Condition): GimmickListResponse =
        GimmickListResponse(
            dsl
                .selectFrom(GIMMICKS)
                .where(owner)
                .orderBy(GIMMICKS.DISPLAY_ORDER.asc(), GIMMICKS.ID.asc())
                .fetch { r ->
                    GimmickResponse(
                        id = r.id!!,
                        name = r.name!!,
                        category =
                            r.category?.let {
                                checkNotNull(GimmickCategory.fromCode(it)) { "Unknown code in the gimmicks table: $it" }
                            },
                        playerAction = r.playerAction!!,
                        displayOrder = r.displayOrder!!,
                        active = r.active!!,
                        arrowBefore = r.arrowBefore!!,
                        studentTarget = r.studentTarget!!,
                    )
                },
        )
}
