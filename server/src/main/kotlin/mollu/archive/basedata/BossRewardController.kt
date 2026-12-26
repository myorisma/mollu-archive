package mollu.archive.basedata

import io.swagger.v3.oas.annotations.media.Schema
import io.swagger.v3.oas.annotations.responses.ApiResponse
import mollu.archive.assets.AssetTakedown
import mollu.archive.assets.AssetsProperties
import mollu.archive.assets.DetailPictureKind
import mollu.archive.jooq.tables.references.BOSSES
import mollu.archive.jooq.tables.references.BOSS_TROPHIES
import mollu.archive.jooq.tables.references.DETAIL_PICTURES
import mollu.archive.jooq.tables.references.REWARD_ITEMS
import mollu.archive.jooq.tables.references.SEASONS
import mollu.archive.jooq.tables.references.SEASON_SCORE_REWARDS
import org.jooq.DSLContext
import org.jooq.impl.DSL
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

/** The boss page's 순위 보상 and 점수 보상 (spec 4.1, design standard 88.8 to 88.10). */
data class BossRewardsResponse(
    /** The rank rewards of the kinds the boss has, from the hand-kept file: 총력전 then 대결전, kr then jp. */
    val rankRewards: List<RankRewardTableResponse>,
    /** The boss's trophies found in SchaleDB, by terrain and grade; a grade's `trophies` name them. */
    val trophies: List<TrophyResponse>,
    /** Each season row of the boss that has score tiers, newest first. */
    val scoreRewards: List<SeasonScoreRewardsResponse>,
)

data class RankRewardTableResponse(
    val content: Content,
    val server: RankServer,
    val grades: List<RankRewardGradeResponse>,
)

data class RankRewardGradeResponse(
    val grade: RaidGrade,
    /** Null with [toRank] when the band is not known (확인 안 됨). */
    val fromRank: Int?,
    /** Null for the last band (and below), or when the band is not known. */
    val toRank: Int?,
    /** The grade picture; null until uploaded or when taken down. */
    val imageUrl: String?,
    /** Empty when not known (the Japan 대결전). */
    val rewards: List<RewardItemResponse>,
    /** The grades of the season boss's trophies this grade gives, each ×1. */
    val trophies: List<RaidGrade>,
)

data class TrophyResponse(
    val terrain: Terrain,
    val grade: RaidGrade,
    /** Null until uploaded or when taken down. */
    val imageUrl: String?,
)

data class SeasonScoreRewardsResponse(
    /** The merged season's `id` as `GET /seasons` gives it. */
    val seasonId: Long,
    /** Whose tiers: the Japanese or the global season of that merged season. */
    val region: Region,
    /** Lowest score first. */
    val tiers: List<ScoreTierResponse>,
)

data class ScoreTierResponse(
    val score: Long,
    val rewards: List<RewardItemResponse>,
)

/** One reward: SchaleDB's kind and id, the amount, the Korean name and the picture. */
data class RewardItemResponse(
    val kind: RewardKind,
    val id: Int,
    val amount: Int,
    /** Null when SchaleDB has none or while the names are taken down (`game_text_hidden` `rewards`). */
    val name: String?,
    /** Null until uploaded or when taken down. */
    val imageUrl: String?,
    /** It has an end date (the 10회 모집 티켓 of 대결전, 「기한 있음」). */
    val expires: Boolean,
)

/** `GET /bosses/{key}/rewards`: public, like the base data (SecurityConfig). */
@RestController
@RequestMapping("/api/v1")
class BossRewardController(
    private val dsl: DSLContext,
    private val assets: AssetsProperties,
) {
    @GetMapping("/bosses/{key}/rewards")
    @ApiResponse(
        responseCode = "200",
        description = "The boss's rank and score rewards.",
        content = [MediaContent(schema = Schema(implementation = BossRewardsResponse::class))],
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
    // The boss, the flag, the names and the pictures under one snapshot, as in BossSkillController.
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    fun bossRewards(
        @PathVariable key: String,
    ): BossRewardsResponse {
        val boss =
            dsl
                .select(BOSSES.SUPPORTS_TOTAL_ASSAULT, BOSSES.SUPPORTS_GRAND_ASSAULT)
                .from(BOSSES)
                .where(BOSSES.KEY.eq(key))
                .fetchOne() ?: throw ResponseStatusException(HttpStatus.NOT_FOUND, "No such boss.")
        val contents =
            setOfNotNull(
                Content.TOTAL_ASSAULT.takeIf { boss.value1() == true },
                Content.GRAND_ASSAULT.takeIf { boss.value2() == true },
            )
        val rank = RankRewardsFile.tables.filter { it.content in contents }.sortedBy { it.content.ordinal }
        val trophies =
            dsl
                .selectFrom(BOSS_TROPHIES)
                .where(BOSS_TROPHIES.BOSS_KEY.eq(key))
                .fetch()
                .map { Triple(code<Terrain>(it.terrain), code<RaidGrade>(it.grade), it.furnitureId!!) }
                .sortedWith(compareBy({ it.first.ordinal }, { it.second.ordinal }))
        // The merged season's id is the Japanese row's when a global row is paired with one (V11).
        val s = SEASONS
        val r = SEASON_SCORE_REWARDS
        val scores =
            dsl
                .select(DSL.coalesce(s.JP_SEASON_ID, s.ID), s.REGION, r.TIER, r.SCORE, r.KIND, r.ITEM_ID, r.AMOUNT)
                .from(r)
                .join(s)
                .on(s.ID.eq(r.SEASON_ID))
                .where(s.BOSS_KEY.eq(key))
                .orderBy(s.STARTS_AT.desc(), s.ID.desc(), r.TIER, r.POSITION)
                .fetch()

        val wanted =
            rank.flatMap { table -> table.grades.flatMap { grade -> grade.rewards.map { it.kind to it.id } } } +
                scores.map { code<RewardKind>(it.value5()) to it.value6()!! }
        val names = if (BaseDataTables(dsl).rewardsHidden()) emptyMap() else names(wanted)
        val pictures =
            pictureUrls(
                wanted.map { (kind, id) -> PICTURE_KINDS.getValue(kind).value to id.toString() } +
                    trophies.map { DetailPictureKind.REWARD_FURNITURE.value to it.third.toString() } +
                    RaidGrade.entries.map { DetailPictureKind.RAID_GRADE.value to it.code },
            )

        fun item(
            kind: RewardKind,
            id: Int,
            amount: Int,
            expires: Boolean = false,
        ) = RewardItemResponse(
            kind,
            id,
            amount,
            names[kind to id],
            pictures[PICTURE_KINDS.getValue(kind).value to id.toString()],
            expires,
        )

        return BossRewardsResponse(
            rankRewards =
                rank.map { table ->
                    RankRewardTableResponse(
                        table.content,
                        table.server,
                        table.grades.map { g ->
                            RankRewardGradeResponse(
                                grade = g.grade,
                                fromRank = g.fromRank,
                                toRank = g.toRank,
                                imageUrl = pictures[DetailPictureKind.RAID_GRADE.value to g.grade.code],
                                rewards = g.rewards.map { item(it.kind, it.id, it.amount, it.expires) },
                                trophies = g.trophies,
                            )
                        },
                    )
                },
            trophies =
                trophies.map { (terrain, grade, id) ->
                    TrophyResponse(terrain, grade, pictures[DetailPictureKind.REWARD_FURNITURE.value to id.toString()])
                },
            scoreRewards =
                scores
                    .groupBy { it.value1()!! to code<Region>(it.value2()) }
                    .map { (season, rows) ->
                        SeasonScoreRewardsResponse(
                            season.first,
                            season.second,
                            rows.groupBy { it.value3() }.values.map { tier ->
                                ScoreTierResponse(
                                    tier.first().value4()!!,
                                    tier.map { item(code(it.value5()), it.value6()!!, it.value7()!!) },
                                )
                            },
                        )
                    },
        )
    }

    private fun names(wanted: List<Pair<RewardKind, Int>>): Map<Pair<RewardKind, Int>, String> {
        if (wanted.isEmpty()) return emptyMap()
        val t = REWARD_ITEMS
        return dsl
            .select(t.KIND, t.ITEM_ID, t.NAME)
            .from(t)
            .where(DSL.row(t.KIND, t.ITEM_ID).`in`(wanted.distinct().map { DSL.row(it.first.code, it.second) }))
            .fetch()
            .associate { (code<RewardKind>(it.value1()) to it.value2()!!) to it.value3()!! }
    }

    /** The shown URL of each wanted (picture kind, code) that has one, as the student detail's pictures. */
    private fun pictureUrls(wanted: List<Pair<String, String>>): Map<Pair<String, String>, String> {
        val p = DETAIL_PICTURES
        val rows =
            dsl
                .select(p.KIND, p.CODE, p.STORAGE_KEY)
                .from(p)
                .where(
                    DSL.row(p.KIND, p.CODE).`in`(wanted.distinct().map { DSL.row(it.first, it.second) }),
                    p.TAKEN_DOWN.isFalse,
                    p.STORAGE_KEY.isNotNull,
                ).fetch()
        val kinds = PICTURE_KINDS.values + DetailPictureKind.RAID_GRADE
        val takenDown = AssetTakedown.takenDownOf(dsl, kinds.map { it.prefix })
        val hidden = kinds.filter { it.prefix in takenDown }.map { it.value }
        return rows
            .filter { it.value1() !in hidden }
            .associate { (it.value1()!! to it.value2()!!) to assets.urlOf(it.value3())!! }
    }

    companion object {
        private val PICTURE_KINDS =
            mapOf(
                RewardKind.ITEM to DetailPictureKind.REWARD_ITEM,
                RewardKind.EQUIPMENT to DetailPictureKind.REWARD_EQUIPMENT,
                RewardKind.CURRENCY to DetailPictureKind.REWARD_CURRENCY,
                RewardKind.FURNITURE to DetailPictureKind.REWARD_FURNITURE,
            )
    }
}
