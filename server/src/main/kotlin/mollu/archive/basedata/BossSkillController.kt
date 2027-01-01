package mollu.archive.basedata

import io.swagger.v3.oas.annotations.media.Schema
import io.swagger.v3.oas.annotations.responses.ApiResponse
import mollu.archive.assets.AssetTakedown
import mollu.archive.assets.AssetsProperties
import mollu.archive.assets.DetailPictureKind
import mollu.archive.jooq.tables.references.BOSSES
import mollu.archive.jooq.tables.references.BOSS_SKILLS
import mollu.archive.jooq.tables.references.BOSS_SKILL_DESCRIPTIONS
import mollu.archive.jooq.tables.references.DETAIL_PICTURES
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

data class BossSkillListResponse(
    /** In SchaleDB's order; null while the text is taken down (`game_text_hidden` `boss_skills`). */
    val skills: List<BossSkillResponse>?,
)

/** A boss skill's name and description, game text under spec 11.1 "Exception: boss skill text". */
data class BossSkillResponse(
    val name: String,
    /**
     * SchaleDB's `Desc` with the marks named and its formatting tags dropped (SchaleDbParser), on the
     * highest difficulty that has the skill.
     */
    val description: String,
    /** EX or 강화 (`SkillType`); null when unknown or before the next import. */
    val kind: BossSkillKind?,
    /** The text on each difficulty that has the skill, NORMAL first; empty before the next import. */
    val descriptions: List<BossSkillDifficultyText>,
    /** The skill's icon (`detail_pictures` kind `boss_skill`); null without one, or while taken down. */
    val iconUrl: String?,
)

data class BossSkillDifficultyText(
    val difficulty: Difficulty,
    val description: String,
)

/** The boss page's 보스 스킬 (design standard 88.6): public, like the base data (SecurityConfig). */
@RestController
@RequestMapping("/api/v1")
class BossSkillController(
    private val dsl: DSLContext,
    private val assets: AssetsProperties,
) {
    @GetMapping("/bosses/{key}/skills")
    @ApiResponse(
        responseCode = "200",
        description = "The boss's skills; null while they are taken down.",
        content = [MediaContent(schema = Schema(implementation = BossSkillListResponse::class))],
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
    // The boss check, the flag and the list under one snapshot, as in GimmickController.
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    fun bossSkills(
        @PathVariable key: String,
    ): BossSkillListResponse {
        if (!dsl.fetchExists(BOSSES, BOSSES.KEY.eq(key))) {
            throw ResponseStatusException(HttpStatus.NOT_FOUND, "No such boss.")
        }
        if (BaseDataTables(dsl).bossSkillsHidden()) return BossSkillListResponse(null)
        val d = BOSS_SKILL_DESCRIPTIONS
        val texts =
            dsl
                .selectFrom(d)
                .where(d.BOSS_KEY.eq(key))
                .orderBy(d.POSITION, d.DIFFICULTY)
                .fetch()
                .mapNotNull { row ->
                    val difficulty = Difficulty.fromSchaleDb(row.difficulty!!.toInt()) ?: return@mapNotNull null
                    row.position!! to BossSkillDifficultyText(difficulty, row.description!!)
                }.groupBy({ it.first }, { it.second })
        val rows =
            dsl
                .selectFrom(BOSS_SKILLS)
                .where(BOSS_SKILLS.BOSS_KEY.eq(key))
                .orderBy(BOSS_SKILLS.POSITION.asc())
                .fetch()
        val icons = bossSkillIconUrls(dsl, assets, rows.mapNotNull { it.icon })
        return BossSkillListResponse(
            rows.map {
                BossSkillResponse(
                    it.name!!,
                    it.description!!,
                    it.kind?.let(BossSkillKind::fromCode),
                    texts[it.position!!].orEmpty(),
                    it.icon?.let(icons::get),
                )
            },
        )
    }
}

/**
 * The shown URL of each boss skill icon code that has a filled row, none while the prefix is taken
 * down (also the 제약해제결전 skills, FloorDrillController).
 */
internal fun bossSkillIconUrls(
    dsl: DSLContext,
    assets: AssetsProperties,
    codes: List<String>,
): Map<String, String> {
    val kind = DetailPictureKind.BOSS_SKILL
    if (codes.isEmpty() || AssetTakedown.isTakenDown(dsl, kind.prefix)) return emptyMap()
    val p = DETAIL_PICTURES
    return dsl
        .select(p.CODE, p.STORAGE_KEY)
        .from(p)
        .where(p.KIND.eq(kind.value), p.CODE.`in`(codes), p.TAKEN_DOWN.isFalse, p.STORAGE_KEY.isNotNull)
        .fetch()
        .associate { it.value1()!! to assets.urlOf(it.value2())!! }
}
