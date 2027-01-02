package mollu.archive.schedule

import io.swagger.v3.oas.annotations.media.Schema
import io.swagger.v3.oas.annotations.responses.ApiResponse
import mollu.archive.assets.AssetPrefixes
import mollu.archive.assets.AssetTakedown
import mollu.archive.assets.AssetsProperties
import mollu.archive.assets.EventPictureKind
import mollu.archive.assets.RaidPictureKind
import mollu.archive.basedata.ArmorType
import mollu.archive.basedata.BossArtFile
import mollu.archive.basedata.BossArtFileException
import mollu.archive.basedata.BossAttackType
import mollu.archive.basedata.ImportProperties
import mollu.archive.basedata.MultiFloorRaidFace
import mollu.archive.basedata.RecruitKind
import mollu.archive.basedata.Terrain
import mollu.archive.basedata.schaledb.DrillRules
import mollu.archive.jooq.tables.references.BOSSES
import mollu.archive.jooq.tables.references.BOSS_LOBBY_BACKGROUNDS
import mollu.archive.jooq.tables.references.EVENT_PICTURES
import mollu.archive.jooq.tables.references.RAID_PICTURES
import mollu.archive.jooq.tables.references.STUDENTS
import mollu.archive.jooq.tables.references.TIME_ATTACK_RULES
import mollu.archive.tactic.PortraitFace
import org.jooq.DSLContext
import org.slf4j.LoggerFactory
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Isolation
import org.springframework.transaction.annotation.Transactional
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RestController
import java.time.Instant
import io.swagger.v3.oas.annotations.media.Content as MediaContent

/** `GET /api/v1/forecast` (spec 8): the 미래시. Anyone may read it, signed in or not. */
@RestController
@RequestMapping("/api/v1")
class ForecastController(
    private val forecasts: ForecastService,
) {
    @GetMapping("/forecast")
    @ApiResponse(
        responseCode = "200",
        description = "What is open in Korea now and what comes next, grouped at request time in KST.",
        content = [MediaContent(schema = Schema(implementation = ForecastResponse::class))],
    )
    fun forecast(): ForecastResponse = forecasts.forecast(Instant.now())
}

/** Reads the schedule, works the forecast out ([ForecastCalculator]) and adds names and pictures. */
@Service
class ForecastService(
    private val dsl: DSLContext,
    private val assets: AssetsProperties,
    private val importProperties: ImportProperties,
) {
    private val log = LoggerFactory.getLogger(javaClass)

    /**
     * The 제약해제결전 face points of the boss art file (design standard 52.3), read once: the file
     * ships with the app. A file that does not read gives none (50, 50, 1) and an ERROR line; the
     * import fails on it as well.
     */
    internal val multiFloorRaidFaces: Map<String, MultiFloorRaidFace> by lazy {
        try {
            BossArtFile.readMultiFloorRaids(importProperties.bossArt)
        } catch (e: BossArtFileException) {
            log.error("미래시: the 제약해제결전 face points are not used: {}", e.message)
            emptyMap()
        }
    }

    // Many statements: one snapshot, so an import that commits in between cannot mix two days.
    // Read-only REPEATABLE READ never fails to serialize.
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    fun forecast(now: Instant): ForecastResponse = forecastWithPairs(now).first

    /** The answer with the result it was made from, whose pairs 모집 추천 reads (recruitment guide plan 5). */
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    fun forecastWithPairs(now: Instant): Pair<ForecastResponse, ForecastResult> {
        val source = ForecastSource(dsl)
        val result = ForecastCalculator(source.read(now)).calculate()
        val pictures = Pictures(source.eventNames())
        val response =
            ForecastResponse(
                lastImportAt = source.lastImportAt(),
                collectingSince = result.collectingSince,
                hiddenKinds = result.hiddenKinds,
                items = result.items.map { pictures.item(it) },
            )
        return response to result
    }

    /** Names and picture addresses for the response, each table read once. */
    private inner class Pictures(
        private val eventNames: Map<Int, String?>,
    ) {
        private val takenDown =
            AssetTakedown.takenDownOf(
                dsl,
                listOf(
                    AssetPrefixes.STUDENT_ICON,
                    AssetPrefixes.STUDENT_COLLECTION,
                    AssetPrefixes.BOSS_BANNER,
                    AssetPrefixes.BOSS_LOBBY_BG,
                ) +
                    EventPictureKind.entries.map { it.prefix } + RaidPictureKind.entries.map { it.prefix },
            )

        /** `(kind, name)` to the storage key, for the rows not taken down. */
        private val raidPictures =
            dsl
                .select(RAID_PICTURES.KIND, RAID_PICTURES.NAME, RAID_PICTURES.STORAGE_KEY)
                .from(RAID_PICTURES)
                .where(RAID_PICTURES.TAKEN_DOWN.isFalse.and(RAID_PICTURES.STORAGE_KEY.isNotNull))
                .fetch()
                .associate { (it.value1()!! to it.value2()!!) to it.value3()!! }

        /** Drill ID to its rules (spec 6.2 `time_attack_rules`); a row that does not read has none. */
        private val drillRules =
            dsl
                .select(TIME_ATTACK_RULES.TIME_ATTACK_ID, TIME_ATTACK_RULES.RULES)
                .from(TIME_ATTACK_RULES)
                .fetch()
                .associate { it.value1()!! to DrillRules.read(it.value2()!!.data()).orEmpty() }

        private val students =
            dsl
                .select(STUDENTS.ID, STUDENTS.NAME, STUDENTS.IMAGE_KEY, STUDENTS.COLLECTION_KEY, STUDENTS.RECRUIT_KIND)
                .from(STUDENTS)
                .fetch()
                .associateBy { it.value1()!! }

        private val bosses =
            dsl
                .select(
                    BOSSES.KEY,
                    BOSSES.NAME,
                    BOSSES.BANNER_KEY,
                    BOSSES.BANNER_TAKEN_DOWN,
                    BOSSES.BANNER_FACE_X,
                    BOSSES.BANNER_FACE_Y,
                    BOSSES.BANNER_SCALE,
                    BOSSES.ARMOR_TYPE,
                    BOSSES.SUB_ARMOR_TYPE,
                    BOSSES.ATTACK_TYPE_INSANE,
                ).from(BOSSES)
                .fetch()
                .associateBy { it.value1()!! }

        /** `(boss key, terrain code)` to the storage key, for the rows not taken down. */
        private val lobbyBackgrounds =
            dsl
                .select(
                    BOSS_LOBBY_BACKGROUNDS.BOSS_KEY,
                    BOSS_LOBBY_BACKGROUNDS.TERRAIN,
                    BOSS_LOBBY_BACKGROUNDS.STORAGE_KEY,
                ).from(BOSS_LOBBY_BACKGROUNDS)
                .where(BOSS_LOBBY_BACKGROUNDS.TAKEN_DOWN.isFalse.and(BOSS_LOBBY_BACKGROUNDS.STORAGE_KEY.isNotNull))
                .fetch()
                .associate { (it.value1()!! to it.value2()!!) to it.value3()!! }

        /** `(event ID, kind)` to the storage key, for the rows not taken down. */
        private val eventPictures =
            dsl
                .select(EVENT_PICTURES.EVENT_ID, EVENT_PICTURES.KIND, EVENT_PICTURES.STORAGE_KEY)
                .from(EVENT_PICTURES)
                .where(EVENT_PICTURES.TAKEN_DOWN.isFalse.and(EVENT_PICTURES.STORAGE_KEY.isNotNull))
                .fetch()
                .associate { (it.value1()!! to it.value2()!!) to it.value3()!! }

        fun item(item: ForecastItem): ForecastItemResponse {
            val details = item.details
            return ForecastItemResponse(
                group = item.group,
                state = item.state,
                kind = item.kind,
                startsAt = item.span?.start,
                endsAt = item.span?.end,
                afterMaintenance = item.afterMaintenance,
                jpStartsAt = item.jpStart,
                late = item.late,
                event = (details as? EventDetails)?.let { event(it) },
                assault =
                    when (details) {
                        is TotalAssaultDetails -> {
                            // A Total Assault boss is hit by its armor type and its sub armor type, if any.
                            val boss = bosses[details.bossKey]
                            val armorTypes =
                                listOfNotNull(
                                    boss?.value8(),
                                    boss?.value9(),
                                ).mapNotNull { ArmorType.fromCode(it) }.distinct()
                            assault(details.bossKey, details.terrain, armorTypes, item.season)
                        }

                        is GrandAssaultDetails -> {
                            assault(details.bossKey, details.terrain, details.armorTypes, item.season)
                        }

                        else -> {
                            null
                        }
                    },
                timeAttack = (details as? TimeAttackDetails)?.let { timeAttack(it, item.season) },
                multiFloorRaid =
                    (details as? MultiFloorRaidDetails)?.let {
                        val portrait = it.bossKey?.let { key -> raidPicture(RaidPictureKind.MULTI_FLOOR_RAID, key) }
                        val face = it.bossKey?.let { key -> multiFloorRaidFaces[key] }
                        ForecastMultiFloorRaidResponse(
                            multiFloorRaidId = it.multiFloorRaidId,
                            bossName = it.bossName,
                            bossKey = it.bossKey,
                            terrain = it.terrain,
                            armorTypes = it.armorTypes,
                            portraitUrl = portrait,
                            lobbyBgUrl = raidPicture(RaidPictureKind.MULTI_FLOOR_RAID, RaidPictureKind.LOBBY_BG),
                            portraitFace =
                                if (portrait == null || face == null) {
                                    PortraitFace.CENTER
                                } else {
                                    PortraitFace(face.x, face.y, face.scale.toDouble())
                                },
                            season = item.season,
                            attackType = it.attackType,
                        )
                    },
                mainStory =
                    (details as? MainStoryDetails)?.let {
                        ForecastMainStoryResponse(
                            it.part,
                            it.volume,
                            it.chapter,
                            it.half,
                            it.chapterTitle,
                            it.volumeOriginal,
                            it.chapterTitleOriginal,
                        )
                    },
                label = (details as? OtherDetails)?.label,
                students = item.students.map { student(it) },
                pickups =
                    item.pickups.map { p ->
                        ForecastPickupResponse(
                            state = p.state,
                            startsAt = p.span.start,
                            endsAt = p.span.end,
                            afterMaintenance = p.afterMaintenance,
                            jpStartsAt = p.jpStart,
                            late = p.late,
                            students = p.students.map { student(it) },
                        )
                    },
                startsBy = item.startsBy,
                timeAttacks = item.timeAttacks.map { timeAttack(it, null) },
                welfareStudents = item.welfareStudents.map { student(it) },
                tacticalChallenge =
                    (details as? TacticalChallengeDetails)?.let {
                        tacticalChallenge(
                            it,
                            item.endForecast,
                        )
                    },
                sourceUrl = item.sourceUrl,
                recollect = (details as? RecollectDetails)?.let { ForecastRecollectResponse(it.mode) },
            )
        }

        /** Design standard 52.6: the map of the key, else the hidden map, else the lobby tile. */
        private fun tacticalChallenge(
            details: TacticalChallengeDetails,
            endForecast: Boolean,
        ) = ForecastTacticalChallengeResponse(
            season = details.season,
            mapKey = details.mapKey,
            terrain = details.seasonTerrain,
            mapUrl =
                listOfNotNull(
                    details.mapKey?.lowercase(),
                    RaidPictureKind.ARENA_OBSCURED,
                    RaidPictureKind.ARENA_TILE,
                ).firstNotNullOfOrNull { raidPicture(RaidPictureKind.ARENA_MAP, it) },
            endForecast = endForecast,
        )

        private fun raidPicture(
            kind: RaidPictureKind,
            name: String,
        ): String? = if (kind.prefix in takenDown) null else assets.urlOf(raidPictures[kind.value to name])

        private fun assault(
            bossKey: String,
            terrain: Terrain,
            armorTypes: List<ArmorType>,
            season: Int?,
        ): ForecastAssaultResponse {
            val pictures = pictures(bossKey, terrain)
            return ForecastAssaultResponse(
                bossKey = bossKey,
                bossName = bosses[bossKey]?.value2(),
                terrain = terrain,
                armorTypes = armorTypes,
                portraitUrl = pictures.portraitUrl,
                lobbyBgUrl = pictures.lobbyBgUrl,
                portraitFace = pictures.portraitFace,
                season = season,
                attackType = bosses[bossKey]?.value10()?.let { BossAttackType.fromCode(it) },
            )
        }

        /**
         * A boss row's pictures (design standard 43.5 item 2): the banner with its face point, and
         * the lobby background of [terrain]; null where missing or taken down.
         */
        private fun pictures(
            bossKey: String?,
            terrain: Terrain,
        ): BossPictures {
            val boss = bossKey?.let { bosses[it] }
            val bannerDown = boss?.value4() == true || AssetPrefixes.BOSS_BANNER in takenDown
            val portrait = if (bannerDown) null else assets.urlOf(boss?.value3())
            val background = bossKey?.let { lobbyBackgrounds[it to terrain.code] }
            return BossPictures(
                portraitUrl = portrait,
                lobbyBgUrl = if (AssetPrefixes.BOSS_LOBBY_BG in takenDown) null else assets.urlOf(background),
                portraitFace =
                    if (portrait == null) {
                        PortraitFace.CENTER
                    } else {
                        PortraitFace.of(boss?.value5(), boss?.value6(), boss?.value7())
                    },
            )
        }

        private fun timeAttack(
            it: TimeAttackDetails,
            season: Int?,
        ) = ForecastTimeAttackResponse(
            it.timeAttackId,
            it.dungeonType,
            it.terrain,
            it.armorTypes,
            season = season,
            artUrl = raidPicture(RaidPictureKind.DRILL_ENEMY, it.dungeonType.code),
            groundUrl = raidPicture(RaidPictureKind.DRILL_ENEMY, RaidPictureKind.DRILL_GROUND),
            rules =
                it.timeAttackId?.let { id -> drillRules[id] }.orEmpty().map { rule ->
                    ForecastDrillRuleResponse(rule.name, raidPicture(RaidPictureKind.TIMEATTACK_RULE, rule.icon))
                },
            attackType = it.attackType,
        )

        private fun event(details: EventDetails): ForecastEventResponse {
            // A rerun's own ID (10000 + the event ID) was turned into the event ID when read
            // (ForecastSource), so the ID here is the one game_events and event_pictures use.
            val id = details.eventId
            return ForecastEventResponse(
                eventId = id,
                runType = details.runType,
                name = id?.let { eventNames[it] },
                bannerUrl = id?.let { picture(it, EventPictureKind.BANNER) },
                enterUrl = id?.let { picture(it, EventPictureKind.ENTER) },
                mainUrl = id?.let { picture(it, EventPictureKind.MAIN) },
                logoUrl = id?.let { picture(it, EventPictureKind.LOGO) },
                keyArtUrl = id?.let { picture(it, EventPictureKind.KEY_ART) },
            )
        }

        private fun picture(
            eventId: Int,
            kind: EventPictureKind,
        ): String? = if (kind.prefix in takenDown) null else assets.urlOf(eventPictures[eventId to kind.value])

        private fun student(student: PickupStudent): ForecastStudentResponse {
            val row = students[student.studentId]
            return ForecastStudentResponse(
                id = student.studentId,
                name = row?.value2(),
                runType = student.runType,
                collectionUrl =
                    if (AssetPrefixes.STUDENT_COLLECTION in takenDown) null else assets.urlOf(row?.value4()),
                imageUrl = if (AssetPrefixes.STUDENT_ICON in takenDown) null else assets.urlOf(row?.value3()),
                kind = row?.value5()?.let { RecruitKind.fromCode(it) },
            )
        }
    }
}

private data class BossPictures(
    val portraitUrl: String?,
    val lobbyBgUrl: String?,
    val portraitFace: PortraitFace,
)
