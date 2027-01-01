package mollu.archive.basedata

import io.swagger.v3.oas.annotations.media.Schema
import io.swagger.v3.oas.annotations.responses.ApiResponse
import mollu.archive.assets.AssetTakedown
import mollu.archive.assets.AssetsProperties
import mollu.archive.assets.RaidPictureKind
import mollu.archive.jooq.tables.references.MULTI_FLOOR_RAIDS
import mollu.archive.jooq.tables.references.MULTI_FLOOR_RAID_SECTIONS
import mollu.archive.jooq.tables.references.MULTI_FLOOR_RAID_SKILLS
import mollu.archive.jooq.tables.references.RAID_PICTURES
import mollu.archive.jooq.tables.references.TIME_ATTACK_STEPS
import mollu.archive.jooq.tables.references.TIME_ATTACK_STEP_RULES
import mollu.archive.schedule.DungeonType
import mollu.archive.schedule.FloorDrillRun
import mollu.archive.schedule.FloorDrillSeasons
import mollu.archive.schedule.ForecastCalculator
import mollu.archive.schedule.ForecastService
import mollu.archive.schedule.ForecastSource
import mollu.archive.schedule.MultiFloorRaidDetails
import mollu.archive.schedule.TimeAttackDetails
import mollu.archive.security.AuthClock
import mollu.archive.tactic.PortraitFace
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
import java.time.Instant
import io.swagger.v3.oas.annotations.media.Content as MediaContent

/** One server's run of a season. */
data class FloorDrillRunResponse(
    val startsAt: Instant,
    /** Null for no known end. */
    val endsAt: Instant?,
    /** A Korean run the 미래시 predicts (「예상」). */
    val forecast: Boolean,
)

data class MultiFloorRaidListResponse(
    val bosses: List<MultiFloorRaidSummaryResponse>,
)

/** A 제약해제결전 boss on `/bosses`, with the 미래시 card's pictures. */
data class MultiFloorRaidSummaryResponse(
    /** The `PathName` stem: `set`, `chokmah`, `tiphareth`. */
    val bossKey: String,
    val name: String,
    /** Every armor type of the boss's raid IDs, in declaration order. */
    val armorTypes: List<ArmorType>,
    val terrains: List<Terrain>,
    /** Null when missing or taken down; the face point is the boss art file's (50, 50, 1 without one). */
    val portraitUrl: String?,
    val lobbyBgUrl: String?,
    val portraitFace: PortraitFace,
)

data class MultiFloorRaidResponse(
    val boss: MultiFloorRaidSummaryResponse,
    /** The newest raid ID's 구간, lowest first. */
    val sections: List<MultiFloorRaidSectionResponse>,
    val seasons: List<MultiFloorRaidSeasonResponse>,
)

data class MultiFloorRaidSectionResponse(
    val fromFloor: Int,
    val toFloor: Int,
    val minLevel: Int,
    val maxLevel: Int,
    val attackType: BossAttackType,
    /** In SchaleDB's order; null while the text is taken down (`game_text_hidden` `boss_skills`). */
    val skills: List<MultiFloorRaidSkillResponse>?,
)

/** Game text under spec 11.1 "제약해제결전 skills and 종합전술시험 rules". */
data class MultiFloorRaidSkillResponse(
    val name: String,
    val description: String,
    val kind: BossSkillKind?,
    /** The skill's icon (`detail_pictures` kind `boss_skill`); null without one, or while taken down. */
    val iconUrl: String?,
)

data class MultiFloorRaidSeasonResponse(
    /** Null for a round that cannot be counted. */
    val season: Int?,
    val multiFloorRaidId: Int?,
    val armorType: ArmorType,
    val terrain: Terrain,
    val jp: FloorDrillRunResponse?,
    val kr: FloorDrillRunResponse?,
)

data class DrillListResponse(
    val drills: List<DrillSummaryResponse>,
)

data class DrillSummaryResponse(
    val dungeonType: DungeonType,
    /** The drill's enemy picture and the shared ground; null when missing or taken down. */
    val artUrl: String?,
    val groundUrl: String?,
)

data class DrillResponse(
    val drill: DrillSummaryResponse,
    val seasons: List<DrillSeasonResponse>,
)

data class DrillSeasonResponse(
    /** The drill ID, which is the season's number; null when the round's ID is not known. */
    val season: Int?,
    val armorType: ArmorType,
    val terrain: Terrain,
    /** `normal` for every drill so far; null when unknown. */
    val attackType: BossAttackType?,
    val jp: FloorDrillRunResponse?,
    val kr: FloorDrillRunResponse?,
    /** 1단계 first; empty when the drill's 단계 are not known. */
    val steps: List<DrillStepResponse>,
)

data class DrillStepResponse(
    val step: Int,
    val level: Int,
    val battleSeconds: Int,
    /** Without the terrain and armor rules. */
    val rules: List<DrillRuleResponse>,
)

data class DrillRuleResponse(
    val name: String,
    /** Null while taken down (`game_text_hidden` `drill_rules`). */
    val description: String?,
    /** The rule icon; null when missing or taken down. */
    val iconUrl: String?,
)

/**
 * The 제약해제결전 and 종합전술시험 boss pages (plan 2026-12-28-boss-pages-floor-drill, section 4;
 * design standard 88.15). Public, as `GET /bosses`.
 */
@RestController
@RequestMapping("/api/v1")
class FloorDrillController(
    private val dsl: DSLContext,
    private val assets: AssetsProperties,
    private val clock: AuthClock,
    private val forecasts: ForecastService,
) {
    @GetMapping("/multi-floor-raids")
    @ApiResponse(
        responseCode = "200",
        description = "Every 제약해제결전 boss.",
        content = [MediaContent(schema = Schema(implementation = MultiFloorRaidListResponse::class))],
    )
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    fun multiFloorRaids(): MultiFloorRaidListResponse {
        val pictures = Pictures()
        return MultiFloorRaidListResponse(raidBosses().values.map { pictures.boss(it) })
    }

    @GetMapping("/multi-floor-raids/{bossKey}")
    @ApiResponse(
        responseCode = "200",
        description = "One 제약해제결전 boss: its 구간 and seasons.",
        content = [MediaContent(schema = Schema(implementation = MultiFloorRaidResponse::class))],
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
    // The rows, the flags, the schedule and the 미래시 under one snapshot.
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    fun multiFloorRaid(
        @PathVariable bossKey: String,
    ): MultiFloorRaidResponse {
        val bosses = raidBosses()
        val boss = bosses[bossKey] ?: throw ResponseStatusException(HttpStatus.NOT_FOUND, "No such boss.")
        val newest = boss.ids.max()
        val s = MULTI_FLOOR_RAID_SECTIONS
        val k = MULTI_FLOOR_RAID_SKILLS
        val hidden = BaseDataTables(dsl).bossSkillsHidden()
        val skills =
            dsl
                .selectFrom(k)
                .where(k.RAID_ID.eq(newest))
                .orderBy(k.SECTION, k.POSITION)
                .fetch()
        val icons = bossSkillIconUrls(dsl, assets, skills.mapNotNull { it.icon })
        val bySection = skills.groupBy { it.section!!.toInt() }
        val sections =
            dsl.selectFrom(s).where(s.RAID_ID.eq(newest)).orderBy(s.POSITION).fetch().map { r ->
                MultiFloorRaidSectionResponse(
                    fromFloor = r.fromFloor!!.toInt(),
                    toFloor = r.toFloor!!.toInt(),
                    minLevel = r.minLevel!!.toInt(),
                    maxLevel = r.maxLevel!!.toInt(),
                    attackType = code(r.attackType),
                    skills =
                        if (hidden) {
                            null
                        } else {
                            bySection[r.position!!.toInt()].orEmpty().map {
                                MultiFloorRaidSkillResponse(
                                    it.name!!,
                                    it.description!!,
                                    it.kind?.let(BossSkillKind::fromCode),
                                    it.icon?.let(icons::get),
                                )
                            }
                        },
                )
            }
        val keyOf = bosses.values.flatMap { b -> b.ids.map { it to b.key } }.toMap()
        val seasons =
            seasons().multiFloorRaids().filter { season ->
                val details = season.details as MultiFloorRaidDetails
                (details.multiFloorRaidId?.let { keyOf[it] } ?: details.bossKey) == bossKey
            }
        return MultiFloorRaidResponse(
            Pictures().boss(boss),
            sections,
            seasons.map {
                val details = it.details as MultiFloorRaidDetails
                MultiFloorRaidSeasonResponse(
                    it.season,
                    details.multiFloorRaidId,
                    details.armorTypes.single(),
                    details.terrain,
                    run(it.jp),
                    run(it.kr),
                )
            },
        )
    }

    @GetMapping("/drills")
    @ApiResponse(
        responseCode = "200",
        description = "The four 종합전술시험 kinds.",
        content = [MediaContent(schema = Schema(implementation = DrillListResponse::class))],
    )
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    fun drills(): DrillListResponse {
        val pictures = Pictures()
        return DrillListResponse(DungeonType.entries.map { pictures.drill(it) })
    }

    @GetMapping("/drills/{dungeonType}")
    @ApiResponse(
        responseCode = "200",
        description = "One 종합전술시험 kind: its seasons with their 단계 and rules.",
        content = [MediaContent(schema = Schema(implementation = DrillResponse::class))],
    )
    @ApiResponse(
        responseCode = "404",
        description = "No such drill kind.",
        content = [
            MediaContent(
                mediaType = MediaType.APPLICATION_PROBLEM_JSON_VALUE,
                schema = Schema(implementation = ProblemDetail::class),
            ),
        ],
    )
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    fun drill(
        @PathVariable dungeonType: String,
    ): DrillResponse {
        val type =
            DungeonType.entries.firstOrNull { it.code == dungeonType }
                ?: throw ResponseStatusException(HttpStatus.NOT_FOUND, "No such drill kind.")
        val seasons = seasons().drills().filter { (it.details as TimeAttackDetails).dungeonType == type }
        val ids = seasons.mapNotNull { it.season }
        val hidden = FloorDrillTables(dsl).drillRulesHidden()
        val pictures = Pictures()
        val u = TIME_ATTACK_STEP_RULES
        val rules =
            dsl.selectFrom(u).where(u.TIME_ATTACK_ID.`in`(ids)).orderBy(u.POSITION).fetch().groupBy {
                it.timeAttackId!! to it.step!!.toInt()
            }
        val t = TIME_ATTACK_STEPS
        val steps =
            dsl
                .selectFrom(
                    t,
                ).where(t.TIME_ATTACK_ID.`in`(ids))
                .orderBy(t.STEP)
                .fetch()
                .groupBy({ it.timeAttackId!! }) { r ->
                    DrillStepResponse(
                        r.step!!.toInt(),
                        r.enemyLevel!!.toInt(),
                        r.battleSeconds!!,
                        rules[r.timeAttackId!! to r.step!!.toInt()].orEmpty().map {
                            DrillRuleResponse(
                                it.name!!,
                                it.description?.takeUnless { hidden },
                                pictures.raid(RaidPictureKind.TIMEATTACK_RULE, it.icon!!),
                            )
                        },
                    )
                }
        return DrillResponse(
            pictures.drill(type),
            seasons.map {
                val details = it.details as TimeAttackDetails
                DrillSeasonResponse(
                    it.season,
                    details.armorTypes.single(),
                    details.terrain,
                    details.attackType,
                    run(it.jp),
                    run(it.kr),
                    it.season?.let { id -> steps[id] }.orEmpty(),
                )
            },
        )
    }

    private fun seasons(): FloorDrillSeasons {
        val input = ForecastSource(dsl).read(clock.now())
        return FloorDrillSeasons(input, ForecastCalculator(input).calculate().items)
    }

    private fun run(run: FloorDrillRun?) = run?.let { FloorDrillRunResponse(it.span.start, it.span.end, it.forecast) }

    private class RaidBoss(
        val key: String,
        val name: String,
        val ids: List<Int>,
        val armorTypes: List<ArmorType>,
        val terrains: List<Terrain>,
    )

    /** The bosses of `multi_floor_raids` by key, in the order of their first raid ID. */
    private fun raidBosses(): Map<String, RaidBoss> {
        val r = MULTI_FLOOR_RAIDS
        return dsl
            .selectFrom(r)
            .orderBy(r.RAID_ID)
            .fetch()
            .groupBy { it.bossKey!! }
            .mapValues { (key, rows) ->
                RaidBoss(
                    key,
                    // The newest ID's name, as its 구간.
                    rows.last().name!!,
                    rows.map { it.raidId!! },
                    rows.map { code<ArmorType>(it.armorType) }.distinct().sorted(),
                    rows.map { code<Terrain>(it.terrain) }.distinct().sorted(),
                )
            }
    }

    /** The 미래시 card pictures (design standard 52.3), each table read once. */
    private inner class Pictures {
        private val takenDown = AssetTakedown.takenDownOf(dsl, RaidPictureKind.entries.map { it.prefix })
        private val stored =
            dsl
                .select(RAID_PICTURES.KIND, RAID_PICTURES.NAME, RAID_PICTURES.STORAGE_KEY)
                .from(RAID_PICTURES)
                .where(RAID_PICTURES.TAKEN_DOWN.isFalse.and(RAID_PICTURES.STORAGE_KEY.isNotNull))
                .fetch()
                .associate { (it.value1()!! to it.value2()!!) to it.value3()!! }

        fun raid(
            kind: RaidPictureKind,
            name: String,
        ): String? = if (kind.prefix in takenDown) null else assets.urlOf(stored[kind.value to name])

        fun boss(boss: RaidBoss): MultiFloorRaidSummaryResponse {
            val portrait = raid(RaidPictureKind.MULTI_FLOOR_RAID, boss.key)
            val face = forecasts.multiFloorRaidFaces[boss.key]
            return MultiFloorRaidSummaryResponse(
                boss.key,
                boss.name,
                boss.armorTypes,
                boss.terrains,
                portrait,
                raid(RaidPictureKind.MULTI_FLOOR_RAID, RaidPictureKind.LOBBY_BG),
                if (portrait == null ||
                    face == null
                ) {
                    PortraitFace.CENTER
                } else {
                    PortraitFace(face.x, face.y, face.scale.toDouble())
                },
            )
        }

        fun drill(type: DungeonType) =
            DrillSummaryResponse(
                type,
                raid(RaidPictureKind.DRILL_ENEMY, type.code),
                raid(RaidPictureKind.DRILL_ENEMY, RaidPictureKind.DRILL_GROUND),
            )
    }
}
