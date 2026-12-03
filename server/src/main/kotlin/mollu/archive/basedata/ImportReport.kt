package mollu.archive.basedata

/** `import_runs.triggered_by`. */
enum class ImportTrigger(
    override val code: String,
) : BaseDataCode {
    COMMAND("command"),
    ADMIN("admin"),
}

/** `import_runs.status`. */
enum class ImportStatus(
    override val code: String,
) : BaseDataCode {
    RUNNING("running"),
    SUCCEEDED("succeeded"),
    FAILED("failed"),
}

/** Why an item, or a correction, was not applied. The item's row keeps its previous state. */
enum class ImportFailureReason(
    override val code: String,
) : BaseDataCode {
    /** The parser read the key but the entry failed a check, or not even the key could be read. */
    INVALID_ITEM("invalidItem"),

    /** A season whose `RaidId` matches no boss. */
    UNKNOWN_BOSS("unknownBoss"),

    /** A new boss whose `PathName` is already the key of another SchaleDB boss. */
    BOSS_KEY_TAKEN("bossKeyTaken"),

    /** The item has the key of an `origin = 'manual'` row, which the import never takes over. */
    MANUAL_ROW_EXISTS("manualRowExists"),

    /** A correction left out ([BaseDataValidator]); the row was written without it. */
    INVALID_CORRECTION("invalidCorrection"),

    /** The imported values themselves break a rule ([Resolution.Invalid]). */
    INVALID_VALUES("invalidValues"),
}

/** Something a person should look at. The data was written. */
enum class ImportWarningType(
    override val code: String,
) : BaseDataCode {
    /** A corrected field whose imported value changed. The correction still wins. */
    CORRECTED_SOURCE_CHANGED("correctedSourceChanged"),

    /** A correction whose row does not exist. */
    ORPHAN_CORRECTION("orphanCorrection"),

    /** A correction of an `origin = 'manual'` row. Not applied: manual rows are their own values. */
    CORRECTION_ON_MANUAL_ROW("correctionOnManualRow"),

    /** A season whose terrain is not among its boss's terrains (fix the corrections file). */
    SEASON_TERRAIN_OUTSIDE_BOSS("seasonTerrainOutsideBoss"),

    /**
     * Two students have the same alias (spec 14.62): one line per alias with who has it and who
     * does not. The list the operator decides exceptions from (the student alias file).
     */
    ALIAS_COLLISION("aliasCollision"),

    /** A line of the student alias file that was not applied (unknown student, a student name). */
    ALIAS_SKIPPED("aliasSkipped"),

    /**
     * An entry of the EX step tag file that could not be applied: no such student, a switch-off
     * entry whose seed has no tag, or a seed whose tag another entry already took. Tried again on
     * every run until the file or the data changes.
     */
    EX_TAG_SKIPPED("exTagSkipped"),
}

/** The five counts of `import_runs`, for one entity or for the whole run. */
data class ImportCounts(
    val added: Int = 0,
    val changed: Int = 0,
    val unchanged: Int = 0,
    val missing: Int = 0,
    val failed: Int = 0,
) {
    operator fun plus(other: ImportCounts): ImportCounts =
        ImportCounts(
            added = added + other.added,
            changed = changed + other.changed,
            unchanged = unchanged + other.unchanged,
            missing = missing + other.missing,
            failed = failed + other.failed,
        )
}

/** One row: `entity` is a [BaseDataEntity] code, `key` its `base_data_corrections.entity_key`. */
data class RowRef(
    val entity: String,
    val key: String,
)

/** A row and the fields that changed. */
data class RowFields(
    val entity: String,
    val key: String,
    val fields: List<String>,
)

data class ImportFailure(
    val entity: String,
    /** Null when not even the key could be read. */
    val key: String?,
    /** An [ImportFailureReason] code. */
    val reason: String,
    val message: String,
)

data class ImportWarning(
    /** An [ImportWarningType] code. */
    val type: String,
    val entity: String,
    val key: String,
    val fields: List<String> = emptyList(),
    val message: String,
)

data class CorrectionRef(
    val entity: String,
    val key: String,
    val field: String,
)

/**
 * What the run did with the boss gimmick file. Kept apart from [ImportDetails.entities] and the
 * five counts of `import_runs`: a gimmick is not a [BaseDataEntity] and has no corrections.
 */
data class GimmickCounts(
    val added: Int = 0,
    val changed: Int = 0,
    val unchanged: Int = 0,
)

/**
 * What the run did with the face points of the boss pictures (spec 6.2, 11.1): boss rows whose
 * points the file [changed] or left [unchanged]. Kept apart from the five counts, as [GimmickCounts].
 */
data class BossArtCounts(
    val changed: Int = 0,
    val unchanged: Int = 0,
)

/**
 * What the run did with the EX step tags (spec 6.2): kept apart from the five counts, as
 * [GimmickCounts]. [seeded] blank tags came from SchaleDB; the rest is the file, one count per
 * entry: [added] as a new tag, [filled] into a seeded blank tag, [switchedOff] a seeded blank tag,
 * [keyOnly] left its key on a tag someone had changed, [alreadyApplied] found its key on a tag,
 * [skipped] could not be applied (a warning each).
 */
data class ExTagCounts(
    val seeded: Int = 0,
    val added: Int = 0,
    val filled: Int = 0,
    val switchedOff: Int = 0,
    val keyOnly: Int = 0,
    val alreadyApplied: Int = 0,
    val skipped: Int = 0,
)

/**
 * `import_runs.details`. Each list holds at most [ImportReport.MAX_LIST] entries; [omitted] says
 * how many were left out of which list.
 */
data class ImportDetails(
    /** Counts by [BaseDataEntity] code, in import order (jsonb does not keep the order). */
    val entities: Map<String, ImportCounts>,
    val gimmicks: GimmickCounts,
    /** The face points of the boss pictures ([BossArtFile]). */
    val bossArt: BossArtCounts = BossArtCounts(),
    val exTags: ExTagCounts,
    /** How the global seasons were paired with the Japanese ones ([SeasonPairing]). */
    val seasonPairs: SeasonPairCounts,
    val added: List<RowRef>,
    val changed: List<RowFields>,
    val missing: List<RowRef>,
    /** Rows that were missing before and are back in the source. */
    val reappeared: List<RowRef>,
    /** Rows whose source did not change but whose effective values did, because of corrections. */
    val correctionsApplied: List<RowFields>,
    val failures: List<ImportFailure>,
    val warnings: List<ImportWarning>,
    /** Entries of the corrections file not written because an `admin` row has the same key. */
    val skippedFileCorrections: List<CorrectionRef>,
    val omitted: Map<String, Int>,
    /** The future schedule ([ScheduleImportRun]); not part of [entities] or the five counts. */
    val schedule: ScheduleImportDetails,
)

/** Collects what one run did. Not thread-safe; one per run. */
class ImportReport {
    private val counts = linkedMapOf<BaseDataEntity, ImportCounts>()
    private val added = mutableListOf<RowRef>()
    private val changed = mutableListOf<RowFields>()
    private val missing = mutableListOf<RowRef>()
    private val reappeared = mutableListOf<RowRef>()
    private val correctionsApplied = mutableListOf<RowFields>()
    private val failures = mutableListOf<ImportFailure>()
    private val warnings = mutableListOf<ImportWarning>()
    private val skippedFileCorrections = mutableListOf<CorrectionRef>()
    private var gimmickCounts = GimmickCounts()
    private var bossArtCounts = BossArtCounts()
    private var exTagCounts = ExTagCounts()
    private var seasonPairCounts = SeasonPairCounts()
    private var scheduleDetails = ScheduleImportDetails.NONE

    val warningCount: Int get() = warnings.size

    /** Every failure and warning, uncapped, for the log. */
    val allFailures: List<ImportFailure> get() = failures.toList()
    val allWarnings: List<ImportWarning> get() = warnings.toList()

    fun start(entity: BaseDataEntity) {
        counts.putIfAbsent(entity, ImportCounts())
    }

    fun added(
        entity: BaseDataEntity,
        key: String,
    ) {
        count(entity) { it.copy(added = it.added + 1) }
        added += RowRef(entity.code, key)
    }

    fun changed(
        entity: BaseDataEntity,
        key: String,
        fields: List<String>,
    ) {
        count(entity) { it.copy(changed = it.changed + 1) }
        changed += RowFields(entity.code, key, fields)
    }

    fun unchanged(entity: BaseDataEntity) = count(entity) { it.copy(unchanged = it.unchanged + 1) }

    fun missing(
        entity: BaseDataEntity,
        key: String,
    ) {
        count(entity) { it.copy(missing = it.missing + 1) }
        missing += RowRef(entity.code, key)
    }

    fun reappeared(
        entity: BaseDataEntity,
        key: String,
    ) {
        reappeared += RowRef(entity.code, key)
    }

    fun correctionsApplied(
        entity: BaseDataEntity,
        key: String,
        fields: List<String>,
    ) {
        correctionsApplied += RowFields(entity.code, key, fields)
    }

    fun failed(
        entity: BaseDataEntity,
        key: String?,
        reason: ImportFailureReason,
        message: String,
    ) {
        count(entity) { it.copy(failed = it.failed + 1) }
        failures += ImportFailure(entity.code, key, reason.code, message)
    }

    fun warn(
        type: ImportWarningType,
        entity: BaseDataEntity,
        key: String,
        message: String,
        fields: List<String> = emptyList(),
    ) {
        warnings += ImportWarning(type.code, entity.code, key, fields, message)
    }

    fun skippedFileCorrection(correction: Correction) {
        skippedFileCorrections += CorrectionRef(correction.entity.code, correction.entityKey, correction.field)
    }

    fun gimmicks(counts: GimmickCounts) {
        gimmickCounts = counts
    }

    fun bossArt(counts: BossArtCounts) {
        bossArtCounts = counts
    }

    fun exTags(counts: ExTagCounts) {
        exTagCounts = counts
    }

    fun seasonPairs(counts: SeasonPairCounts) {
        seasonPairCounts = counts
    }

    fun scheduleImported(details: ScheduleImportDetails) {
        scheduleDetails = details
    }

    /** The future schedule's part, for the log. */
    val schedule: ScheduleImportDetails get() = scheduleDetails

    fun totals(): ImportCounts = counts.values.fold(ImportCounts(), ImportCounts::plus)

    fun details(): ImportDetails {
        val omitted = linkedMapOf<String, Int>()

        fun <T> capped(
            name: String,
            list: List<T>,
        ): List<T> {
            if (list.size > MAX_LIST) omitted[name] = list.size - MAX_LIST
            return list.take(MAX_LIST)
        }
        return ImportDetails(
            entities = counts.mapKeys { it.key.code },
            gimmicks = gimmickCounts,
            bossArt = bossArtCounts,
            exTags = exTagCounts,
            seasonPairs = seasonPairCounts,
            added = capped("added", added),
            changed = capped("changed", changed),
            missing = capped("missing", missing),
            reappeared = capped("reappeared", reappeared),
            correctionsApplied = capped("correctionsApplied", correctionsApplied),
            failures = capped("failures", failures),
            warnings = capped("warnings", warnings),
            skippedFileCorrections = capped("skippedFileCorrections", skippedFileCorrections),
            omitted = omitted,
            schedule = scheduleDetails,
        )
    }

    private fun count(
        entity: BaseDataEntity,
        change: (ImportCounts) -> ImportCounts,
    ) {
        counts[entity] = change(counts[entity] ?: ImportCounts())
    }

    companion object {
        /** Entries per list in `import_runs.details`. */
        const val MAX_LIST = 200
    }
}

/**
 * What [BaseDataImporter.run] did. [exitCode] is the command's exit code: 0 succeeded with
 * nothing to look at, 2 the data was written but there are failed items or warnings (the future
 * schedule's included: a part it could not read is also an ERROR line), 1 the run failed and the
 * base data is as it was (the future schedule may still have been recorded, see [details]).
 */
data class ImportResult(
    /** `import_runs.id`. Null only when not even the start of the run could be recorded. */
    val runId: Long?,
    val status: ImportStatus,
    val sourceVersion: String?,
    val counts: ImportCounts,
    /**
     * Null when the run failed before the future schedule was recorded. A failed run whose schedule
     * part ran after the base data rolled back holds only [ImportDetails.schedule].
     */
    val details: ImportDetails?,
    /** Null unless the run failed. */
    val errorMessage: String?,
) {
    val exitCode: Int
        get() =
            when {
                status != ImportStatus.SUCCEEDED -> EXIT_FAILED
                counts.failed > 0 || details?.warnings?.isNotEmpty() == true -> EXIT_ATTENTION
                details?.schedule?.needsAttention == true -> EXIT_ATTENTION
                else -> EXIT_OK
            }

    companion object {
        const val EXIT_OK = 0
        const val EXIT_FAILED = 1
        const val EXIT_ATTENTION = 2
    }
}
