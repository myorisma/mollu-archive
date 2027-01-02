package mollu.archive.ranking

import io.swagger.v3.oas.annotations.media.Schema
import io.swagger.v3.oas.annotations.responses.ApiResponse
import mollu.archive.basedata.ArmorType
import mollu.archive.basedata.BaseDataCode
import mollu.archive.basedata.Content
import mollu.archive.basedata.Difficulty
import mollu.archive.jooq.tables.references.RANKING_DIFFICULTIES
import mollu.archive.jooq.tables.references.RANKING_PARTY_COUNTS
import mollu.archive.jooq.tables.references.RANKING_RAIDS
import mollu.archive.jooq.tables.references.RANKING_STUDENT_USAGE
import mollu.archive.jooq.tables.references.SEASONS
import mollu.archive.schedule.ForecastEventResponse
import mollu.archive.schedule.ForecastResponse
import mollu.archive.schedule.ForecastResult
import mollu.archive.schedule.ForecastService
import mollu.archive.schedule.ForecastState
import mollu.archive.schedule.ForecastStudentResponse
import mollu.archive.schedule.KST
import mollu.archive.schedule.PickupRunType
import mollu.archive.schedule.PickupStudent
import mollu.archive.schedule.RecollectMode
import mollu.archive.schedule.ScheduleKind
import org.jooq.DSLContext
import org.jooq.impl.DSL
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Isolation
import org.springframework.transaction.annotation.Transactional
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RestController
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneOffset
import io.swagger.v3.oas.annotations.media.Content as MediaContent

// 모집 추천 (recruitment guide plan 4 and 5; spec 4.1): the students of the coming and running Korean
// pickups, each with the verdict and the rates of the four groups in Japan's seasons.

/** The four groups, in the order the answer gives them. */
enum class PickupGroup(
    override val code: String,
) : BaseDataCode {
    /** The clears down to rank 1,000. */
    TOP1000("top1000"),

    /** The clears down to the season's platinum rank. */
    PLATINUM("platinum"),

    /** LUNATIC clears, 총력전 only. */
    LUNATIC("lunatic"),

    /** TORMENT and LUNATIC clears. */
    TORMENT_UP("tormentUp"),
}

enum class PickupVerdict(
    override val code: String,
) : BaseDataCode {
    /** In some season of the last year, own use in at least half of the group's clears. */
    RECOMMENDED("recommended"),

    /** Not recommended, with 3 seasons or more. */
    BELOW("below"),

    /** Not recommended, with 1 or 2 seasons. */
    FEW_SEASONS("fewSeasons"),

    /** No season of the last year has the group. */
    NO_DATA("noData"),
}

enum class PickupRunKind(
    override val code: String,
) : BaseDataCode {
    PICKUP("pickup"),
    RECOLLECT("recollect"),
    ENCORE("encore"),
}

enum class PickupRunState(
    override val code: String,
) : BaseDataCode {
    /** Opened in Korea and not ended. */
    RUNNING("running"),
    COMING("coming"),
}

/** `GET /ranking-stats/pickups`. */
data class PickupsResponse(
    /** The end in Japan of the last imported season; null without ranking data. */
    val recordsUntil: Instant?,
    /** The last year: the Japanese seasons whose first day (KST) is in it, both days counted. */
    val ranges: PickupRange,
    /**
     * The groups that count as stored: every ended season of the last year whose teams reach the group's
     * rank has its rows. `lunatic` and `tormentUp` always.
     */
    val storedGroups: List<PickupGroup>,
    /** One item per Korean run, by start. A student in two runs stands in both. */
    val pickups: List<PickupRun>,
)

data class PickupRange(
    val from: LocalDate,
    val to: LocalDate,
)

data class PickupRun(
    val kind: PickupRunKind,
    val state: PickupRunState,
    /** A predicted run (예상), as on 미래시. */
    val forecast: Boolean,
    val startsAt: Instant,
    val endsAt: Instant?,
    /** The event a pickup belongs to; null for a plain pickup and a run. */
    val event: ForecastEventResponse?,
    val students: List<PickupRunStudent>,
)

data class PickupRunStudent(
    /** As `GET /forecast` gives it. */
    val student: ForecastStudentResponse,
    /** The start of the Japanese run this Korean one pairs with; null when there is none. */
    val jpStartsAt: Instant?,
    @field:Schema(
        description =
            "The day from which the student's Japanese seasons count. Not a release date; never show it as one.",
    )
    val jpReleasedOn: LocalDate?,
    /** Always the four groups, in [PickupGroup]'s order. */
    val groups: List<PickupGroupFigures>,
)

data class PickupGroupFigures(
    val group: PickupGroup,
    val verdict: PickupVerdict,
    /** The seasons of the last year that have the group. */
    val seasons: Int,
    /** Those in which own use reached half of the group's clears. */
    val halfSeasons: Int,
    /** The season with the highest own share; null without a season. */
    val best: PickupBest?,
    /**
     * In some season of the last year, each 대결전 armour type by itself: clears with the student at half
     * of the group's clears or more, and borrowed use above own.
     */
    val mostlyBorrowed: Boolean,
    /** The seasons from the Japanese run on; null without [PickupRunStudent.jpStartsAt] or a season. */
    val coming: PickupRates?,
    /** The last year; null without a season, and for a first run that has [coming]. */
    val lastYear: PickupRates?,
)

data class PickupBest(
    val seasonId: Long,
    val bossKey: String,
    /** Null for 총력전. */
    val armorType: ArmorType?,
    val ownClears: Int,
    /** The group's clears with teams in that season and armour type. */
    val base: Int,
)

data class PickupRates(
    /** The plain mean of each season's rate, each 대결전 armour type as one; unrounded. */
    val ownRate: Double,
    val assistRate: Double,
    val seasons: Int,
)

/** One ended Japanese season with ranking data, as the figures read it. */
internal class PickupSeason(
    val id: Long,
    val bossKey: String,
    val startsAt: Instant,
    val platinumRank: Int,
    /** Per group, each armour type's clears with teams (null: 총력전); only types above 0. */
    val bases: Map<PickupGroup, Map<ArmorType?, Int>>,
    /** The rank groups the import writes for this season: every run down to the rank has teams. */
    val expected: Set<PickupGroup>,
) {
    val startDay: LocalDate = startsAt.atOffset(KST).toLocalDate()
}

internal data class PickupUse(
    val clears: Int,
    val own: Int,
    val assist: Int,
)

internal data class PickupUseKey(
    val studentId: Int,
    val seasonId: Long,
    val group: PickupGroup,
    val armorType: ArmorType?,
)

/** The rules of plan 4 and 5 on loaded rows. Pure, so the tests check it on hand-worked values. */
internal class PickupFigures(
    private val seasons: List<PickupSeason>,
    /** A season and type with a base but no use is a real 0. */
    private val usage: Map<PickupUseKey, PickupUse>,
    private val lastYearFrom: LocalDate,
) {
    private val lastYear = seasons.filter { it.startDay >= lastYearFrom }

    fun storedGroups(): List<PickupGroup> =
        PickupGroup.entries.filter { group ->
            group == PickupGroup.LUNATIC ||
                group == PickupGroup.TORMENT_UP ||
                (lastYear.any { group in it.bases } && lastYear.all { group !in it.expected || group in it.bases })
        }

    fun of(
        studentId: Int,
        releasedOn: LocalDate?,
        jpStartsAt: Instant?,
        firstRun: Boolean,
    ): List<PickupGroupFigures> =
        PickupGroup.entries.map { group ->
            fun terms(from: (PickupSeason) -> Boolean) =
                seasons.filter { releasedOn != null && it.startDay >= releasedOn && from(it) }.flatMap { s ->
                    s.bases[group].orEmpty().map { (armor, base) ->
                        Term(s, armor, base, usage[PickupUseKey(studentId, s.id, group, armor)] ?: NONE)
                    }
                }
            val year = terms { it.startDay >= lastYearFrom }
            val coming = jpStartsAt?.let { start -> terms { it.startsAt >= start } }
            val seasonCount = year.map { it.season }.distinct().size
            val half =
                year
                    .filter { it.use.own * 2L >= it.base }
                    .map { it.season }
                    .distinct()
                    .size
            val best =
                year
                    .sortedByDescending { it.season.startsAt }
                    .maxWithOrNull { a, b -> (a.use.own.toLong() * b.base).compareTo(b.use.own.toLong() * a.base) }
            PickupGroupFigures(
                group = group,
                verdict =
                    when {
                        half > 0 -> PickupVerdict.RECOMMENDED
                        seasonCount == 0 -> PickupVerdict.NO_DATA
                        seasonCount < FEW -> PickupVerdict.FEW_SEASONS
                        else -> PickupVerdict.BELOW
                    },
                seasons = seasonCount,
                halfSeasons = half,
                best = best?.let { PickupBest(it.season.id, it.season.bossKey, it.armor, it.use.own, it.base) },
                mostlyBorrowed = year.any { it.use.clears * 2L >= it.base && it.use.assist > it.use.own },
                coming = coming?.let(::rates),
                lastYear = if (firstRun && coming != null) null else rates(year),
            )
        }

    private fun rates(terms: List<Term>): PickupRates? =
        terms.takeIf { it.isNotEmpty() }?.let {
            PickupRates(
                ownRate = it.sumOf { t -> t.use.own.toDouble() / t.base } / it.size,
                assistRate = it.sumOf { t -> t.use.assist.toDouble() / t.base } / it.size,
                seasons = it.map { t -> t.season }.distinct().size,
            )
        }

    private class Term(
        val season: PickupSeason,
        val armor: ArmorType?,
        val base: Int,
        val use: PickupUse,
    )

    private companion object {
        val NONE = PickupUse(0, 0, 0)

        /** Fewer seasons than this and not recommended: 「자료가 적은 학생」. */
        const val FEW = 3
    }
}

@Service
class RankingPickupsService(
    private val dsl: DSLContext,
    private val forecasts: ForecastService,
) {
    /** The forecast and the ranking rows in one snapshot. */
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    fun pickups(now: Instant): PickupsResponse {
        val (forecast, result) = forecasts.forecastWithPairs(now)
        val runs = runs(forecast, result, now)
        val today = now.atOffset(KST).toLocalDate()
        val from = today.minusYears(1)
        val ids = runs.flatMap { run -> run.students.map { it.student.id } }.distinct()
        val released = dsl.jpSeasonsFrom(ids)
        val loadFrom =
            (runs.flatMap { run -> run.students.mapNotNull { it.jpStartsAt } } + from.atStartOfDay().toInstant(KST))
                .min()
        val seasons = seasons(now, loadFrom)
        val figures = PickupFigures(seasons, usage(ids, seasons), from)
        return PickupsResponse(
            recordsUntil = recordsUntil(),
            ranges = PickupRange(from, today.minusDays(1)),
            storedGroups = figures.storedGroups(),
            pickups =
                runs.map { run ->
                    run.copy(
                        students =
                            run.students.map {
                                val id = it.student.id
                                val first = it.student.runType == PickupRunType.FIRST
                                it.copy(
                                    jpReleasedOn = released[id],
                                    groups = figures.of(id, released[id], it.jpStartsAt, first),
                                )
                            },
                    )
                },
        )
    }

    /** The coming and running Korean runs of the forecast, without their figures yet. */
    private fun runs(
        forecast: ForecastResponse,
        result: ForecastResult,
        now: Instant,
    ): List<PickupRun> {
        val runs = mutableListOf<PickupRun>()

        fun add(
            kind: PickupRunKind,
            state: ForecastState,
            startsAt: Instant,
            endsAt: Instant?,
            event: ForecastEventResponse?,
            students: List<ForecastStudentResponse>,
            jpStartsAt: (ForecastStudentResponse) -> Instant?,
        ) {
            if ((endsAt != null && endsAt <= now) || students.isEmpty()) return
            val forecastRun = state == ForecastState.FORECAST
            runs +=
                PickupRun(
                    kind = kind,
                    state = if (!forecastRun && startsAt <= now) PickupRunState.RUNNING else PickupRunState.COMING,
                    forecast = forecastRun,
                    startsAt = startsAt,
                    endsAt = endsAt,
                    event = event,
                    students = students.map { PickupRunStudent(it, jpStartsAt(it), null, emptyList()) },
                )
        }

        // A confirmed pickup student's Japanese run is the one the pairing made; a forecast's is its own.
        fun paired(
            startsAt: Instant,
            jpStartsAt: Instant?,
        ) = { s: ForecastStudentResponse ->
            jpStartsAt ?: result.pickupJapanStarts[PickupStudent(s.id, s.runType) to startsAt]
        }
        for (item in forecast.items) {
            val start = item.startsAt ?: continue
            when (item.kind) {
                ScheduleKind.PICKUP -> {
                    add(
                        PickupRunKind.PICKUP,
                        item.state,
                        start,
                        item.endsAt,
                        null,
                        item.students,
                        paired(start, item.jpStartsAt),
                    )
                }

                ScheduleKind.EVENT -> {
                    item.pickups.forEach {
                        add(
                            PickupRunKind.PICKUP,
                            it.state,
                            it.startsAt,
                            it.endsAt,
                            item.event,
                            it.students,
                            paired(it.startsAt, it.jpStartsAt),
                        )
                    }
                }

                ScheduleKind.RECOLLECT -> {
                    val mode = item.recollect?.mode
                    val jp = item.jpStartsAt ?: mode?.let { result.runJapanStarts[it to start] }
                    val encore = mode == RecollectMode.ENCORE
                    val kind = if (encore) PickupRunKind.ENCORE else PickupRunKind.RECOLLECT
                    add(
                        kind,
                        item.state,
                        start,
                        item.endsAt,
                        null,
                        item.students,
                    ) { jp }
                }

                else -> {}
            }
        }
        return runs.sortedBy { it.startsAt }
    }

    /** The ended Japanese seasons with ranking data that started from [from] on, with their bases. */
    private fun seasons(
        now: Instant,
        from: Instant,
    ): List<PickupSeason> {
        val r = RANKING_RAIDS
        val rows =
            dsl
                .select(
                    r.SEASON_ID,
                    SEASONS.BOSS_KEY,
                    SEASONS.STARTS_AT,
                    SEASONS.CONTENT,
                    r.PLATINUM_RANK,
                    r.TEAMS_COMPLETE_TO_RANK,
                    r.TEAMS_LEFT_OUT,
                ).from(r)
                .join(SEASONS)
                .on(SEASONS.ID.eq(r.SEASON_ID))
                .where(
                    SEASONS.ENDS_AT.le(now.atOffset(ZoneOffset.UTC)),
                    SEASONS.STARTS_AT.ge(from.atOffset(ZoneOffset.UTC)),
                ).fetch()
        val ids = rows.map { it.value1()!! }
        val p = RANKING_PARTY_COUNTS
        // (season, rank) to each armour type's clears with teams down to that rank.
        val toRank = mutableMapOf<Pair<Long, Int>, MutableMap<ArmorType?, Int>>()
        dsl
            .select(p.SEASON_ID, p.ARMOR_TYPE, p.RANK_TO, DSL.sum(p.CLEARS))
            .from(p)
            .where(p.SEASON_ID.`in`(ids))
            .groupBy(p.SEASON_ID, p.ARMOR_TYPE, p.RANK_TO)
            .fetch()
            .forEach { (season, armor, rank, clears) ->
                toRank.getOrPut(season!! to rank!!) { mutableMapOf() }[armor?.let { ArmorType.fromCode(it) }] =
                    clears!!.toInt()
            }
        val d = RANKING_DIFFICULTIES
        // (season, difficulty) to each armour type's clears with teams.
        val byDifficulty = mutableMapOf<Pair<Long, String>, MutableMap<ArmorType?, Int>>()
        dsl
            .select(d.SEASON_ID, d.ARMOR_TYPE, d.DIFFICULTY, d.TEAM_CLEARS)
            .from(d)
            .where(d.SEASON_ID.`in`(ids), d.DIFFICULTY.`in`(HIGH))
            .fetch()
            .forEach { (season, armor, difficulty, clears) ->
                byDifficulty.getOrPut(season!! to difficulty!!) { mutableMapOf() }[
                    armor?.let { ArmorType.fromCode(it) },
                ] = clears!!
            }
        return rows.map {
            val id = it.value1()!!
            val platinum = it.value5()!!
            val totalAssault = it.value4() == Content.TOTAL_ASSAULT.code
            val lunatic = byDifficulty[id to Difficulty.LUNATIC.code].orEmpty()
            val tormentUp =
                (byDifficulty[id to Difficulty.TORMENT.code].orEmpty().entries + lunatic.entries)
                    .groupBy({ e -> e.key }, { e -> e.value })
                    .mapValues { e -> e.value.sum() }
            val bases =
                mapOf(
                    PickupGroup.TOP1000 to toRank[id to RankTally.TOP_GROUP].orEmpty(),
                    PickupGroup.PLATINUM to toRank[id to platinum].orEmpty(),
                    PickupGroup.LUNATIC to if (totalAssault) lunatic else emptyMap(),
                    PickupGroup.TORMENT_UP to tormentUp,
                ).mapValues { (_, types) -> types.filterValues { c -> c > 0 } }
                    .filterValues { types -> types.isNotEmpty() }
            val completeTo = if (it.value7() == null) it.value6()!! else 0
            PickupSeason(
                id = id,
                bossKey = it.value2()!!,
                startsAt = it.value3()!!.toInstant(),
                platinumRank = platinum,
                bases = bases,
                expected =
                    buildSet {
                        if (completeTo >= RankTally.TOP_GROUP) add(PickupGroup.TOP1000)
                        if (completeTo >= platinum) add(PickupGroup.PLATINUM)
                    },
            )
        }
    }

    /** The use of [studentIds] in each season's four groups. */
    private fun usage(
        studentIds: List<Int>,
        seasons: List<PickupSeason>,
    ): Map<PickupUseKey, PickupUse> {
        val u = RANKING_STUDENT_USAGE
        val byId = seasons.associateBy { it.id }
        val usage = mutableMapOf<PickupUseKey, PickupUse>()
        dsl
            .select(
                u.STUDENT_ID,
                u.SEASON_ID,
                u.ARMOR_TYPE,
                u.DIFFICULTY,
                u.RANK_TO,
                u.CLEARS,
                u.OWN_CLEARS,
                u.ASSIST_CLEARS,
            ).from(u)
            .where(
                u.STUDENT_ID.`in`(studentIds),
                u.SEASON_ID.`in`(byId.keys),
                u.RANK_TO.isNotNull.or(u.DIFFICULTY.`in`(HIGH)),
            ).fetch()
            .forEach { row ->
                val season = row.get(u.SEASON_ID)!!
                val rank = row.get(u.RANK_TO)
                val groups =
                    when {
                        rank != null -> {
                            listOfNotNull(
                                PickupGroup.TOP1000.takeIf { rank == RankTally.TOP_GROUP },
                                PickupGroup.PLATINUM.takeIf { rank == byId[season]?.platinumRank },
                            )
                        }

                        row.get(u.DIFFICULTY) == Difficulty.LUNATIC.code -> {
                            listOf(PickupGroup.LUNATIC, PickupGroup.TORMENT_UP)
                        }

                        else -> {
                            listOf(PickupGroup.TORMENT_UP)
                        }
                    }
                val use = PickupUse(row.get(u.CLEARS)!!, row.get(u.OWN_CLEARS)!!, row.get(u.ASSIST_CLEARS)!!)
                val armor = row.get(u.ARMOR_TYPE)?.let { ArmorType.fromCode(it) }
                for (group in groups) {
                    usage.merge(PickupUseKey(row.get(u.STUDENT_ID)!!, season, group, armor), use) { a, b ->
                        PickupUse(a.clears + b.clears, a.own + b.own, a.assist + b.assist)
                    }
                }
            }
        return usage
    }

    /** The end in Japan of the season with ranking data that started last. */
    private fun recordsUntil(): Instant? =
        dsl
            .select(SEASONS.ENDS_AT)
            .from(RANKING_RAIDS)
            .join(SEASONS)
            .on(SEASONS.ID.eq(RANKING_RAIDS.SEASON_ID))
            .orderBy(SEASONS.STARTS_AT.desc())
            .limit(1)
            .fetchOne()
            ?.value1()
            ?.toInstant()

    private companion object {
        val HIGH = listOf(Difficulty.TORMENT.code, Difficulty.LUNATIC.code)
    }
}

/** Anyone (SecurityConfig): public and read only. */
@RestController
@RequestMapping("/api/v1/ranking-stats")
class RankingPickupsController(
    private val service: RankingPickupsService,
) {
    @GetMapping("/pickups")
    @ApiResponse(
        responseCode = "200",
        description =
            "모집 추천: the students of the coming and running Korean pickups and runs, with the figures of " +
                "the four groups in Japan's seasons.",
        content = [MediaContent(schema = Schema(implementation = PickupsResponse::class))],
    )
    fun rankingPickups(): PickupsResponse = service.pickups(Instant.now())
}
