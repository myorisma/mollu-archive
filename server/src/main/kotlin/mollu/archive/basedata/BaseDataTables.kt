package mollu.archive.basedata

import mollu.archive.basedata.schaledb.BossSkillText
import mollu.archive.basedata.schaledb.SchaleDbEnemy
import mollu.archive.basedata.schaledb.SchaleDbEnemyStats
import mollu.archive.basedata.schaledb.SchaleDbScoreTier
import mollu.archive.basedata.schaledb.SeasonKey
import mollu.archive.jooq.tables.records.BossesRecord
import mollu.archive.jooq.tables.records.SeasonsRecord
import mollu.archive.jooq.tables.records.StudentsRecord
import mollu.archive.jooq.tables.references.BASE_DATA_CORRECTIONS
import mollu.archive.jooq.tables.references.BOSSES
import mollu.archive.jooq.tables.references.BOSS_SKILLS
import mollu.archive.jooq.tables.references.BOSS_SKILL_DESCRIPTIONS
import mollu.archive.jooq.tables.references.BOSS_TERRAINS
import mollu.archive.jooq.tables.references.BOSS_TROPHIES
import mollu.archive.jooq.tables.references.ENEMY_STATS
import mollu.archive.jooq.tables.references.GIMMICKS
import mollu.archive.jooq.tables.references.OPERATION_FLAGS
import mollu.archive.jooq.tables.references.RAID_ENEMIES
import mollu.archive.jooq.tables.references.RAID_ENEMY_EXTRA_STATS
import mollu.archive.jooq.tables.references.REWARD_ITEMS
import mollu.archive.jooq.tables.references.SEASONS
import mollu.archive.jooq.tables.references.SEASON_ARMOR_TYPES
import mollu.archive.jooq.tables.references.SEASON_SCORE_REWARDS
import mollu.archive.jooq.tables.references.STUDENTS
import mollu.archive.jooq.tables.references.STUDENT_ALIASES
import mollu.archive.jooq.tables.references.STUDENT_EX_TAGS
import mollu.archive.jooq.tables.references.TACTICS
import org.jooq.DSLContext
import org.jooq.Field
import org.jooq.JSON
import org.jooq.impl.DSL
import tools.jackson.core.JacksonException
import tools.jackson.module.kotlin.jacksonMapperBuilder
import java.time.Instant
import java.time.MonthDay
import java.time.OffsetDateTime
import java.time.ZoneOffset

/** `origin` of the base data tables. */
internal object Origin {
    const val SCHALEDB = "schaledb"
    const val MANUAL = "manual"
}

/** The JSON of `source` snapshots, correction values and `import_runs.details`. */
internal object BaseDataJson {
    val mapper = jacksonMapperBuilder().build()

    fun write(value: Any): JSON = JSON.valueOf(mapper.writeValueAsString(value))

    /** Null when [json] is null or no longer reads as [type] (an old snapshot shape). */
    fun <T : Any> readOrNull(
        json: JSON?,
        type: Class<T>,
    ): T? =
        json?.let {
            try {
                mapper.readValue(it.data(), type)
            } catch (_: JacksonException) {
                null
            }
        }
}

/**
 * One existing row of `students`, `bosses` or `seasons`: its effective values (the plain columns),
 * the last imported facts ([source], null when there are none or they no longer read) and the
 * bookkeeping columns.
 */
internal class ExistingRow<F : BaseDataFacts>(
    val effective: F,
    val origin: String,
    val source: F?,
    val sourceMissingSince: OffsetDateTime?,
    /** `bosses.external_id`. */
    val externalId: Int? = null,
) {
    val key: String get() = effective.entityKey()
    val manual: Boolean get() = origin == Origin.MANUAL
}

/** One row of `gimmicks`, as far as the boss gimmick file sets it. [boss] is null for a common block. */
internal data class GimmickRow(
    val id: Long,
    val boss: String?,
    val name: String,
    val category: String?,
    val playerAction: Boolean,
    val arrowBefore: Boolean,
    val displayOrder: Int,
    val active: Boolean,
) {
    /** The row as the file would write it for [boss], to tell whether anything differs. */
    fun asFileGimmick(boss: String) =
        FileGimmick(
            id = id,
            boss = boss,
            name = name,
            category = category?.let(GimmickCategory::fromCode),
            playerAction = playerAction,
            arrowBefore = arrowBefore,
            displayOrder = displayOrder,
            active = active,
        )
}

/** One row of `student_ex_tags` (V15). [mark] and [modeState] are the stored codes. */
internal data class ExTagRow(
    val id: Long,
    val studentId: Int,
    val name: String,
    val mark: String,
    val number: Int?,
    val modeState: String?,
    val displayOrder: Int,
    val enabled: Boolean,
    val seedId: String?,
    val fileKey: String?,
    val targetCount: Int,
) {
    /**
     * Still as the seed step made it (spec 6.2 "씨앗 빈 태그"): named "추가 n", other, without a
     * number or state, one target, switched on and no file entry applied. A tag anyone changed is not.
     */
    val blankSeed: Boolean
        get() =
            seedId != null &&
                fileKey == null &&
                enabled &&
                mark == ExTagMark.OTHER.code &&
                number == null &&
                modeState == null &&
                targetCount == 1 &&
                BLANK_NAME.matches(name)

    companion object {
        const val BLANK_PREFIX = "추가 "
        private val BLANK_NAME = Regex("^${BLANK_PREFIX}[0-9]+$")
    }
}

/** `operation_flags.flag` of the 명함 recruit lines' takedown (V35). */
const val OFFICIAL_LINES_HIDDEN = "official_lines_hidden"

/** `operation_flags.flag` of the student detail's game text takedown, scope a [GameTextKind] (V57). */
const val GAME_TEXT_HIDDEN = "game_text_hidden"

/** The [GAME_TEXT_HIDDEN] scope of the event currency names (V70; spec 11.1): not a [GameTextKind]. */
const val CURRENCIES_SCOPE = "currencies"

/** The [GAME_TEXT_HIDDEN] scope of the boss skill names and descriptions (V75; spec 11.1). */
const val BOSS_SKILLS_SCOPE = "boss_skills"

/** The [GAME_TEXT_HIDDEN] scope of the event stage names (V79; spec 11.1). */
const val EVENT_STAGES_SCOPE = "event_stages"

/** The [GAME_TEXT_HIDDEN] scope of the enemy names (V81; spec 11.1 "Exception: enemy names"). */
const val ENEMY_NAMES_SCOPE = "enemy_names"

/** The [GAME_TEXT_HIDDEN] scope of the reward item names (V82; spec 11.1 "Exception: 점수 보상 item names"). */
const val REWARDS_SCOPE = "rewards"

/** One `boss_trophies` row (V82). */
internal data class StoredTrophy(
    val bossKey: String,
    val terrain: Terrain,
    val grade: RaidGrade,
    val furnitureId: Int,
)

/** The student detail's typed columns and `detail` of one student (V57; Step 12 plan A4.3). */
internal data class StudentDetailRow(
    val school: String?,
    val club: String?,
    val weaponType: String?,
    val streetAdaptation: Int?,
    val outdoorAdaptation: Int?,
    val indoorAdaptation: Int?,
    val favorAlts: List<Int>?,
    val familyName: String?,
    /** Null when there is none yet or it no longer reads through [StudentDetailJson]. */
    val detail: StudentDetail?,
)

/**
 * Reads and writes the base data tables (V2) and the boss gimmicks (V5, V6) with jOOQ only; there
 * are no JPA entities for them (plan step 3, section 3). Writes of base data are upserts of whole
 * rows and replace the child rows.
 */
internal class BaseDataTables(
    private val dsl: DSLContext,
) {
    // -----------------------------------------------------------------------------------------
    // Gimmicks
    // -----------------------------------------------------------------------------------------

    fun gimmicks(): List<GimmickRow> =
        dsl.selectFrom(GIMMICKS).fetch().map { r ->
            GimmickRow(
                id = r.id!!,
                boss = r.bossKey,
                name = r.name!!,
                category = r.category,
                playerAction = r.playerAction!!,
                arrowBefore = r.arrowBefore!!,
                displayOrder = r.displayOrder!!,
                active = r.active!!,
            )
        }

    fun insertGimmick(
        gimmick: FileGimmick,
        now: OffsetDateTime,
    ) {
        dsl
            .insertInto(GIMMICKS)
            .set(GIMMICKS.ID, gimmick.id)
            .set(GIMMICKS.BOSS_KEY, gimmick.boss)
            .set(GIMMICKS.NAME, gimmick.name)
            .set(GIMMICKS.CATEGORY, gimmick.category?.code)
            .set(GIMMICKS.PLAYER_ACTION, gimmick.playerAction)
            .set(GIMMICKS.ARROW_BEFORE, gimmick.arrowBefore)
            .set(GIMMICKS.DISPLAY_ORDER, gimmick.displayOrder)
            .set(GIMMICKS.ACTIVE, gimmick.active)
            .set(GIMMICKS.CREATED_AT, now)
            .set(GIMMICKS.UPDATED_AT, now)
            .execute()
    }

    /** Every column the file sets but the boss, which never changes. */
    fun updateGimmick(
        gimmick: FileGimmick,
        now: OffsetDateTime,
    ) {
        dsl
            .update(GIMMICKS)
            .set(GIMMICKS.NAME, gimmick.name)
            .set(GIMMICKS.CATEGORY, gimmick.category?.code)
            .set(GIMMICKS.PLAYER_ACTION, gimmick.playerAction)
            .set(GIMMICKS.ARROW_BEFORE, gimmick.arrowBefore)
            .set(GIMMICKS.DISPLAY_ORDER, gimmick.displayOrder)
            .set(GIMMICKS.ACTIVE, gimmick.active)
            .set(GIMMICKS.UPDATED_AT, now)
            .where(GIMMICKS.ID.eq(gimmick.id))
            .execute()
    }

    /**
     * The identity does not move for rows inserted with their own ID. Puts it past [floor] and past
     * every row, so that a generated ID never lands where the file assigns them. `setval` is not
     * undone by a rollback; that only leaves the sequence where the next run would put it.
     */
    fun moveGimmickSequencePast(floor: Long) {
        dsl.fetch(
            "select setval(pg_get_serial_sequence('gimmicks', 'id'), " +
                "greatest((select max(id) from gimmicks), cast(? as bigint)))",
            floor,
        )
    }

    // -----------------------------------------------------------------------------------------
    // EX step tags
    // -----------------------------------------------------------------------------------------

    fun exTagRows(): List<ExTagRow> =
        dsl.selectFrom(STUDENT_EX_TAGS).orderBy(STUDENT_EX_TAGS.ID).fetch().map { r ->
            ExTagRow(
                id = r.id!!,
                studentId = r.studentId!!,
                name = r.name!!,
                mark = r.mark!!,
                number = r.number?.toInt(),
                modeState = r.modeState,
                displayOrder = r.displayOrder!!,
                enabled = r.enabled!!,
                seedId = r.seedId,
                fileKey = r.fileKey,
                targetCount = r.targetCount!!.toInt(),
            )
        }

    /** A new tag. [values] are the tag's; [fileKey] is null for a seeded blank tag. */
    fun insertExTag(
        studentId: Int,
        values: FileExTagValues,
        enabled: Boolean,
        seedId: String?,
        fileKey: String?,
        now: OffsetDateTime,
    ) {
        dsl
            .insertInto(STUDENT_EX_TAGS)
            .set(STUDENT_EX_TAGS.STUDENT_ID, studentId)
            .set(STUDENT_EX_TAGS.NAME, values.name)
            .set(STUDENT_EX_TAGS.MARK, values.mark.code)
            .set(STUDENT_EX_TAGS.NUMBER, values.number?.toShort())
            .set(STUDENT_EX_TAGS.MODE_STATE, values.modeState?.code)
            .set(STUDENT_EX_TAGS.DISPLAY_ORDER, values.order)
            .set(STUDENT_EX_TAGS.TARGET_COUNT, values.targets.toShort())
            .set(STUDENT_EX_TAGS.ENABLED, enabled)
            .set(STUDENT_EX_TAGS.SEED_ID, seedId)
            .set(STUDENT_EX_TAGS.FILE_KEY, fileKey)
            .set(STUDENT_EX_TAGS.CREATED_AT, now)
            .set(STUDENT_EX_TAGS.UPDATED_AT, now)
            .execute()
    }

    /** Fills a seeded blank tag with a file entry's [values]; the seed stays. */
    fun fillExTag(
        id: Long,
        values: FileExTagValues,
        enabled: Boolean,
        fileKey: String,
        now: OffsetDateTime,
    ) {
        dsl
            .update(STUDENT_EX_TAGS)
            .set(STUDENT_EX_TAGS.NAME, values.name)
            .set(STUDENT_EX_TAGS.MARK, values.mark.code)
            .set(STUDENT_EX_TAGS.NUMBER, values.number?.toShort())
            .set(STUDENT_EX_TAGS.MODE_STATE, values.modeState?.code)
            .set(STUDENT_EX_TAGS.DISPLAY_ORDER, values.order)
            .set(STUDENT_EX_TAGS.TARGET_COUNT, values.targets.toShort())
            .set(STUDENT_EX_TAGS.ENABLED, enabled)
            .set(STUDENT_EX_TAGS.FILE_KEY, fileKey)
            .set(STUDENT_EX_TAGS.UPDATED_AT, now)
            .where(STUDENT_EX_TAGS.ID.eq(id))
            .execute()
    }

    /** Leaves [fileKey] on a tag, switching it off when [switchOff]; nothing else changes. */
    fun markExTag(
        id: Long,
        fileKey: String,
        switchOff: Boolean,
        now: OffsetDateTime,
    ) {
        var update = dsl.update(STUDENT_EX_TAGS).set(STUDENT_EX_TAGS.FILE_KEY, fileKey)
        if (switchOff) update = update.set(STUDENT_EX_TAGS.ENABLED, false)
        update
            .set(STUDENT_EX_TAGS.UPDATED_AT, now)
            .where(STUDENT_EX_TAGS.ID.eq(id))
            .execute()
    }

    // -----------------------------------------------------------------------------------------
    // Reading
    // -----------------------------------------------------------------------------------------

    fun students(): List<ExistingRow<StudentFacts>> =
        dsl.selectFrom(STUDENTS).fetch().map { r ->
            ExistingRow(
                effective = r.toFacts(),
                origin = r.origin!!,
                source = BaseDataJson.readOrNull(r.source, StudentFacts::class.java),
                sourceMissingSince = r.sourceMissingSince,
            )
        }

    fun bosses(): List<ExistingRow<BossFacts>> {
        val terrains =
            dsl
                .selectFrom(BOSS_TERRAINS)
                .fetch()
                .groupBy({ it.bossKey!! }, { code<Terrain>(it.terrain) })
        return dsl.selectFrom(BOSSES).fetch().map { r ->
            ExistingRow(
                effective = r.toFacts(terrains[r.key].orEmpty().sorted()),
                origin = r.origin!!,
                source = BaseDataJson.readOrNull(r.source, BossFacts::class.java),
                sourceMissingSince = r.sourceMissingSince,
                externalId = r.externalId,
            )
        }
    }

    /** Seasons that have an external key. Manual seasons without one cannot be matched or corrected. */
    fun seasons(): List<ExistingRow<SeasonFacts>> {
        val armorTypes =
            dsl
                .selectFrom(SEASON_ARMOR_TYPES)
                .fetch()
                .groupBy({ it.seasonId!! }, { code<ArmorType>(it.armorType) to code<Difficulty>(it.openDifficulty) })
        return dsl
            .selectFrom(SEASONS)
            .where(SEASONS.EXTERNAL_ID.isNotNull)
            .fetch()
            .map { r ->
                ExistingRow(
                    effective = r.toFacts(armorTypes[r.id].orEmpty().sortedBy { it.first }.toMap(LinkedHashMap())),
                    origin = r.origin!!,
                    source = BaseDataJson.readOrNull(r.source, SeasonFacts::class.java),
                    sourceMissingSince = r.sourceMissingSince,
                )
            }
    }

    /** The flag of the 명함 recruit lines' takedown (operations doc "Taking the 명함 recruit lines down"). */
    fun officialLinesHidden(): Boolean =
        dsl.fetchExists(OPERATION_FLAGS, OPERATION_FLAGS.FLAG.eq(OFFICIAL_LINES_HIDDEN))

    /** Makes `students.official_line` equal to [lines]: the students not in it get none. */
    fun replaceOfficialLines(lines: Map<Int, String>) {
        dsl
            .update(STUDENTS)
            .setNull(STUDENTS.OFFICIAL_LINE)
            .where(STUDENTS.OFFICIAL_LINE.isNotNull, STUDENTS.ID.notIn(lines.keys))
            .execute()
        if (lines.isEmpty()) return
        dsl
            .batch(
                lines.map { (id, line) ->
                    dsl
                        .update(STUDENTS)
                        .set(STUDENTS.OFFICIAL_LINE, line)
                        .where(STUDENTS.ID.eq(id), STUDENTS.OFFICIAL_LINE.isDistinctFrom(line))
                },
            ).execute()
    }

    /** Makes the three enemy tables [stats] (V76, V81, types V83): every row is replaced, names only [withNames]. */
    fun replaceEnemyStats(
        stats: SchaleDbEnemyStats,
        withNames: Boolean,
    ) {
        val e = ENEMY_STATS
        val r = RAID_ENEMIES
        val x = RAID_ENEMY_EXTRA_STATS
        dsl.deleteFrom(e).execute()
        dsl.deleteFrom(r).execute()
        dsl.deleteFrom(x).execute()
        val columns =
            listOf<Pair<Field<*>, (SchaleDbEnemy) -> Any?>>(
                e.ENEMY_ID to { it.id },
                e.RANK to { it.rank },
                e.STAT_LEVEL_UP_TYPE to { it.statLevelUpType },
                e.HP_LV1 to { it.hpLv1 },
                e.HP_LV100 to { it.hpLv100 },
                e.ATTACK_LV1 to { it.attackLv1 },
                e.ATTACK_LV100 to { it.attackLv100 },
                e.DEFENSE_LV1 to { it.defenseLv1 },
                e.DEFENSE_LV100 to { it.defenseLv100 },
                e.NAME to { if (withNames) it.name else null },
                e.HEAL_POWER_LV1 to { it.details?.healPowerLv1 },
                e.HEAL_POWER_LV100 to { it.details?.healPowerLv100 },
                e.DEFENSE_PENETRATION_LV1 to { it.details?.defensePenetrationLv1 },
                e.DEFENSE_PENETRATION_LV100 to { it.details?.defensePenetrationLv100 },
                e.ACCURACY to { it.details?.accuracy },
                e.DODGE to { it.details?.dodge },
                e.CRITICAL to { it.details?.critical },
                e.CRITICAL_RESIST to { it.details?.criticalResist },
                e.CRITICAL_DAMAGE_RATE to { it.details?.criticalDamageRate },
                e.CRITICAL_DAMAGE_RESIST_RATE to { it.details?.criticalDamageResistRate },
                e.STABILITY to { it.details?.stability },
                e.ATTACK_RANGE to { it.details?.range },
                e.DAMAGED_RATIO to { it.details?.damagedRatio },
                e.OPPRESSION_POWER to { it.details?.oppressionPower },
                e.OPPRESSION_RESIST to { it.details?.oppressionResist },
                e.GROGGY_GAUGE to { it.details?.groggyGauge },
                e.GROGGY_TIME to { it.details?.groggyTime },
                e.ATTACK_TYPE to { it.attackType },
                e.ARMOR_TYPE to { it.armorType },
                e.SIZE to { it.size },
                e.ATTACK_GRADE_BP to { it.attackGradeBp?.map<Int, Int?> { bp -> bp }?.toTypedArray() },
                e.HP_GRADE_BP to { it.hpGradeBp?.map<Int, Int?> { bp -> bp }?.toTypedArray() },
                e.ICON to { it.icon },
            )
        // One bind per column a row (33 from V85): chunks keep each statement under PostgreSQL's 32,767 binds.
        for (chunk in stats.enemies.chunked(MAX_BINDS / columns.size)) {
            val insert = dsl.insertInto(e, columns.map { it.first })
            for (enemy in chunk) insert.values(columns.map { (_, value) -> value(enemy) })
            insert.execute()
        }
        for (chunk in stats.raidEnemies.chunked(ROWS_PER_INSERT)) {
            val insert = dsl.insertInto(r, r.RAID_ID, r.DIFFICULTY, r.POSITION, r.ENEMY_ID, r.TERRAIN)
            for (it in chunk) {
                insert.values(it.raidId, it.difficulty.toShort(), it.position.toShort(), it.enemyId, it.terrain?.code)
            }
            insert.execute()
        }
        for (chunk in stats.extraStats.chunked(ROWS_PER_INSERT)) {
            val insert =
                dsl.insertInto(
                    x,
                    x.RAID_ID,
                    x.ENEMY_ID,
                    x.POSITION,
                    x.STAT,
                    x.AMOUNT,
                    x.DIFFICULTY_FROM,
                    x.DIFFICULTY_TO,
                    x.LABEL_STACKS,
                )
            for (it in chunk) {
                insert.values(
                    it.raidId,
                    it.enemyId,
                    it.position.toShort(),
                    it.stat,
                    it.amount,
                    it.difficultyFrom?.toShort(),
                    it.difficultyTo?.toShort(),
                    it.labelStacks?.toShort(),
                )
            }
            insert.execute()
        }
    }

    /** Whether `game_text_hidden` [REWARDS_SCOPE] is on (V82; spec 11.1 "Exception: 점수 보상 item names"). */
    fun rewardsHidden(): Boolean =
        dsl.fetchExists(
            OPERATION_FLAGS,
            OPERATION_FLAGS.FLAG.eq(GAME_TEXT_HIDDEN).and(OPERATION_FLAGS.SCOPE.eq(REWARDS_SCOPE)),
        )

    /** Replaces the names of each kind in [names]; a kind not in it keeps its rows. Null: deletes every row. */
    fun replaceRewardItems(names: Map<RewardKind, Map<Int, String>>?) {
        val t = REWARD_ITEMS
        if (names == null) {
            dsl.deleteFrom(t).execute()
            return
        }
        for ((kind, byId) in names) {
            dsl.deleteFrom(t).where(t.KIND.eq(kind.code)).execute()
            for (chunk in byId.entries.chunked(ROWS_PER_INSERT)) {
                val insert = dsl.insertInto(t, t.KIND, t.ITEM_ID, t.NAME)
                for ((id, name) in chunk) insert.values(kind.code, id, name)
                insert.execute()
            }
        }
    }

    /**
     * Replaces the `season_score_rewards` of each season row id in [given]; other seasons, and one
     * [given] gives no reward for, keep theirs.
     */
    fun replaceScoreRewards(given: Map<Long, List<SchaleDbScoreTier>>) {
        val t = SEASON_SCORE_REWARDS
        val tiers = given.filterValues { list -> list.any { it.rewards.isNotEmpty() } }
        if (tiers.isEmpty()) return
        dsl.deleteFrom(t).where(t.SEASON_ID.`in`(tiers.keys)).execute()
        val rows =
            tiers.flatMap { (seasonId, list) ->
                list.flatMapIndexed { tier, it ->
                    it.rewards.mapIndexed { position, reward -> Triple(seasonId, tier to position, it.score to reward) }
                }
            }
        for (chunk in rows.chunked(ROWS_PER_INSERT)) {
            val insert = dsl.insertInto(t, t.SEASON_ID, t.TIER, t.POSITION, t.SCORE, t.KIND, t.ITEM_ID, t.AMOUNT)
            for ((seasonId, place, scored) in chunk) {
                val (score, reward) = scored
                insert.values(
                    seasonId,
                    place.first.toShort(),
                    place.second.toShort(),
                    score,
                    reward.kind.code,
                    reward.id,
                    reward.amount,
                )
            }
            insert.execute()
        }
    }

    /**
     * Replaces the `boss_trophies` of each boss in [bossKeys] with its [trophies]; other bosses, and
     * one with no trophy in [trophies], keep theirs.
     */
    fun replaceBossTrophies(
        bossKeys: Set<String>,
        trophies: List<StoredTrophy>,
    ) {
        val t = BOSS_TROPHIES
        val replaced = bossKeys intersect trophies.map { it.bossKey }.toSet()
        if (replaced.isEmpty()) return
        dsl.deleteFrom(t).where(t.BOSS_KEY.`in`(replaced)).execute()
        for (chunk in trophies.chunked(ROWS_PER_INSERT)) {
            val insert = dsl.insertInto(t, t.BOSS_KEY, t.TERRAIN, t.GRADE, t.FURNITURE_ID)
            for (it in chunk) insert.values(it.bossKey, it.terrain.code, it.grade.code, it.furnitureId)
            insert.execute()
        }
    }

    /** The row id of each SchaleDB season, by its key. */
    fun seasonIdsByKey(): Map<SeasonKey, Long> =
        dsl
            .select(SEASONS.REGION, SEASONS.CONTENT, SEASONS.EXTERNAL_ID, SEASONS.ID)
            .from(SEASONS)
            .where(SEASONS.EXTERNAL_ID.isNotNull)
            .fetch()
            .associate { SeasonKey(code(it.value1()), code(it.value2()), it.value3()!!) to it.value4()!! }

    /** The kinds of game text that are taken down (`game_text_hidden` rows). */
    fun gameTextHidden(): Set<GameTextKind> =
        dsl
            .select(OPERATION_FLAGS.SCOPE)
            .from(OPERATION_FLAGS)
            .where(OPERATION_FLAGS.FLAG.eq(GAME_TEXT_HIDDEN))
            .fetch(OPERATION_FLAGS.SCOPE)
            .mapNotNull { it?.let(GameTextKind::fromCode) }
            .toSet()

    /** The detail columns of every imported (not manual) student, by ID. */
    fun studentDetails(): Map<Int, StudentDetailRow> =
        dsl
            .select(
                STUDENTS.ID,
                STUDENTS.SCHOOL,
                STUDENTS.CLUB,
                STUDENTS.WEAPON_TYPE,
                STUDENTS.STREET_ADAPTATION,
                STUDENTS.OUTDOOR_ADAPTATION,
                STUDENTS.INDOOR_ADAPTATION,
                STUDENTS.FAVOR_ALTS,
                STUDENTS.FAMILY_NAME,
                STUDENTS.DETAIL,
            ).from(STUDENTS)
            .where(STUDENTS.ORIGIN.eq(Origin.SCHALEDB))
            .fetch()
            .associate { r ->
                r.value1()!! to
                    StudentDetailRow(
                        school = r.value2(),
                        club = r.value3(),
                        weaponType = r.value4(),
                        streetAdaptation = r.value5()?.toInt(),
                        outdoorAdaptation = r.value6()?.toInt(),
                        indoorAdaptation = r.value7()?.toInt(),
                        favorAlts = r.value8()?.map { it!! },
                        familyName = r.value9(),
                        detail =
                            r.value10()?.let {
                                try {
                                    StudentDetailJson.read(it.data())
                                } catch (_: JacksonException) {
                                    null
                                }
                            },
                    )
            }

    /** Writes each listed student's detail columns as a whole. */
    fun writeStudentDetails(rows: Map<Int, StudentDetailRow>) {
        if (rows.isEmpty()) return
        dsl
            .batch(
                rows.map { (id, row) ->
                    dsl
                        .update(STUDENTS)
                        .set(STUDENTS.SCHOOL, row.school)
                        .set(STUDENTS.CLUB, row.club)
                        .set(STUDENTS.WEAPON_TYPE, row.weaponType)
                        .set(STUDENTS.STREET_ADAPTATION, row.streetAdaptation?.toShort())
                        .set(STUDENTS.OUTDOOR_ADAPTATION, row.outdoorAdaptation?.toShort())
                        .set(STUDENTS.INDOOR_ADAPTATION, row.indoorAdaptation?.toShort())
                        .set(STUDENTS.FAVOR_ALTS, row.favorAlts?.map<Int, Int?> { it }?.toTypedArray())
                        .set(STUDENTS.FAMILY_NAME, row.familyName)
                        .set(STUDENTS.DETAIL, row.detail?.let { JSON.valueOf(StudentDetailJson.write(it)) })
                        .where(STUDENTS.ID.eq(id))
                },
            ).execute()
    }

    /**
     * The counts of the import's summary line, from imported students: with a detail, a school,
     * all three aptitudes and costume ids; then the equipment tiers and favourite gifts listed.
     */
    fun detailSummary(): List<Long> =
        dsl
            .fetchSingle(
                """
                select count(*),
                       count(detail),
                       count(school),
                       count(*) filter (where street_adaptation is not null
                                          and outdoor_adaptation is not null
                                          and indoor_adaptation is not null),
                       count(*) filter (where cardinality(favor_alts) > 0),
                       coalesce(sum((select sum(jsonb_array_length(slot -> 'tiers'))
                                     from jsonb_array_elements(detail -> 'equipment') slot)), 0),
                       coalesce(sum(jsonb_array_length(detail -> 'favoriteGifts')), 0)
                from students
                where origin = ?
                """.trimIndent(),
                Origin.SCHALEDB,
            ).intoArray()
            .map { (it as Number).toLong() }

    /**
     * Clears the stored text of [kinds] in every student's `detail` (plan A7): one update per kind,
     * as the operations doc's SQL does.
     */
    fun clearGameText(kinds: Set<GameTextKind>) {
        for (kind in kinds) {
            dsl
                .update(STUDENTS)
                .set(
                    STUDENTS.DETAIL,
                    DSL.field(
                        "jsonb_set({0}, {1}::text[], 'null'::jsonb)",
                        JSON::class.java,
                        STUDENTS.DETAIL,
                        DSL.inline("{text,${kind.code}}"),
                    ),
                ).where(DSL.condition("{0} -> 'text' -> {1} <> 'null'::jsonb", STUDENTS.DETAIL, DSL.inline(kind.code)))
                .execute()
        }
    }

    /** Whether `game_text_hidden` [ENEMY_NAMES_SCOPE] is on (V81; spec 11.1 "Exception: enemy names"). */
    fun enemyNamesHidden(): Boolean =
        dsl.fetchExists(
            OPERATION_FLAGS,
            OPERATION_FLAGS.FLAG.eq(GAME_TEXT_HIDDEN).and(OPERATION_FLAGS.SCOPE.eq(ENEMY_NAMES_SCOPE)),
        )

    /** Whether `game_text_hidden` [BOSS_SKILLS_SCOPE] is on (V75; spec 11.1 "Exception: boss skill text"). */
    fun bossSkillsHidden(): Boolean =
        dsl.fetchExists(
            OPERATION_FLAGS,
            OPERATION_FLAGS.FLAG.eq(GAME_TEXT_HIDDEN).and(OPERATION_FLAGS.SCOPE.eq(BOSS_SKILLS_SCOPE)),
        )

    /**
     * Replaces the skills of each listed boss with its list, with their texts per difficulty (V81);
     * a boss not listed keeps its own. The texts go with their skill (on delete cascade).
     */
    fun replaceBossSkills(skills: Map<String, List<BossSkillText>>) {
        if (skills.isEmpty()) return
        dsl.deleteFrom(BOSS_SKILLS).where(BOSS_SKILLS.BOSS_KEY.`in`(skills.keys)).execute()
        val rows = skills.flatMap { (key, list) -> list.mapIndexed { at, skill -> Triple(key, at, skill) } }
        if (rows.isEmpty()) return
        val d = BOSS_SKILL_DESCRIPTIONS
        dsl
            .batch(
                rows.map { (key, at, skill) ->
                    dsl
                        .insertInto(BOSS_SKILLS)
                        .set(BOSS_SKILLS.BOSS_KEY, key)
                        .set(BOSS_SKILLS.POSITION, at)
                        .set(BOSS_SKILLS.NAME, skill.name)
                        .set(BOSS_SKILLS.DESCRIPTION, skill.description)
                        .set(BOSS_SKILLS.KIND, skill.kind?.code)
                        .set(BOSS_SKILLS.ICON, skill.icon)
                } +
                    rows.flatMap { (key, at, skill) ->
                        skill.descriptions.map { (difficulty, text) ->
                            dsl
                                .insertInto(d)
                                .set(d.BOSS_KEY, key)
                                .set(d.POSITION, at)
                                .set(d.DIFFICULTY, difficulty.toShort())
                                .set(d.DESCRIPTION, text)
                        }
                    },
            ).execute()
    }

    /** Clears every boss's skills, as the operations doc's SQL does. */
    fun clearBossSkills() {
        dsl.deleteFrom(BOSS_SKILLS).execute()
    }

    /** The tables of the 제약해제결전 and 종합전술시험 pages (V95), on the same connection. */
    fun floorDrill(): FloorDrillTables = FloorDrillTables(dsl)

    /** Clears every enemy name (V81), as the takedown asks. */
    fun clearEnemyNames() {
        dsl
            .update(ENEMY_STATS)
            .set(ENEMY_STATS.NAME, null as String?)
            .where(ENEMY_STATS.NAME.isNotNull)
            .execute()
    }

    /** Sets each listed student's birthday, none for null; a student not listed keeps its own. */
    fun setBirthdays(days: Map<Int, MonthDay?>) {
        if (days.isEmpty()) return
        val month = days.mapValues { it.value?.monthValue?.toShort() }
        val day = days.mapValues { it.value?.dayOfMonth?.toShort() }
        dsl
            .batch(
                days.keys.map { id ->
                    dsl
                        .update(STUDENTS)
                        .set(STUDENTS.BIRTH_MONTH, month[id])
                        .set(STUDENTS.BIRTH_DAY, day[id])
                        .where(
                            STUDENTS.ID.eq(id),
                            STUDENTS.BIRTH_MONTH
                                .isDistinctFrom(month[id])
                                .or(STUDENTS.BIRTH_DAY.isDistinctFrom(day[id])),
                        )
                },
            ).execute()
    }

    /** Every student by ID with its effective name, for the aliases. */
    fun studentNames(): Map<Int, String> =
        dsl
            .select(STUDENTS.ID, STUDENTS.NAME)
            .from(STUDENTS)
            .fetch()
            .associate { it.value1()!! to it.value2()!! }

    /**
     * Makes `student_aliases` equal to [rows]: the rows are rebuilt on every run (spec 6.2), so
     * they are replaced as a whole. Returns how many rows there are.
     */
    fun replaceStudentAliases(rows: List<StudentAlias>): Int {
        dsl.deleteFrom(STUDENT_ALIASES).execute()
        if (rows.isEmpty()) return 0
        dsl
            .batch(
                rows.map {
                    dsl
                        .insertInto(STUDENT_ALIASES)
                        .set(STUDENT_ALIASES.STUDENT_ID, it.studentId)
                        .set(STUDENT_ALIASES.ALIAS, it.alias)
                        .set(STUDENT_ALIASES.SOURCE, it.source.code)
                        .set(STUDENT_ALIASES.ENABLED, it.enabled)
                },
            ).execute()
        return rows.size
    }

    /** Every season with a key, with its effective values, for [SeasonPairing]. */
    fun pairingRows(): List<PairingRow> {
        val armorTypes =
            dsl
                .select(SEASON_ARMOR_TYPES.SEASON_ID, SEASON_ARMOR_TYPES.ARMOR_TYPE)
                .from(SEASON_ARMOR_TYPES)
                .fetch()
                .groupBy({ it.value1()!! }, { code<ArmorType>(it.value2()) })
        return dsl
            .selectFrom(SEASONS)
            .where(SEASONS.EXTERNAL_ID.isNotNull)
            .fetch()
            .map { r ->
                PairingRow(
                    id = r.id!!,
                    key = seasonKey(r.region, r.content, r.externalId),
                    display = r.seasonDisplay!!,
                    bossKey = r.bossKey!!,
                    terrain = code(r.terrain),
                    startsAt = r.startsAt!!.toInstant(),
                    armorTypes = armorTypes[r.id].orEmpty().toSet(),
                    manual = r.origin == Origin.MANUAL,
                    jpSeasonId = r.jpSeasonId,
                )
            }
    }

    /**
     * Sets `jp_season_id` of the rows in [partners] (season ID to the Japanese season's ID, or null).
     * All of them are emptied first, so that a Japanese row moving from one global row to another
     * never has two for a moment (`seasons_jp_season_key`).
     */
    fun writePartners(
        partners: Map<Long, Long?>,
        now: OffsetDateTime,
    ) {
        if (partners.isEmpty()) return
        dsl
            .update(SEASONS)
            .setNull(SEASONS.JP_SEASON_ID)
            .set(SEASONS.UPDATED_AT, now)
            .where(SEASONS.ID.`in`(partners.keys))
            .execute()
        partners.filterValues { it != null }.forEach { (id, jpId) ->
            dsl
                .update(SEASONS)
                .set(SEASONS.JP_SEASON_ID, jpId)
                .where(SEASONS.ID.eq(id))
                .execute()
        }
    }

    /**
     * Points every tactic tagged with a global row that has a partner at the partner, which now
     * represents the merged season (spec 6.2 `seasons`). Only the tag moves: the revision and the
     * time the tactic was changed stay, since its author changed nothing. Returns how many moved.
     */
    fun moveTacticsToRepresentatives(): Int =
        dsl
            .update(TACTICS)
            .set(TACTICS.SEASON_ID, SEASONS.JP_SEASON_ID)
            .from(SEASONS)
            .where(TACTICS.SEASON_ID.eq(SEASONS.ID).and(SEASONS.JP_SEASON_ID.isNotNull))
            .execute()

    /** `bosses.external_id` to `bosses.key`, for every boss that has one. */
    fun bossKeysByExternalId(): Map<Int, String> =
        dsl
            .select(BOSSES.EXTERNAL_ID, BOSSES.KEY)
            .from(BOSSES)
            .where(BOSSES.EXTERNAL_ID.isNotNull)
            .fetch()
            .associate { it.value1()!! to it.value2()!! }

    /**
     * The face points and picture scales of every boss row (spec 6.2, 11.1): banner x, y, then
     * Insane x, y, then the two scales, each null without one.
     */
    fun bossFacePoints(): Map<String, BossFacePoints> =
        dsl
            .select(
                BOSSES.KEY,
                BOSSES.BANNER_FACE_X,
                BOSSES.BANNER_FACE_Y,
                BOSSES.INSANE_FACE_X,
                BOSSES.INSANE_FACE_Y,
                BOSSES.BANNER_SCALE,
                BOSSES.INSANE_SCALE,
            ).from(BOSSES)
            .fetch()
            .associate { r ->
                r.value1()!! to
                    BossFacePoints(
                        r.value2()?.toInt(),
                        r.value3()?.toInt(),
                        r.value4()?.toInt(),
                        r.value5()?.toInt(),
                        r.value6(),
                        r.value7(),
                    )
            }

    /** Writes one boss row's face points and scales. Not `updated_at`: they are not data of the source. */
    fun setBossFacePoints(
        bossKey: String,
        points: BossFacePoints,
    ) {
        dsl
            .update(BOSSES)
            .set(BOSSES.BANNER_FACE_X, points.bannerX?.toShort())
            .set(BOSSES.BANNER_FACE_Y, points.bannerY?.toShort())
            .set(BOSSES.INSANE_FACE_X, points.insaneX?.toShort())
            .set(BOSSES.INSANE_FACE_Y, points.insaneY?.toShort())
            .set(BOSSES.BANNER_SCALE, points.bannerScale)
            .set(BOSSES.INSANE_SCALE, points.insaneScale)
            .where(BOSSES.KEY.eq(bossKey))
            .execute()
    }

    fun bossKeys(): Set<String> =
        dsl
            .select(BOSSES.KEY)
            .from(BOSSES)
            .fetch(BOSSES.KEY)
            .filterNotNull()
            .toSet()

    /** Every row key of the three tables, by entity. Manual seasons without an external key are left out. */
    fun rowKeys(): Set<RowKey> =
        buildSet {
            dsl.select(STUDENTS.ID).from(STUDENTS).fetch(STUDENTS.ID).forEach {
                add(RowKey(BaseDataEntity.STUDENT, it.toString()))
            }
            bossKeys().forEach { add(RowKey(BaseDataEntity.BOSS, it)) }
            dsl
                .select(SEASONS.REGION, SEASONS.CONTENT, SEASONS.EXTERNAL_ID)
                .from(SEASONS)
                .where(SEASONS.EXTERNAL_ID.isNotNull)
                .fetch()
                .forEach {
                    add(
                        RowKey(BaseDataEntity.SEASON, seasonKey(it.value1(), it.value2(), it.value3()).toString()),
                    )
                }
        }

    /** The row keys of `origin = 'manual'` rows. */
    fun manualRowKeys(): Set<RowKey> =
        buildSet {
            dsl.select(STUDENTS.ID).from(STUDENTS).where(STUDENTS.ORIGIN.eq(Origin.MANUAL)).fetch(STUDENTS.ID).forEach {
                add(RowKey(BaseDataEntity.STUDENT, it.toString()))
            }
            dsl.select(BOSSES.KEY).from(BOSSES).where(BOSSES.ORIGIN.eq(Origin.MANUAL)).fetch(BOSSES.KEY).forEach {
                add(RowKey(BaseDataEntity.BOSS, it!!))
            }
            dsl
                .select(SEASONS.REGION, SEASONS.CONTENT, SEASONS.EXTERNAL_ID)
                .from(SEASONS)
                .where(SEASONS.ORIGIN.eq(Origin.MANUAL).and(SEASONS.EXTERNAL_ID.isNotNull))
                .fetch()
                .forEach {
                    add(
                        RowKey(BaseDataEntity.SEASON, seasonKey(it.value1(), it.value2(), it.value3()).toString()),
                    )
                }
        }

    /** Terrain, boss key and boss terrains of every `schaledb` season, for the consistency check. */
    fun seasonTerrains(): List<SeasonTerrain> {
        val bossTerrains =
            dsl
                .selectFrom(BOSS_TERRAINS)
                .fetch()
                .groupBy({ it.bossKey!! }, { code<Terrain>(it.terrain) })
        return dsl
            .select(SEASONS.REGION, SEASONS.CONTENT, SEASONS.EXTERNAL_ID, SEASONS.BOSS_KEY, SEASONS.TERRAIN)
            .from(SEASONS)
            .where(SEASONS.ORIGIN.eq(Origin.SCHALEDB).and(SEASONS.EXTERNAL_ID.isNotNull))
            .orderBy(SEASONS.REGION, SEASONS.CONTENT, SEASONS.EXTERNAL_ID)
            .fetch()
            .map {
                SeasonTerrain(
                    key = seasonKey(it.value1(), it.value2(), it.value3()),
                    bossKey = it.value4()!!,
                    terrain = code(it.value5()),
                    bossTerrains = bossTerrains[it.value4()].orEmpty().sorted(),
                )
            }
    }

    /** Rows of `origin = 'schaledb'` not marked missing, per table: the base of the safety check. */
    fun presentSchaleDbRows(entity: BaseDataEntity): Int =
        when (entity) {
            BaseDataEntity.STUDENT -> {
                dsl.fetchCount(
                    STUDENTS,
                    STUDENTS.ORIGIN.eq(Origin.SCHALEDB).and(STUDENTS.SOURCE_MISSING_SINCE.isNull),
                )
            }

            BaseDataEntity.BOSS -> {
                dsl.fetchCount(BOSSES, BOSSES.ORIGIN.eq(Origin.SCHALEDB).and(BOSSES.SOURCE_MISSING_SINCE.isNull))
            }

            BaseDataEntity.SEASON -> {
                dsl.fetchCount(SEASONS, SEASONS.ORIGIN.eq(Origin.SCHALEDB).and(SEASONS.SOURCE_MISSING_SINCE.isNull))
            }
        }

    // -----------------------------------------------------------------------------------------
    // Writing rows
    // -----------------------------------------------------------------------------------------

    fun writeStudent(
        effective: StudentFacts,
        source: StudentFacts,
        now: OffsetDateTime,
    ) {
        val values =
            mapOf<Field<*>, Any?>(
                STUDENTS.ORIGIN to Origin.SCHALEDB,
                STUDENTS.NAME to effective.name,
                STUDENTS.ROLE to effective.role.code,
                STUDENTS.ATTACK_TYPE to effective.attackType.code,
                STUDENTS.DEFENSE_TYPE to effective.defenseType.code,
                STUDENTS.TACTIC_ROLE to effective.tacticRole?.code,
                STUDENTS.RELEASED_JP to effective.releasedJp,
                STUDENTS.RELEASED_GLOBAL to effective.releasedGlobal,
                STUDENTS.IMAGE_SOURCE_URL to effective.imageSourceUrl,
                STUDENTS.FORM_NO to effective.formNo?.toShort(),
                STUDENTS.HAS_UNIQUE_ITEM to effective.hasUniqueItem,
                STUDENTS.LINKED_STUDENT_ID to effective.linkedStudentId,
                STUDENTS.RECRUIT_KIND to effective.recruitKind?.code,
                STUDENTS.STAR_GRADE to effective.starGrade?.toShort(),
                STUDENTS.POSITION to effective.position?.code,
                STUDENTS.SOURCE to BaseDataJson.write(source),
                STUDENTS.SOURCE_MISSING_SINCE to null,
                STUDENTS.UPDATED_AT to now,
            )
        dsl
            .insertInto(STUDENTS)
            .set(STUDENTS.ID, effective.id)
            .set(STUDENTS.CREATED_AT, now)
            .set(values)
            .onConflict(STUDENTS.ID)
            .doUpdate()
            .set(values)
            .execute()
    }

    fun writeBoss(
        effective: BossFacts,
        source: BossFacts,
        externalId: Int,
        replaceTerrains: Boolean,
        now: OffsetDateTime,
    ) {
        val values =
            mapOf<Field<*>, Any?>(
                BOSSES.EXTERNAL_ID to externalId,
                BOSSES.ORIGIN to Origin.SCHALEDB,
                BOSSES.NAME to effective.name,
                BOSSES.SUPPORTS_TOTAL_ASSAULT to effective.supportsTotalAssault,
                BOSSES.SUPPORTS_GRAND_ASSAULT to effective.supportsGrandAssault,
                BOSSES.ARMOR_TYPE to effective.armorType.code,
                BOSSES.SUB_ARMOR_TYPE to effective.subArmorType?.code,
                BOSSES.MAX_DIFFICULTY_JP to effective.maxDifficultyJp?.code,
                BOSSES.MAX_DIFFICULTY_GLOBAL to effective.maxDifficultyGlobal?.code,
                BOSSES.ATTACK_TYPE to effective.attackType?.code,
                BOSSES.ATTACK_TYPE_INSANE to effective.attackTypeInsane?.code,
                BOSSES.BATTLE_SECONDS to effective.battleSeconds.map<Int, Int?> { it }.toTypedArray(),
                BOSSES.SOURCE to BaseDataJson.write(source),
                BOSSES.SOURCE_MISSING_SINCE to null,
                BOSSES.UPDATED_AT to now,
            )
        dsl
            .insertInto(BOSSES)
            .set(BOSSES.KEY, effective.key)
            .set(BOSSES.CREATED_AT, now)
            .set(values)
            .onConflict(BOSSES.KEY)
            .doUpdate()
            .set(values)
            .execute()
        if (replaceTerrains) {
            dsl.deleteFrom(BOSS_TERRAINS).where(BOSS_TERRAINS.BOSS_KEY.eq(effective.key)).execute()
            effective.terrains.forEach { terrain ->
                dsl
                    .insertInto(BOSS_TERRAINS)
                    .set(BOSS_TERRAINS.BOSS_KEY, effective.key)
                    .set(BOSS_TERRAINS.TERRAIN, terrain.code)
                    .execute()
            }
        }
    }

    fun writeSeason(
        effective: SeasonFacts,
        source: SeasonFacts,
        replaceArmorTypes: Boolean,
        now: OffsetDateTime,
    ) {
        val values =
            mapOf<Field<*>, Any?>(
                SEASONS.SEASON_DISPLAY to effective.seasonDisplay,
                SEASONS.BOSS_KEY to effective.bossKey,
                SEASONS.TERRAIN to effective.terrain.code,
                SEASONS.STARTS_AT to effective.startsAt.utc(),
                SEASONS.ENDS_AT to effective.endsAt.utc(),
                SEASONS.ORIGIN to Origin.SCHALEDB,
                SEASONS.SOURCE to BaseDataJson.write(source),
                SEASONS.SOURCE_MISSING_SINCE to null,
                SEASONS.UPDATED_AT to now,
            )
        val id =
            dsl
                .insertInto(SEASONS)
                .set(SEASONS.REGION, effective.key.region.code)
                .set(SEASONS.CONTENT, effective.key.content.code)
                .set(SEASONS.EXTERNAL_ID, effective.key.externalId)
                .set(SEASONS.CREATED_AT, now)
                .set(values)
                .onConflict(SEASONS.REGION, SEASONS.CONTENT, SEASONS.EXTERNAL_ID)
                .doUpdate()
                .set(values)
                .returning(SEASONS.ID)
                .fetchOne()!!
                .id!!
        if (replaceArmorTypes) {
            dsl.deleteFrom(SEASON_ARMOR_TYPES).where(SEASON_ARMOR_TYPES.SEASON_ID.eq(id)).execute()
            effective.armorTypes.forEach { (armorType, difficulty) ->
                dsl
                    .insertInto(SEASON_ARMOR_TYPES)
                    .set(SEASON_ARMOR_TYPES.SEASON_ID, id)
                    .set(SEASON_ARMOR_TYPES.ARMOR_TYPE, armorType.code)
                    .set(SEASON_ARMOR_TYPES.OPEN_DIFFICULTY, difficulty.code)
                    .execute()
            }
        }
    }

    /** Sets `source_missing_since` on the rows of [keys] that do not have it yet. */
    fun markMissing(
        entity: BaseDataEntity,
        keys: Collection<String>,
        now: OffsetDateTime,
    ) {
        if (keys.isEmpty()) return
        when (entity) {
            BaseDataEntity.STUDENT -> {
                dsl
                    .update(STUDENTS)
                    .set(STUDENTS.SOURCE_MISSING_SINCE, now)
                    .set(STUDENTS.UPDATED_AT, now)
                    .where(STUDENTS.ID.`in`(keys.map(String::toInt)).and(STUDENTS.SOURCE_MISSING_SINCE.isNull))
                    .execute()
            }

            BaseDataEntity.BOSS -> {
                dsl
                    .update(BOSSES)
                    .set(BOSSES.SOURCE_MISSING_SINCE, now)
                    .set(BOSSES.UPDATED_AT, now)
                    .where(BOSSES.KEY.`in`(keys).and(BOSSES.SOURCE_MISSING_SINCE.isNull))
                    .execute()
            }

            BaseDataEntity.SEASON -> {
                keys.map { requireNotNull(parseSeasonKey(it)) }.forEach { key ->
                    dsl
                        .update(SEASONS)
                        .set(SEASONS.SOURCE_MISSING_SINCE, now)
                        .set(SEASONS.UPDATED_AT, now)
                        .where(
                            SEASONS.REGION
                                .eq(key.region.code)
                                .and(SEASONS.CONTENT.eq(key.content.code))
                                .and(SEASONS.EXTERNAL_ID.eq(key.externalId))
                                .and(SEASONS.SOURCE_MISSING_SINCE.isNull),
                        ).execute()
                }
            }
        }
    }

    // -----------------------------------------------------------------------------------------
    // Corrections
    // -----------------------------------------------------------------------------------------

    fun corrections(): List<Correction> =
        dsl.selectFrom(BASE_DATA_CORRECTIONS).fetch().map { r ->
            Correction(
                entity = code(r.entity),
                entityKey = r.entityKey!!,
                field = r.field!!,
                value = BaseDataJson.mapper.readTree(r.correctedValue!!.data()),
                origin = code(r.origin),
                note = r.note,
            )
        }

    fun insertCorrection(
        correction: Correction,
        now: OffsetDateTime,
    ) {
        dsl
            .insertInto(BASE_DATA_CORRECTIONS)
            .set(BASE_DATA_CORRECTIONS.ENTITY, correction.entity.code)
            .set(BASE_DATA_CORRECTIONS.ENTITY_KEY, correction.entityKey)
            .set(BASE_DATA_CORRECTIONS.FIELD, correction.field)
            .set(BASE_DATA_CORRECTIONS.CORRECTED_VALUE, BaseDataJson.write(correction.value))
            .set(BASE_DATA_CORRECTIONS.ORIGIN, correction.origin.code)
            .set(BASE_DATA_CORRECTIONS.NOTE, correction.note)
            .set(BASE_DATA_CORRECTIONS.UPDATED_AT, now)
            .execute()
    }

    fun updateCorrection(
        correction: Correction,
        now: OffsetDateTime,
    ) {
        dsl
            .update(BASE_DATA_CORRECTIONS)
            .set(BASE_DATA_CORRECTIONS.CORRECTED_VALUE, BaseDataJson.write(correction.value))
            .set(BASE_DATA_CORRECTIONS.NOTE, correction.note)
            .set(BASE_DATA_CORRECTIONS.UPDATED_AT, now)
            .where(correctionKey(correction).and(BASE_DATA_CORRECTIONS.ORIGIN.eq(correction.origin.code)))
            .execute()
    }

    fun deleteCorrection(correction: Correction) {
        dsl
            .deleteFrom(BASE_DATA_CORRECTIONS)
            .where(correctionKey(correction).and(BASE_DATA_CORRECTIONS.ORIGIN.eq(correction.origin.code)))
            .execute()
    }

    private fun correctionKey(correction: Correction) =
        BASE_DATA_CORRECTIONS.ENTITY
            .eq(correction.entity.code)
            .and(BASE_DATA_CORRECTIONS.ENTITY_KEY.eq(correction.entityKey))
            .and(BASE_DATA_CORRECTIONS.FIELD.eq(correction.field))

    // -----------------------------------------------------------------------------------------
    // Columns to facts
    // -----------------------------------------------------------------------------------------

    private fun StudentsRecord.toFacts() =
        StudentFacts(
            id = id!!,
            name = name!!,
            role = code(role),
            attackType = code(attackType),
            defenseType = code(defenseType),
            tacticRole = tacticRole?.let { code<TacticRole>(it) },
            releasedJp = releasedJp!!,
            releasedGlobal = releasedGlobal!!,
            imageSourceUrl = imageSourceUrl,
            formNo = formNo?.toInt(),
            hasUniqueItem = hasUniqueItem!!,
            linkedStudentId = linkedStudentId,
            recruitKind = recruitKind?.let { code<RecruitKind>(it) },
            starGrade = starGrade?.toInt(),
            position = position?.let { code<Position>(it) },
        )

    private fun BossesRecord.toFacts(terrains: List<Terrain>) =
        BossFacts(
            key = key!!,
            name = name!!,
            supportsTotalAssault = supportsTotalAssault!!,
            supportsGrandAssault = supportsGrandAssault!!,
            armorType = code(armorType),
            subArmorType = subArmorType?.let { code<ArmorType>(it) },
            terrains = terrains,
            maxDifficultyJp = maxDifficultyJp?.let { code<Difficulty>(it) },
            maxDifficultyGlobal = maxDifficultyGlobal?.let { code<Difficulty>(it) },
            attackType = attackType?.let { code<BossAttackType>(it) },
            attackTypeInsane = attackTypeInsane?.let { code<BossAttackType>(it) },
            battleSeconds = battleSeconds?.map { it!! }.orEmpty(),
        )

    private fun SeasonsRecord.toFacts(armorTypes: Map<ArmorType, Difficulty>) =
        SeasonFacts(
            key = seasonKey(region, content, externalId),
            seasonDisplay = seasonDisplay!!,
            bossKey = bossKey!!,
            terrain = code(terrain),
            startsAt = startsAt!!.toInstant(),
            endsAt = endsAt!!.toInstant(),
            armorTypes = armorTypes,
        )

    private fun seasonKey(
        region: String?,
        content: String?,
        externalId: Int?,
    ) = SeasonKey(code(region), code(content), externalId!!)
}

/** One row of one entity, as `base_data_corrections` names it. */
internal data class RowKey(
    val entity: BaseDataEntity,
    val key: String,
)

internal data class SeasonTerrain(
    val key: SeasonKey,
    val bossKey: String,
    val terrain: Terrain,
    val bossTerrains: List<Terrain>,
)

internal fun Instant.utc(): OffsetDateTime = atOffset(ZoneOffset.UTC)

/** A code read back from a column. The check constraints keep unknown codes out. */
internal inline fun <reified E> code(text: String?): E where E : Enum<E>, E : BaseDataCode =
    codeOf<E>(checkNotNull(text)) ?: error("unknown ${E::class.simpleName} code \"$text\" in the database")

/** Rows per enemy-table insert ([BaseDataTables.replaceEnemyStats]). */
private const val ROWS_PER_INSERT = 1000

/** PostgreSQL's limit of binds in one statement. */
private const val MAX_BINDS = 32_767
