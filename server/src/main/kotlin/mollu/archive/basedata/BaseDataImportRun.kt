package mollu.archive.basedata

import mollu.archive.basedata.schaledb.ParseResult
import mollu.archive.basedata.schaledb.SchaleDbData
import mollu.archive.basedata.schaledb.SeasonKey
import org.slf4j.LoggerFactory
import java.time.OffsetDateTime

/**
 * The data part of one import run (T2 in plan step 3, section 5, steps 3.3 to 3.6). Runs inside
 * the T2 transaction, after the lock is held and interrupted runs are cleaned up; anything thrown
 * rolls the whole of T2 back.
 */
internal class BaseDataImportRun(
    private val tables: BaseDataTables,
    private val data: SchaleDbData,
    private val fileCorrections: List<Correction>,
    private val fileGimmicks: List<FileGimmick>,
    private val fileAliases: StudentAliasFileContent,
    private val fileExTags: List<FileExTag>,
    private val fileBossArt: List<FileBossFacePoint>,
    private val now: OffsetDateTime,
) {
    val report = ImportReport()

    /** Corrections by row, after the file is synced. At most one per field (the table's key). */
    private lateinit var corrections: Map<RowKey, List<Correction>>

    fun execute() {
        checkSafety()
        syncCorrections()
        corrections = tables.corrections().groupBy { RowKey(it.entity, it.entityKey) }
        importBosses()
        importGimmicks()
        importBossArt()
        importStudents()
        importExTags()
        importSeasons()
        pairSeasons()
        warnAboutCorrections()
        checkSeasonTerrains()
        importAliases()
        importOfficialLines()
        importBirthdays()
        importDetails()
        importEnemyStats()
        importBossSkills()
        importFloorDrill()
        importRewards()
    }

    /**
     * The 구간 of the 제약해제결전 raids and the 단계 of the drills (V95), each list as SchaleDB gives it.
     * Without usable `RaidSkills` the raids stay as stored, skills included. While `game_text_hidden`
     * `boss_skills` is on no skill is written and every stored one is cleared; `drill_rules` does
     * the same for the rule descriptions, which keep their names and icons.
     */
    private fun importFloorDrill() {
        val floorDrill = tables.floorDrill()
        val skillsHidden = tables.bossSkillsHidden()
        data.multiFloorRaids?.takeIf { data.bossSkillsRead }?.let { raids ->
            floorDrill.replaceMultiFloorRaids(raids, withSkills = !skillsHidden)
            // The page shows the newest ID of a boss (plan section 3): say when the others differ.
            raids.items.values.groupBy { it.bossKey }.forEach { (key, ids) ->
                val newest = ids.maxBy { it.id }
                val other = ids.filter { it.sections != newest.sections }.map { it.id }
                if (other.isNotEmpty()) {
                    log.warn(
                        "제약해제결전 {}: the 구간 of {} differ from {}; the page shows {}",
                        key,
                        other,
                        newest.id,
                        newest.id,
                    )
                }
            }
        }
        if (skillsHidden) floorDrill.clearMultiFloorRaidSkills()
        val rulesHidden = floorDrill.drillRulesHidden()
        data.drillSteps?.let { floorDrill.replaceDrillSteps(it, withDescriptions = !rulesHidden) }
        if (rulesHidden) floorDrill.clearDrillRuleDescriptions()
    }

    /**
     * Last: the boss page's rewards (spec 4.1 "점수 보상", "Reward pictures and 순위 보상"), after the
     * bosses and seasons they point at. Each part a file or list could not give keeps its stored rows,
     * and so does each season or boss this run does not give.
     * While `game_text_hidden` `rewards` is on, no name is written and every stored one is deleted.
     */
    private fun importRewards() {
        val rewards = data.rewards
        tables.replaceRewardItems(if (tables.rewardsHidden()) null else rewards.names)
        rewards.scoreTiers?.let { tiers ->
            val ids = tables.seasonIdsByKey()
            tables.replaceScoreRewards(tiers.mapNotNull { (key, list) -> ids[key]?.let { it to list } }.toMap())
        }
        rewards.trophies?.let { trophies ->
            val keys = tables.bossKeysByExternalId()
            tables.replaceBossTrophies(
                data.bosses.items
                    .mapNotNull { keys[it.externalId] }
                    .toSet(),
                trophies.mapNotNull { t ->
                    keys[t.raidId]?.let { StoredTrophy(it, t.terrain, t.grade, t.furnitureId) }
                },
            )
        }
    }

    /**
     * Last: the skills of this run's imported bosses (spec 11.1 "Exception: boss skill text"). While
     * `game_text_hidden` `boss_skills` is on, none is written and every stored one is cleared. Without
     * usable `RaidSkills` the stored ones stay (the problem is in the run details and the log).
     */
    private fun importBossSkills() {
        if (tables.bossSkillsHidden()) {
            tables.clearBossSkills()
            return
        }
        if (!data.bossSkillsRead) return
        val keys = tables.bossKeysByExternalId()
        tables.replaceBossSkills(
            data.bosses.items
                .mapNotNull { boss -> keys[boss.externalId]?.let { it to boss.skills } }
                .toMap(),
        )
    }

    // -----------------------------------------------------------------------------------------
    // 3.3 Safety check
    // -----------------------------------------------------------------------------------------

    /**
     * Fails the run before anything is written when an entity has no entries at all, or fewer than
     * 90% of the `schaledb` rows not marked missing: a half-empty file must not mark most rows missing.
     */
    private fun checkSafety() {
        val received =
            mapOf(
                BaseDataEntity.BOSS to data.bosses.received(),
                BaseDataEntity.STUDENT to data.students.received(),
                BaseDataEntity.SEASON to data.seasons.received(),
            )
        for ((entity, count) in received) {
            val present = tables.presentSchaleDbRows(entity)
            if (count == 0 || count * SAFETY_DENOMINATOR < present * SAFETY_NUMERATOR) {
                throw ImportAbortedException(
                    "safety check: the source has $count ${entity.code} entries, " +
                        "fewer than 90% of the $present imported rows; nothing was written",
                )
            }
        }
    }

    private fun ParseResult<*, *>.received(): Int = items.size + failedKeys.size

    // -----------------------------------------------------------------------------------------
    // 3.4 Corrections file
    // -----------------------------------------------------------------------------------------

    /**
     * Makes the `origin = 'file'` rows equal to the file: inserts, updates and deletes those rows
     * only. An `admin` row with the same key wins; that file entry is reported as skipped.
     */
    private fun syncCorrections() {
        val existing = tables.corrections().associateBy { it.tableKey() }
        val file = fileCorrections.associateBy { it.tableKey() }
        for ((key, correction) in file) {
            val row = existing[key]
            when {
                row == null -> tables.insertCorrection(correction, now)
                row.origin == CorrectionOrigin.ADMIN -> report.skippedFileCorrection(correction)
                row.value != correction.value || row.note != correction.note -> tables.updateCorrection(correction, now)
            }
        }
        existing.values
            .filter { it.origin == CorrectionOrigin.FILE && it.tableKey() !in file }
            .forEach(tables::deleteCorrection)
    }

    private fun Correction.tableKey() = Triple(entity, entityKey, field)

    // -----------------------------------------------------------------------------------------
    // 3.5 Entities
    // -----------------------------------------------------------------------------------------

    /** Bosses are matched by `external_id`; a new boss gets its `PathName` as key, fixed from then on. */
    private fun importBosses() {
        val entity = BaseDataEntity.BOSS
        report.start(entity)
        val rows = tables.bosses()
        val byKey = rows.associateBy { it.key }
        val byExternalId = rows.filter { it.externalId != null }.associateBy { it.externalId!! }
        val context = ValidationContext(bossKeys = byKey.keys)

        data.bosses.failedKeys.forEach { (externalId, reason) ->
            report.failed(
                entity,
                byExternalId[externalId]?.key ?: "Raid.Id $externalId",
                ImportFailureReason.INVALID_ITEM,
                reason,
            )
        }
        data.bosses.unkeyedFailures.forEach { report.failed(entity, null, ImportFailureReason.INVALID_ITEM, it) }

        for (item in data.bosses.items) {
            val existing = byExternalId[item.externalId]
            if (existing == null) {
                val other = byKey[item.pathName]
                if (other != null) {
                    if (other.manual) {
                        manualRowExists(entity, item.pathName)
                    } else {
                        report.failed(
                            entity,
                            item.pathName,
                            ImportFailureReason.BOSS_KEY_TAKEN,
                            "key ${item.pathName} already belongs to Raid.Id ${other.externalId}",
                        )
                    }
                    continue
                }
            } else if (existing.manual) {
                manualRowExists(entity, existing.key)
                continue
            }
            val source = item.toFacts(key = existing?.key ?: item.pathName)
            sync(source, existing, context) { effective ->
                tables.writeBoss(
                    effective = effective,
                    source = source,
                    externalId = item.externalId,
                    replaceTerrains = existing?.effective?.terrains != effective.terrains,
                    now = now,
                )
            }
        }

        val seen = data.bosses.items.map { it.externalId } + data.bosses.failedKeys.keys
        markMissing(entity, rows.filter { !it.manual && it.externalId !in seen })
    }

    /**
     * Boss gimmicks from [GimmickFile] (plan step 10, section 4), after the bosses they point at.
     * Rows are matched by ID and the file wins. Nothing is deleted, and rows only in the table
     * (common blocks among them) are not touched. Documents point at gimmicks by number, so an ID
     * that already names another boss's gimmick or a common block stops the whole import.
     */
    private fun importGimmicks() {
        val rows = tables.gimmicks().associateBy { it.id }
        val bossKeys = tables.bossKeys()
        var counts = GimmickCounts()
        for (gimmick in fileGimmicks) {
            if (gimmick.boss !in bossKeys) {
                throw GimmickFileException("gimmick ${gimmick.id}: no boss has the key ${gimmick.boss}")
            }
            val row = rows[gimmick.id]
            counts =
                when {
                    row == null -> {
                        tables.insertGimmick(gimmick, now)
                        counts.copy(added = counts.added + 1)
                    }

                    row.boss != gimmick.boss -> {
                        val owner = row.boss?.let { "a gimmick of boss $it" } ?: "a common block"
                        throw GimmickFileException(
                            "gimmick ${gimmick.id}: the file says boss ${gimmick.boss}, " +
                                "but this ID is already $owner; an ID is never reused",
                        )
                    }

                    row.asFileGimmick(gimmick.boss) != gimmick -> {
                        tables.updateGimmick(gimmick, now)
                        counts.copy(changed = counts.changed + 1)
                    }

                    else -> {
                        counts.copy(unchanged = counts.unchanged + 1)
                    }
                }
        }
        tables.moveGimmickSequencePast(GimmickFile.MAX_ID)
        report.gimmicks(counts)
    }

    /**
     * The face points and scales of the boss pictures from [BossArtFile] (spec 6.2, 11.1), after the
     * bosses they point at. The file wins: a boss without an entry for a picture gets null there. A point
     * for a boss that does not exist stops the whole import, as a gimmick's does.
     */
    private fun importBossArt() {
        val rows = tables.bossFacePoints()
        fileBossArt.firstOrNull { it.boss !in rows }?.let {
            throw BossArtFileException("face point ${it.boss} ${it.variant.code}: no boss has the key ${it.boss}")
        }
        val byBoss = fileBossArt.groupBy { it.boss }
        var counts = BossArtCounts()
        for ((bossKey, current) in rows.toSortedMap()) {
            val points = byBoss[bossKey].orEmpty()
            val banner = points.firstOrNull { it.variant == BossArtVariant.NORMAL }
            val insane = points.firstOrNull { it.variant == BossArtVariant.INSANE }
            val wanted =
                BossFacePoints(
                    banner?.faceX,
                    banner?.faceY,
                    insane?.faceX,
                    insane?.faceY,
                    bannerScale = banner?.scale,
                    insaneScale = insane?.scale,
                )
            counts =
                if (wanted == current) {
                    counts.copy(unchanged = counts.unchanged + 1)
                } else {
                    tables.setBossFacePoints(bossKey, wanted)
                    counts.copy(changed = counts.changed + 1)
                }
        }
        report.bossArt(counts)
    }

    private fun importStudents() {
        val entity = BaseDataEntity.STUDENT
        report.start(entity)
        val rows = tables.students().associateBy { it.effective.id }
        val studentIds = rows.keys + data.students.items.map { it.id }
        val context = ValidationContext(bossKeys = emptySet(), studentIds = studentIds)

        data.students.failedKeys.forEach { (id, reason) ->
            report.failed(entity, id.toString(), ImportFailureReason.INVALID_ITEM, reason)
        }
        data.students.unkeyedFailures.forEach { report.failed(entity, null, ImportFailureReason.INVALID_ITEM, it) }

        for (item in data.students.items) {
            val existing = rows[item.id]
            if (existing?.manual == true) {
                manualRowExists(entity, existing.key)
                continue
            }
            // A link to a student we do not have is left out rather than failing the student.
            val facts = item.toFacts()
            val linked = facts.linkedStudentId
            val source = if (linked == null || linked in studentIds) facts else facts.copy(linkedStudentId = null)
            sync(source, existing, context) { effective -> tables.writeStudent(effective, source, now) }
        }

        val seen =
            data.students.items
                .map { it.id }
                .toSet() + data.students.failedKeys.keys
        markMissing(entity, rows.values.filter { !it.manual && it.effective.id !in seen })
    }

    // -----------------------------------------------------------------------------------------
    // EX step tags (spec 6.2 "EX 단계 태그")
    // -----------------------------------------------------------------------------------------

    /**
     * After the students: the seeds, then the file. Neither changes a tag that is there, except
     * that a file entry fills or switches off a seeded blank tag still as the seed step made it.
     * Nothing is deleted: a tag whose seed is gone from the source stays, as documents point at it.
     */
    private fun importExTags() {
        var counts = ExTagCounts(seeded = seedExTags())
        counts = applyExTagFile(counts)
        report.exTags(counts)
    }

    /**
     * For every extra EX of this run's students that no tag of the student has as its seed, a
     * blank tag "추가 n" (other), n being its display order after the student's other tags.
     * Students without a row (one that failed its checks) are left for a later run.
     */
    private fun seedExTags(): Int {
        val students = tables.studentNames().keys
        val tags = tables.exTagRows().groupBy { it.studentId }
        var seeded = 0
        for (item in data.students.items) {
            if (item.exSeedIds.isEmpty() || item.id !in students) continue
            val own = tags[item.id].orEmpty()
            val seeds = own.mapNotNull { it.seedId }.toSet()
            var order = own.maxOfOrNull { it.displayOrder } ?: 0
            for (seedId in item.exSeedIds.filterNot { it in seeds }) {
                order++
                val blank = FileExTagValues("${ExTagRow.BLANK_PREFIX}$order", ExTagMark.OTHER, null, null, order)
                tables.insertExTag(item.id, blank, enabled = true, seedId = seedId, fileKey = null, now = now)
                seeded++
            }
        }
        return seeded
    }

    /**
     * The entries of [ExTagFile], in file order (spec 6.2 rules 1 to 3): an entry whose key a tag
     * has is done; one with a seed fills (or switches off) that seed's blank tag, or only leaves
     * its key on it when someone changed it; any other becomes a new tag.
     */
    private fun applyExTagFile(start: ExTagCounts): ExTagCounts {
        val students = tables.studentNames().keys
        val rows = tables.exTagRows()
        val keys = rows.mapNotNull { it.fileKey }.toSet()
        val bySeed = rows.filter { it.seedId != null }.associateBy { it.studentId to it.seedId!! }
        var counts = start

        fun skip(
            entry: FileExTag,
            message: String,
        ) {
            report.warn(
                ImportWarningType.EX_TAG_SKIPPED,
                BaseDataEntity.STUDENT,
                entry.studentId.toString(),
                "EX tag file entry ${entry.key}: $message; not applied",
            )
            counts = counts.copy(skipped = counts.skipped + 1)
        }

        for (entry in fileExTags) {
            if (entry.key in keys) {
                counts = counts.copy(alreadyApplied = counts.alreadyApplied + 1)
                continue
            }
            if (entry.studentId !in students) {
                skip(entry, "no student has the ID ${entry.studentId}")
                continue
            }
            val seeded = entry.seedId?.let { bySeed[entry.studentId to it] }
            val values = entry.values
            when {
                seeded != null && seeded.fileKey != null -> {
                    skip(entry, "the tag of seed ${entry.seedId} already has the entry ${seeded.fileKey}")
                }

                seeded != null && !seeded.blankSeed -> {
                    tables.markExTag(seeded.id, entry.key, switchOff = false, now = now)
                    counts = counts.copy(keyOnly = counts.keyOnly + 1)
                }

                seeded != null && values == null -> {
                    tables.markExTag(seeded.id, entry.key, switchOff = true, now = now)
                    counts = counts.copy(switchedOff = counts.switchedOff + 1)
                }

                seeded != null && values != null -> {
                    tables.fillExTag(seeded.id, values, entry.enabled, entry.key, now)
                    counts = counts.copy(filled = counts.filled + 1)
                }

                values == null -> {
                    skip(entry, "student ${entry.studentId} has no tag of seed ${entry.seedId} to switch off")
                }

                else -> {
                    tables.insertExTag(entry.studentId, values, entry.enabled, entry.seedId, entry.key, now)
                    counts = counts.copy(added = counts.added + 1)
                }
            }
        }
        return counts
    }

    /** After the bosses: a season's `RaidId` becomes a boss key through `bosses.external_id`. */
    private fun importSeasons() {
        val entity = BaseDataEntity.SEASON
        report.start(entity)
        val rows = tables.seasons().associateBy { it.effective.key }
        val bossKeys = tables.bossKeysByExternalId()
        // Every boss of this run, manual ones included: a correction may point a season at one.
        val context = ValidationContext(bossKeys = tables.bossKeys())

        data.seasons.failedKeys.forEach { (key, reason) ->
            report.failed(entity, key.toString(), ImportFailureReason.INVALID_ITEM, reason)
        }
        data.seasons.unkeyedFailures.forEach { report.failed(entity, null, ImportFailureReason.INVALID_ITEM, it) }

        for (item in data.seasons.items) {
            val existing = rows[item.key()]
            if (existing?.manual == true) {
                manualRowExists(entity, existing.key)
                continue
            }
            val bossKey = bossKeys[item.raidId]
            if (bossKey == null) {
                report.failed(
                    entity,
                    item.key().toString(),
                    ImportFailureReason.UNKNOWN_BOSS,
                    "RaidId ${item.raidId} matches no boss",
                )
                continue
            }
            val source = item.toFacts(bossKey)
            sync(source, existing, context) { effective ->
                tables.writeSeason(
                    effective = effective,
                    source = source,
                    replaceArmorTypes = existing?.effective?.armorTypes != effective.armorTypes,
                    now = now,
                )
            }
        }

        val seen =
            data.seasons.items
                .map { it.key() }
                .toSet() + data.seasons.failedKeys.keys
        markMissing(entity, rows.values.filter { !it.manual && it.effective.key !in seen })
    }

    /**
     * After the seasons are written: pairs the global seasons with the Japanese ones ([SeasonPairing])
     * on their effective values, and moves the tactics whose season row no longer represents its
     * merged season to the one that does. Rows without a key (manual ones entered without a SchaleDB
     * ID) pair with nothing. A [SeasonPairing.FIELD] correction of a manual row or of no row is not
     * applied (warnAboutCorrections reports it); one that fails stage 1 is a failed correction and
     * the rule pairs that row. A corrected pair that breaks the rule stops the run.
     */
    private fun pairSeasons() {
        val entity = BaseDataEntity.SEASON
        val rows = tables.pairingRows()
        val byKey = rows.associateBy { it.key }
        val corrected = mutableMapOf<SeasonKey, SeasonKey?>()
        for (correction in corrections.values.flatten().filter(SeasonPairing::isPairingCorrection)) {
            val key = parseSeasonKey(correction.entityKey)
            val row = key?.let(byKey::get)
            if (key == null || row == null || row.manual) continue
            val problem = BaseDataValidator.checkCorrection(correction)
            if (problem != null) {
                report.failed(
                    entity,
                    correction.entityKey,
                    ImportFailureReason.INVALID_CORRECTION,
                    "${correction.field} (${correction.origin.code}): $problem",
                )
                continue
            }
            corrected[key] = SeasonPairing.target(correction)
        }
        val pairs = SeasonPairing.pairs(rows, corrected)

        val wanted = rows.associate { it.id to pairs[it.key]?.let { jp -> byKey.getValue(jp).id } }
        val changed = rows.filter { it.jpSeasonId != wanted[it.id] }
        tables.writePartners(changed.associate { it.id to wanted[it.id] }, now)
        report.seasonPairs(
            SeasonPairCounts(
                paired = pairs.size,
                changed = changed.size,
                tacticsMoved = tables.moveTacticsToRepresentatives(),
            ),
        )
    }

    /**
     * One imported item of a `schaledb` row (or of no row yet): merges and checks the corrections,
     * counts it, and writes the row only when a column changes.
     */
    private fun <F : BaseDataFacts> sync(
        source: F,
        existing: ExistingRow<F>?,
        context: ValidationContext,
        write: (effective: F) -> Unit,
    ) {
        val entity = source.entity()
        val key = source.entityKey()
        // The partner of a season is set by pairSeasons, not merged into the row.
        val rowCorrections = corrections[RowKey(entity, key)].orEmpty().filterNot(SeasonPairing::isPairingCorrection)
        val resolution = BaseDataValidator.resolve(source, rowCorrections, context)
        resolution.rejected.forEach {
            report.failed(
                entity,
                key,
                ImportFailureReason.INVALID_CORRECTION,
                "${it.correction.field} (${it.correction.origin.code}): ${it.reason}",
            )
        }
        val effective =
            when (resolution) {
                is Resolution.Invalid -> {
                    report.failed(
                        entity,
                        key,
                        ImportFailureReason.INVALID_VALUES,
                        resolution.reasons.joinToString("; "),
                    )
                    return
                }

                is Resolution.Valid -> {
                    resolution.effective
                }
            }

        val previous = existing?.source
        val sourceChanged = previous != source
        when {
            existing == null -> report.added(entity, key)
            sourceChanged -> report.changed(entity, key, changedFields(previous, source))
            else -> report.unchanged(entity)
        }
        if (previous != null && sourceChanged) {
            val fields = BaseDataMerger.correctedSourceChanged(previous, source, resolution.applied)
            if (fields.isNotEmpty()) {
                report.warn(
                    ImportWarningType.CORRECTED_SOURCE_CHANGED,
                    entity,
                    key,
                    "the imported value of corrected ${fields.joinToString()} changed; the correction still wins",
                    fields,
                )
            }
        }
        if (existing != null && !sourceChanged && existing.effective != effective) {
            report.correctionsApplied(entity, key, changedFields(existing.effective, effective))
        }
        if (existing?.sourceMissingSince != null) report.reappeared(entity, key)

        val needsWrite =
            existing == null || sourceChanged || existing.effective != effective || existing.sourceMissingSince != null
        if (needsWrite) write(effective)
    }

    /** The fields that differ. Every field but the key; all of them when [before] is unknown. */
    private fun <F : BaseDataFacts> changedFields(
        before: F?,
        after: F,
    ): List<String> =
        after
            .correctableFields()
            .filter { before == null || it.get(before) != it.get(after) }
            .map { it.fieldName }

    private fun manualRowExists(
        entity: BaseDataEntity,
        key: String,
    ) = report.failed(
        entity,
        key,
        ImportFailureReason.MANUAL_ROW_EXISTS,
        "a manual row has this key; the import does not take it over",
    )

    /** Rows of this source that are neither in the input nor failed checks: kept, marked missing. */
    private fun markMissing(
        entity: BaseDataEntity,
        rows: List<ExistingRow<*>>,
    ) {
        rows.forEach { report.missing(entity, it.key) }
        tables.markMissing(entity, rows.map { it.key }, now)
    }

    // -----------------------------------------------------------------------------------------
    // Corrections that apply to nothing
    // -----------------------------------------------------------------------------------------

    private fun warnAboutCorrections() {
        val rowKeys = tables.rowKeys()
        val manualKeys = tables.manualRowKeys()
        for ((rowKey, list) in corrections) {
            val type =
                when (rowKey) {
                    in manualKeys -> ImportWarningType.CORRECTION_ON_MANUAL_ROW
                    !in rowKeys -> ImportWarningType.ORPHAN_CORRECTION
                    else -> continue
                }
            val message =
                when (type) {
                    ImportWarningType.CORRECTION_ON_MANUAL_ROW -> "manual rows are not corrected; not applied"
                    else -> "no such ${rowKey.entity.code}; not applied"
                }
            report.warn(type, rowKey.entity, rowKey.key, message, list.map { it.field })
        }
    }

    // -----------------------------------------------------------------------------------------
    // 3.6 Terrain consistency
    // -----------------------------------------------------------------------------------------

    /** A season's terrain must be one of its boss's effective terrains (spec 6.5, rule 4). */
    private fun checkSeasonTerrains() {
        tables.seasonTerrains().filter { it.terrain !in it.bossTerrains }.forEach {
            report.warn(
                ImportWarningType.SEASON_TERRAIN_OUTSIDE_BOSS,
                BaseDataEntity.SEASON,
                it.key.toString(),
                "terrain ${it.terrain.code} is not among the terrains of boss ${it.bossKey} " +
                    "(${it.bossTerrains.joinToString { t -> t.code }})",
            )
        }
    }

    // -----------------------------------------------------------------------------------------
    // Student aliases (spec section 10, step 11f)
    // -----------------------------------------------------------------------------------------

    /**
     * After the students, last of all: rebuilds `student_aliases` from every student's effective
     * name (manual and missing rows too), this run's SchaleDB `SearchTags` and the alias file
     * ([StudentAliases]). Its warnings come at the end of the run's list, one "별칭 겹침" line per
     * collided alias.
     */
    private fun importAliases() {
        val schaleDb = data.students.items.associateBy { it.id }
        val students =
            tables.studentNames().map { (id, name) ->
                val item = schaleDb[id]
                AliasStudent(id, name, item?.devName, item?.searchTags.orEmpty())
            }
        val build = StudentAliases.build(students, fileAliases)
        tables.replaceStudentAliases(build.rows)
        build.warnings.forEach {
            report.warn(it.type, BaseDataEntity.STUDENT, it.studentId.toString(), it.message)
        }
    }

    // -----------------------------------------------------------------------------------------
    // 명함 recruit lines (spec 11.1, 11.2)
    // -----------------------------------------------------------------------------------------

    /**
     * Last: `students.official_line` from this run's `CharacterSSRNew`, for Global students only
     * (SchaleDB's Korean text of a Japan-only student is not official). Every other student gets
     * none, and every student gets none while the flag `official_lines_hidden` is on.
     */
    private fun importOfficialLines() {
        val lines =
            if (tables.officialLinesHidden()) {
                emptyMap()
            } else {
                data.students.items
                    .filter { it.releasedGlobal }
                    .mapNotNull { student -> student.officialLine?.let { student.id to it } }
                    .toMap()
            }
        tables.replaceOfficialLines(lines)
    }

    /**
     * Last: `students.birth_month` and `birth_day` from this run's `BirthDay` (spec 6.2, home plan
     * 4). A student of this run without a real date gets none; the others keep theirs.
     */
    private fun importBirthdays() {
        tables.setBirthdays(data.students.items.associate { it.id to it.birthday })
    }

    // -----------------------------------------------------------------------------------------
    // Student detail (Step 12 plan A4, A7)
    // -----------------------------------------------------------------------------------------

    /**
     * Last: the detail columns of this run's imported students (spec 6.2, 11.1). Without a usable
     * equipment file the stored equipment tiers and names stay; without gifts from the items file
     * each student keeps its stored favourite gifts (the problems are in the run details and the
     * log as the schedule's are). The `game_text_hidden` flags are read here, and the text of
     * every flagged kind is neither written nor kept, for any student.
     */
    private fun importDetails() {
        val equipmentProblem = data.equipmentProblem
        val hidden = tables.gameTextHidden()
        val stored = tables.studentDetails()
        val storedDetails = stored.values.mapNotNull { it.detail }
        val keptTiers =
            storedDetails.flatMap { it.equipment }.filter { it.tiers.isNotEmpty() }.associate {
                it.category to
                    it.tiers
            }
        val keptNames = storedDetails.flatMap { it.text.equipment.orEmpty() }.distinct()
        val rows =
            buildMap {
                for (item in data.students.items) {
                    val part = item.detail ?: continue
                    val before = stored[item.id] ?: continue
                    var detail = part.detail
                    if (equipmentProblem != null) {
                        val categories = detail.equipment.map { it.category }.toSet()
                        detail =
                            detail.copy(
                                equipment = detail.equipment.map { it.copy(tiers = keptTiers[it.category].orEmpty()) },
                                text = detail.text.copy(equipment = keptNames.filter { it.category in categories }),
                            )
                    }
                    if (!data.giftsRead) {
                        detail =
                            detail.copy(
                                favoriteGifts = before.detail?.favoriteGifts.orEmpty(),
                                text = detail.text.copy(gifts = before.detail?.text?.gifts),
                            )
                    }
                    // The stored name belongs to the stored code: keep it only while the code is the same.
                    if (!data.clubsRead) {
                        detail = detail.copy(clubName = before.detail?.clubName.takeIf { before.club == part.club })
                    }
                    val row =
                        StudentDetailRow(
                            school = part.school,
                            club = part.club,
                            weaponType = part.weaponType,
                            streetAdaptation = part.streetAdaptation,
                            outdoorAdaptation = part.outdoorAdaptation,
                            indoorAdaptation = part.indoorAdaptation,
                            favorAlts = part.favorAlts,
                            familyName = part.familyName,
                            detail = detail.withoutText(hidden),
                        )
                    if (row != before) put(item.id, row)
                }
            }
        tables.writeStudentDetails(rows)
        tables.clearGameText(hidden)
        log.info(
            "Student detail: {} students, detail {}, school {}, adaptations {}, favor_alts {}; equipment tiers {}, gifts {}",
            *tables.detailSummary().toTypedArray(),
        )
    }

    /**
     * Last: the raid enemies' stats (spec 11.2 "Enemy stats from SchaleDB"). Without a usable
     * enemies file the stored rows stay; the problem is in the run details and the log. While
     * `game_text_hidden` `enemy_names` is on, every stored name is cleared and none written (spec 11.1).
     */
    private fun importEnemyStats() {
        val namesHidden = tables.enemyNamesHidden()
        if (namesHidden) tables.clearEnemyNames()
        val stats = data.enemyStats ?: return
        tables.replaceEnemyStats(stats, withNames = !namesHidden)
        log.info(
            "Enemy stats: {} enemies ({} listed but missing or unreadable), {} raid enemy rows, {} extra stats",
            stats.enemies.size,
            stats.droppedEnemies,
            stats.raidEnemies.size,
            stats.extraStats.size,
        )
    }

    companion object {
        private val log = LoggerFactory.getLogger(BaseDataImportRun::class.java)

        /** An entity needs at least 9/10 of its present rows. */
        private const val SAFETY_NUMERATOR = 9
        private const val SAFETY_DENOMINATOR = 10
    }
}

/** The run stops on purpose (lock taken, safety check). T2 rolls back; the data is as it was. */
class ImportAbortedException(
    message: String,
) : RuntimeException(message)
