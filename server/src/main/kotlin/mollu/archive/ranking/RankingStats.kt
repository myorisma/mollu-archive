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
import mollu.archive.basedata.jpReleaseDays
import mollu.archive.jooq.tables.references.RANKING_ARMOR_SCORES
import mollu.archive.jooq.tables.references.RANKING_CLEAR_PAGES
import mollu.archive.jooq.tables.references.RANKING_COMPOSITIONS
import mollu.archive.jooq.tables.references.RANKING_DIFFICULTIES
import mollu.archive.jooq.tables.references.RANKING_FEWEST_WEAPON_CLEARS
import mollu.archive.jooq.tables.references.RANKING_PARTY_COUNTS
import mollu.archive.jooq.tables.references.RANKING_RAIDS
import mollu.archive.jooq.tables.references.RANKING_STUDENT_USAGE
import mollu.archive.jooq.tables.references.SEASONS
import mollu.archive.jooq.tables.references.STUDENTS
import mollu.archive.schedule.KST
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
import tools.jackson.databind.JsonNode
import tools.jackson.databind.json.JsonMapper
import tools.jackson.module.kotlin.readValue
import java.time.Instant
import java.time.LocalDate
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
    /** 대결전: the cut of each armour type by its own scores (plan 11); empty for 총력전 and until imported again. */
    val armorCuts: List<RankingArmorCut>,
    /** The clears with teams down to [platinumRank], per armour type: the base of `within=platinum`. */
    val platinumTeamClears: List<RankingTeamClears>,
    /**
     * The same down to rank 1,000: the base of `top1000`. Empty when the teams stop before it, and for a
     * season stored before the rank rows (V99) and not imported again.
     */
    val top1000TeamClears: List<RankingTeamClears>,
)

/** One armour type by its own scores, without the zeros. It is no grade of the game. */
data class RankingArmorCut(
    val armorType: ArmorType,
    val runs: Int,
    /** The score at the season's platinum rank in that order; null with fewer [runs]. */
    val cut: Int?,
)

data class RankingTeamClears(
    /** Null for 총력전. */
    val armorType: ArmorType?,
    val clears: Int,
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
    /** The clears with teams from rank 1 to each band, by number of parties; only bands with data. */
    val rankPartyCounts: List<RankingRankPartyCount>,
)

/** `width`: the points of one step. `bars`: `[from, count]` with the lowest score first, only steps with a clear. */
data class RankingScoreBarsResponse(
    val width: Int,
    val bars: List<List<Int>>,
    /**
     * The same in finer steps, from 1위 down to 1.2 times the platinum rank (plan 11). Null where 10,000
     * points are fine enough, without a cut, and for a season imported before it.
     */
    val near: RankingNearBarsResponse?,
)

data class RankingNearBarsResponse(
    val width: Int,
    val bars: List<List<Int>>,
)

data class RankingRankPartyCount(
    /** Null for 총력전. */
    val armorType: ArmorType?,
    /** The band: from rank 1 to this rank, by the season's own rank. */
    val rankTo: Int,
    /** The band's clears with teams for this armour type: the base of [counts]. */
    val clears: Int,
    /** By number of parties, fewest first. */
    val counts: List<RankingPartyCount>,
)

data class RankingPartyCount(
    val parties: Int,
    val clears: Int,
)

/** `GET /ranking-stats/seasons/{seasonId}/armors/{armorType}`: one 대결전 armour type by its own scores. */
data class RankingArmorDetailResponse(
    val armorType: ArmorType,
    val runs: Int,
    val cut: Int?,
    /** `[place, score]` pairs by the place in this armour type's own order. */
    val curve: List<List<Int>>,
    val scoreBars: RankingScoreBarsResponse,
)

/** `GET /ranking-stats/seasons/{seasonId}/clears`: one page of the clears by rank, down to the platinum rank. */
data class RankingClearsResponse(
    /** By the season's rank (in a 대결전 the total's); a rank can be missing. Empty past the last page. */
    val items: List<RankingClear>,
    /** From 1. */
    val page: Int,
    val totalPages: Int,
    val totalCount: Int,
)

data class RankingClear(
    val rank: Int,
    /** In a 대결전 the armour type's own score. */
    val score: Int,
    val parties: List<List<RankingClearMember>>,
)

data class RankingClearMember(
    val studentId: Int,
    /** `star1` to `weapon4`. */
    val build: String,
    val assist: Boolean,
)

/** `GET /ranking-stats/seasons/{seasonId}/compositions`: one page of sets of parties. */
data class RankingCompositionsResponse(
    /** Most clears first, then the best rank. Empty past the last page. */
    val items: List<RankingComposition>,
    /** From 1. */
    val page: Int,
    val totalPages: Int,
    val totalCount: Int,
    /** The clears that match by number of parties, fewest first. */
    val partyCounts: List<RankingPartyCount>,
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
    /**
     * The KST day of the student's first run in Japan, also once out in Korea; where that is not known,
     * the day of the first stored season that used the student. Null when neither is.
     */
    val jpReleasedOn: LocalDate?,
    /** Newest Japanese start first, then armour type and difficulty from the highest. */
    val seasons: List<RankingStudentSeason>,
    /** Over all difficulties; newest Japanese start first, then armour type, `top1000` first. */
    val rankGroups: List<RankingStudentRankGroup>,
)

data class RankingStudentRankGroup(
    val seasonId: Long,
    val content: Content,
    val armorType: ArmorType?,
    /** `top1000`: down to rank 1,000; `platinum`: down to the season's platinum rank. */
    @field:Schema(allowableValues = ["top1000", "platinum"])
    val within: String,
    val clears: Int,
    val ownClears: Int,
    val assistClears: Int,
    /** The group's clears with teams: the base of the three above. */
    val teamClears: Int,
    /** Build code (`star1` to `weapon4`) to how often. */
    val ownBuilds: Map<String, Int>,
    val assistBuilds: Map<String, Int>,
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
    /** Build code (`star1` to `weapon4`) to how often. */
    val ownBuilds: Map<String, Int>,
    val assistBuilds: Map<String, Int>,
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

        fun armorNotFound() =
            RankingStatsException(HttpStatus.NOT_FOUND, "rankingArmorNotFound", "This armour type has no ranking data.")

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
    /** `within=platinum`: the rank group down to the season's platinum rank, in place of a difficulty (plan 11). */
    val platinum: Boolean = false,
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
            val difficulty = one("difficulty")?.let { Difficulty.fromCode(it) ?: throw bad("difficulty") }
            val platinum = one("within")?.let { if (it == "platinum") true else throw bad("within") } ?: false
            if (platinum && difficulty != null) {
                throw RankingStatsException.invalidFilter("within and difficulty are given together.")
            }
            return RankingFilter(
                armorType = armorType(one("armorType")),
                difficulty = difficulty,
                include = include,
                exclude = exclude,
                page = one("page")?.let { p -> p.toIntOrNull()?.takeIf { it >= 1 } ?: throw bad("page") } ?: 1,
                platinum = platinum,
            )
        }

        fun armorType(code: String?): ArmorType? = code?.let { ArmorType.fromCode(it) ?: throw bad("armorType") }

        private fun bad(name: String) = RankingStatsException.invalidFilter("$name is not valid.")
    }
}

/** The query of `/clears`: an armour type, and a page or a rank, not both. */
data class RankingClearsQuery(
    val armorType: ArmorType?,
    val page: Int?,
    val rank: Int?,
) {
    companion object {
        fun parse(parameters: Map<String, Array<String>>): RankingClearsQuery {
            fun one(name: String) =
                parameters[name]?.let {
                    it.singleOrNull() ?: throw RankingStatsException.invalidFilter("$name is given more than once.")
                }

            fun positive(name: String) =
                one(name)?.let { v ->
                    v.toIntOrNull()?.takeIf { it >= 1 }
                        ?: throw RankingStatsException.invalidFilter("$name is not valid.")
                }
            val query =
                RankingClearsQuery(RankingFilter.armorType(one("armorType")), positive("page"), positive("rank"))
            if (query.page != null && query.rank != null) {
                throw RankingStatsException.invalidFilter("page and rank are given together.")
            }
            return query
        }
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
        val p = RANKING_PARTY_COUNTS
        val bands =
            dsl
                .select(p.ARMOR_TYPE, p.RANK_TO, p.PARTIES, p.CLEARS)
                .from(p)
                .where(p.SEASON_ID.eq(seasonId))
                .fetch()
                .groupBy { it.value1() to it.value2()!! }
                .map { (key, rows) ->
                    val counts =
                        rows
                            .map {
                                RankingPartyCount(
                                    it.value3()!!.toInt(),
                                    it.value4()!!,
                                )
                            }.sortedBy { it.parties }
                    RankingRankPartyCount(
                        key.first?.let { ArmorType.fromCode(it) },
                        key.second,
                        counts.sumOf { it.clears },
                        counts,
                    )
                }.sortedWith(
                    compareBy<RankingRankPartyCount, ArmorType?>(nullsFirst()) { it.armorType }.thenBy { it.rankTo },
                )
        return RankingSeasonDetailResponse(
            season,
            json.readValue<List<List<Int>>>(curve!!.data()),
            bars?.let { scoreBars(it) },
            bands,
        )
    }

    /** One armour type of a 대결전 by its own scores (plan 11). */
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    fun armor(
        seasonId: Long,
        armorType: String,
    ): RankingArmorDetailResponse {
        val armor = RankingFilter.armorType(armorType)!!
        platinumRank(seasonId)
        val a = RANKING_ARMOR_SCORES
        val row =
            dsl
                .selectFrom(a)
                .where(a.SEASON_ID.eq(seasonId), a.ARMOR_TYPE.eq(armor.code))
                .fetchOne() ?: throw RankingStatsException.armorNotFound()
        return RankingArmorDetailResponse(
            armor,
            row.runs!!,
            row.cut,
            json.readValue<List<List<Int>>>(row.curve!!.data()),
            scoreBars(row.scoreBars!!),
        )
    }

    /** The clears by rank, one page (plan 11): by `page`, or the page that holds `rank` or the next one stored. */
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    fun clears(
        seasonId: Long,
        query: RankingClearsQuery,
    ): RankingClearsResponse {
        platinumRank(seasonId)
        val p = RANKING_CLEAR_PAGES
        val where =
            p.SEASON_ID.eq(seasonId).and(query.armorType?.let { p.ARMOR_TYPE.eq(it.code) } ?: p.ARMOR_TYPE.isNull)
        val (pages, total) =
            dsl
                .select(DSL.count(), DSL.coalesce(DSL.sum(p.CLEARS), DSL.inline(0.toBigDecimal())))
                .from(p)
                .where(where)
                .fetchSingle()
        val page =
            query.rank?.let { rank ->
                dsl
                    .select(DSL.min(p.PAGE))
                    .from(p)
                    .where(where, p.LAST_RANK.ge(rank))
                    .fetchSingle()
                    .value1() ?: maxOf(pages, 1)
            } ?: query.page ?: 1
        val items =
            dsl
                .select(p.ITEMS)
                .from(p)
                .where(where, p.PAGE.eq(page))
                .fetchOne()
                ?.value1()
                ?.let { text ->
                    json.readTree(text).values().map { clear ->
                        val (rank, score, parties) = clear.values().toList()
                        RankingClear(
                            rank.intValue(),
                            score.intValue(),
                            parties.values().map { party ->
                                party.values().map { m ->
                                    val (id, build, assist) = m.values().toList()
                                    RankingClearMember(id.intValue(), build.stringValue(), assist.booleanValue())
                                }
                            },
                        )
                    }
                }.orEmpty()
        return RankingClearsResponse(items, page, pages, total.toInt())
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    fun compositions(
        seasonId: Long,
        filter: RankingFilter,
    ): RankingCompositionsResponse {
        val where = compositionsOf(seasonId, filter)
        val c = RANKING_COMPOSITIONS
        val total = dsl.fetchCount(c, where)
        val partyCounts =
            dsl
                .select(c.PARTY_COUNT, DSL.sum(c.CLEARS))
                .from(c)
                .where(where)
                .groupBy(c.PARTY_COUNT)
                .orderBy(c.PARTY_COUNT)
                .fetch { RankingPartyCount(it.value1()!!.toInt(), it.value2()!!.toInt()) }
        val items =
            dsl
                .select(c.PARTIES, c.CLEARS, c.BEST_RANK)
                .from(c)
                .where(where)
                .orderBy(c.CLEARS.desc(), c.BEST_RANK, c.STUDENTS)
                .limit(PAGE_SIZE)
                .offset((filter.page - 1).toLong() * PAGE_SIZE)
                .fetch { RankingComposition(parties(it.value1()!!), it.value2()!!, it.value3()!!) }
        return RankingCompositionsResponse(
            items,
            filter.page,
            (total + PAGE_SIZE - 1) / PAGE_SIZE,
            total,
            partyCounts,
        )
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
        if (!filter.filtered) return unfiltered(seasonId, filter, rankTo(seasonId, filter))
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
        rankTo: Int?,
    ): RankingStudentsResponse {
        val d = RANKING_DIFFICULTIES
        val p = RANKING_PARTY_COUNTS
        val clears =
            if (rankTo == null) {
                dsl
                    .select(d.TEAM_CLEARS)
                    .from(d)
                    .where(d.SEASON_ID.eq(seasonId), bucket(d.ARMOR_TYPE, d.DIFFICULTY, filter))
                    .fetchOne()
                    ?.value1() ?: 0
            } else {
                // The base of a rank group is its band in ranking_party_counts (plan 11).
                dsl
                    .select(DSL.coalesce(DSL.sum(p.CLEARS), DSL.inline(0.toBigDecimal())))
                    .from(p)
                    .where(p.SEASON_ID.eq(seasonId), armor(p.ARMOR_TYPE, filter), p.RANK_TO.eq(rankTo))
                    .fetchSingle()
                    .value1()!!
                    .toInt()
            }
        val u = RANKING_STUDENT_USAGE
        val students =
            dsl
                .selectFrom(u)
                .where(u.SEASON_ID.eq(seasonId), bucket(u.ARMOR_TYPE, u.DIFFICULTY, filter), rank(u.RANK_TO, rankTo))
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
        // Not kept for the rank groups.
        val fewest =
            if (rankTo != null) {
                null
            } else {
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
                    u.OWN_BUILDS,
                    u.ASSIST_BUILDS,
                ).from(u)
                .join(SEASONS)
                .on(SEASONS.ID.eq(u.SEASON_ID))
                .leftJoin(d)
                .on(
                    d.SEASON_ID.eq(u.SEASON_ID),
                    d.ARMOR_TYPE.isNotDistinctFrom(u.ARMOR_TYPE),
                    d.DIFFICULTY.isNotDistinctFrom(u.DIFFICULTY),
                ).where(u.STUDENT_ID.eq(studentId), u.RANK_TO.isNull)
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
                        ownBuilds = json.readValue(it.get(u.OWN_BUILDS)!!.data()),
                        assistBuilds = json.readValue(it.get(u.ASSIST_BUILDS)!!.data()),
                    )
                }
        val p = RANKING_PARTY_COUNTS
        val base =
            DSL.field(
                DSL
                    .select(DSL.sum(p.CLEARS))
                    .from(p)
                    .where(
                        p.SEASON_ID.eq(u.SEASON_ID),
                        p.ARMOR_TYPE.isNotDistinctFrom(u.ARMOR_TYPE),
                        p.RANK_TO.eq(u.RANK_TO),
                    ),
            )
        val groups =
            dsl
                .select(
                    u.SEASON_ID,
                    SEASONS.CONTENT,
                    SEASONS.STARTS_AT,
                    u.ARMOR_TYPE,
                    u.RANK_TO,
                    u.CLEARS,
                    u.OWN_CLEARS,
                    u.ASSIST_CLEARS,
                    base,
                    u.OWN_BUILDS,
                    u.ASSIST_BUILDS,
                ).from(u)
                .join(SEASONS)
                .on(SEASONS.ID.eq(u.SEASON_ID))
                .where(u.STUDENT_ID.eq(studentId), u.RANK_TO.isNotNull)
                .fetch()
                .sortedWith(
                    compareByDescending<Record> { it.get(SEASONS.STARTS_AT) }
                        .thenBy { it.get(u.SEASON_ID) }
                        .thenBy(nullsFirst()) { it.get(u.ARMOR_TYPE)?.let { a -> ArmorType.fromCode(a)?.ordinal } }
                        .thenBy { it.get(u.RANK_TO) },
                ).map {
                    RankingStudentRankGroup(
                        seasonId = it.get(u.SEASON_ID)!!,
                        content = Content.fromCode(it.get(SEASONS.CONTENT)!!)!!,
                        armorType = it.get(u.ARMOR_TYPE)?.let { a -> ArmorType.fromCode(a) },
                        within = if (it.get(u.RANK_TO) == RankTally.TOP_GROUP) "top1000" else "platinum",
                        clears = it.get(u.CLEARS)!!,
                        ownClears = it.get(u.OWN_CLEARS)!!,
                        assistClears = it.get(u.ASSIST_CLEARS)!!,
                        // Written with the usage in the same transaction.
                        teamClears = it.get(base)?.toInt() ?: 0,
                        ownBuilds = json.readValue(it.get(u.OWN_BUILDS)!!.data()),
                        assistBuilds = json.readValue(it.get(u.ASSIST_BUILDS)!!.data()),
                    )
                }
        // Plan 5: where the first run is not known, the first stored season that used the student.
        val firstSeason =
            dsl
                .select(DSL.min(SEASONS.STARTS_AT))
                .from(u)
                .join(SEASONS)
                .on(SEASONS.ID.eq(u.SEASON_ID))
                .where(u.STUDENT_ID.eq(studentId))
                .fetchSingle()
                .value1()
        val released = dsl.jpReleaseDays()[studentId] ?: firstSeason?.atZoneSameInstant(KST)?.toLocalDate()
        return RankingStudentSeasonsResponse(studentId, released, rows, groups)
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
        val a = RANKING_ARMOR_SCORES
        val armorCuts =
            // Not the curves and bars: this list is read by every raid card.
            dsl
                .select(a.SEASON_ID, a.ARMOR_TYPE, a.RUNS, a.CUT)
                .from(a)
                .where(a.SEASON_ID.`in`(DSL.select(r.SEASON_ID).from(r).where(condition)))
                .fetch()
                .groupBy({ it.value1()!! }) {
                    RankingArmorCut(ArmorType.fromCode(it.value2()!!)!!, it.value3()!!, it.value4())
                }
        val p = RANKING_PARTY_COUNTS

        // The clears with teams from rank 1 to [rankTo], per season and armour type.
        fun teamClearsTo(rankTo: Field<Int?>) =
            dsl
                .select(p.SEASON_ID, p.ARMOR_TYPE, DSL.sum(p.CLEARS))
                .from(p)
                .join(r)
                .on(r.SEASON_ID.eq(p.SEASON_ID), p.RANK_TO.eq(rankTo))
                .where(condition)
                .groupBy(p.SEASON_ID, p.ARMOR_TYPE)
                .fetch()
                .groupBy({ it.value1()!! }) {
                    RankingTeamClears(it.value2()?.let { x -> ArmorType.fromCode(x) }, it.value3()!!.toInt())
                }
        val platinumClears = teamClearsTo(r.PLATINUM_RANK)
        val top1000Clears = teamClearsTo(DSL.inline(RankTally.TOP_GROUP))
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
                    armorCuts = armorCuts[id].orEmpty().sortedBy { c -> c.armorType },
                    platinumTeamClears =
                        platinumClears[id].orEmpty().sortedWith(compareBy(nullsFirst()) { c -> c.armorType }),
                    top1000TeamClears =
                        top1000Clears[id].orEmpty().sortedWith(compareBy(nullsFirst()) { c -> c.armorType }),
                )
            }
    }

    /** The season's platinum rank, or [RankingStatsException.seasonNotFound]. */
    private fun platinumRank(seasonId: Long): Int =
        dsl
            .select(RANKING_RAIDS.PLATINUM_RANK)
            .from(RANKING_RAIDS)
            .where(RANKING_RAIDS.SEASON_ID.eq(seasonId))
            .fetchOne()
            ?.value1() ?: throw RankingStatsException.seasonNotFound()

    /** The rank group the filter names: the platinum rank with `within=platinum`, else none (by difficulty). */
    private fun rankTo(
        seasonId: Long,
        filter: RankingFilter,
    ): Int? = platinumRank(seasonId).takeIf { filter.platinum }

    /** The season's bucket and the students, after checking that both exist. */
    private fun compositionsOf(
        seasonId: Long,
        filter: RankingFilter,
    ): Condition {
        val rankTo = rankTo(seasonId, filter)
        val named = filter.include + filter.exclude
        if (dsl.fetchCount(STUDENTS, STUDENTS.ID.`in`(named)) != named.size) {
            throw RankingStatsException.invalidFilter("A student does not exist.")
        }
        val c = RANKING_COMPOSITIONS
        var where =
            c.SEASON_ID
                .eq(seasonId)
                .and(bucket(c.ARMOR_TYPE, c.DIFFICULTY, filter))
                .and(rank(c.RANK_TO, rankTo))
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
        armor(armorType, filter)
            .and(filter.difficulty?.let { difficulty.eq(it.code) } ?: difficulty.isNull)

    private fun armor(
        armorType: Field<String?>,
        filter: RankingFilter,
    ): Condition = filter.armorType?.let { armorType.eq(it.code) } ?: armorType.isNull

    /** Every query names its rank group: none is the rows by difficulty (plan 11). */
    private fun rank(
        rankTo: Field<Int?>,
        value: Int?,
    ): Condition = value?.let { rankTo.eq(it) } ?: rankTo.isNull

    private fun scoreBars(stored: JSON): RankingScoreBarsResponse {
        val node = json.readTree(stored.data())

        fun bars(of: JsonNode) = of["bars"].values().map { bar -> bar.values().map { it.intValue() } }
        return RankingScoreBarsResponse(
            node["width"].intValue(),
            bars(node),
            node["near"]?.let { RankingNearBarsResponse(it["width"].intValue(), bars(it)) },
        )
    }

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
            name = "within",
            `in` = ParameterIn.QUERY,
            description =
                "`platinum`: the clears down to the season's platinum rank, over all difficulties; " +
                    "not with `difficulty`.",
            schema = Schema(type = "string", allowableValues = ["platinum"]),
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
            name = "within",
            `in` = ParameterIn.QUERY,
            description =
                "`platinum`: the clears down to the season's platinum rank, over all difficulties; " +
                    "not with `difficulty`.",
            schema = Schema(type = "string", allowableValues = ["platinum"]),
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

    @GetMapping("/seasons/{seasonId}/armors/{armorType}")
    @Parameter(
        name = "armorType",
        `in` = ParameterIn.PATH,
        schema = Schema(type = "string", allowableValues = ["light", "heavy", "special", "elastic", "composite"]),
    )
    @ApiResponse(
        responseCode = "200",
        description = "One 대결전 armour type by its own scores: its cut, curve and score bars.",
        content = [MediaContent(schema = Schema(implementation = RankingArmorDetailResponse::class))],
    )
    @ApiResponse(
        responseCode = "400",
        description =
            "`code`: `invalidFilter`: `armorType` is not one we know. Without `code`: `seasonId` is not a number " +
                "(Spring's problem+json).",
        content = [MediaContent(mediaType = PROBLEM_JSON, schema = Schema(implementation = ProblemDetail::class))],
    )
    @ApiResponse(
        responseCode = "404",
        description = "`code`: `rankingSeasonNotFound`, or `rankingArmorNotFound` when the type has no row.",
        content = [MediaContent(mediaType = PROBLEM_JSON, schema = Schema(implementation = ProblemDetail::class))],
    )
    fun rankingArmor(
        @PathVariable seasonId: Long,
        @PathVariable armorType: String,
    ): RankingArmorDetailResponse = service.armor(seasonId, armorType)

    @GetMapping("/seasons/{seasonId}/clears")
    @Parameters(
        Parameter(
            name = "armorType",
            `in` = ParameterIn.QUERY,
            description = "대결전 only; none is the 총력전 list.",
            schema = Schema(type = "string", allowableValues = ["light", "heavy", "special", "elastic", "composite"]),
        ),
        Parameter(
            name = "page",
            `in` = ParameterIn.QUERY,
            description = "From 1; not with `rank`.",
            schema = Schema(type = "integer", minimum = "1", defaultValue = "1"),
        ),
        Parameter(
            name = "rank",
            `in` = ParameterIn.QUERY,
            description = "The page that holds this rank or the next one stored; past the last, the last page.",
            schema = Schema(type = "integer", minimum = "1"),
        ),
    )
    @ApiResponse(
        responseCode = "200",
        description = "One page of ${RankTally.PAGE_SIZE} clears by rank, down to the platinum rank.",
        content = [MediaContent(schema = Schema(implementation = RankingClearsResponse::class))],
    )
    @ApiResponse(
        responseCode = "400",
        description =
            "`code`: `invalidFilter`: a parameter is not valid or given twice, or `page` and `rank` together. " +
                "Without `code`: `seasonId` is not a number (Spring's problem+json).",
        content = [MediaContent(mediaType = PROBLEM_JSON, schema = Schema(implementation = ProblemDetail::class))],
    )
    @ApiResponse(
        responseCode = "404",
        description = "`code`: `rankingSeasonNotFound`.",
        content = [MediaContent(mediaType = PROBLEM_JSON, schema = Schema(implementation = ProblemDetail::class))],
    )
    fun rankingClears(
        @PathVariable seasonId: Long,
        request: HttpServletRequest,
    ): RankingClearsResponse = service.clears(seasonId, RankingClearsQuery.parse(request.parameterMap))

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
