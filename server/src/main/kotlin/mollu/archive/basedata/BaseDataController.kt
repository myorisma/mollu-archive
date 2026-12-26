package mollu.archive.basedata

import io.swagger.v3.oas.annotations.Parameter
import io.swagger.v3.oas.annotations.media.Schema
import io.swagger.v3.oas.annotations.responses.ApiResponse
import mollu.archive.assets.AssetPrefixes
import mollu.archive.assets.AssetTakedown
import mollu.archive.assets.AssetsProperties
import mollu.archive.basedata.images.PortraitBox
import mollu.archive.jooq.tables.references.BOSSES
import mollu.archive.jooq.tables.references.BOSS_HP_BARS
import mollu.archive.jooq.tables.references.BOSS_LOBBY_BACKGROUNDS
import mollu.archive.jooq.tables.references.BOSS_TERRAINS
import mollu.archive.jooq.tables.references.ENEMY_STATS
import mollu.archive.jooq.tables.references.RAID_ENEMIES
import mollu.archive.jooq.tables.references.RECRUITMENT_BANNERS
import mollu.archive.jooq.tables.references.RECRUITMENT_PERIODS
import mollu.archive.jooq.tables.references.SEASONS
import mollu.archive.jooq.tables.references.SEASON_ARMOR_TYPES
import mollu.archive.jooq.tables.references.STUDENTS
import mollu.archive.jooq.tables.references.STUDENT_ALIASES
import mollu.archive.jooq.tables.references.STUDENT_EX_TAGS
import mollu.archive.jooq.tables.references.STUDENT_KR_RELEASE_DATES
import mollu.archive.schedule.KST
import mollu.archive.schedule.openEnd
import mollu.archive.security.AuthClock
import mollu.archive.tactic.PortraitFace
import org.jooq.Condition
import org.jooq.DSLContext
import org.jooq.Field
import org.jooq.Record
import org.jooq.impl.DSL
import org.springframework.http.HttpStatus
import org.springframework.http.ProblemDetail
import org.springframework.transaction.annotation.Isolation
import org.springframework.transaction.annotation.Transactional
import org.springframework.web.ErrorResponseException
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PathVariable
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RequestParam
import org.springframework.web.bind.annotation.RestController
import org.springframework.web.server.ResponseStatusException
import tools.jackson.core.JacksonException
import java.time.LocalDate
import java.time.ZoneOffset
import io.swagger.v3.oas.annotations.media.Content as MediaContent

/**
 * The base data lists (plan step 3, section 6). Anyone may read them. Rows marked missing from
 * the source and rows entered by hand are included.
 */
@RestController
@RequestMapping("/api/v1")
class BaseDataController(
    private val dsl: DSLContext,
    private val assets: AssetsProperties,
    private val clock: AuthClock,
) {
    @GetMapping("/students")
    @ApiResponse(
        responseCode = "200",
        description = "Every student.",
        content = [MediaContent(schema = Schema(implementation = StudentListResponse::class))],
    )
    // Six statements (aliases, EX step tags, the pickup banners, the stored release dates, the takedown
    // flags, then students): one snapshot, as for the bosses below.
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    fun students(): StudentListResponse =
        studentItems(DSL.noCondition()).let { (rows, anyReleasedOn) ->
            StudentListResponse(rows.map { it.item }, anyReleasedOn)
        }

    @GetMapping("/students/{id}")
    @ApiResponse(
        responseCode = "200",
        description = "One student: the list item plus the full-body picture, the short aliases and the detail blocks.",
        content = [MediaContent(schema = Schema(implementation = StudentDetailResponse::class))],
    )
    @ApiResponse(
        responseCode = "404",
        description = "`code`: `studentNotFound`.",
        content = [
            MediaContent(
                mediaType = "application/problem+json",
                schema = Schema(implementation = ProblemDetail::class),
            ),
        ],
    )
    // The list item's statements plus the short aliases: one snapshot, as the list.
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    fun student(
        @PathVariable id: Int,
    ): StudentDetailResponse {
        val row =
            studentItems(STUDENTS.ID.eq(id)).first.singleOrNull()
                ?: throw ErrorResponseException(
                    HttpStatus.NOT_FOUND,
                    ProblemDetail.forStatusAndDetail(HttpStatus.NOT_FOUND, "There is no such student.").apply {
                        setProperty("code", "studentNotFound")
                    },
                    null,
                )
        // Enabled aliases without a space, by source file, rule, schaledb, then Korean order (spec 8).
        val shortAliases =
            dsl
                .select(STUDENT_ALIASES.ALIAS, STUDENT_ALIASES.SOURCE)
                .from(STUDENT_ALIASES)
                .where(STUDENT_ALIASES.STUDENT_ID.eq(id), STUDENT_ALIASES.ENABLED.isTrue)
                .fetch()
                .filter { " " !in it.value1()!! }
                .sortedWith(compareBy({ SHORT_ALIAS_SOURCES.indexOf(it.value2()) }, { it.value1()!! }))
                .map { it.value1()!! }
        // The detail-only columns, read for this student alone (the list never reads them).
        val r =
            dsl
                .select(STUDENTS.CLUB, STUDENTS.FAVOR_ALTS, STUDENTS.DETAIL, STUDENTS.FAMILY_NAME)
                .from(STUDENTS)
                .where(STUDENTS.ID.eq(id))
                .fetchSingle()
        val stored =
            r.value3()?.let {
                try {
                    StudentDetailJson.read(it.data())
                } catch (_: JacksonException) {
                    null
                }
            }
        val blocks =
            StudentDetailBlocks(
                dsl,
                assets,
            ).of(id, row.item.school, row.item.weaponType, stored, BaseDataTables(dsl).gameTextHidden())
        // The costumes in SchaleDB's order, made like the list item; an id we do not list is left out.
        val altIds = r.value2().orEmpty().filterNotNull()
        val alts =
            if (altIds.isEmpty()) {
                emptyMap()
            } else {
                dsl
                    .select(STUDENTS.ID, STUDENTS.NAME, STUDENTS.IMAGE_KEY)
                    .from(STUDENTS)
                    .where(STUDENTS.ID.`in`(altIds))
                    .fetch()
                    .associate {
                        it.value1()!! to
                            StudentAltResponse(it.value1()!!, it.value2()!!, assets.urlOf(it.value3()))
                    }
            }
        return StudentDetailResponse(
            student = row.item,
            portraitUrl = row.portraitUrl,
            portraitBox = row.portraitBox,
            shortAliases = shortAliases,
            schoolEmblemUrl = blocks.schoolEmblemUrl,
            club = r.value1(),
            clubName = stored?.clubName,
            familyName = r.value4(),
            profile = blocks.profile,
            alts = altIds.mapNotNull { alts[it] },
            stats = blocks.stats,
            weapon = blocks.weapon,
            equipment = blocks.equipment,
            gear = blocks.gear,
            skills = blocks.skills,
            favoriteGifts = blocks.favoriteGifts,
        )
    }

    /**
     * The list items that match [where], by ID, with each one's full-body picture (one mapping for
     * GET /students and GET /students/{id}, Step 12 plan 3.1), and whether any student has a
     * release date. Six statements (aliases, EX step tags, the pickup banners, the stored release
     * dates, the takedown flags, then students); the caller holds one snapshot.
     */
    private fun studentItems(where: Condition): Pair<List<StudentRow>, Boolean> {
        val aliases =
            dsl
                .select(STUDENT_ALIASES.STUDENT_ID, STUDENT_ALIASES.ALIAS)
                .from(STUDENT_ALIASES)
                .where(STUDENT_ALIASES.ENABLED.isTrue)
                .orderBy(STUDENT_ALIASES.ALIAS.asc())
                .fetch()
                .groupBy({ it.value1()!! }, { it.value2()!! })
        val exTags = dsl.exTags(STUDENT_EX_TAGS.ENABLED.isTrue).groupBy({ it.studentId }, { it.tag })
        val releasedOn = mutableMapOf<Int, LocalDate>()
        dsl
            .select(
                RECRUITMENT_BANNERS.PICKUP_STUDENT_ID,
                RECRUITMENT_BANNERS.SECOND_PICKUP_STUDENT_ID,
                RECRUITMENT_PERIODS.STARTS_AT,
            ).from(RECRUITMENT_BANNERS)
            .join(RECRUITMENT_PERIODS)
            .on(RECRUITMENT_PERIODS.ID.eq(RECRUITMENT_BANNERS.PERIOD_ID))
            // A pickup that has happened: a 미래시 banner is no release yet.
            .where(RECRUITMENT_PERIODS.STARTS_AT.le(clock.now().atOffset(ZoneOffset.UTC)))
            .fetch()
            .forEach { r ->
                val day = r.value3()!!.atZoneSameInstant(KST).toLocalDate()
                listOfNotNull(r.value1(), r.value2()).forEach { releasedOn.merge(it, day, ::minOf) }
            }
        // A stored Korean release date wins over the first pickup (spec 8).
        dsl.selectFrom(STUDENT_KR_RELEASE_DATES).fetch().forEach { releasedOn[it.studentId!!] = it.releasedOn!! }
        // The upper-body picture as GET /home and GET /forecast send it, and the full-body one: hidden
        // by a takedown flag.
        val takenDown =
            AssetTakedown.takenDownOf(dsl, listOf(AssetPrefixes.STUDENT_COLLECTION, AssetPrefixes.STUDENT_PORTRAIT))

        fun shown(
            key: String?,
            prefix: String,
        ) = if (prefix in takenDown) null else assets.urlOf(key)
        return dsl
            .select(LIST_FIELDS)
            .from(STUDENTS)
            .where(where)
            .orderBy(STUDENTS.ID.asc())
            .fetch()
            .into(STUDENTS)
            .map { r ->
                StudentRow(
                    StudentResponse(
                        id = r.id!!,
                        name = r.name!!,
                        role = code(r.role),
                        attackType = code(r.attackType),
                        defenseType = code(r.defenseType),
                        tacticRole = r.tacticRole?.let { code<TacticRole>(it) },
                        releasedJp = r.releasedJp!!,
                        releasedGlobal = r.releasedGlobal!!,
                        imageUrl = assets.urlOf(r.imageKey),
                        collectionUrl = shown(r.collectionKey, AssetPrefixes.STUDENT_COLLECTION),
                        formNo = r.formNo?.toInt(),
                        hasUniqueItem = r.hasUniqueItem!!,
                        linkedStudentId = r.linkedStudentId,
                        aliases = aliases[r.id].orEmpty(),
                        exTags = exTags[r.id].orEmpty(),
                        position = r.position?.let { code<Position>(it) },
                        releasedOn = releasedOn[r.id],
                        starGrade = r.starGrade?.toInt(),
                        school = r.school,
                        weaponType = r.weaponType,
                        terrain = terrainOf(r.streetAdaptation, r.outdoorAdaptation, r.indoorAdaptation),
                        recruitKind = r.recruitKind?.let { code<RecruitKind>(it) },
                    ),
                    portraitUrl = shown(r.portraitKey, AssetPrefixes.STUDENT_PORTRAIT),
                    // The box only goes with its picture.
                    portraitBox =
                        PortraitBox
                            .ofColumn(r.portraitBox)
                            .takeIf { shown(r.portraitKey, AssetPrefixes.STUDENT_PORTRAIT) != null },
                )
            } to releasedOn.isNotEmpty()
    }

    @GetMapping("/bosses")
    @ApiResponse(
        responseCode = "200",
        description = "Every boss.",
        content = [MediaContent(schema = Schema(implementation = BossListResponse::class))],
    )
    // Several statements (terrains, the takedown flags, lobby backgrounds, stats, then bosses): one snapshot, so
    // an import that commits in between cannot pair a boss with the wrong terrains. Read-only
    // REPEATABLE READ never fails to serialize.
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    fun bosses(): BossListResponse {
        val terrains =
            dsl
                .selectFrom(BOSS_TERRAINS)
                .fetch()
                .groupBy({ it.bossKey!! }, { code<Terrain>(it.terrain) })
        // A takedown flag on a prefix hides every picture under it (step 11e), as GET /icons does per kind.
        val takenDown =
            AssetTakedown.takenDownOf(
                dsl,
                listOf(AssetPrefixes.BOSS_BANNER, AssetPrefixes.BOSS_INSANE, AssetPrefixes.BOSS_LOBBY_BG),
            )

        fun shown(
            key: String?,
            rowTakenDown: Boolean,
            prefix: String,
        ) = if (rowTakenDown || prefix in takenDown) null else assets.urlOf(key)
        val lobbyBackgrounds =
            dsl
                .selectFrom(BOSS_LOBBY_BACKGROUNDS)
                .orderBy(BOSS_LOBBY_BACKGROUNDS.BOSS_KEY, BOSS_LOBBY_BACKGROUNDS.TERRAIN)
                .fetch()
                .mapNotNull { r ->
                    shown(r.storageKey, r.takenDown!!, AssetPrefixes.BOSS_LOBBY_BG)?.let {
                        r.bossKey!! to BossLobbyBackground(code(r.terrain), it)
                    }
                }.groupBy({ it.first }, { it.second })
        val stats = bossStats()
        return BossListResponse(
            dsl
                .selectFrom(BOSSES)
                .orderBy(BOSSES.EXTERNAL_ID.asc().nullsLast(), BOSSES.KEY.asc())
                .fetch()
                .map { r ->
                    BossResponse(
                        key = r.key!!,
                        name = r.name!!,
                        supportsTotalAssault = r.supportsTotalAssault!!,
                        supportsGrandAssault = r.supportsGrandAssault!!,
                        armorType = code(r.armorType),
                        subArmorType = r.subArmorType?.let { code<ArmorType>(it) },
                        terrains = terrains[r.key].orEmpty().sorted(),
                        maxDifficultyJp = r.maxDifficultyJp?.let { code<Difficulty>(it) },
                        maxDifficultyGlobal = r.maxDifficultyGlobal?.let { code<Difficulty>(it) },
                        attackType = r.attackType?.let { code<BossAttackType>(it) },
                        attackTypeInsane = r.attackTypeInsane?.let { code<BossAttackType>(it) },
                        battleSeconds = r.battleSeconds?.map { it!! }.orEmpty(),
                        bannerUrl = shown(r.bannerKey, r.bannerTakenDown!!, AssetPrefixes.BOSS_BANNER),
                        bannerFace = PortraitFace.of(r.bannerFaceX, r.bannerFaceY, r.bannerScale),
                        insaneUrl = shown(r.insaneKey, r.insaneTakenDown!!, AssetPrefixes.BOSS_INSANE),
                        insaneFace = PortraitFace.of(r.insaneFaceX, r.insaneFaceY, r.insaneScale),
                        lobbyBackgrounds = lobbyBackgrounds[r.key].orEmpty(),
                        stats = stats[r.externalId].orEmpty(),
                    )
                },
        )
    }

    @GetMapping("/seasons")
    @ApiResponse(
        responseCode = "200",
        description = "The merged seasons that match every given filter, each once (spec 5 \"시즌\").",
        content = [MediaContent(schema = Schema(implementation = SeasonListResponse::class))],
    )
    @ApiResponse(
        responseCode = "400",
        description = "`content` is not one of the codes.",
        content = [
            MediaContent(
                mediaType = "application/problem+json",
                schema = Schema(implementation = ProblemDetail::class),
            ),
        ],
    )
    // Armor types, then seasons: one snapshot, as in bosses().
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    fun seasons(
        @Parameter(schema = Schema(allowableValues = ["total_assault", "grand_assault"]))
        @RequestParam(required = false)
        content: String?,
        @Parameter(description = "A boss key. An unknown key gives an empty list.")
        @RequestParam(required = false)
        boss: String?,
    ): SeasonListResponse {
        // The rows that represent a merged season: every row but a global one with a partner.
        var filter: Condition = SEASONS.JP_SEASON_ID.isNull
        content?.let { filter = filter.and(SEASONS.CONTENT.eq(parse("content", it, Content::fromCode).code)) }
        boss?.let { filter = filter.and(SEASONS.BOSS_KEY.eq(it)) }

        val armorTypes =
            dsl
                .selectFrom(SEASON_ARMOR_TYPES)
                .where(SEASON_ARMOR_TYPES.SEASON_ID.`in`(DSL.select(SEASONS.ID).from(SEASONS).where(filter)))
                .fetch()
                .groupBy({ it.seasonId!! }, { code<ArmorType>(it.armorType) to code<Difficulty>(it.openDifficulty) })
        return SeasonListResponse(
            dsl
                .select(
                    *SEASONS.fields(),
                    GLOBAL_PARTNER.SEASON_DISPLAY,
                    GLOBAL_PARTNER.STARTS_AT,
                    GLOBAL_PARTNER.ENDS_AT,
                ).from(SEASONS)
                // The global row that points at a Japanese one; at most one does.
                .leftJoin(GLOBAL_PARTNER)
                .on(GLOBAL_PARTNER.JP_SEASON_ID.eq(SEASONS.ID))
                .where(filter)
                .orderBy(SEASONS.STARTS_AT.desc(), SEASONS.ID.desc())
                .fetch()
                .map { row ->
                    val r = row.into(SEASONS)
                    val own =
                        SeasonRunResponse(r.seasonDisplay!!, r.startsAt!!.toInstant(), openEnd(r.endsAt!!.toInstant()))
                    val partner =
                        row.get(GLOBAL_PARTNER.SEASON_DISPLAY)?.let {
                            SeasonRunResponse(
                                it,
                                row.get(GLOBAL_PARTNER.STARTS_AT)!!.toInstant(),
                                openEnd(row.get(GLOBAL_PARTNER.ENDS_AT)!!.toInstant()),
                            )
                        }
                    val japanese = code<Region>(r.region) == Region.JP
                    SeasonResponse(
                        id = r.id!!,
                        content = code(r.content),
                        jp = if (japanese) own else null,
                        global = if (japanese) partner else own,
                        bossKey = r.bossKey!!,
                        terrain = code(r.terrain),
                        armorTypes =
                            armorTypes[r.id]
                                .orEmpty()
                                .sortedBy { it.first }
                                .map { (armorType, difficulty) -> SeasonArmorTypeResponse(armorType, difficulty) },
                    )
                },
        )
    }

    private fun <E : BaseDataCode> parse(
        name: String,
        value: String,
        fromCode: (String) -> E?,
    ): E = fromCode(value) ?: throw ResponseStatusException(HttpStatus.BAD_REQUEST, "Unknown $name \"$value\".")

    /**
     * By `raid_enemies.raid_id` (`bosses.external_id`), the rows of each difficulty's Boss rank enemies.
     * A name only where the boss has several on some difficulty and the names are not taken down
     * (spec 11.1 "Exception: enemy names"); 체력 줄 수 per [bossHpBars].
     */
    private fun bossStats(): Map<Int, List<BossDifficultyStats>> {
        val r = RAID_ENEMIES
        val e = ENEMY_STATS
        val b = BOSS_HP_BARS
        val namesHidden = BaseDataTables(dsl).enemyNamesHidden()
        // A difficulty that lists an enemy we have no stats for: its enemies[] shift, so typed counts
        // (keyed by index) would land on the wrong enemy. They are left out there.
        val unreadable =
            dsl
                .select(r.RAID_ID, r.DIFFICULTY)
                .from(r)
                .leftJoin(e)
                .on(e.ENEMY_ID.eq(r.ENEMY_ID))
                .where(e.ENEMY_ID.isNull)
                .fetchSet { it[r.RAID_ID]!! to it[r.DIFFICULTY]!!.toInt() }
        val typedBars =
            dsl.selectFrom(b).fetch().associate {
                Triple(it.bossKey!!, it.difficulty!!.toInt(), it.part!!.toInt()) to it.bars!!
            }
        return dsl
            .select(r.RAID_ID, r.DIFFICULTY, r.TERRAIN, BOSSES.KEY)
            .select(*e.fields())
            .from(r)
            .join(e)
            .on(e.ENEMY_ID.eq(r.ENEMY_ID))
            .join(BOSSES)
            .on(BOSSES.EXTERNAL_ID.eq(r.RAID_ID))
            .where(e.RANK.eq(BOSS_RANK))
            .orderBy(r.RAID_ID, r.DIFFICULTY, r.POSITION)
            .fetch()
            .groupBy { it[r.RAID_ID]!! }
            .mapValues { (_, rows) ->
                val byDifficulty = rows.groupBy { it[r.DIFFICULTY]!!.toInt() }
                // Alternatives by terrain (페로로지라 INSANE) do not count: their names are not shown (spec 11.1).
                val named =
                    !namesHidden && byDifficulty.values.any { list -> list.count { it[r.TERRAIN] == null } > 1 }
                byDifficulty.mapNotNull { (index, enemies) ->
                    val difficulty = Difficulty.fromSchaleDb(index) ?: return@mapNotNull null
                    val level = BOSS_LEVELS[difficulty.ordinal]
                    val typedHere = (enemies.first()[r.RAID_ID]!! to index) !in unreadable

                    // Linear from level 1 to 100, rounded up. Raid bosses today have the same value at both,
                    // except healing power: 14 have 100 at level 1 and 10,000 at level 100.
                    fun at(
                        lv1: Field<Long?>,
                        lv100: Field<Long?>,
                        row: Record,
                    ) = row[lv1]!! + Math.ceilDiv((row[lv100]!! - row[lv1]!!) * (level - 1), 99L)
                    BossDifficultyStats(
                        difficulty = difficulty,
                        level = level,
                        enemies =
                            enemies.mapIndexed { part, row ->
                                val hp = at(e.HP_LV1, e.HP_LV100, row)
                                val key = row[BOSSES.KEY]!!
                                BossEnemyStats(
                                    name = if (named) row[e.NAME] else null,
                                    terrain = row[r.TERRAIN]?.let(Terrain::fromCode),
                                    hp = hp,
                                    attack = at(e.ATTACK_LV1, e.ATTACK_LV100, row),
                                    defense = at(e.DEFENSE_LV1, e.DEFENSE_LV100, row),
                                    hpBars =
                                        bossHpBars(
                                            typedBars[Triple(key, index, part)].takeIf { typedHere },
                                            key,
                                            difficulty,
                                            hp,
                                        ),
                                    details = details(row, ::at),
                                )
                            },
                    )
                }
            }
    }

    /** All null: a row from before V81, until the next import. */
    private fun details(
        row: Record,
        at: (Field<Long?>, Field<Long?>, Record) -> Long,
    ): BossEnemyDetails? {
        val e = ENEMY_STATS
        if (row[e.GROGGY_TIME] == null) return null
        return BossEnemyDetails(
            healPower = at(e.HEAL_POWER_LV1, e.HEAL_POWER_LV100, row),
            defensePenetration = at(e.DEFENSE_PENETRATION_LV1, e.DEFENSE_PENETRATION_LV100, row),
            accuracy = row[e.ACCURACY]!!,
            dodge = row[e.DODGE]!!,
            critical = row[e.CRITICAL]!!,
            criticalResist = row[e.CRITICAL_RESIST]!!,
            criticalDamageRate = row[e.CRITICAL_DAMAGE_RATE]!!,
            criticalDamageResistRate = row[e.CRITICAL_DAMAGE_RESIST_RATE]!!,
            stability = row[e.STABILITY]!!,
            range = row[e.ATTACK_RANGE]!!,
            damagedRatio = row[e.DAMAGED_RATIO]!!,
            oppressionPower = row[e.OPPRESSION_POWER]!!,
            oppressionResist = row[e.OPPRESSION_RESIST]!!,
            groggyGauge = row[e.GROGGY_GAUGE]!!,
            groggyTime = row[e.GROGGY_TIME]!!,
        )
    }

    private class StudentRow(
        val item: StudentResponse,
        val portraitUrl: String?,
        val portraitBox: PortraitBox?,
    )

    /** The three aptitudes, or null unless all three are known. */
    private fun terrainOf(
        street: Short?,
        outdoor: Short?,
        indoor: Short?,
    ): TerrainAptitudes? {
        fun of(n: Short?) = n?.let { TerrainAptitude.fromSchaleDb(it.toInt()) }
        return TerrainAptitudes(of(street) ?: return null, of(outdoor) ?: return null, of(indoor) ?: return null)
    }

    private companion object {
        /** `enemy_stats.rank` of a raid's boss; summons and parts have others. */
        const val BOSS_RANK = "Boss"

        /** The boss level per difficulty, NORMAL to LUNATIC: not in SchaleDB's data (spec 11.2). */
        val BOSS_LEVELS = listOf(17, 25, 35, 50, 70, 80, 90, 90)

        /** The order of [StudentDetailResponse.shortAliases] by source (spec 8). */
        val SHORT_ALIAS_SOURCES = listOf("file", "rule", "schaledb")

        /** Every `students` column but the detail-only ones, which can be kilobytes per row. */
        val LIST_FIELDS = STUDENTS.fields().filter { it != STUDENTS.DETAIL && it != STUDENTS.FAVOR_ALTS }

        /** A global season row, as the partner of the Japanese row it points at. */
        val GLOBAL_PARTNER = SEASONS.`as`("global_partner")
    }
}

/** One HP bar on TORMENT and LUNATIC (boss info plan 5, user 2026-12-26). */
private const val HP_PER_BAR = 200_000L

/** Bosses that count per phase or part, not shown worked out until checked (boss info plan 5). */
private val HP_BARS_UNCHECKED =
    setOf(
        "yesod" to Difficulty.TORMENT,
        "shirokuro" to Difficulty.TORMENT,
        "kaiten" to Difficulty.TORMENT,
        "kaiten" to Difficulty.LUNATIC,
    )

/**
 * 체력 줄 수 (boss info plan 5): a typed count wins; else TORMENT and LUNATIC are worked out as
 * HP ÷ 200,000 when it divides with nothing left, but not for the rows [HP_BARS_UNCHECKED] holds.
 */
internal fun bossHpBars(
    typed: Int?,
    key: String,
    difficulty: Difficulty,
    hp: Long,
): BossHpBars? {
    if (typed != null) return BossHpBars(typed.toLong(), HpBarSource.TYPED)
    if (difficulty != Difficulty.TORMENT && difficulty != Difficulty.LUNATIC) return null
    if (key to difficulty in HP_BARS_UNCHECKED || hp % HP_PER_BAR != 0L) return null
    return BossHpBars(hp / HP_PER_BAR, HpBarSource.COMPUTED)
}
