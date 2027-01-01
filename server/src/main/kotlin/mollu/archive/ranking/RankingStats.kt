package mollu.archive.ranking

import io.swagger.v3.oas.annotations.Parameter
import io.swagger.v3.oas.annotations.Parameters
import io.swagger.v3.oas.annotations.enums.ParameterIn
import io.swagger.v3.oas.annotations.media.ArraySchema
import io.swagger.v3.oas.annotations.media.Schema
import io.swagger.v3.oas.annotations.responses.ApiResponse
import jakarta.servlet.http.HttpServletRequest
import mollu.archive.basedata.ArmorType
import mollu.archive.basedata.Content
import mollu.archive.basedata.Difficulty
import mollu.archive.jooq.tables.references.RANKING_COMPOSITIONS
import mollu.archive.jooq.tables.references.RANKING_DIFFICULTIES
import mollu.archive.jooq.tables.references.RANKING_FEWEST_WEAPON_CLEARS
import mollu.archive.jooq.tables.references.RANKING_RAIDS
import mollu.archive.jooq.tables.references.RANKING_STUDENT_USAGE
import mollu.archive.jooq.tables.references.SEASONS
import mollu.archive.jooq.tables.references.STUDENTS
import mollu.archive.stats.StudentNotFoundException
import org.jooq.Condition
import org.jooq.DSLContext
import org.jooq.Field
import org.jooq.JSON
import org.jooq.Record
import org.jooq.impl.DSL
import org.jooq.impl.SQLDataType
import org.springframework.http.HttpStatus
import org.springframework.http.MediaType
import org.springframework.http.ProblemDetail
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Isolation
import org.springframework.transaction.annotation.Transactional
import org.springframework.web.ErrorResponseException
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PathVariable
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RestController
import tools.jackson.databind.json.JsonMapper
import tools.jackson.module.kotlin.readValue
import java.time.Instant
import io.swagger.v3.oas.annotations.media.Content as MediaContent

/** `GET /ranking-stats/seasons`: every season with Japan ranking data (japan ranking stats plan 8). */
data class RankingSeasonListResponse(
    /** Newest Japanese start first. A season not in it has no data. */
    val seasons: List<RankingSeason>,
)

/** One season's Japan ranking data, without its curve. */
data class RankingSeason(
    /** The merged season's `id` as `GET /seasons` gives it (the Japanese row). */
    val seasonId: Long,
    val content: Content,
    /** Who made the files: `plana`, `herdatasam` or `leerdix`. */
    val source: String,
    /** The runs the file has: not the number of players. */
    val runs: Int,
    /** Runs with teams in the file, kept even when the team tables were left out (see [difficulties]). */
    val teamRuns: Int,
    /** Every run up to this rank has teams in the file; 0 when rank 1 has none. */
    val teamsCompleteToRank: Int,
    /** The file has the opening skill order. */
    val hasOpeningOrder: Boolean,
    val platinumRank: Int,
    /** The score at [platinumRank]; null when the file has fewer runs. */
    val cut: Int?,
    /** By armour type, then difficulty from the highest. */
    val difficulties: List<RankingDifficulty>,
    val importedAt: Instant,
)

/**
 * One armour type and difficulty. [armorType] is null for 총력전; [difficulty] is null where the
 * difficulty of the runs is not known. These two name the bucket the other answers filter on.
 */
data class RankingDifficulty(
    val armorType: ArmorType?,
    val difficulty: Difficulty?,
    val runs: Int,
    /**
     * Clears with teams as stored: the base of compositions and usage without a filter. 0 in every
     * bucket when the season has no teams, or the import left them out.
     */
    val teamClears: Int,
    /** 총력전 only: 대결전 files have no rank range per difficulty. */
    val rankFrom: Int?,
    val rankTo: Int?,
    val scoreFrom: Int?,
    val scoreTo: Int?,
)

/** `GET /ranking-stats/seasons/{seasonId}`: the season with its whole curve, for the graph. */
data class RankingSeasonDetailResponse(
    val season: RankingSeason,
    /** `[rank, score]` pairs by rank, every one a real run (plan 7). */
    val curve: List<List<Int>>,
    /** The clears in steps of 10,000 points (plan 7 "The score bars"); null for a raid stored before them. */
    val scoreBars: RankingScoreBarsResponse?,
)

/** `width`: the points of one step. `bars`: `[from, count]` with the lowest score first, only steps with a clear. */
data class RankingScoreBarsResponse(
    val width: Int,
    val bars: List<List<Int>>,
)

/** `GET /ranking-stats/seasons/{seasonId}/compositions`: one page of sets of parties. */
data class RankingCompositionsResponse(
    /** Most clears first, then the best rank. Empty past the last page. */
    val items: List<RankingComposition>,
    /** From 1. */
    val page: Int,
    val totalPages: Int,
    val totalCount: Int,
)

/** One set of parties that cleared: the same whatever the order of the parties or their students. */
data class RankingComposition(
    val parties: List<RankingParty>,
    val clears: Int,
    val bestRank: Int,
)

data class RankingParty(
    /** In slot order of the set's best clear. */
    val students: List<Int>,
    /** How often each student of this party was the 조력자, over the set's clears; none: never. */
    val assists: List<RankingAssist>,
    /** The most common opening skill order, aligned with [students]; null when the file has none. */
    val opening: List<Int>?,
    /** The set's clears that used [opening] for this party. */
    val openingClears: Int,
)

data class RankingAssist(
    val studentId: Int,
    val clears: Int,
)

/** `GET /ranking-stats/seasons/{seasonId}/students`: student usage in the clears that match. */
data class RankingStudentsResponse(
    /** The clears that match: the base of every count below. */
    val clears: Int,
    /** Most clears first, then the student id. */
    val students: List<RankingStudentUsage>,
    /** Only without `include` and `exclude`; null when there is none. */
    val fewestWeapons: RankingFewestWeapons?,
)

/**
 * One student. [ownClears] and [assistClears] can add up to more than [clears]: a student can be
 * the player's own and the 조력자 in the same clear.
 */
data class RankingStudentUsage(
    val studentId: Int,
    /** Clears with the student, own or borrowed. */
    val clears: Int,
    val ownClears: Int,
    val assistClears: Int,
    /** Only without `include` and `exclude`: build code (`star1` to `weapon4`) to how often. */
    val ownBuilds: Map<String, Int>?,
    val assistBuilds: Map<String, Int>?,
)

/** The one clear with the fewest 전용무기 among the player's own students; a tie goes to the best rank. */
data class RankingFewestWeapons(
    val weapons: Int,
    /** The season's rank; for 대결전 by the total score. */
    val rank: Int,
    /** For 대결전 the armour type's own score. */
    val score: Int,
    val parties: List<List<RankingMember>>,
)

data class RankingMember(
    val studentId: Int,
    /** `star1` to `weapon4`. */
    val build: String,
    val assist: Boolean,
    /**
     * The member's place in the clear's opening skill order, as in [RankingParty.opening]; null when the
     * file has none or the row was stored before it was kept.
     */
    val opening: Int?,
)

/** `GET /ranking-stats/students/{id}`: where one student was used. */
data class RankingStudentSeasonsResponse(
    val studentId: Int,
    /** Newest Japanese start first, then armour type and difficulty from the highest. */
    val seasons: List<RankingStudentSeason>,
)

data class RankingStudentSeason(
    val seasonId: Long,
    val content: Content,
    val armorType: ArmorType?,
    val difficulty: Difficulty?,
    val clears: Int,
    val ownClears: Int,
    val assistClears: Int,
    /** The bucket's clears with teams: the base of the three above. */
    val teamClears: Int,
)

/** Written by Spring MVC's problem+json handling, as [StudentNotFoundException]. */
class RankingStatsException(
    status: HttpStatus,
    code: String,
    detail: String,
) : ErrorResponseException(
        status,
        ProblemDetail.forStatusAndDetail(status, detail).apply { setProperty("code", code) },
        null,
    ) {
    companion object {
        fun seasonNotFound() =
            RankingStatsException(HttpStatus.NOT_FOUND, "rankingSeasonNotFound", "This season has no ranking data.")

        fun invalidFilter(detail: String) = RankingStatsException(HttpStatus.BAD_REQUEST, "invalidFilter", detail)
    }
}

/** The filters of compositions and usage, read raw so that a wrong one is our problem, not Spring's. */
data class RankingFilter(
    val armorType: ArmorType?,
    val difficulty: Difficulty?,
    val include: List<Int>,
    val exclude: List<Int>,
    val page: Int,
) {
    val filtered get() = include.isNotEmpty() || exclude.isNotEmpty()

    companion object {
        /** As in the tactic list: at most 10 to include, 20 to exclude. */
        const val MAX_INCLUDE = 10
        const val MAX_EXCLUDE = 20

        fun parse(parameters: Map<String, Array<String>>): RankingFilter {
            fun one(name: String) =
                parameters[name]?.let {
                    it.singleOrNull() ?: throw RankingStatsException.invalidFilter("$name is given more than once.")
                }

            fun students(
                name: String,
                max: Int,
            ): List<Int> {
                val values = parameters[name].orEmpty().map { it.toIntOrNull() ?: throw bad(name) }.distinct()
                if (values.size > max) throw bad(name)
                return values
            }
            val include = students("include", MAX_INCLUDE)
            val exclude = students("exclude", MAX_EXCLUDE)
            if (include.any { it in exclude }) {
                throw RankingStatsException.invalidFilter(
                    "A student is in include and exclude.",
                )
            }
            return RankingFilter(
                armorType = one("armorType")?.let { ArmorType.fromCode(it) ?: throw bad("armorType") },
                difficulty = one("difficulty")?.let { Difficulty.fromCode(it) ?: throw bad("difficulty") },
                include = include,
                exclude = exclude,
                page = one("page")?.let { p -> p.toIntOrNull()?.takeIf { it >= 1 } ?: throw bad("page") } ?: 1,
            )
        }

        private fun bad(name: String) = RankingStatsException.invalidFilter("$name is not valid.")
    }
}

/**
 * The stored ranking tables, read only (plan 8). A filter names one bucket of a season, as stored:
 * no `armorType` is the 총력전 bucket, no `difficulty` the one whose difficulty is not known.
 */
@Service
class RankingStatsService(
    private val dsl: DSLContext,
) {
    /** The seasons and their difficulties in one snapshot, as every answer here. */
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    fun seasons(): RankingSeasonListResponse = RankingSeasonListResponse(seasonsWhere(DSL.noCondition()))

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    fun season(seasonId: Long): RankingSeasonDetailResponse {
        val season =
            seasonsWhere(RANKING_RAIDS.SEASON_ID.eq(seasonId)).singleOrNull()
                ?: throw RankingStatsException.seasonNotFound()
        val (curve, bars) =
            dsl
                .select(RANKING_RAIDS.CURVE, RANKING_RAIDS.SCORE_BARS)
                .from(RANKING_RAIDS)
                .where(RANKING_RAIDS.SEASON_ID.eq(seasonId))
                .fetchSingle()
        return RankingSeasonDetailResponse(
            season,
            json.readValue<List<List<Int>>>(curve!!.data()),
            bars?.let { json.readTree(it.data()) }?.let { node ->
                RankingScoreBarsResponse(
                    node["width"].intValue(),
                    node["bars"].values().map { bar -> bar.values().map { it.intValue() } },
                )
            },
        )
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    fun compositions(
        seasonId: Long,
        filter: RankingFilter,
    ): RankingCompositionsResponse {
        val where = compositionsOf(seasonId, filter)
        val c = RANKING_COMPOSITIONS
        val total = dsl.fetchCount(c, where)
        val items =
            dsl
                .select(c.PARTIES, c.CLEARS, c.BEST_RANK)
                .from(c)
                .where(where)
                .orderBy(c.CLEARS.desc(), c.BEST_RANK, c.STUDENTS)
                .limit(PAGE_SIZE)
                .offset((filter.page - 1).toLong() * PAGE_SIZE)
                .fetch { RankingComposition(parties(it.value1()!!), it.value2()!!, it.value3()!!) }
        return RankingCompositionsResponse(items, filter.page, (total + PAGE_SIZE - 1) / PAGE_SIZE, total)
    }

    /**
     * Without a filter: the stored usage with its builds. With one, from the sets that match (plan 8):
     * borrowed is the sets' stored 조력자 counts, own is clears times the student's places in the set
     * minus borrowed, used at all is the clears of the sets that hold the student.
     */
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    fun students(
        seasonId: Long,
        filter: RankingFilter,
    ): RankingStudentsResponse {
        val where = compositionsOf(seasonId, filter)
        val c = RANKING_COMPOSITIONS
        if (!filter.filtered) return unfiltered(seasonId, filter)
        val clears =
            dsl
                .select(
                    DSL.coalesce(DSL.sum(c.CLEARS), DSL.inline(0.toBigDecimal())),
                ).from(c)
                .where(where)
                .fetchSingle()
                .value1()!!
                .toInt()
        val student = DSL.field(DSL.name("u", "student"), SQLDataType.INTEGER)
        val used =
            dsl
                .select(student, DSL.sum(c.CLEARS))
                .from(c, DSL.unnest(c.STUDENTS).`as`("u", "student"))
                .where(where)
                .groupBy(student)
                .fetchMap({ it.value1()!! }, { it.value2()!!.toInt() })
        val party = DSL.field(DSL.name("p", "party"), SQLDataType.JSONB)
        val id = DSL.field(DSL.name("s", "id"), SQLDataType.VARCHAR)
        val borrowed =
            DSL.coalesce(
                DSL.field("({0} -> 'assists' ->> {1})::int", SQLDataType.INTEGER, party, id),
                DSL.inline(0),
            )
        val places =
            dsl
                .select(id, DSL.sum(c.CLEARS), DSL.sum(borrowed))
                .from(
                    c,
                    DSL.table("jsonb_array_elements({0})", c.PARTIES).`as`("p", "party"),
                    DSL.table("jsonb_array_elements_text({0} -> 'students')", party).`as`("s", "id"),
                ).where(where)
                .groupBy(id)
                .fetch()
                .associate { it.value1()!!.toInt() to (it.value2()!!.toInt() to it.value3()!!.toInt()) }
        val students =
            used.map { (studentId, total) ->
                val (appearances, assist) = places.getValue(studentId)
                RankingStudentUsage(studentId, total, appearances - assist, assist, null, null)
            }
        return RankingStudentsResponse(clears, students.sortedWith(USAGE_ORDER), null)
    }

    private fun unfiltered(
        seasonId: Long,
        filter: RankingFilter,
    ): RankingStudentsResponse {
        val d = RANKING_DIFFICULTIES
        val clears =
            dsl
                .select(d.TEAM_CLEARS)
                .from(d)
                .where(d.SEASON_ID.eq(seasonId), bucket(d.ARMOR_TYPE, d.DIFFICULTY, filter))
                .fetchOne()
                ?.value1() ?: 0
        val u = RANKING_STUDENT_USAGE
        val students =
            dsl
                .selectFrom(u)
                .where(u.SEASON_ID.eq(seasonId), bucket(u.ARMOR_TYPE, u.DIFFICULTY, filter))
                .fetch {
                    RankingStudentUsage(
                        it.studentId!!,
                        it.clears!!,
                        it.ownClears!!,
                        it.assistClears!!,
                        json.readValue(it.ownBuilds!!.data()),
                        json.readValue(it.assistBuilds!!.data()),
                    )
                }
        val f = RANKING_FEWEST_WEAPON_CLEARS
        val fewest =
            dsl
                .selectFrom(f)
                .where(f.SEASON_ID.eq(seasonId), bucket(f.ARMOR_TYPE, f.DIFFICULTY, filter))
                .fetchOne {
                    RankingFewestWeapons(
                        it.weapons!!.toInt(),
                        it.rank!!,
                        it.score!!,
                        json.readValue<List<List<StoredMember>>>(it.parties!!.data()).map { party ->
                            party.map { m -> RankingMember(m.id, m.build, m.assist, m.opening) }
                        },
                    )
                }
        return RankingStudentsResponse(clears, students.sortedWith(USAGE_ORDER), fewest)
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    fun student(studentId: Int): RankingStudentSeasonsResponse {
        if (!dsl.fetchExists(STUDENTS, STUDENTS.ID.eq(studentId))) throw StudentNotFoundException()
        val u = RANKING_STUDENT_USAGE
        val d = RANKING_DIFFICULTIES
        val rows =
            dsl
                .select(
                    u.SEASON_ID,
                    SEASONS.CONTENT,
                    SEASONS.STARTS_AT,
                    u.ARMOR_TYPE,
                    u.DIFFICULTY,
                    u.CLEARS,
                    u.OWN_CLEARS,
                    u.ASSIST_CLEARS,
                    d.TEAM_CLEARS,
                ).from(u)
                .join(SEASONS)
                .on(SEASONS.ID.eq(u.SEASON_ID))
                .leftJoin(d)
                .on(
                    d.SEASON_ID.eq(u.SEASON_ID),
                    d.ARMOR_TYPE.isNotDistinctFrom(u.ARMOR_TYPE),
                    d.DIFFICULTY.isNotDistinctFrom(u.DIFFICULTY),
                ).where(u.STUDENT_ID.eq(studentId))
                .fetch()
                .sortedWith(
                    compareByDescending<Record> { it.get(SEASONS.STARTS_AT) }
                        .thenBy { it.get(u.SEASON_ID) }
                        .thenBy(nullsFirst()) { it.get(u.ARMOR_TYPE)?.let { a -> ArmorType.fromCode(a)?.ordinal } }
                        .thenByDescending { it.get(u.DIFFICULTY)?.let { x -> Difficulty.fromCode(x)?.ordinal } ?: -1 },
                ).map {
                    RankingStudentSeason(
                        seasonId = it.get(u.SEASON_ID)!!,
                        content = Content.fromCode(it.get(SEASONS.CONTENT)!!)!!,
                        armorType = it.get(u.ARMOR_TYPE)?.let { a -> ArmorType.fromCode(a) },
                        difficulty = it.get(u.DIFFICULTY)?.let { x -> Difficulty.fromCode(x) },
                        clears = it.get(u.CLEARS)!!,
                        ownClears = it.get(u.OWN_CLEARS)!!,
                        assistClears = it.get(u.ASSIST_CLEARS)!!,
                        // Written with the usage in the same transaction; 0 only if a row is missing.
                        teamClears = it.get(d.TEAM_CLEARS) ?: 0,
                    )
                }
        return RankingStudentSeasonsResponse(studentId, rows)
    }

    private fun seasonsWhere(condition: Condition): List<RankingSeason> {
        val r = RANKING_RAIDS
        val d = RANKING_DIFFICULTIES
        val difficulties =
            dsl
                .selectFrom(d)
                .where(d.SEASON_ID.`in`(DSL.select(r.SEASON_ID).from(r).where(condition)))
                .fetch()
                .groupBy({ it.seasonId!! }) {
                    RankingDifficulty(
                        armorType = it.armorType?.let { a -> ArmorType.fromCode(a) },
                        difficulty = it.difficulty?.let { x -> Difficulty.fromCode(x) },
                        runs = it.runs!!,
                        teamClears = it.teamClears!!,
                        rankFrom = it.rankFrom,
                        rankTo = it.rankTo,
                        scoreFrom = it.scoreFrom,
                        scoreTo = it.scoreTo,
                    )
                }
        return dsl
            .select(
                r.SEASON_ID,
                SEASONS.CONTENT,
                r.SOURCE,
                r.RUNS,
                r.TEAM_RUNS,
                r.TEAMS_COMPLETE_TO_RANK,
                r.HAS_OPENING_ORDER,
                r.PLATINUM_RANK,
                r.CUT,
                r.IMPORTED_AT,
            ).from(r)
            .join(SEASONS)
            .on(SEASONS.ID.eq(r.SEASON_ID))
            .where(condition)
            .orderBy(SEASONS.STARTS_AT.desc(), r.SEASON_ID.desc())
            .fetch {
                val id = it.get(r.SEASON_ID)!!
                RankingSeason(
                    seasonId = id,
                    content = Content.fromCode(it.get(SEASONS.CONTENT)!!)!!,
                    source = it.get(r.SOURCE)!!,
                    runs = it.get(r.RUNS)!!,
                    teamRuns = it.get(r.TEAM_RUNS)!!,
                    teamsCompleteToRank = it.get(r.TEAMS_COMPLETE_TO_RANK)!!,
                    hasOpeningOrder = it.get(r.HAS_OPENING_ORDER)!!,
                    platinumRank = it.get(r.PLATINUM_RANK)!!,
                    cut = it.get(r.CUT),
                    difficulties = difficulties[id].orEmpty().sortedWith(DIFFICULTY_ORDER),
                    importedAt = it.get(r.IMPORTED_AT)!!.toInstant(),
                )
            }
    }

    /** The season's bucket and the students, after checking that both exist. */
    private fun compositionsOf(
        seasonId: Long,
        filter: RankingFilter,
    ): Condition {
        if (!dsl.fetchExists(
                RANKING_RAIDS,
                RANKING_RAIDS.SEASON_ID.eq(seasonId),
            )
        ) {
            throw RankingStatsException.seasonNotFound()
        }
        val named = filter.include + filter.exclude
        if (dsl.fetchCount(STUDENTS, STUDENTS.ID.`in`(named)) != named.size) {
            throw RankingStatsException.invalidFilter("A student does not exist.")
        }
        val c = RANKING_COMPOSITIONS
        var where =
            c.SEASON_ID
                .eq(seasonId)
                .and(bucket(c.ARMOR_TYPE, c.DIFFICULTY, filter))
        // The 조력자 counts as part of the set (plan 8): `students` holds every student of it once.
        if (filter.include.isNotEmpty()) where = where.and(c.STUDENTS.contains(ids(filter.include)))
        if (filter.exclude.isNotEmpty()) where = where.andNot(DSL.arrayOverlap(c.STUDENTS, ids(filter.exclude)))
        return where
    }

    private fun ids(students: List<Int>): Field<Array<Int?>?> =
        DSL.`val`(students.toTypedArray<Int?>(), RANKING_COMPOSITIONS.STUDENTS)

    /**
     * The filter's bucket. `is not distinct from` would read the same, but PostgreSQL cannot use it as
     * an index condition: every set of the season would be read.
     */
    private fun bucket(
        armorType: Field<String?>,
        difficulty: Field<String?>,
        filter: RankingFilter,
    ): Condition =
        (filter.armorType?.let { armorType.eq(it.code) } ?: armorType.isNull)
            .and(filter.difficulty?.let { difficulty.eq(it.code) } ?: difficulty.isNull)

    private fun parties(stored: JSON): List<RankingParty> =
        json.readValue<List<StoredParty>>(stored.data()).map { p ->
            RankingParty(
                students = p.students,
                assists = p.assists.map { (id, clears) -> RankingAssist(id.toInt(), clears) },
                opening = p.opening,
                openingClears = p.openingClears,
            )
        }

    /** The shapes the import writes (V91). */
    private data class StoredParty(
        val students: List<Int>,
        val assists: Map<String, Int>,
        val opening: List<Int>?,
        val openingClears: Int,
    )

    private data class StoredMember(
        val id: Int,
        val build: String,
        val assist: Boolean,
        /** Absent in rows stored before the opening order was kept. */
        val opening: Int? = null,
    )

    companion object {
        const val PAGE_SIZE = 20

        private val json: JsonMapper = JsonMapper.builder().build()

        private val USAGE_ORDER = compareByDescending<RankingStudentUsage> { it.clears }.thenBy { it.studentId }

        private val DIFFICULTY_ORDER =
            compareBy<RankingDifficulty, ArmorType?>(nullsFirst()) { it.armorType }
                .thenByDescending { it.difficulty?.ordinal ?: -1 }
    }
}

private const val PROBLEM_JSON = MediaType.APPLICATION_PROBLEM_JSON_VALUE

/**
 * Anyone (SecurityConfig): public and read only (plan 8). The filters are read raw
 * ([RankingFilter.parse]), so they are described here.
 */
@RestController
@RequestMapping("/api/v1/ranking-stats")
class RankingStatsController(
    private val service: RankingStatsService,
) {
    @GetMapping("/seasons")
    @ApiResponse(
        responseCode = "200",
        description = "Every season with Japan ranking data; the season cards read their cut from it.",
        content = [MediaContent(schema = Schema(implementation = RankingSeasonListResponse::class))],
    )
    fun rankingSeasons(): RankingSeasonListResponse = service.seasons()

    @GetMapping("/seasons/{seasonId}")
    @ApiResponse(
        responseCode = "200",
        description = "The season with its whole curve, for the graph.",
        content = [MediaContent(schema = Schema(implementation = RankingSeasonDetailResponse::class))],
    )
    @ApiResponse(
        responseCode = "400",
        description = "`seasonId` is not a number: Spring's problem+json, without `code`.",
        content = [MediaContent(mediaType = PROBLEM_JSON, schema = Schema(implementation = ProblemDetail::class))],
    )
    @ApiResponse(
        responseCode = "404",
        description = "`code`: `rankingSeasonNotFound`.",
        content = [MediaContent(mediaType = PROBLEM_JSON, schema = Schema(implementation = ProblemDetail::class))],
    )
    fun rankingSeason(
        @PathVariable seasonId: Long,
    ): RankingSeasonDetailResponse = service.season(seasonId)

    @GetMapping("/seasons/{seasonId}/compositions")
    @Parameters(
        Parameter(
            name = "armorType",
            `in` = ParameterIn.QUERY,
            description = "대결전 only; none is the 총력전 bucket.",
            schema = Schema(type = "string", allowableValues = ["light", "heavy", "special", "elastic", "composite"]),
        ),
        Parameter(
            name = "difficulty",
            `in` = ParameterIn.QUERY,
            description = "None is the bucket whose difficulty is not known.",
            schema =
                Schema(
                    type = "string",
                    allowableValues = [
                        "normal", "hard", "very_hard", "hardcore", "extreme", "insane", "torment", "lunatic",
                    ],
                ),
        ),
        Parameter(
            name = "include",
            `in` = ParameterIn.QUERY,
            description = "Student ids, repeated: every one is in the set, as the player's own or as the 조력자.",
            array = ArraySchema(maxItems = RankingFilter.MAX_INCLUDE, schema = Schema(type = "integer")),
        ),
        Parameter(
            name = "exclude",
            `in` = ParameterIn.QUERY,
            description = "Student ids, repeated: none of them is in the set.",
            array = ArraySchema(maxItems = RankingFilter.MAX_EXCLUDE, schema = Schema(type = "integer")),
        ),
    )
    @Parameter(
        name = "page",
        `in` = ParameterIn.QUERY,
        description = "From 1.",
        schema = Schema(type = "integer", minimum = "1", defaultValue = "1"),
    )
    @ApiResponse(
        responseCode = "200",
        description = "One page of ${RankingStatsService.PAGE_SIZE} sets of parties that cleared.",
        content = [MediaContent(schema = Schema(implementation = RankingCompositionsResponse::class))],
    )
    @ApiResponse(
        responseCode = "400",
        description =
            "`code`: `invalidFilter`: a parameter is not valid, given twice, names a student that does not exist, " +
                "or a student is in both lists. Without `code`: `seasonId` is not a number (Spring's problem+json).",
        content = [MediaContent(mediaType = PROBLEM_JSON, schema = Schema(implementation = ProblemDetail::class))],
    )
    @ApiResponse(
        responseCode = "404",
        description = "`code`: `rankingSeasonNotFound`.",
        content = [MediaContent(mediaType = PROBLEM_JSON, schema = Schema(implementation = ProblemDetail::class))],
    )
    fun rankingCompositions(
        @PathVariable seasonId: Long,
        request: HttpServletRequest,
    ): RankingCompositionsResponse = service.compositions(seasonId, RankingFilter.parse(request.parameterMap))

    @GetMapping("/seasons/{seasonId}/students")
    @Parameters(
        Parameter(
            name = "armorType",
            `in` = ParameterIn.QUERY,
            description = "대결전 only; none is the 총력전 bucket.",
            schema = Schema(type = "string", allowableValues = ["light", "heavy", "special", "elastic", "composite"]),
        ),
        Parameter(
            name = "difficulty",
            `in` = ParameterIn.QUERY,
            description = "None is the bucket whose difficulty is not known.",
            schema =
                Schema(
                    type = "string",
                    allowableValues = [
                        "normal", "hard", "very_hard", "hardcore", "extreme", "insane", "torment", "lunatic",
                    ],
                ),
        ),
        Parameter(
            name = "include",
            `in` = ParameterIn.QUERY,
            description = "Student ids, repeated: every one is in the set, as the player's own or as the 조력자.",
            array = ArraySchema(maxItems = RankingFilter.MAX_INCLUDE, schema = Schema(type = "integer")),
        ),
        Parameter(
            name = "exclude",
            `in` = ParameterIn.QUERY,
            description = "Student ids, repeated: none of them is in the set.",
            array = ArraySchema(maxItems = RankingFilter.MAX_EXCLUDE, schema = Schema(type = "integer")),
        ),
    )
    @ApiResponse(
        responseCode = "200",
        description = "Student usage in the clears that match, and the clear with the fewest 전용무기 without a filter.",
        content = [MediaContent(schema = Schema(implementation = RankingStudentsResponse::class))],
    )
    @ApiResponse(
        responseCode = "400",
        description =
            "`code`: `invalidFilter`: a parameter is not valid, given twice, names a student that does not exist, " +
                "or a student is in both lists. Without `code`: `seasonId` is not a number (Spring's problem+json).",
        content = [MediaContent(mediaType = PROBLEM_JSON, schema = Schema(implementation = ProblemDetail::class))],
    )
    @ApiResponse(
        responseCode = "404",
        description = "`code`: `rankingSeasonNotFound`.",
        content = [MediaContent(mediaType = PROBLEM_JSON, schema = Schema(implementation = ProblemDetail::class))],
    )
    fun rankingStudents(
        @PathVariable seasonId: Long,
        request: HttpServletRequest,
    ): RankingStudentsResponse = service.students(seasonId, RankingFilter.parse(request.parameterMap))

    @GetMapping("/students/{id}")
    @ApiResponse(
        responseCode = "200",
        description = "The seasons where the student was used; none when there is none.",
        content = [MediaContent(schema = Schema(implementation = RankingStudentSeasonsResponse::class))],
    )
    @ApiResponse(
        responseCode = "400",
        description = "`id` is not a number: Spring's problem+json, without `code`.",
        content = [MediaContent(mediaType = PROBLEM_JSON, schema = Schema(implementation = ProblemDetail::class))],
    )
    @ApiResponse(
        responseCode = "404",
        description = "`code`: `studentNotFound`.",
        content = [MediaContent(mediaType = PROBLEM_JSON, schema = Schema(implementation = ProblemDetail::class))],
    )
    fun rankingStudent(
        @PathVariable id: Int,
    ): RankingStudentSeasonsResponse = service.student(id)
}
