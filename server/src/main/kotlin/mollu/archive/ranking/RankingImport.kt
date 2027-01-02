package mollu.archive.ranking

import mollu.archive.basedata.ArmorType
import mollu.archive.basedata.Content
import mollu.archive.basedata.Difficulty
import mollu.archive.basedata.Terrain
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
import org.jooq.DSLContext
import org.jooq.JSON
import org.slf4j.LoggerFactory
import org.springframework.stereotype.Service
import tools.jackson.databind.json.JsonMapper
import java.nio.file.Files
import java.nio.file.Path
import java.security.MessageDigest
import java.sql.SQLTimeoutException
import java.time.Instant
import java.time.ZoneId
import java.time.ZoneOffset
import java.util.HexFormat

/** A file as downloaded: where it is, and the headers to ask for it again with. */
data class RankingDownload(
    val path: Path,
    val etag: String?,
    val lastModified: String?,
)

/** One row of `ranking_difficulties`. */
data class DifficultyRow(
    val bucket: Bucket,
    val runs: Int,
    val rankFrom: Int?,
    val rankTo: Int?,
    val scoreFrom: Int?,
    val scoreTo: Int?,
)

/** One 대결전 armour type by its own scores, without the zeros (plan 11). */
class ArmorScoreRow(
    val armor: ArmorType,
    val runs: Int,
    val cut: Int?,
    val curve: List<IntArray>,
    val scoreBars: RankingScoreBars,
)

/** What one raid's files give, before it is written. */
class RaidData(
    val runs: Int,
    val teamRuns: Int,
    val teamsCompleteToRank: Int,
    val hasOpeningOrder: Boolean,
    /** Why the team tables are empty; null when they are kept. */
    val teamsLeftOut: String?,
    val platinumRank: Int,
    val cut: Int?,
    val curve: List<IntArray>,
    val scoreBars: RankingScoreBars,
    val difficulties: List<DifficultyRow>,
    val buckets: Map<Bucket, BucketTally>,
    /** 대결전: one per armour type whose curve keeps the limits. */
    val armorScores: List<ArmorScoreRow> = emptyList(),
    /** The rows by rank; null when the team tables are left out. */
    val byRank: RankTally? = null,
)

/**
 * The import of one raid (japan ranking stats plan 4 to 7): matches it with our season, reads its
 * two files and replaces that season's rows in one transaction. Fetching the files and the daily
 * timer are not here (plan 10, P2).
 */
@Service
class RankingImport(
    private val dsl: DSLContext,
) {
    private val log = LoggerFactory.getLogger(javaClass)

    /**
     * Stores the raid and returns our season's id, or throws [RaidRefusedException] with the reason
     * ([UnknownStudentsException] when only our student table lacks some ids), or
     * [RankingRunException] when the failure is ours (a time or memory limit), not the file's.
     */
    fun import(
        raid: ManifestRaid,
        db: RankingDownload,
        runs: RankingDownload,
        now: Instant = Instant.now(),
        /** Called every [CHECK_EVERY] clears; throws [RankingStopException] to stop the run. */
        check: () -> Unit = {},
    ): Long {
        val name = "${raid.content.code} ${RankingManifest.outside(raid.season)} ${raid.date}"
        val seasons = japanSeasons(raid.content)
        val known = studentIds()
        val season: JapanSeason
        val data: RaidData
        try {
            storable(raid, db, runs)
            season = RankingSeasons.match(raid, seasons)
            data = RankingFiles(db.path, runs.path).use { read(name, raid, season, it, known, check = check) }
        } catch (e: RankingStopException) {
            throw e
        } catch (e: RaidRefusedException) {
            log.warn("Ranking raid {} refused: {}", name, e.message)
            throw e
        } catch (e: Exception) {
            // Our side, not the file: a statement past its time limit or DuckDB past its memory limit.
            // Not the file's fault: counted for the raid, which the next run tries again (refused after
            // three in a row, plan 4).
            val causes = generateSequence<Throwable>(e) { it.cause }.toList()
            if (causes.any { it is SQLTimeoutException || it.message.orEmpty().contains("Out of Memory Error") }) {
                throw RankingRunException(
                    "could not be read on our side: ${RankingManifest.outside(e.message)}",
                    e,
                    counts = true,
                )
            }
            // A broken or crafted file: an unknown name, a missing column, a file DuckDB cannot open.
            // The reason names the files, not where they are.
            val folders =
                listOf(db.path, runs.path).mapNotNull {
                    it
                        .toAbsolutePath()
                        .normalize()
                        .parent
                        ?.toString()
                }
            val reason =
                RankingManifest.outside(
                    folders.fold(e.message.orEmpty()) { text, folder ->
                        text
                            .replace(
                                "$folder${java.io.File.separator}",
                                "",
                            ).replace(folder.replace('\\', '/') + "/", "")
                    },
                )
            log.warn(
                "Ranking raid {} refused: {} or {} could not be read: {}",
                name,
                db.path.fileName,
                runs.path.fileName,
                reason,
            )
            throw RaidRefusedException("the files could not be read: $reason", e)
        }
        write(season.id, raid, db, runs, data, now)
        log.info(
            "Ranking raid {} stored as season {}: {} runs, {} with teams, cut {}{}",
            name,
            season.id,
            data.runs,
            data.teamRuns,
            data.cut,
            data.teamsLeftOut?.let { "; team tables left out: $it" } ?: "",
        )
        return season.id
    }

    /** What PostgreSQL would refuse as a raw error: a NUL in the entry (jsonb), a header past its column. */
    private fun storable(
        raid: ManifestRaid,
        db: RankingDownload,
        runs: RankingDownload,
    ) {
        if (RankingManifest.NUL.containsMatchIn(
                raid.entry.toString(),
            )
        ) {
            throw RaidRefusedException("the manifest entry holds a NUL character")
        }
        for (file in listOf(db, runs)) {
            if ((file.etag?.length ?: 0) > MAX_ETAG) throw RaidRefusedException("an ETag is longer than $MAX_ETAG")
            if ((file.lastModified?.length ?: 0) > MAX_LAST_MODIFIED) {
                throw RaidRefusedException("a Last-Modified is longer than $MAX_LAST_MODIFIED")
            }
        }
    }

    /** Our season of [raid], or [RaidRefusedException]: needs the manifest entry only. */
    fun match(raid: ManifestRaid): JapanSeason = RankingSeasons.match(raid, japanSeasons(raid.content))

    /** Reads everything of one raid from its files. [name] is for the log. */
    fun read(
        name: String,
        raid: ManifestRaid,
        season: JapanSeason,
        files: RankingFiles,
        knownStudents: Set<Int>,
        leftOut: List<LeftOutRun> = RankingTeams.LEFT_OUT,
        check: () -> Unit = {},
    ): RaidData {
        val scores = files.scores()
        val platinum = RankingSeasons.platinumRank(raid.content, season.startDay)
        val teamRanks = files.teamRanks()
        var completeTo = 0
        while (completeTo < teamRanks.size && teamRanks[completeTo] == completeTo + 1) completeTo++

        val difficulties = mutableListOf<DifficultyRow>()
        val borders = mutableListOf(platinum)
        val armors: List<ArmorType?>
        val difficultyOf: (ArmorType?, Clear) -> Difficulty?
        var armorScores = emptyList<ArmorScoreRow>()
        if (raid.content == Content.TOTAL_ASSAULT) {
            armors = listOf(null)
            val stats = files.difficultyStats()?.takeIf { coversEveryRun(it, scores) }
            if (stats == null) {
                log.warn("Ranking raid {}: no usable difficulty_stats, so no difficulty", name)
                difficulties += DifficultyRow(Bucket(null, null), scores.size, null, null, null, null)
            } else {
                stats.forEach {
                    difficulties +=
                        DifficultyRow(
                            Bucket(null, it.difficulty),
                            it.runs,
                            it.rankFrom,
                            it.rankTo,
                            it.scoreFrom,
                            it.scoreTo,
                        )
                    borders += it.rankTo
                }
            }
            difficultyOf = { _, clear -> stats?.firstOrNull { clear.rank in it.rankFrom..it.rankTo }?.difficulty }
        } else {
            armors = files.armors()
            if (armors.size != armors.toSet().size) {
                throw RaidRefusedException(
                    "the parquet has two score columns of one armour type: ${armors.map { it.code }}",
                )
            }
            if (armors.toSet() != raid.topDifficulties.keys) {
                val manifest = raid.topDifficulties.keys.map { it.code }
                throw RaidRefusedException("armour types ${armors.map { it.code }} are not the manifest's $manifest")
            }
            val sortedScores = armors.associateWith { files.armorScores(it) }
            val bands = grandAssaultBands(name, raid, files, armors, sortedScores)
            armors.forEach { armor ->
                val own = bands?.getValue(armor)
                if (own == null) {
                    val sorted = sortedScores.getValue(armor)
                    difficulties +=
                        DifficultyRow(
                            Bucket(armor, null),
                            sorted.size,
                            null,
                            null,
                            sorted.lastOrNull(),
                            sorted.firstOrNull(),
                        )
                } else {
                    own.bands.forEach {
                        difficulties +=
                            DifficultyRow(Bucket(armor, it.difficulty), it.runs, null, null, it.scoreFrom, it.scoreTo)
                    }
                    val zeros = own.zeroRuns
                    if (zeros > 0) difficulties += DifficultyRow(Bucket(armor, null), zeros, null, null, 0, 0)
                }
            }
            difficultyOf = { armor, clear -> bands?.getValue(armor!!)?.difficultyOf(clear.score) }
            armorScores =
                armors.mapNotNull { armorScore(name, it, sortedScores.getValue(it), bands?.get(it), platinum) }
        }

        val teamArmors = armors.filter { files.hasTeams(it) }
        val missing = armors - teamArmors.toSet()
        val joinNone = mutableListOf<ArmorType?>()
        var anyClear = false
        val studentsOf = teamArmors.associateWith { files.studentIds(it) }
        val unknown = (studentsOf.values.flatten().toSet() - knownStudents).sorted()
        if (unknown.isNotEmpty()) {
            val more = if (unknown.size > 10) " and ${unknown.size - 10} more" else ""
            throw UnknownStudentsException("unknown students ${unknown.take(10)}$more", unknown)
        }

        val rules = leftOut.filter { it.content == raid.content && it.startDay == season.startDay }
        rules.filter { it.build == null }.forEach {
            log.warn(
                "Ranking raid {}: the run at rank {} with student {} is not left out, as its build is not known",
                name,
                it.rank,
                it.studentId,
            )
        }
        val buckets = sortedMapOf<Bucket, BucketTally>(compareBy({ it.armor }, { it.difficulty }))
        var broken = 0
        var firstBreak: String? = null
        var multiAssist = 0
        var matchedRules = 0
        var teamBreak: String? = null
        var sets = 0
        var seen = 0
        // The clears come in rank order, so the rows by rank are counted in the same pass (plan 11).
        val byRank = RankTally(platinum, completeTo)
        // A team table that breaks leaves the teams out, not the raid: the cut and the curve come from the
        // parquet (plan 8). Unknown students still refuse the raid, to be fetched again (plan 4).
        try {
            for (armor in teamArmors) {
                var clears = 0
                files.clears(armor) { read ->
                    clears++
                    if (++seen % CHECK_EVERY == 0) check()
                    val clear = RankingTeams.fold(read)
                    val twice = RankingTeams.twice(clear)
                    if (twice != null) {
                        if (broken++ == 0) firstBreak = "${armor?.code ?: ""} $twice".trim()
                        return@clears
                    }
                    if (RankingTeams.assists(clear) > 1) multiAssist++
                    val ruled =
                        rules.any { rule ->
                            rule.build != null &&
                                clear.rank == rule.rank &&
                                clear.parties.any { party ->
                                    party.members.any {
                                        it.studentId == rule.studentId &&
                                            it.build == rule.build
                                    }
                                }
                        }
                    if (ruled) {
                        matchedRules++
                        return@clears
                    }
                    val tally = buckets.getOrPut(Bucket(armor, difficultyOf(armor, clear))) { BucketTally() }
                    val before = tally.compositions.size
                    tally.add(clear)
                    sets += tally.compositions.size - before
                    // The sets of the platinum group count towards the same limit (plan 11 "Memory").
                    sets += byRank.add(armor, clear)
                    // The tallies live on the heap: past this many sets of parties the file is not one we know.
                    if (sets > MAX_SETS) throw RaidRefusedException("more than $MAX_SETS sets of parties")
                }
                anyClear = anyClear || clears > 0
                // Only a 대결전 type may have no teams of its own, and only with both its tables empty (plan 7:
                // a run is in the .db when one type has teams). Any other type without a clear is broken.
                val rightlyEmpty = armor != null && files.runCount(armor) == 0L && studentsOf.getValue(armor).isEmpty()
                if (clears == 0 && rightlyEmpty) {
                    log.info("Ranking raid {}: no teams for {}, its tables are empty", name, armor.code)
                } else if (clears == 0) {
                    joinNone += armor
                } else if (clears != teamRanks.size) {
                    // P3 counts on team_clears, not team_runs, for this reason. In a 대결전 a run need not have
                    // teams for every type, so it is no warning there.
                    val line = "Ranking raid {}: {} of {} runs with teams join their students{}"
                    val type = armor?.let { " for ${it.code}" } ?: ""
                    if (armor ==
                        null
                    ) {
                        log.warn(line, name, clears, teamRanks.size, type)
                    } else {
                        log.info(line, name, clears, teamRanks.size, type)
                    }
                }
            }
        } catch (e: UnknownStudentsException) {
            throw e
        } catch (e: RaidRefusedException) {
            teamBreak = e.message
        }
        if (multiAssist > 0) log.warn("Ranking raid {}: {} clears with more than one 조력자", name, multiAssist)
        if (rules.any { it.build != null }) log.info("Ranking raid {}: {} runs left out by rule", name, matchedRules)
        val leftOutReason =
            when {
                teamBreak != null -> {
                    teamBreak
                }

                teamRanks.isEmpty() -> {
                    "complete_runs is empty"
                }

                // A type without tables drops the teams of the whole raid: its clears would be missing from every count.
                missing.isNotEmpty() -> {
                    "no team tables" + forArmors(missing)
                }

                joinNone.isNotEmpty() -> {
                    "no run with teams joins its students" + forArmors(joinNone)
                }

                !anyClear -> {
                    "no type has a run with teams"
                }

                else -> {
                    firstBreak?.let { "$broken clears with a student twice, the first: $it" }
                }
            }
        if (leftOutReason != null) log.warn("Ranking raid {}: team tables left out, {}", name, leftOutReason)

        val kept = if (leftOutReason == null) buckets else emptyMap()
        val listed = difficulties.map { it.bucket }.toSet()
        kept.keys.filter { it !in listed }.forEach { difficulties += DifficultyRow(it, 0, null, null, null, null) }
        return RaidData(
            runs = scores.size,
            teamRuns = teamRanks.size,
            teamsCompleteToRank = completeTo,
            hasOpeningOrder = teamArmors.any { files.hasOpening(it) },
            teamsLeftOut = leftOutReason,
            platinumRank = platinum,
            cut = RankingCurve.cut(scores, platinum),
            curve = RankingCurve.points(scores, borders, platinum),
            scoreBars = RankingScoreBars.of(scores, platinum),
            difficulties = difficulties,
            buckets = kept,
            armorScores = armorScores,
            // The same clears as the sets, or none (plan 11).
            byRank = byRank.takeIf { leftOutReason == null },
        )
    }

    /**
     * One 대결전 armour type by its own scores without the zeros (plan 11): the cut at the season's
     * platinum rank in that order, the curve with both sides of the cut and of the type's difficulty
     * borders, and the score bars. Null, and a log line, when the curve passes its limits: the raid and
     * the other types are kept.
     */
    internal fun armorScore(
        name: String,
        armor: ArmorType,
        sortedScores: IntArray,
        bands: ArmorBands?,
        platinum: Int,
    ): ArmorScoreRow? {
        val played = sortedScores.copyOf(sortedScores.count { it > 0 })
        val borders = mutableListOf(platinum)
        bands
            ?.bands
            ?.runningFold(0) { at, band -> at + band.runs }
            ?.drop(1)
            ?.let { borders += it }
        val curve =
            try {
                RankingCurve.points(played, borders, platinum)
            } catch (e: RaidRefusedException) {
                log.warn(
                    "Ranking raid {}: armour type {} has no cut or graph of its own: {}",
                    name,
                    armor.code,
                    e.message,
                )
                return null
            }
        return ArmorScoreRow(
            armor,
            played.size,
            RankingCurve.cut(played, platinum),
            curve,
            RankingScoreBars.of(played, platinum),
        )
    }

    private fun forArmors(armors: List<ArmorType?>) =
        armors.filterNotNull().takeIf { it.isNotEmpty() }?.joinToString(", ", " for ") { it.code } ?: ""

    /**
     * `difficulty_stats` must cover every run of the parquet once: ranges from 1 with no gap or
     * overlap, each as many runs as ranks, and each difficulty once.
     */
    private fun coversEveryRun(
        stats: List<DifficultyStat>,
        scores: IntArray,
    ): Boolean {
        // One row per difficulty: the table keeps one row per season and difficulty.
        if (stats.map { it.difficulty }.toSet().size != stats.size) return false
        var next = 1
        for (stat in stats.sortedBy { it.rankFrom }) {
            if (stat.rankFrom != next || stat.rankTo < stat.rankFrom ||
                stat.runs != stat.rankTo - stat.rankFrom + 1
            ) {
                return false
            }
            next = stat.rankTo + 1
        }
        return next == scores.size + 1
    }

    /**
     * The difficulty bands of every armour type, or null when one check fails for one of them (then
     * the raid's rows have no difficulty). The order of `combined_difficulty_stats`' lists is the
     * order of the score columns.
     */
    private fun grandAssaultBands(
        name: String,
        raid: ManifestRaid,
        files: RankingFiles,
        armors: List<ArmorType>,
        sortedScores: Map<ArmorType, IntArray>,
    ): Map<ArmorType, ArmorBands>? {
        val counts = files.combinedCounts(armors)
        if (counts == null) {
            log.warn("Ranking raid {}: no usable combined_difficulty_stats, so no difficulty", name)
            return null
        }
        val bands = mutableMapOf<ArmorType, ArmorBands>()
        for (armor in armors) {
            when (
                val result =
                    RankingBands.derive(
                        armor,
                        sortedScores.getValue(armor),
                        counts.getValue(armor),
                        raid.topDifficulties[armor],
                    )
            ) {
                is RankingBands.Derived -> {
                    bands[armor] = result.bands
                }

                is RankingBands.Failed -> {
                    log.warn(
                        "Ranking raid {}: armour type {} failed the {} check ({}), so no difficulty",
                        name,
                        armor.code,
                        result.check,
                        result.detail,
                    )
                    return null
                }
            }
        }
        return bands
    }

    private fun write(
        seasonId: Long,
        raid: ManifestRaid,
        db: RankingDownload,
        runs: RankingDownload,
        data: RaidData,
        now: Instant,
    ) {
        val dbSha = sha256(db.path)
        val runsSha = sha256(runs.path)
        val at = now.atOffset(ZoneOffset.UTC)
        dsl.transaction { configuration ->
            val tx = configuration.dsl()
            val first =
                tx
                    .select(RANKING_RAIDS.FIRST_IMPORTED_AT)
                    .from(RANKING_RAIDS)
                    .where(RANKING_RAIDS.SEASON_ID.eq(seasonId))
                    .fetchOne(RANKING_RAIDS.FIRST_IMPORTED_AT) ?: at
            tx.deleteFrom(RANKING_RAIDS).where(RANKING_RAIDS.SEASON_ID.eq(seasonId)).execute()
            tx
                .insertInto(RANKING_RAIDS)
                .set(RANKING_RAIDS.SEASON_ID, seasonId)
                .set(RANKING_RAIDS.SOURCE, raid.source)
                .set(RANKING_RAIDS.MANIFEST_ENTRY, JSON.valueOf(json.writeValueAsString(raid.entry)))
                .set(RANKING_RAIDS.DB_ETAG, db.etag)
                .set(RANKING_RAIDS.DB_LAST_MODIFIED, db.lastModified)
                .set(RANKING_RAIDS.DB_SHA256, dbSha)
                .set(RANKING_RAIDS.RUNS_ETAG, runs.etag)
                .set(RANKING_RAIDS.RUNS_LAST_MODIFIED, runs.lastModified)
                .set(RANKING_RAIDS.RUNS_SHA256, runsSha)
                .set(RANKING_RAIDS.RUNS, data.runs)
                .set(RANKING_RAIDS.TEAM_RUNS, data.teamRuns)
                .set(RANKING_RAIDS.TEAMS_COMPLETE_TO_RANK, data.teamsCompleteToRank)
                .set(RANKING_RAIDS.HAS_OPENING_ORDER, data.hasOpeningOrder)
                .set(RANKING_RAIDS.TEAMS_LEFT_OUT, data.teamsLeftOut)
                .set(RANKING_RAIDS.PLATINUM_RANK, data.platinumRank)
                .set(RANKING_RAIDS.CUT, data.cut)
                .set(RANKING_RAIDS.CURVE, JSON.valueOf(json.writeValueAsString(data.curve)))
                .set(RANKING_RAIDS.SCORE_BARS, JSON.valueOf(json.writeValueAsString(data.scoreBars)))
                .set(RANKING_RAIDS.FIRST_IMPORTED_AT, first)
                .set(RANKING_RAIDS.IMPORTED_AT, at)
                .execute()

            val counted = data.buckets.mapValues { it.value.clears }
            tx
                .batchInsert(
                    data.difficulties.map { row ->
                        tx.newRecord(RANKING_DIFFICULTIES).apply {
                            this.seasonId = seasonId
                            armorType = row.bucket.armor?.code
                            difficulty = row.bucket.difficulty?.code
                            this.runs = row.runs
                            teamClears = counted[row.bucket] ?: 0
                            rankFrom = row.rankFrom
                            rankTo = row.rankTo
                            scoreFrom = row.scoreFrom
                            scoreTo = row.scoreTo
                        }
                    },
                ).execute()

            // The rank groups have no difficulty (plan 11); the rows by difficulty have no rank_to.
            val rows =
                data.buckets.map { (bucket, tally) -> Triple(bucket.armor, bucket.difficulty?.code, null) to tally } +
                    data.byRank?.groupTallies.orEmpty().map { (key, tally) ->
                        Triple(key.first, null, key.second) to
                            tally
                    }
            for ((key, tally) in rows) {
                val (group, difficulty, rankTo) = key
                val armor = group?.code
                tally.compositions.values.chunked(BATCH).forEach { chunk ->
                    tx
                        .batchInsert(
                            chunk.map { set ->
                                tx.newRecord(RANKING_COMPOSITIONS).apply {
                                    this.seasonId = seasonId
                                    armorType = armor
                                    this.difficulty = difficulty
                                    students = set.students.toTypedArray()
                                    parties = JSON.valueOf(json.writeValueAsString(compositionParties(set)))
                                    partyCount = set.parties.size.toShort()
                                    clears = set.clears
                                    bestRank = set.bestRank
                                    this.rankTo = rankTo
                                }
                            },
                        ).execute()
                }
                tx
                    .batchInsert(
                        tally.usage.map { (studentId, usage) ->
                            tx.newRecord(RANKING_STUDENT_USAGE).apply {
                                this.seasonId = seasonId
                                armorType = armor
                                this.difficulty = difficulty
                                this.studentId = studentId
                                clears = usage.clears
                                ownClears = usage.ownClears
                                assistClears = usage.assistClears
                                ownBuilds =
                                    JSON.valueOf(json.writeValueAsString(usage.ownBuilds.mapKeys { it.key.code }))
                                assistBuilds =
                                    JSON.valueOf(json.writeValueAsString(usage.assistBuilds.mapKeys { it.key.code }))
                                this.rankTo = rankTo
                            }
                        },
                    ).execute()
                // Not kept for the rank groups: nobody asked for it (plan 11).
                tally.fewest?.takeIf { rankTo == null }?.let { fewest ->
                    tx
                        .insertInto(RANKING_FEWEST_WEAPON_CLEARS)
                        .set(RANKING_FEWEST_WEAPON_CLEARS.SEASON_ID, seasonId)
                        .set(RANKING_FEWEST_WEAPON_CLEARS.ARMOR_TYPE, armor)
                        .set(RANKING_FEWEST_WEAPON_CLEARS.DIFFICULTY, difficulty)
                        .set(RANKING_FEWEST_WEAPON_CLEARS.WEAPONS, fewest.weapons.toShort())
                        .set(RANKING_FEWEST_WEAPON_CLEARS.RANK, fewest.clear.rank)
                        .set(RANKING_FEWEST_WEAPON_CLEARS.SCORE, fewest.clear.score)
                        .set(
                            RANKING_FEWEST_WEAPON_CLEARS.PARTIES,
                            JSON.valueOf(
                                json.writeValueAsString(
                                    fewest.clear.parties.map { party ->
                                        party.members.map {
                                            mapOf(
                                                "id" to it.studentId,
                                                "build" to it.build.code,
                                                "assist" to it.assist,
                                                // Its place in the opening order; null where the file has none.
                                                "opening" to it.opening,
                                            )
                                        }
                                    },
                                ),
                            ),
                        ).execute()
                }
            }

            tx
                .batchInsert(
                    data.armorScores.map { row ->
                        tx.newRecord(RANKING_ARMOR_SCORES).apply {
                            this.seasonId = seasonId
                            armorType = row.armor.code
                            this.runs = row.runs
                            cut = row.cut
                            curve = JSON.valueOf(json.writeValueAsString(row.curve))
                            scoreBars = JSON.valueOf(json.writeValueAsString(row.scoreBars))
                        }
                    },
                ).execute()
            val byRank = data.byRank ?: return@transaction
            tx
                .batchInsert(
                    byRank.partyCounts.flatMap { (key, counts) ->
                        counts.map { (parties, clears) ->
                            tx.newRecord(RANKING_PARTY_COUNTS).apply {
                                this.seasonId = seasonId
                                armorType = key.first?.code
                                rankTo = key.second
                                this.parties = parties.toShort()
                                this.clears = clears
                            }
                        }
                    },
                ).execute()
            for ((armor, pages) in byRank.pages()) {
                pages.withIndex().chunked(BATCH).forEach { chunk ->
                    tx
                        .batchInsert(
                            chunk.map { (index, page) ->
                                tx.newRecord(RANKING_CLEAR_PAGES).apply {
                                    this.seasonId = seasonId
                                    armorType = armor?.code
                                    this.page = index + 1
                                    firstRank = page.firstRank
                                    lastRank = page.lastRank
                                    clears = page.clears.toShort()
                                    items = page.items
                                }
                            },
                        ).execute()
                }
            }
        }
    }

    private fun compositionParties(set: CompositionTally): List<Map<String, Any?>> {
        val assists = set.assists
        return set.parties.mapIndexed { index, students ->
            val opening = set.opening(index)
            mapOf(
                "students" to students,
                "assists" to assists[index].toSortedMap().mapKeys { it.key.toString() },
                "opening" to opening?.first,
                "openingClears" to (opening?.second ?: 0),
            )
        }
    }

    private fun japanSeasons(content: Content): List<JapanSeason> =
        dsl
            .select(SEASONS.ID, SEASONS.SEASON_DISPLAY, SEASONS.BOSS_KEY, SEASONS.TERRAIN, SEASONS.STARTS_AT)
            .from(SEASONS)
            .where(SEASONS.REGION.eq("jp"), SEASONS.CONTENT.eq(content.code))
            .fetch { row ->
                JapanSeason(
                    id = row.value1()!!,
                    content = content,
                    display = row.value2()!!,
                    bossKey = row.value3()!!,
                    terrain = Terrain.fromCode(row.value4()!!)!!,
                    startDay = row.value5()!!.atZoneSameInstant(JAPAN).toLocalDate(),
                )
            }

    fun studentIds(): Set<Int> =
        dsl
            .select(STUDENTS.ID)
            .from(STUDENTS)
            .fetchSet(STUDENTS.ID)
            .filterNotNull()
            .toSet()

    private fun sha256(path: Path): String {
        val digest = MessageDigest.getInstance("SHA-256")
        Files.newInputStream(path).use { input ->
            val buffer = ByteArray(1 shl 16)
            while (true) {
                val read = input.read(buffer)
                if (read < 0) break
                digest.update(buffer, 0, read)
            }
        }
        return HexFormat.of().formatHex(digest.digest())
    }

    internal companion object {
        val JAPAN: ZoneId = ZoneId.of("Asia/Tokyo")
        const val BATCH = 1000

        /** Clears read between two calls of the import's check (the memory floor of the run). */
        const val CHECK_EVERY = 1000

        /**
         * The most sets of parties of one raid, so that the tallies fit the unit's 256 MB heap. The
         * largest sample has 11,419 (대결전 S40). Measured under the unit's JAVA_OPTS (SerialGC,
         * -Xmx256m), as the sum of the heap pools' peaks with the application's own 73 MB before:
         * 11,419 sets 148 MB; made-up files with 30,000 sets of four parties 201 MB in a test and 244 MB
         * in a whole run. That sum counts garbage not yet collected. What a whole run needs: 30,000
         * sets of four parties of six run out of memory with -Xmx150m and pass with -Xmx180m and
         * -Xmx200m (QA; in a test alone they passed with 150m). Above it the raid is stored without its teams
         * (plan 4). Those figures were for 30,000 sets with the tallies of before; the tallies in arrays
         * hold such 30,000 sets in 34 MB after a collection, against 103 MB before (RankingTeamsTest),
         * so twice as many still hold less than the 30,000 did. Beside the tallies, the pages of clears
         * down to the platinum rank are held as text until the write (plan 11): one character a byte,
         * 8 MB for a 총력전 of 20,000 clears and 13 MB for a 대결전 of three types (S93, S40). The
         * largest sample then peaked at 195 MB under the test JVM heap.
         */
        const val MAX_SETS = 60_000

        /** The ETag and Last-Modified columns of V91. */
        const val MAX_ETAG = 200
        const val MAX_LAST_MODIFIED = 64
        val json: JsonMapper = JsonMapper.builder().build()
    }
}
