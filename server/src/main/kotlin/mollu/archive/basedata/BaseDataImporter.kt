package mollu.archive.basedata

import mollu.archive.basedata.schaledb.SchaleDbData
import mollu.archive.basedata.schaledb.SchaleDbFileException
import mollu.archive.basedata.schaledb.SchaleDbParser
import mollu.archive.basedata.schaledb.SchaleDbSource
import mollu.archive.basedata.schaledb.SchaleDbSourceException
import mollu.archive.basedata.schaledb.SchaleDbSources
import mollu.archive.basedata.schaledb.ScheduleProblem
import mollu.archive.jooq.tables.references.IMPORT_RUNS
import mollu.archive.jooq.tables.references.SCHEDULE_ENTRIES
import mollu.archive.schedule.ScheduleKind
import org.jooq.DSLContext
import org.jooq.impl.DSL
import org.slf4j.LoggerFactory
import org.springframework.stereotype.Service
import org.springframework.transaction.PlatformTransactionManager
import org.springframework.transaction.support.TransactionTemplate
import java.time.Duration
import java.time.Instant
import java.time.OffsetDateTime
import java.time.temporal.ChronoUnit

/**
 * Imports students, bosses and seasons from SchaleDB (plan step 3, section 5 "흐름"), and the boss
 * gimmicks from our own [GimmickFile] (plan step 10, section 4) and the EX step tags from both
 * (spec 6.2 "EX 단계 태그": SchaleDB seeds, then [ExTagFile]).
 *
 * 1. T1: an `import_runs` row with status `running` is committed first, so even a run that fails
 *    to fetch leaves a record.
 * 2. The files are fetched and parsed, and the corrections, gimmick, student alias and EX tag
 *    files are read, without touching the database. A file that cannot be read as a whole fails
 *    the run.
 * 3. T2, the base data: the advisory lock, the clean-up of interrupted runs, the students' global
 *    release flags as they were before this run, then [BaseDataImportRun] (safety check,
 *    corrections file, bosses, gimmicks, students, EX step tags, seasons, season pairs, terrain
 *    check, student aliases), then
 *    the `import_runs` row `succeeded` with the counts and details. Data and record commit
 *    together. When T2 throws, all of it rolls back.
 * 4. T3, the future schedule ([ScheduleImportRun]: `game_events` and `schedule_observations`),
 *    whether T2 committed or not: the record is kept on a day the base data is thrown away. It
 *    takes the lock again and writes `details.schedule` of
 *    the `import_runs` row; when T2 failed, it also marks the row `failed` (exit 1). T3 is
 *    skipped only when T2 stopped before it read the release flags (the lock was taken).
 *    A schedule part that cannot be read does not fail the run: the rest is written, the run exits
 *    2 and an ERROR line is logged so that the alert mail goes out (plan 2026-11-29-future-schedule,
 *    Q10). When T3 itself throws, nothing of the schedule is saved, which is an ERROR line too.
 * 5. A failed run's ERROR line says whether the schedule record was saved.
 *
 * Transactions are explicit ([TransactionTemplate]): `@Transactional` would not apply to calls
 * inside this class.
 */
@Service
class BaseDataImporter(
    private val dsl: DSLContext,
    transactionManager: PlatformTransactionManager,
    private val properties: ImportProperties,
) {
    private val log = LoggerFactory.getLogger(javaClass)
    private val transactions = TransactionTemplate(transactionManager)
    private val parser = SchaleDbParser(properties.schaledb.baseUrl)

    /**
     * Runs one import and returns what happened; [ImportResult.exitCode] is the command's exit
     * code. [source] replaces `mollu.import.source` (tests hand in variant files).
     */
    fun run(
        triggeredBy: ImportTrigger,
        source: SchaleDbSource? = null,
    ): ImportResult {
        // T1
        val runId =
            try {
                transactions.execute { insertRunning(triggeredBy) }
            } catch (e: RuntimeException) {
                val message = describe(e)
                log.error("Base data import failed before it could be recorded: {}", message)
                log.debug("Base data import failure", e)
                return ImportResult(null, ImportStatus.FAILED, null, ImportCounts(), null, message)
            }

        // Fetch and parse: no database work.
        val fetched =
            try {
                val files = (source ?: SchaleDbSources.open(properties)).fetch()
                Fetched(
                    parser.parse(files),
                    CorrectionsFile.read(properties.corrections),
                    GimmickFile.read(properties.gimmicks),
                    StudentAliasFile.read(properties.studentAliases),
                    ExTagFile.read(properties.exTags),
                    BossArtFile.read(properties.bossArt),
                    MainStoryArtFile.read(properties.mainStoryArt),
                )
            } catch (e: RuntimeException) {
                return fail(runId, null, e)
            }
        val (data, fileCorrections, fileGimmicks, fileAliases, fileExTags) = fetched
        val fileBossArt = fetched.bossArt

        // T2: the base data.
        var releasedGlobalBefore: Map<Int, Boolean>? = null
        val report: ImportReport =
            try {
                transactions.execute {
                    lock()
                    val now = now()
                    cleanUpInterrupted(runId, now)
                    // Before the students are written: a pickup's run type looks at who was released.
                    releasedGlobalBefore = ScheduleImportRun.releasedGlobal(dsl)
                    val run =
                        BaseDataImportRun(
                            BaseDataTables(dsl),
                            data,
                            fileCorrections,
                            fileGimmicks,
                            fileAliases,
                            fileExTags,
                            fileBossArt,
                            now,
                        )
                    run.execute()
                    finish(runId, data.sourceVersion, run.report)
                    run.report
                }!!
            } catch (e: RuntimeException) {
                // T3 still runs, unless T2 stopped before it read the release flags.
                val schedule = releasedGlobalBefore?.let { recordSchedule(runId, data, it, null, e) }
                return fail(runId, data.sourceVersion, e, schedule)
            }

        // T3: the future schedule, after the base data committed.
        report.scheduleImported(recordSchedule(runId, data, releasedGlobalBefore!!, report, null))
        val result =
            ImportResult(
                runId = runId,
                status = ImportStatus.SUCCEEDED,
                sourceVersion = data.sourceVersion,
                counts = report.totals(),
                details = report.details(),
                errorMessage = null,
            )
        log(result, report)
        warnUnmappedMainStories(fetched.mainStoryArt)
        return result
    }

    /**
     * Spec 11.1: a main story volume label of the confirmed schedule without an entry in the main
     * story art file shows no picture; each such label gets a WARN line per run.
     */
    private fun warnUnmappedMainStories(art: Map<String, String>) {
        try {
            val volumes =
                dsl
                    .selectDistinct(DSL.field("details->>'volume'", String::class.java))
                    .from(SCHEDULE_ENTRIES)
                    .where(SCHEDULE_ENTRIES.KIND.eq(ScheduleKind.MAIN_STORY.code))
                    .fetch()
                    .mapNotNull { it.value1() }
                    .sorted()
            MainStoryArtFile.unmapped(volumes, art).forEach {
                log.warn("Main story volume \"{}\" has no entry in the main story art file: no picture", it)
            }
        } catch (e: RuntimeException) {
            log.error("Main story volume labels could not be checked: {}", describe(e))
        }
    }

    /**
     * T3: writes the future schedule and `details.schedule` of the run's row. [base] is T2's report
     * when T2 committed; otherwise [baseFailure] is why it rolled back, and the row is marked
     * `failed` here with only `details.schedule`. When T3 throws, nothing of the schedule is written
     * and the returned details hold the [RECORD] problem instead.
     */
    private fun recordSchedule(
        runId: Long,
        data: SchaleDbData,
        releasedGlobalBefore: Map<Int, Boolean>,
        base: ImportReport?,
        baseFailure: RuntimeException?,
    ): ScheduleImportDetails =
        try {
            transactions.execute {
                lock()
                val details = ScheduleImportRun(dsl, data, now(), releasedGlobalBefore).execute()
                writeRunDetails(runId, data.sourceVersion, base, baseFailure, details)
                details
            }!!
        } catch (e: RuntimeException) {
            val details =
                ScheduleImportDetails.NONE.copy(
                    problems = listOf(ScheduleProblem(RECORD, "${describe(e)}; the next run adds what is still open")),
                )
            if (!e.isExpected()) log.debug("Schedule record failure", e)
            try {
                transactions.executeWithoutResult {
                    writeRunDetails(runId, data.sourceVersion, base, baseFailure, details)
                }
            } catch (recordError: RuntimeException) {
                log.error(
                    "Base data import run {} could not record its schedule part: {}",
                    runId,
                    describe(recordError),
                )
            }
            details
        }

    /**
     * `details` of the run's row: T2's report with [schedule], or only [schedule] when T2 failed, in
     * which case the row is marked `failed` too.
     */
    private fun writeRunDetails(
        runId: Long,
        sourceVersion: String?,
        base: ImportReport?,
        baseFailure: RuntimeException?,
        schedule: ScheduleImportDetails,
    ) {
        val report = base ?: ImportReport()
        report.scheduleImported(schedule)
        var update = dsl.update(IMPORT_RUNS).set(IMPORT_RUNS.DETAILS, BaseDataJson.write(report.details()))
        if (baseFailure != null) {
            update =
                update
                    .set(IMPORT_RUNS.STATUS, ImportStatus.FAILED.code)
                    .set(IMPORT_RUNS.SOURCE_VERSION, sourceVersion)
                    .set(IMPORT_RUNS.FINISHED_AT, now())
                    .set(IMPORT_RUNS.ERROR_MESSAGE, describe(baseFailure))
        }
        update.where(IMPORT_RUNS.ID.eq(runId)).execute()
    }

    private fun insertRunning(triggeredBy: ImportTrigger): Long =
        dsl
            .insertInto(IMPORT_RUNS)
            .set(IMPORT_RUNS.SOURCE, SOURCE_SCHALEDB)
            .set(IMPORT_RUNS.TRIGGERED_BY, triggeredBy.code)
            .set(IMPORT_RUNS.STATUS, ImportStatus.RUNNING.code)
            .set(IMPORT_RUNS.STARTED_AT, now())
            .set(IMPORT_RUNS.ADDED_COUNT, 0)
            .set(IMPORT_RUNS.CHANGED_COUNT, 0)
            .set(IMPORT_RUNS.UNCHANGED_COUNT, 0)
            .set(IMPORT_RUNS.MISSING_COUNT, 0)
            .set(IMPORT_RUNS.FAILED_COUNT, 0)
            .returning(IMPORT_RUNS.ID)
            .fetchOne()!!
            .id!!

    /**
     * Transaction-scoped advisory lock. Advisory locks are per database, so the key includes the
     * schema: two test runs (`mollu_t_*` schemas) in the same test database do not block each other.
     */
    private fun lock() {
        val locked =
            dsl.fetchValue(
                DSL.field(
                    "pg_try_advisory_xact_lock(hashtext('mollu.import:' || current_schema()))",
                    Boolean::class.java,
                ),
            )
        if (locked != true) throw ImportAbortedException("another base data import is running")
    }

    /** Runs left `running` for longer than [INTERRUPTED_AFTER] died without recording it. */
    private fun cleanUpInterrupted(
        runId: Long,
        now: OffsetDateTime,
    ) {
        dsl
            .update(IMPORT_RUNS)
            .set(IMPORT_RUNS.STATUS, ImportStatus.FAILED.code)
            .set(IMPORT_RUNS.FINISHED_AT, now)
            .set(IMPORT_RUNS.ERROR_MESSAGE, INTERRUPTED)
            .where(
                IMPORT_RUNS.STATUS
                    .eq(ImportStatus.RUNNING.code)
                    .and(IMPORT_RUNS.ID.ne(runId))
                    .and(IMPORT_RUNS.STARTED_AT.lt(now.minus(INTERRUPTED_AFTER))),
            ).execute()
    }

    private fun finish(
        runId: Long,
        sourceVersion: String?,
        report: ImportReport,
    ) {
        val totals = report.totals()
        dsl
            .update(IMPORT_RUNS)
            .set(IMPORT_RUNS.STATUS, ImportStatus.SUCCEEDED.code)
            .set(IMPORT_RUNS.SOURCE_VERSION, sourceVersion)
            .set(IMPORT_RUNS.FINISHED_AT, now())
            .set(IMPORT_RUNS.ADDED_COUNT, totals.added)
            .set(IMPORT_RUNS.CHANGED_COUNT, totals.changed)
            .set(IMPORT_RUNS.UNCHANGED_COUNT, totals.unchanged)
            .set(IMPORT_RUNS.MISSING_COUNT, totals.missing)
            .set(IMPORT_RUNS.FAILED_COUNT, totals.failed)
            .set(IMPORT_RUNS.DETAILS, BaseDataJson.write(report.details()))
            .where(IMPORT_RUNS.ID.eq(runId))
            .execute()
    }

    /**
     * A failed run: the base data is as it was (T2 rolled back or never started). [schedule] is what
     * T3 did when it ran after the failure; it already marked the row `failed`. Null when T3 did not
     * run, and the row is marked here. The ERROR line says whether the schedule record was saved.
     */
    private fun fail(
        runId: Long,
        sourceVersion: String?,
        e: RuntimeException,
        schedule: ScheduleImportDetails? = null,
    ): ImportResult {
        val message = describe(e)
        if (schedule != null && schedule.problems.none { it.source == RECORD }) {
            log.error(
                "Base data import failed (run {}): {}; the schedule record was saved " +
                    "(events added {}, changed {}; observations added {}, unchanged {})",
                runId,
                message,
                schedule.gameEvents.added,
                schedule.gameEvents.changed,
                schedule.observations.added,
                schedule.observations.unchanged,
            )
        } else {
            log.error("Base data import failed (run {}): {}; the schedule record was not saved", runId, message)
        }
        if (!e.isExpected()) log.debug("Base data import failure", e)
        if (schedule != null) {
            logSchedule(runId, schedule)
            val details = ImportReport().apply { scheduleImported(schedule) }.details()
            return ImportResult(runId, ImportStatus.FAILED, sourceVersion, ImportCounts(), details, message)
        }
        try {
            transactions.executeWithoutResult {
                dsl
                    .update(IMPORT_RUNS)
                    .set(IMPORT_RUNS.STATUS, ImportStatus.FAILED.code)
                    .set(IMPORT_RUNS.SOURCE_VERSION, sourceVersion)
                    .set(IMPORT_RUNS.FINISHED_AT, now())
                    .set(IMPORT_RUNS.ERROR_MESSAGE, message)
                    .where(IMPORT_RUNS.ID.eq(runId))
                    .execute()
            }
        } catch (recordError: RuntimeException) {
            log.error("Base data import run {} could not be marked failed: {}", runId, describe(recordError))
        }
        return ImportResult(runId, ImportStatus.FAILED, sourceVersion, ImportCounts(), null, message)
    }

    /**
     * Failures and warnings are WARN, the summary INFO. ERROR (an alarm) is a failed run, or a part
     * of the future schedule that could not be read (plan Q10).
     */
    private fun log(
        result: ImportResult,
        report: ImportReport,
    ) {
        logSchedule(result.runId, report.schedule)
        report.allFailures.forEach {
            log.warn("Base data import: {} {} failed ({}): {}", it.entity, it.key ?: "(no key)", it.reason, it.message)
        }
        report.allWarnings.forEach {
            log.warn("Base data import: warning {} for {} {}: {}", it.type, it.entity, it.key, it.message)
        }
        val counts = result.counts
        // The no-success alarm counts this line (exit 0 or 2): a log metric filter in
        // infra/terraform/prod/monitoring.tf matches its first words. Keep them as they are.
        log.info(
            "Base data import succeeded (run {}, source version {}, exit code {}): " +
                "added {}, changed {}, unchanged {}, missing {}, failed {}, warnings {}",
            result.runId,
            result.sourceVersion,
            result.exitCode,
            counts.added,
            counts.changed,
            counts.unchanged,
            counts.missing,
            counts.failed,
            report.warningCount,
        )
    }

    /** The schedule part's lines: WARN per failure, ERROR per problem (plan Q10), an INFO summary. */
    private fun logSchedule(
        runId: Long?,
        schedule: ScheduleImportDetails,
    ) {
        schedule.failures.forEach {
            log.warn("Base data import: schedule {} {} failed: {}", it.entity, it.key ?: "(no key)", it.message)
        }
        schedule.problems.forEach {
            if (it.source == RECORD) {
                log.error("Base data import: the schedule record was not saved (run {}): {}", runId, it.message)
            } else {
                log.error(
                    "Base data import: schedule data {} could not be read, the rest was applied (run {}): {}",
                    it.source,
                    runId,
                    it.message,
                )
            }
        }
        log.info(
            "Base data import schedule (run {}): events added {}, changed {}, unchanged {}, failed {}; " +
                "observations added {}, unchanged {}; Japan-only time attacks added {}, changed {}, removed {}",
            runId,
            schedule.gameEvents.added,
            schedule.gameEvents.changed,
            schedule.gameEvents.unchanged,
            schedule.gameEvents.failed,
            schedule.observations.added,
            schedule.observations.unchanged,
            schedule.jpOnlyTimeAttacks.added,
            schedule.jpOnlyTimeAttacks.changed,
            schedule.jpOnlyTimeAttacks.removed,
        )
    }

    private fun RuntimeException.isExpected(): Boolean =
        this is SchaleDbSourceException ||
            this is SchaleDbFileException ||
            this is CorrectionsFileException ||
            this is GimmickFileException ||
            this is StudentAliasFileException ||
            this is ExTagFileException ||
            this is BossArtFileException ||
            this is MainStoryArtFileException ||
            this is SeasonPairingException ||
            this is ImportAbortedException

    /** One line: the message of an expected failure, the type and message of anything else. */
    private fun describe(e: RuntimeException): String {
        val text = if (e.isExpected()) e.message.orEmpty() else "${e.javaClass.simpleName}: ${e.message}"
        return text.replace(Regex("\\s*\\R\\s*"), " ").take(MAX_ERROR_MESSAGE)
    }

    /** PostgreSQL keeps microseconds; so do we, so that a value reads back equal. */
    private fun now(): OffsetDateTime = Instant.now().truncatedTo(ChronoUnit.MICROS).utc()

    /** What is read before T2: nothing of it touches the database. */
    private data class Fetched(
        val data: SchaleDbData,
        val corrections: List<Correction>,
        val gimmicks: List<FileGimmick>,
        val aliases: StudentAliasFileContent,
        val exTags: List<FileExTag>,
        val bossArt: List<FileBossFacePoint>,
        val mainStoryArt: Map<String, String>,
    )

    companion object {
        private const val SOURCE_SCHALEDB = "schaledb"
        const val INTERRUPTED = "interrupted"

        /** The [ScheduleProblem.source] of a schedule part that was not saved at all. */
        const val RECORD = "record"

        /** Far longer than fetching can take (five requests of at most 60 seconds each). */
        val INTERRUPTED_AFTER: Duration = Duration.ofHours(1)

        private const val MAX_ERROR_MESSAGE = 2000
    }
}
