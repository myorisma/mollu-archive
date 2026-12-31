package mollu.archive.ranking

import mollu.archive.jooq.tables.references.RANKING_RAIDS
import mollu.archive.jooq.tables.references.RANKING_RAID_ATTEMPTS
import mollu.archive.jooq.tables.references.SEASONS
import org.jooq.DSLContext
import org.jooq.JSON
import org.jooq.impl.DSL
import org.slf4j.LoggerFactory
import org.springframework.beans.factory.annotation.Value
import org.springframework.boot.ApplicationArguments
import org.springframework.stereotype.Service
import tools.jackson.databind.json.JsonMapper
import java.lang.management.ManagementFactory
import java.lang.management.MemoryType
import java.nio.file.Files
import java.nio.file.Path
import java.time.Clock
import java.time.Duration
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter

/** What one run is asked to do (`import-ranking-stats` and its options). */
data class RankingRunOptions(
    /** Only the raid that starts on this Japanese date; tried again whatever its last outcome. */
    val season: LocalDate? = null,
    /** At most this many raids fetched, newest first. */
    val limit: Int? = null,
    /** A folder with the source's layout, in place of its address. */
    val folder: Path? = null,
    /** Deletes every ranking row and every attempt, and fetches nothing. */
    val clear: Boolean = false,
) {
    companion object {
        private val DATE: DateTimeFormatter = DateTimeFormatter.BASIC_ISO_DATE

        fun of(arguments: ApplicationArguments): RankingRunOptions {
            fun one(name: String): String? =
                arguments.getOptionValues(name)?.let {
                    require(it.size == 1 && it[0].isNotBlank()) { "--$name takes one value" }
                    it[0]
                }
            val known = setOf("season", "limit", "source", "clear")
            val unknown = arguments.optionNames.filter { it !in known && !it.contains('.') }
            require(unknown.isEmpty()) { "Unknown options: ${unknown.joinToString { "--$it" }}" }
            require(arguments.nonOptionArgs.isEmpty()) { "Options are given as --name=value" }
            val clear = arguments.containsOption("clear")
            require(
                !clear || arguments.getOptionValues("clear").orEmpty().all { it.isEmpty() },
            ) { "--clear takes no value" }
            val options =
                RankingRunOptions(
                    season =
                        one("season")?.let {
                            requireNotNull(runCatching { LocalDate.parse(it, DATE) }.getOrNull()) {
                                "--season is the raid's Japanese start date, YYYYMMDD"
                            }
                        },
                    limit =
                        one("limit")?.let {
                            requireNotNull(
                                it.toIntOrNull()?.takeIf { n ->
                                    n > 0
                                },
                            ) { "--limit is a number above 0" }
                        },
                    folder = one("source")?.let { Path.of(it) },
                    clear = clear,
                )
            require(!clear || options == RankingRunOptions(clear = true)) { "--clear goes alone" }
            return options
        }
    }
}

/**
 * The `import-ranking-stats` run (japan ranking stats plan 4): reads the manifest and imports, newest
 * first, each raid that is new, changed or due. One raid's failure is kept with its reason and does not
 * stop the others; what was stored for it stays. What is tried again (plan 4):
 * - no match with our season: every run, from the manifest only, with no fetch;
 * - unknown students: once our student table has every id;
 * - any other refusal: when its manifest entry changes, or by hand with `--season`;
 * - a stored raid that was recent at its first try: its files are asked for once more 7 days after
 *   it was first stored, and imported again if they changed.
 * A failure on our side ends with exit 1 after the other raids. No connection, no answer in time, a
 * 5xx or a 429 change nothing. A file past its deadline while it comes in, a time or memory limit or
 * an unknown encoding are counted: a raid with 1 or 2 is tried again every night, last in the run,
 * and the third in a row refuses it (plan 4). A 404 or 410 keeps the raid as refused; a 403 keeps it as
 * refused and ends the run at once, a 429 ends it at once and keeps nothing. The run never turns its
 * timer off: a person does, on the ERROR line every run that does not end with 0 writes (plan 4).
 * Under [MEMORY_FLOOR] of available memory the run stops by itself, as planned, with a WARN line; the
 * raids left wait for the next run. A raid it stopped in while its clears were read is counted as a
 * failure. A stop before any raid was stored, with none counted, ends with exit 1 (ERROR): memory that
 * is low every night would otherwise leave the import standing still with no alarm.
 */
@Service
class RankingImportRun(
    private val dsl: DSLContext,
    private val import: RankingImport,
    @param:Value("\${mollu.ranking.base-url:https://d10ckrrtuobdz8.cloudfront.net/v2/}") private val baseUrl: String,
) {
    private val log = LoggerFactory.getLogger(javaClass)

    /** Added to the run's ERROR line (raids refused for their third failure); one run at a time holds the lock. */
    private var note = ""

    fun run(arguments: ApplicationArguments): Int {
        val options =
            try {
                RankingRunOptions.of(arguments)
            } catch (e: IllegalArgumentException) {
                log.error("import-ranking-stats: {}; ended with exit {}", e.message, EXIT_FAILED)
                return EXIT_FAILED
            }
        return run(
            options,
            { options.folder?.let { FolderRankingSource(it) } ?: HttpRankingSource(baseUrl) },
            Clock.systemUTC(),
            { Thread.sleep(it) },
            Path.of(System.getProperty("java.io.tmpdir")),
            ::availableMemory,
        )
    }

    fun run(
        options: RankingRunOptions,
        source: RankingSource,
        clock: Clock = Clock.systemUTC(),
        pause: (Duration) -> Unit = { Thread.sleep(it) },
        temp: Path = Path.of(System.getProperty("java.io.tmpdir")),
        available: () -> Long? = ::availableMemory,
    ): Int = run(options, { source }, clock, pause, temp, available)

    /**
     * [pause] waits between two files; [available] is the instance's available memory in bytes (null:
     * not known, no floor); [clock], [pause] and [available] are for tests. A run that does not end with
     * 0 ends with one ERROR line of the app: the alarm a person turns the timer off on (plan 4).
     */
    private fun run(
        options: RankingRunOptions,
        source: () -> RankingSource,
        clock: Clock,
        pause: (Duration) -> Unit,
        temp: Path,
        available: () -> Long?,
    ): Int {
        val code =
            try {
                locked(options, source, clock, pause, temp, available)
            } catch (e: Throwable) {
                // Errors too (a native library that does not load): the line must reach the log.
                log.warn("import-ranking-stats: the run broke off", e)
                EXIT_FAILED
            }
        // The app writes one ERROR line; the reasons are the WARN lines above it. The unit adds one when
        // it fails (ExecStopPost), which alone covers a run that never gets here (the context does not
        // start, the JVM is killed). The alarm fires once.
        if (code != EXIT_OK) log.error("import-ranking-stats: ended with exit {}{}", code, note)
        note = ""
        return code
    }

    private fun locked(
        options: RankingRunOptions,
        source: () -> RankingSource,
        clock: Clock,
        pause: (Duration) -> Unit,
        temp: Path,
        available: () -> Long?,
    ): Int =
        dsl.connectionResult { connection ->
            // A session lock on a connection of its own: the run's transactions use the pool's other one.
            val locked = DSL.using(connection).fetchValue(LOCK, Boolean::class.java) == true
            if (!locked) {
                log.warn("import-ranking-stats: another ranking import is running")
                return@connectionResult EXIT_FAILED
            }
            try {
                if (options.clear) clear() else Run(options, source(), clock, pause, temp, available).all()
            } finally {
                DSL.using(connection).fetchValue(UNLOCK)
            }
        }

    /** The one switch of plan 4: every ranking row and every attempt goes. */
    private fun clear(): Int {
        val (raids, attempts) =
            dsl.transactionResult { configuration ->
                val tx = configuration.dsl()
                tx.deleteFrom(RANKING_RAIDS).execute() to tx.deleteFrom(RANKING_RAID_ATTEMPTS).execute()
            }
        log.info("import-ranking-stats --clear: {} raids and {} attempts deleted", raids, attempts)
        return EXIT_OK
    }

    private inner class Run(
        val options: RankingRunOptions,
        val source: RankingSource,
        val clock: Clock,
        val pause: (Duration) -> Unit,
        val temp: Path,
        val available: () -> Long?,
    ) {
        val stored = mutableListOf<String>()
        val refused = mutableListOf<String>()
        val failed = mutableListOf<String>()
        val thrice = mutableListOf<String>()
        var unchanged = 0
        var fetched = 0
        var files = 0

        /** Why the run stopped before its end as planned (the memory floor); null when it did not. */
        var stopped: String? = null

        /** The stop was counted for the raid it came in (its clears were being read). */
        var stopCounted = false

        fun all(): Int {
            removeLeftovers()
            val manifest =
                try {
                    RankingManifest.read(source.manifest(), REGION)
                } catch (e: RankingRunException) {
                    log.warn("import-ranking-stats: the manifest could not be fetched: {}", e.message)
                    return EXIT_FAILED
                } catch (e: RaidRefusedException) {
                    log.warn("import-ranking-stats: the manifest was refused: {}", e.message)
                    return EXIT_FAILED
                }
            // Logged each run, not counted: an entry of a kind we never read would make every run "attention".
            manifest.refused.forEach { log.warn("import-ranking-stats: manifest entry left out: {}", it) }
            val attempts = attempts()
            val known = import.studentIds()
            val raids =
                manifest.raids
                    .filter { options.season == null || it.date == options.season }
                    // A raid that failed on our side goes last: one that ends the process keeps no other back.
                    .sortedWith(
                        compareBy<ManifestRaid> { (attempts[key(it)]?.failures ?: 0) > 0 }.thenByDescending { it.date },
                    )
            if (options.season != null && raids.isEmpty()) {
                log.warn("import-ranking-stats: the manifest has no raid starting {}", options.season)
                return EXIT_FAILED
            }
            val folder = Files.createTempDirectory(temp, "mollu-ranking-")
            try {
                for (raid in raids) {
                    if (options.limit != null && fetched >= options.limit) break
                    // Anything one() itself could not handle (a database error while it records) is this
                    // raid's failure; the other raids and the summary still come.
                    val failures = failed.size
                    val stop =
                        try {
                            one(raid, attempts[key(raid)], known, folder)
                        } catch (e: Exception) {
                            log.warn("Ranking raid {} {} failed", raid.content.code, raid.date, e)
                            // Counted once: one() may have listed it before its own write failed.
                            val text = RankingManifest.outside(e.message ?: e.javaClass.simpleName)
                            if (failed.size == failures) failed += "${raid.content.code} ${raid.date}: $text"
                            false
                        }
                    if (stop) break
                }
            } finally {
                Files.list(folder).use { list -> list.forEach { Files.deleteIfExists(it) } }
                Files.deleteIfExists(folder)
            }
            log.info(
                "import-ranking-stats: {} stored, {} unchanged, {} refused, {} failed on our side",
                stored.size,
                unchanged,
                refused.size,
                failed.size,
            )
            refused.forEach { log.warn("import-ranking-stats refused: {}", it) }
            failed.forEach { log.warn("import-ranking-stats failed: {}", it) }
            // A planned stop is a WARN line; the raids left are due at the next run.
            stopped?.let { log.warn("import-ranking-stats: stopped early {}", it) }
            // A stop that got nothing done and counted nothing: every night alike would never be heard of.
            val standing = stopped != null && stored.isEmpty() && !stopCounted
            if (standing) note += "; no raid stored, stopped early $stopped"
            if (thrice.isNotEmpty()) note += "; failed 3 times, now refused: ${thrice.joinToString()}"
            return when {
                failed.isNotEmpty() || standing -> EXIT_FAILED
                refused.isNotEmpty() -> EXIT_ATTENTION
                else -> EXIT_OK
            }
        }

        /** What a run that was killed left in the temp folder; only one run holds the lock. */
        fun removeLeftovers() {
            Files
                .list(temp)
                .use { entries ->
                    entries.filter { it.fileName.toString().startsWith("mollu-ranking-") }.toList()
                }.forEach { old ->
                    if (Files.isDirectory(old)) {
                        Files
                            .list(old)
                            .use { files ->
                                files.toList()
                            }.forEach { Files.deleteIfExists(it) }
                    }
                    Files.deleteIfExists(old)
                    log.info("import-ranking-stats: removed {} that an earlier run left", old.fileName)
                }
        }

        /** Handles one raid; true when the run must stop (the source refuses us). */
        fun one(
            raid: ManifestRaid,
            last: Attempt?,
            known: Set<Int>,
            folder: Path,
        ): Boolean {
            val name = "${raid.content.code} ${RankingManifest.outside(raid.season)} ${raid.date}"
            val now = clock.instant()
            val entry = storedEntry(raid)
            val current = json.readTree(entry)
            val changed = last == null || last.entry != current
            val byHand = options.season != null
            // The count of failures on our side goes with the entry it counts for: another entry starts at 0.
            // Three or more start at 0 again when asked for by hand, so a reason never says "failed 4 times". A count that a failure of
            // another kind came between (2, a 503, then this) goes on: the 503 changed nothing.
            val failingBefore =
                when {
                    last == null || last.failingEntry != current -> 0
                    byHand && last.failures >= MAX_FAILURES -> 0
                    else -> last.failures
                }
            val before =
                Count(last?.failures ?: 0, last?.failingEntry?.let { json.writeValueAsString(it) }, last?.failureReason)
            val recent =
                last?.takeIf { !changed }?.recent
                    ?: !raid.date.isBefore(now.atOffset(ZoneOffset.UTC).toLocalDate().minus(RECENT))
            val reask: Attempt? =
                last?.takeIf {
                    !changed && !byHand && it.outcome == STORED && it.recent && it.reaskedAt == null &&
                        it.firstStoredAt?.let { first -> !now.isBefore(first.plus(REASK_AFTER)) } == true
                }
            // A third failure that ended the process: refused now, with no fetch. It also ends a re-ask
            // that was due; one that was not stays for a later store.
            if (last != null && !byHand && failingBefore >= MAX_FAILURES && !last.gaveUp(current)) {
                val reason = "$GAVE_UP $failingBefore times: ${last.failureReason}"
                refused += "$name: $reason"
                thrice += name
                val reasked = if (reask != null) now else last.reaskedAt
                record(
                    raid,
                    REFUSED,
                    reason,
                    null,
                    recent,
                    reasked,
                    now,
                    Count(failingBefore, entry, last.failureReason),
                )
                log.warn("Ranking raid {} {}, now refused", name, reason)
                return false
            }
            val due =
                changed || byHand || reask != null || failingBefore in 1 until MAX_FAILURES ||
                    last.outcome == null ||
                    last.outcome == NO_MATCH ||
                    (last.outcome == UNKNOWN_STUDENTS && last.unknownStudents.all { it in known })
            if (!due) {
                unchanged++
                return false
            }
            try {
                import.match(raid)
            } catch (e: RaidRefusedException) {
                // No match is tried again every run with no fetch; it is not counted as a refusal each day.
                if (last?.outcome != NO_MATCH || changed || byHand) refused += "$name: ${e.message}"
                record(raid, NO_MATCH, e.message, null, recent, last?.reaskedAt, now, Count.NONE)
                return false
            }
            // Too little memory before a fetch: the run stops here as planned, keeping nothing of this raid.
            low()?.let {
                stopped = "before $name, $it"
                return true
            }
            fetched++
            // A re-ask is spent whatever it comes to: a refused one is not asked again (one fetch, no loop).
            val reaskedAt = if (reask != null) now else last?.reaskedAt
            // Written before the work, on its own: a process that runs out of memory writes nothing after.
            val failing = Count(failingBefore + 1, entry, ENDED)
            count(raid, last == null, failing, recent, now)
            val heap = heapPools()
            heap.forEach { it.resetPeakUsage() }
            try {
                val db = fetch(raid.dbPath, folder, reask?.db)
                val runs = fetch(raid.runsPath, folder, reask?.runs)
                if (reask != null && db == null && runs == null) {
                    log.info("Ranking raid {}: asked for once more, both files unchanged", name)
                    record(raid, STORED, null, null, recent, now, now, Count.NONE)
                    unchanged++
                    return false
                }
                // A re-ask with one file changed fetches the other one whole: the import needs both.
                val dbFile = db ?: whole(raid.dbPath, folder)
                val runsFile = runs ?: whole(raid.runsPath, folder)
                log.info(
                    "Ranking raid {}: {} is {} bytes, {} is {} bytes",
                    name,
                    raid.dbPath,
                    dbFile.bytes,
                    raid.runsPath,
                    runsFile.bytes,
                )
                try {
                    // Downloads use little memory: a stop here is no fault of the raid and keeps nothing.
                    low()?.let {
                        restore(raid, last, before)
                        stopped = "after the downloads of $name, $it"
                        return true
                    }
                    import.import(raid, dbFile.download, runsFile.download, now) {
                        low()?.let { throw RankingStopException(it) }
                    }
                    record(raid, STORED, null, null, recent, reaskedAt, now, Count.NONE)
                    stored += name
                } catch (e: UnknownStudentsException) {
                    refused += "$name: ${e.message}"
                    record(raid, UNKNOWN_STUDENTS, e.message, e.ids, recent, reaskedAt, now, Count.NONE)
                } catch (e: RaidRefusedException) {
                    refused += "$name: ${e.message}"
                    record(raid, REFUSED, e.message, null, recent, reaskedAt, now, Count.NONE)
                } finally {
                    Files.deleteIfExists(dbFile.download.path)
                    Files.deleteIfExists(runsFile.download.path)
                }
            } catch (e: RaidRefusedException) {
                // A file past its size limit, a 404 or 410, or a path outside the folder.
                refused += "$name: ${e.message}"
                record(raid, REFUSED, e.message, null, recent, reaskedAt, now, Count.NONE)
            } catch (e: SourceStopException) {
                // A 403 is kept as refused, so that the next run passes it; a 429 keeps nothing.
                if (e.status == 403) {
                    record(raid, REFUSED, "HTTP 403", null, recent, reaskedAt, now, Count.NONE)
                } else {
                    restore(raid, last, before)
                }
                failed += "$name: ${e.message}; the run stops here"
                return true
            } catch (e: RankingRunException) {
                failed += "$name: ${e.message}"
                if (e.counts) {
                    counted(
                        raid,
                        name,
                        e.message,
                        failing,
                        recent,
                        reaskedAt,
                        now,
                    )
                } else {
                    restore(raid, last, before)
                }
            } catch (e: RankingStopException) {
                // The floor reached while this raid was read: counted for it, as the raid may be the cause
                // (the third refuses it, which ends with ERROR); the run itself stops as planned.
                counted(raid, name, e.message, failing, recent, reaskedAt, now)
                stopped = "while $name was read, ${e.message}"
                stopCounted = true
                return true
            } catch (e: OutOfMemoryError) {
                // Production exits on it (ExitOnOutOfMemoryError), with the count already written.
                failed += "$name: out of memory"
                counted(raid, name, "out of memory", failing, recent, reaskedAt, now)
            } catch (e: Exception) {
                // Anything else of this raid (the write losing its connection): the other raids go on.
                log.warn("Ranking raid {} failed", name, e)
                failed += "$name: ${RankingManifest.outside(e.message ?: e.javaClass.simpleName)}"
                restore(raid, last, before)
            } finally {
                val peak = heap.sumOf { it.peakUsage.used } shr 20
                log.info("Ranking raid {}: heap peak {} MB", name, peak)
            }
            return false
        }

        /** Why the run must stop now: the instance's available memory under [MEMORY_FLOOR]; null when not. */
        fun low(): String? =
            available()?.takeIf { it < MEMORY_FLOOR }?.let {
                "available memory ${it shr 20} MB is under ${MEMORY_FLOOR shr 20} MB"
            }

        /** A failure on our side that counts: kept with its reason; the third one refuses the raid. */
        fun counted(
            raid: ManifestRaid,
            name: String,
            message: String?,
            failing: Count,
            recent: Boolean,
            reaskedAt: Instant?,
            now: Instant,
        ) {
            val count = failing.copy(reason = RankingManifest.outside(message, MAX_REASON - 1))
            if (count.failures < MAX_FAILURES) {
                count(raid, false, count, recent, now)
                return
            }
            // The third failure also ends a re-ask (reaskedAt is now when this try was one).
            val reason = "$GAVE_UP ${count.failures} times: ${count.reason}"
            refused += "$name: $reason"
            thrice += name
            record(raid, REFUSED, reason, null, recent, reaskedAt, now, count)
            // Logged at once: a later raid that ends the process leaves no summary to name it in.
            log.warn("Ranking raid {} {}, now refused", name, reason)
        }

        /**
         * A failure that is not the raid's and does not count (no connection, no answer in time, a 5xx,
         * a 429): the count and its entry go back to what they were, and a row made only for this try
         * goes again, so that a changed raid stays due.
         */
        fun restore(
            raid: ManifestRaid,
            last: Attempt?,
            before: Count,
        ) {
            val row =
                RANKING_RAID_ATTEMPTS.CONTENT
                    .eq(
                        raid.content.code,
                    ).and(RANKING_RAID_ATTEMPTS.START_DATE.eq(raid.date))
            if (last == null) {
                dsl.deleteFrom(RANKING_RAID_ATTEMPTS).where(row).execute()
                return
            }
            dsl
                .update(RANKING_RAID_ATTEMPTS)
                .set(RANKING_RAID_ATTEMPTS.FAILURES, before.failures)
                .set(RANKING_RAID_ATTEMPTS.FAILING_ENTRY, before.entry?.let { JSON.valueOf(it) })
                .set(RANKING_RAID_ATTEMPTS.FAILURE_REASON, before.reason)
                .where(row)
                .execute()
        }

        /**
         * Writes the count alone; a raid with no row gets one with no outcome yet. The rest of the row
         * (its entry, outcome and attempted_at) stays the last finished try's. If writing the outcome
         * or [restore] itself fails afterwards, the try stays counted.
         */
        fun count(
            raid: ManifestRaid,
            insert: Boolean,
            count: Count,
            recent: Boolean,
            now: Instant,
        ) {
            val failing = count.entry?.let { JSON.valueOf(it) }
            if (insert) {
                dsl
                    .insertInto(RANKING_RAID_ATTEMPTS)
                    .set(RANKING_RAID_ATTEMPTS.CONTENT, raid.content.code)
                    .set(RANKING_RAID_ATTEMPTS.START_DATE, raid.date)
                    .set(RANKING_RAID_ATTEMPTS.MANIFEST_ENTRY, JSON.valueOf(storedEntry(raid)))
                    .set(RANKING_RAID_ATTEMPTS.NEW_TO_MANIFEST, recent)
                    .set(RANKING_RAID_ATTEMPTS.ATTEMPTED_AT, now.atOffset(ZoneOffset.UTC))
                    .set(RANKING_RAID_ATTEMPTS.FAILURES, count.failures)
                    .set(RANKING_RAID_ATTEMPTS.FAILING_ENTRY, failing)
                    .set(RANKING_RAID_ATTEMPTS.FAILURE_REASON, count.reason)
                    .execute()
                return
            }
            dsl
                .update(RANKING_RAID_ATTEMPTS)
                .set(RANKING_RAID_ATTEMPTS.FAILURES, count.failures)
                .set(RANKING_RAID_ATTEMPTS.FAILING_ENTRY, failing)
                .set(RANKING_RAID_ATTEMPTS.FAILURE_REASON, count.reason)
                .where(RANKING_RAID_ATTEMPTS.CONTENT.eq(raid.content.code))
                .and(RANKING_RAID_ATTEMPTS.START_DATE.eq(raid.date))
                .execute()
        }

        /** One file asked for with no condition: a 304 to that is the source's fault. */
        fun whole(
            path: String,
            folder: Path,
        ): Fetched.File =
            fetch(path, folder, null) ?: throw RankingRunException("$path: HTTP 304 to a request with no condition")

        /** One file, or null when the source says it did not change since [since]. */
        fun fetch(
            path: String,
            folder: Path,
            since: RankingDownload?,
        ): Fetched.File? {
            if (files++ > 0) pause(BETWEEN_FILES)
            val into = folder.resolve(path.substringAfterLast('/'))
            return when (val answer = source.file(path, into, since)) {
                is Fetched.File -> answer
                Fetched.NotModified -> null
            }
        }

        /** The outcome of a finished try, with the count it leaves ([Count.NONE] for every outcome but the third failure). */
        fun record(
            raid: ManifestRaid,
            outcome: String,
            reason: String?,
            unknown: List<Int>?,
            recent: Boolean,
            reaskedAt: Instant?,
            now: Instant,
            count: Count,
        ) {
            val at = now.atOffset(ZoneOffset.UTC)
            val entry = JSON.valueOf(storedEntry(raid))
            val cut = reason?.let { RankingManifest.outside(it, MAX_REASON - 1) }
            val ids: Array<Int?>? = unknown?.map<Int, Int?> { it }?.toTypedArray()
            val reasked = reaskedAt?.atOffset(ZoneOffset.UTC)
            val failing = count.entry?.let { JSON.valueOf(it) }
            dsl
                .insertInto(RANKING_RAID_ATTEMPTS)
                .set(RANKING_RAID_ATTEMPTS.CONTENT, raid.content.code)
                .set(RANKING_RAID_ATTEMPTS.START_DATE, raid.date)
                .set(RANKING_RAID_ATTEMPTS.MANIFEST_ENTRY, entry)
                .set(RANKING_RAID_ATTEMPTS.OUTCOME, outcome)
                .set(RANKING_RAID_ATTEMPTS.REASON, cut)
                .set(RANKING_RAID_ATTEMPTS.UNKNOWN_STUDENTS, ids)
                .set(RANKING_RAID_ATTEMPTS.NEW_TO_MANIFEST, recent)
                .set(RANKING_RAID_ATTEMPTS.REASKED_AT, reasked)
                .set(RANKING_RAID_ATTEMPTS.ATTEMPTED_AT, at)
                .set(RANKING_RAID_ATTEMPTS.FAILURES, count.failures)
                .set(RANKING_RAID_ATTEMPTS.FAILING_ENTRY, failing)
                .set(RANKING_RAID_ATTEMPTS.FAILURE_REASON, count.reason)
                .onConflict(RANKING_RAID_ATTEMPTS.CONTENT, RANKING_RAID_ATTEMPTS.START_DATE)
                .doUpdate()
                .set(RANKING_RAID_ATTEMPTS.MANIFEST_ENTRY, entry)
                .set(RANKING_RAID_ATTEMPTS.OUTCOME, outcome)
                .set(RANKING_RAID_ATTEMPTS.REASON, cut)
                .set(RANKING_RAID_ATTEMPTS.UNKNOWN_STUDENTS, ids)
                .set(RANKING_RAID_ATTEMPTS.NEW_TO_MANIFEST, recent)
                .set(RANKING_RAID_ATTEMPTS.REASKED_AT, reasked)
                .set(RANKING_RAID_ATTEMPTS.ATTEMPTED_AT, at)
                .set(RANKING_RAID_ATTEMPTS.FAILURES, count.failures)
                .set(RANKING_RAID_ATTEMPTS.FAILING_ENTRY, failing)
                .set(RANKING_RAID_ATTEMPTS.FAILURE_REASON, count.reason)
                .execute()
        }
    }

    /** The count of failures on our side, the entry it counts for, and the last reason. */
    private data class Count(
        val failures: Int,
        val entry: String?,
        val reason: String?,
    ) {
        companion object {
            val NONE = Count(0, null, null)
        }
    }

    /** The last try of one raid, with what its stored row (if any) holds for a re-ask. */
    private data class Attempt(
        val entry: tools.jackson.databind.JsonNode,
        val outcome: String?,
        val reason: String?,
        val failingEntry: tools.jackson.databind.JsonNode?,
        val failures: Int,
        val failureReason: String?,
        val unknownStudents: List<Int>,
        val recent: Boolean,
        val reaskedAt: Instant?,
        val firstStoredAt: Instant?,
        val db: RankingDownload?,
        val runs: RankingDownload?,
    ) {
        /** Refused for this entry's failures on our side (not for another entry, nor another reason). */
        fun gaveUp(current: tools.jackson.databind.JsonNode) =
            outcome == REFUSED && entry == current && failingEntry == current && reason?.startsWith(GAVE_UP) == true
    }

    /** jsonb takes no NUL: an entry with one is kept without it (the import refuses such a raid). */
    private fun storedEntry(raid: ManifestRaid) = json.writeValueAsString(raid.entry).replace(RankingManifest.NUL, "$1")

    private fun key(raid: ManifestRaid) = raid.content.code to raid.date

    private fun attempts(): Map<Pair<String, LocalDate>, Attempt> {
        // The stored row of a raid is found through its season: same content and Japanese start day.
        val stored =
            dsl
                .select(
                    SEASONS.CONTENT,
                    SEASONS.STARTS_AT,
                    RANKING_RAIDS.FIRST_IMPORTED_AT,
                    RANKING_RAIDS.DB_ETAG,
                    RANKING_RAIDS.DB_LAST_MODIFIED,
                    RANKING_RAIDS.RUNS_ETAG,
                    RANKING_RAIDS.RUNS_LAST_MODIFIED,
                ).from(RANKING_RAIDS)
                .join(SEASONS)
                .on(SEASONS.ID.eq(RANKING_RAIDS.SEASON_ID))
                .fetch()
                .associateBy { it.value1()!! to it.value2()!!.atZoneSameInstant(JAPAN).toLocalDate() }
        return dsl.selectFrom(RANKING_RAID_ATTEMPTS).fetch().associate { row ->
            val key = row.content!! to row.startDate!!
            val raid = stored[key]
            key to
                Attempt(
                    entry = json.readTree(row.manifestEntry!!.data()),
                    outcome = row.outcome,
                    reason = row.reason,
                    failingEntry = row.failingEntry?.let { json.readTree(it.data()) },
                    failures = row.failures!!,
                    failureReason = row.failureReason,
                    unknownStudents = row.unknownStudents?.mapNotNull { it }.orEmpty(),
                    recent = row.newToManifest!!,
                    reaskedAt = row.reaskedAt?.toInstant(),
                    firstStoredAt = raid?.value3()?.toInstant(),
                    db = raid?.let { RankingDownload(Path.of(""), it.value4(), it.value5()) },
                    runs = raid?.let { RankingDownload(Path.of(""), it.value6(), it.value7()) },
                )
        }
    }

    private fun heapPools() = ManagementFactory.getMemoryPoolMXBeans().filter { it.type == MemoryType.HEAP }

    companion object {
        const val EXIT_OK = 0
        const val EXIT_FAILED = 1
        const val EXIT_ATTENTION = 2

        const val REGION = "JP"
        const val STORED = "stored"
        const val NO_MATCH = "no_match"
        const val UNKNOWN_STUDENTS = "unknown_students"
        const val REFUSED = "refused"

        /** A raid that started within this long of its first try may still have its files corrected. */
        val RECENT: java.time.Period = java.time.Period.ofDays(21)
        val REASK_AFTER: Duration = Duration.ofDays(7)
        val BETWEEN_FILES: Duration = Duration.ofSeconds(5)
        const val MAX_REASON = 300

        /**
         * The run stops before the instance's available memory goes under this (plan 4: the import fits
         * when it stays at 200 MB or more). Checked before each fetch, after the downloads and while the
         * clears are read, not while a raid is written: the tallies are already whole then.
         */
        const val MEMORY_FLOOR = 200L shl 20

        /** MemAvailable of /proc/meminfo in bytes; null where there is none (not Linux), which turns the floor off. */
        fun availableMemory(): Long? =
            runCatching {
                Files
                    .readAllLines(Path.of("/proc/meminfo"))
                    .first { it.startsWith("MemAvailable:") }
                    .split(Regex("\\s+"))[1]
                    .toLong() * 1024
            }.getOrNull()

        /** Failures on our side in a row after which a raid is refused (plan 4). */
        const val MAX_FAILURES = 3

        /** How the reason of a raid refused for its failures on our side starts. */
        const val GAVE_UP = "failed"

        /** The reason a count is written with before the work: kept if the process ends during it. */
        const val ENDED = "the run ended while it was imported"

        private val JAPAN = java.time.ZoneId.of("Asia/Tokyo")
        private val json: JsonMapper = JsonMapper.builder().build()
        private const val LOCK = "select pg_try_advisory_lock(hashtext('mollu.ranking:' || current_schema()))"
        private const val UNLOCK = "select pg_advisory_unlock(hashtext('mollu.ranking:' || current_schema()))"
    }
}
