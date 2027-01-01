package mollu.archive.basedata.schaledb

import mollu.archive.assets.DetailPictureKind
import mollu.archive.basedata.ArmorType
import mollu.archive.basedata.AttackType
import mollu.archive.basedata.BossAttackType
import mollu.archive.basedata.BossSkillKind
import mollu.archive.basedata.Content
import mollu.archive.basedata.Difficulty
import mollu.archive.basedata.Position
import mollu.archive.basedata.RecruitKind
import mollu.archive.basedata.Region
import mollu.archive.basedata.Role
import mollu.archive.basedata.TacticRole
import mollu.archive.basedata.Terrain
import tools.jackson.core.JacksonException
import tools.jackson.databind.DeserializationFeature
import tools.jackson.databind.JsonNode
import tools.jackson.databind.json.JsonMapper
import java.time.Instant
import java.time.MonthDay

/**
 * Reads the SchaleDB files into normalized facts (plan step 3, section 2).
 *
 * Only the fields we use are read; every other field is ignored, so new SchaleDB fields do not
 * break the import and no original texts are carried along but those spec 11.1 allows (the
 * recruit line, the student detail text of [SchaleDbDetailParser]). A bad entry fails on its own (see
 * [ParseResult]). A file that cannot be read as a whole throws [SchaleDbFileException].
 *
 * Region slots are trusted only after `config.Regions` is checked: slot 0 must be Japan and slot 1
 * global. Slot 2 (China) and any later slot are not read.
 *
 * @param baseUrl the SchaleDB base address (`mollu.import.schaledb.base-url`), used for the
 *   image source address of each student.
 */
class SchaleDbParser(
    baseUrl: String,
) {
    private val baseUrl = baseUrl.trimEnd('/')

    fun parse(files: SchaleDbFiles): SchaleDbData {
        val config = readObject(files.config, "config")
        val students = readObject(files.students, "students")
        val raids = readObject(files.raids, "raids")

        checkRegions(config)
        val bossList =
            raids.get("Raid")?.takeIf { it.isArray } ?: throw fileError("raids: Raid is missing or not a list")
        val raidSeasons =
            raids.get("RaidSeasons")?.takeIf { it.isArray }
                ?: throw fileError("raids: RaidSeasons is missing or not a list")
        if (raidSeasons.size() < Region.entries.size) {
            throw fileError(
                "raids: RaidSeasons has ${raidSeasons.size()} entries, at least ${Region.entries.size} expected",
            )
        }
        val seasonLists = seasonLists(raidSeasons)
        val details = SchaleDbDetailParser(config, files.items, files.equipment, files.localization)
        val raidSkills = raidSkills(raids)
        val schedule =
            SchaleDbScheduleParser.parse(
                config,
                raids,
                files.events,
                files.localization,
                files.items,
                welfareStudents(students),
            )
        val (enemyStats, enemyProblem) = SchaleDbEnemyParser.parse(files.enemies, raids)
        val (rewardGroups, groupProblem) = SchaleDbStageDetails.groups(files.groups)
        val bosses = parseBosses(bossList, grandAssaultRaidIds(seasonLists), raidSkills.orEmpty(), details)
        val (rewards, rewardProblems) = SchaleDbRewardParser.parse(raidSeasons, files, bosses.items)
        val floorDrillProblems = mutableListOf<ScheduleProblem>()
        val clean = { text: String -> details.nameMarks(text).replace(FORMAT_TAG, "") }
        val multiFloorRaids =
            SchaleDbFloorDrillParser.multiFloorRaids(raids, raidSkills.orEmpty(), clean, floorDrillProblems)
        val drillSteps = SchaleDbFloorDrillParser.drillSteps(raids, clean, floorDrillProblems)

        return SchaleDbData(
            sourceVersion = sourceVersion(config),
            students = parseStudents(students, details),
            bosses = bosses,
            seasons = parseSeasons(seasonLists),
            schedule =
                run {
                    // One ERROR per unreadable file: no clubs or skill marks problem when the
                    // names already failed.
                    val extra =
                        details.problems().filter {
                            it.source !in LOCALIZATION_PROBLEMS ||
                                schedule.eventNames != null
                        }
                    val skills =
                        listOfNotNull(
                            ScheduleProblem(BOSS_SKILLS, "raids: RaidSkills is missing or has no usable skill")
                                .takeIf { raidSkills == null },
                        )
                    schedule.copy(
                        problems =
                            schedule.problems + extra + skills +
                                listOfNotNull(enemyProblem, groupProblem) + rewardProblems + floorDrillProblems,
                    )
                },
            equipmentProblem = details.equipmentProblem,
            giftsRead = details.giftsUsable,
            clubsRead = details.clubsUsable,
            bossSkillsRead = raidSkills != null,
            enemyStats = enemyStats,
            rewardGroups = rewardGroups,
            rewards = rewards,
            multiFloorRaids = multiFloorRaids,
            drillSteps = drillSteps,
        )
    }

    // -----------------------------------------------------------------------------------------
    // Files
    // -----------------------------------------------------------------------------------------

    private fun readObject(
        bytes: ByteArray,
        file: String,
    ): JsonNode {
        val root =
            try {
                mapper.readTree(bytes)
            } catch (e: JacksonException) {
                throw fileError("$file: not valid JSON (${e.originalMessage})", e)
            }
        if (root == null || !root.isObject) throw fileError("$file: the top level is not a JSON object")
        return root
    }

    private fun checkRegions(config: JsonNode) {
        val regions = config.get("Regions")?.takeIf { it.isArray } ?: throw fileError("config: Regions is missing")
        for (region in Region.entries) {
            val name =
                regions
                    .get(region.schaleDbIndex)
                    ?.get("Name")
                    ?.takeIf { it.isString }
                    ?.stringValue()
            if (name != region.schaleDb) {
                throw fileError(
                    "config: Regions[${region.schaleDbIndex}].Name is ${name ?: "missing"}, expected ${region.schaleDb}",
                )
            }
        }
    }

    private fun sourceVersion(config: JsonNode): String? {
        val build = config.get("build") ?: return null
        val text =
            when {
                build.isString -> build.stringValue()
                build.isIntegralNumber -> build.bigIntegerValue().toString()
                else -> null
            }
        return text?.takeIf { it.isNotBlank() && it.length <= MAX_SOURCE_VERSION }
    }

    /** The season lists of the regions we read, by region and content. */
    private fun seasonLists(raidSeasons: JsonNode): Map<Pair<Region, Content>, JsonNode> =
        buildMap {
            for (region in Region.entries) {
                val slot = raidSeasons.get(region.schaleDbIndex)
                for (content in Content.entries) {
                    val list =
                        slot?.get(content.schaleDb)?.takeIf { it.isArray }
                            ?: throw fileError(
                                "raids: RaidSeasons[${region.schaleDbIndex}].${content.schaleDb} is missing or not a list",
                            )
                    put(region to content, list)
                }
            }
        }

    /** Raid IDs that appear in a Japan or global grand assault season, readable or not otherwise. */
    private fun grandAssaultRaidIds(seasonLists: Map<Pair<Region, Content>, JsonNode>): Set<Int> =
        seasonLists
            .filterKeys { (_, content) -> content == Content.GRAND_ASSAULT }
            .values
            .flatMap { list -> list.mapNotNull { it.get("RaidId")?.takeIf(::isInt)?.intValue() } }
            .toSet()

    // -----------------------------------------------------------------------------------------
    // Entities
    // -----------------------------------------------------------------------------------------

    /** The file is an object keyed by student ID. Only the values are read. */
    private fun parseStudents(
        students: JsonNode,
        details: SchaleDbDetailParser,
    ): ParseResult<Int, SchaleDbStudent> {
        val entries =
            students.properties().map { (name, node) ->
                Entry(node, label = "students[\"$name\"]", key = { node.requireInt("Id") })
            }
        return collect(entries, "Id") { node, id ->
            SchaleDbStudent(
                id = id,
                name = node.requireText("Name", MAX_NAME),
                role = node.requireCode("SquadType", Role::fromSchaleDb),
                attackType = node.requireCode("BulletType", AttackType::fromSchaleDb),
                defenseType = node.requireCode("ArmorType", ArmorType::fromSchaleDb),
                tacticRole = node.optionalCode("TacticRole", TacticRole::fromSchaleDb),
                releasedJp = node.requireRegionBoolean("IsReleased", Region.JP),
                releasedGlobal = node.requireRegionBoolean("IsReleased", Region.GLOBAL),
                imageSourceUrl = "$baseUrl/images/student/icon/$id.webp",
                devName =
                    node
                        .field("DevName")
                        ?.takeIf { it.isString }
                        ?.stringValue()
                        ?.takeIf { it.isNotBlank() },
                searchTags = node.searchTags(),
                exSeedIds = node.exSeedIds(),
                hasUniqueItem = node.hasUniqueItem(),
                linkedStudentId = node.linkedStudentId(id),
                recruitKind = node.recruitKind(),
                starGrade =
                    node
                        .field("StarGrade")
                        ?.takeIf(::isInt)
                        ?.intValue()
                        ?.takeIf { it in 1..3 },
                position =
                    node
                        .field("Position")
                        ?.takeIf { it.isString }
                        ?.let { Position.fromSchaleDb(it.stringValue()) },
                officialLine = node.officialLine(),
                birthday = node.birthday(),
                detail = details.detail(node),
            )
        }
    }

    /**
     * `Gear` is not empty and its `Released` says Japan (slot 0, as `IsReleased`): a tactic does not
     * tell the regions apart, and Japan comes first. Lenient: any other shape is "no unique item".
     */
    private fun JsonNode.hasUniqueItem(): Boolean {
        val gear = field("Gear")?.takeIf { it.isObject && !it.isEmpty } ?: return false
        val released = gear.field("Released")?.takeIf { it.isArray } ?: return false
        return released.get(Region.JP.schaleDbIndex)?.takeIf { it.isBoolean }?.booleanValue() == true
    }

    /** The `welfare` (배포) students, by [recruitKind] (spec 6.2). Lenient: another shape is not one. */
    private fun welfareStudents(students: JsonNode): Set<Int> =
        students
            .values()
            .filter { it.isObject && it.recruitKind() == RecruitKind.WELFARE }
            .mapNotNull { it.get("Id")?.takeIf(::isInt)?.intValue() }
            .toSet()

    /** `IsLimited` at the global slot. Lenient, as [hasUniqueItem]: any other shape is no kind. */
    private fun JsonNode.recruitKind(): RecruitKind? =
        field("IsLimited")
            ?.takeIf { it.isArray }
            ?.get(Region.GLOBAL.schaleDbIndex)
            ?.takeIf(::isInt)
            ?.let { RecruitKind.fromSchaleDb(it.intValue()) }

    /** `LinkedCharacterId`, the other form of a student with two forms. Lenient, as [hasUniqueItem]. */
    private fun JsonNode.linkedStudentId(id: Int): Int? =
        field("LinkedCharacterId")
            ?.takeIf(::isInt)
            ?.intValue()
            ?.takeIf { it > 0 && it != id }

    /** `Skills.Ex.ExtraSkills[]` of `Type` `Ex`: lenient, as [searchTags]. */
    private fun JsonNode.exSeedIds(): List<String> {
        val list =
            field("Skills")
                ?.field("Ex")
                ?.field("ExtraSkills")
                ?.takeIf { it.isArray } ?: return emptyList()
        return list
            .values()
            .filter { it.isObject && it.field("Type")?.takeIf { type -> type.isString }?.stringValue() == EX_TYPE }
            .mapNotNull {
                it
                    .field("Id")
                    ?.takeIf { id -> id.isString }
                    ?.stringValue()
                    ?.trim()
            }.filter { it.isNotEmpty() && it.length <= MAX_SEED_ID }
            .distinct()
    }

    /** `CharacterSSRNew`: lenient, as [searchTags]. Its own line breaks stay. */
    private fun JsonNode.officialLine(): String? =
        field("CharacterSSRNew")
            ?.takeIf { it.isString }
            ?.stringValue()
            ?.trim()
            ?.takeIf { it.isNotEmpty() && it.codePointCount(0, it.length) <= MAX_OFFICIAL_LINE }

    /** `BirthDay` "M/D": lenient, as [searchTags]; "-", "13/1" or "2/30" is none. */
    private fun JsonNode.birthday(): MonthDay? {
        val text = field("BirthDay")?.takeIf { it.isString }?.stringValue()?.trim() ?: return null
        val match = BIRTHDAY.matchEntire(text) ?: return null
        return runCatching { MonthDay.of(match.groupValues[1].toInt(), match.groupValues[2].toInt()) }.getOrNull()
    }

    /**
     * `BattleDuration`: lenient, as [searchTags], but whole: one value that is not a positive whole
     * number empties the list, since a dropped value would move the others to the wrong difficulty.
     */
    private fun JsonNode.battleSeconds(): List<Int> {
        val list = field("BattleDuration")?.takeIf { it.isArray } ?: return emptyList()
        val values = list.values().map { if (isInt(it) && it.intValue() > 0) it.intValue() else null }
        return if (values.any { it == null }) emptyList() else values.filterNotNull()
    }

    /** `SearchTags`: lenient, a bad value is left out instead of failing the student. */
    private fun JsonNode.searchTags(): List<String> {
        val list = field("SearchTags")?.takeIf { it.isArray } ?: return emptyList()
        return list
            .values()
            .filter { it.isString }
            .map { it.stringValue().trim() }
            .filter { it.isNotEmpty() && it.length <= MAX_NAME }
            .distinct()
    }

    /**
     * `RaidSkills`, an object keyed by skill ID. Lenient: an entry without a usable `Name` and `Desc`
     * is left out. Null when there is no usable skill at all (renamed or reshaped): the import then
     * keeps the stored skills, as it keeps the gifts without a gift list.
     */
    private fun raidSkills(raids: JsonNode): Map<String, BossSkillText>? {
        val node = raids.field("RaidSkills")?.takeIf { it.isObject } ?: return null
        return node
            .properties()
            .mapNotNull { (id, skill) ->
                val name = skill.skillText("Name", MAX_NAME) ?: return@mapNotNull null
                val desc = skill.skillText("Desc", MAX_SKILL_TEXT) ?: return@mapNotNull null
                val kind = skill.skillText("SkillType", MAX_NAME)?.let(BossSkillKind::fromSchaleDb)
                // An Icon that cannot be a picture code is none; the skill still comes.
                val icon =
                    skill.skillText("Icon", MAX_NAME)?.lowercase()?.takeIf(DetailPictureKind.BOSS_SKILL.code::matches)
                id to BossSkillText(name, desc, kind, icon = icon)
            }.toMap()
            .ifEmpty { null }
    }

    private fun JsonNode.skillText(
        name: String,
        max: Int,
    ): String? =
        field(name)
            ?.takeIf { it.isString }
            ?.stringValue()
            ?.trim()
            ?.takeIf { it.isNotEmpty() && it.length <= max }

    /**
     * `RaidSkillList`: one list of skill IDs per difficulty, Normal first. A difficulty may give a
     * skill another ID with the same name and other numbers, so each name comes once, where it first
     * appears, with the kind and text of the highest difficulty that has it, and its text on each
     * difficulty that has it. The marks are named and the formatting tags (`<b>`, `<up>`) dropped.
     * Lenient, as [searchTags]: an unknown ID is left out.
     */
    private fun JsonNode.bossSkills(
        byId: Map<String, BossSkillText>,
        details: SchaleDbDetailParser,
    ): List<BossSkillText> {
        val lists = field("RaidSkillList")?.takeIf { it.isArray } ?: return emptyList()
        // By name, then difficulty: the skill as that difficulty gives it.
        val byName = linkedMapOf<String, MutableMap<Int, BossSkillText>>()
        lists.values().forEachIndexed { difficulty, list ->
            if (!list.isArray) return@forEachIndexed
            for (id in list.values().filter { it.isString }) {
                val skill = byId[id.stringValue()] ?: continue
                byName.getOrPut(skill.name) { sortedMapOf() }[difficulty] = skill
            }
        }
        return byName.mapNotNull { (name, versions) ->
            val texts = versions.mapValues { (_, it) -> details.nameMarks(it.description).replace(FORMAT_TAG, "") }
            val highest = texts.getValue(versions.keys.last())
            if (highest.length > MAX_SKILL_TEXT) return@mapNotNull null
            BossSkillText(
                name,
                highest,
                versions.getValue(versions.keys.last()).kind,
                texts.filterValues { it.length <= MAX_SKILL_TEXT },
                versions.getValue(versions.keys.last()).icon,
            )
        }
    }

    private fun parseBosses(
        bossList: JsonNode,
        grandAssaultRaidIds: Set<Int>,
        raidSkills: Map<String, BossSkillText>,
        details: SchaleDbDetailParser,
    ): ParseResult<Int, SchaleDbBoss> {
        val entries =
            bossList.mapIndexed { index, node ->
                Entry(node, label = "Raid[$index]", key = { node.requireInt("Id") })
            }
        val result =
            collect(entries, "Id") { node, id ->
                val releasedJp = node.requireRegionBoolean("IsReleased", Region.JP)
                val releasedGlobal = node.requireRegionBoolean("IsReleased", Region.GLOBAL)
                SchaleDbBoss(
                    externalId = id,
                    pathName = node.requireText("PathName", MAX_BOSS_KEY),
                    name = node.requireText("Name", MAX_NAME),
                    supportsTotalAssault = releasedJp || releasedGlobal,
                    supportsGrandAssault = id in grandAssaultRaidIds,
                    armorType = node.requireCode("ArmorType", ArmorType::fromSchaleDb),
                    subArmorType = node.optionalCode("SubArmorType", ArmorType::fromSchaleDb),
                    terrains = node.requireTerrains(),
                    // 0 is "normal" only for a released region. Unreleased is null, whatever the number.
                    maxDifficultyJp = if (releasedJp) node.requireDifficulty(Region.JP) else null,
                    maxDifficultyGlobal = if (releasedGlobal) node.requireDifficulty(Region.GLOBAL) else null,
                    attackType = node.optionalCode("BulletType", BossAttackType::fromSchaleDb),
                    attackTypeInsane = node.optionalCode("BulletTypeInsane", BossAttackType::fromSchaleDb),
                    battleSeconds = node.battleSeconds(),
                    skills = node.bossSkills(raidSkills, details),
                )
            }
        return failDuplicates(result, "PathName") { it.pathName to it.externalId }
    }

    private fun parseSeasons(
        seasonLists: Map<Pair<Region, Content>, JsonNode>,
    ): ParseResult<SeasonKey, SchaleDbSeason> {
        val entries =
            seasonLists.flatMap { (regionContent, list) ->
                val (region, content) = regionContent
                list.mapIndexed { index, node ->
                    Entry(
                        node,
                        label = "RaidSeasons[${region.schaleDbIndex}].${content.schaleDb}[$index]",
                        key = { SeasonKey(region, content, node.requireInt("SeasonId")) },
                    )
                }
            }
        return collect(entries, "SeasonId") { node, key ->
            val startsAt = node.requireInstant("Start")
            val endsAt = node.requireInstant("End")
            SchaleDbSeason(
                region = key.region,
                content = key.content,
                externalId = key.externalId,
                seasonDisplay = node.requireDisplay(),
                raidId = node.requireInt("RaidId"),
                terrain = node.requireCode("Terrain", Terrain::fromSchaleDb),
                startsAt = startsAt,
                endsAt = endsAt,
                armorTypes = if (key.content == Content.GRAND_ASSAULT) node.requireOpenDifficulty() else emptyMap(),
            )
        }
    }

    // -----------------------------------------------------------------------------------------
    // Collecting results
    // -----------------------------------------------------------------------------------------

    private class Entry<K>(
        val node: JsonNode,
        val label: String,
        val key: () -> K,
    )

    /** One bad entry fails alone. Two entries with the same key both fail: we cannot tell which is right. */
    private fun <K, T> collect(
        entries: List<Entry<K>>,
        keyField: String,
        read: (JsonNode, K) -> T,
    ): ParseResult<K, T> {
        val items = linkedMapOf<K, T>()
        val failedKeys = linkedMapOf<K, String>()
        val unkeyedFailures = mutableListOf<String>()
        val seen = mutableSetOf<K>()
        for (entry in entries) {
            val key =
                try {
                    if (!entry.node.isObject) throw EntryException("not a JSON object")
                    entry.key()
                } catch (e: EntryException) {
                    unkeyedFailures += "${entry.label}: ${e.message}"
                    continue
                }
            if (!seen.add(key)) {
                items.remove(key)
                failedKeys[key] = "duplicate $keyField"
                continue
            }
            try {
                items[key] = read(entry.node, key)
            } catch (e: EntryException) {
                failedKeys[key] = e.message
            }
        }
        failedKeys.keys.forEach(items::remove)
        return ParseResult(items.values.toList(), failedKeys, unkeyedFailures)
    }

    /** Fails every item whose [field] value (first of [pair]) is shared with another item. */
    private fun <K, T, V> failDuplicates(
        result: ParseResult<K, T>,
        field: String,
        pair: (T) -> Pair<V, K>,
    ): ParseResult<K, T> {
        val shared =
            result.items
                .map(pair)
                .groupBy({ it.first }, { it.second })
                .values
                .filter { it.size > 1 }
                .flatten()
                .toSet()
        if (shared.isEmpty()) return result
        return result.copy(
            items = result.items.filterNot { pair(it).second in shared },
            failedKeys = result.failedKeys + shared.associateWith { "duplicate $field" },
        )
    }

    // -----------------------------------------------------------------------------------------
    // Fields
    // -----------------------------------------------------------------------------------------

    private class EntryException(
        override val message: String,
    ) : RuntimeException(message)

    private fun JsonNode.field(name: String): JsonNode? = get(name)?.takeUnless { it.isNull }

    private fun JsonNode.requireField(name: String): JsonNode = field(name) ?: throw EntryException("$name is missing")

    private fun JsonNode.requireInt(name: String): Int {
        val node = requireField(name)
        if (!isInt(node)) throw EntryException("$name is not a whole number")
        return node.intValue()
    }

    private fun JsonNode.requireText(
        name: String,
        maxLength: Int,
    ): String {
        val node = requireField(name)
        if (!node.isString) throw EntryException("$name is not text")
        val text = node.stringValue()
        if (text.isBlank()) throw EntryException("$name is empty")
        if (text.length > maxLength) throw EntryException("$name is longer than $maxLength characters")
        return text
    }

    private fun <E> JsonNode.requireCode(
        name: String,
        fromSchaleDb: (String) -> E?,
    ): E = optionalCode(name, fromSchaleDb) ?: throw EntryException("$name is missing")

    /** Absent, JSON null and "" mean "none". Any other value must be a known code. */
    private fun <E> JsonNode.optionalCode(
        name: String,
        fromSchaleDb: (String) -> E?,
    ): E? {
        val node = field(name) ?: return null
        if (!node.isString) throw EntryException("$name is not text")
        val value = node.stringValue()
        if (value.isEmpty()) return null
        return fromSchaleDb(value) ?: throw EntryException("unknown $name ${quote(value)}")
    }

    private fun JsonNode.requireRegionBoolean(
        name: String,
        region: Region,
    ): Boolean {
        val node = requireRegionSlot(name, region)
        if (!node.isBoolean) throw EntryException("$name[${region.schaleDbIndex}] is not true or false")
        return node.booleanValue()
    }

    private fun JsonNode.requireDifficulty(region: Region): Difficulty {
        val node = requireRegionSlot("MaxDifficulty", region)
        return difficulty(node, "MaxDifficulty[${region.schaleDbIndex}]")
    }

    private fun JsonNode.requireRegionSlot(
        name: String,
        region: Region,
    ): JsonNode {
        val list = requireField(name)
        if (!list.isArray) throw EntryException("$name is not a list")
        return list.get(region.schaleDbIndex)?.takeUnless { it.isNull }
            ?: throw EntryException("$name[${region.schaleDbIndex}] is missing")
    }

    private fun JsonNode.requireTerrains(): List<Terrain> {
        val list = requireField("Terrain")
        if (!list.isArray) throw EntryException("Terrain is not a list")
        val terrains =
            list.values().map { node ->
                if (!node.isString) throw EntryException("Terrain has a value that is not text")
                Terrain.fromSchaleDb(node.stringValue())
                    ?: throw EntryException("unknown Terrain ${quote(node.stringValue())}")
            }
        if (terrains.isEmpty()) throw EntryException("Terrain is empty")
        return terrains.distinct().sorted()
    }

    private fun JsonNode.requireInstant(name: String): Instant {
        val node = requireField(name)
        if (!node.isIntegralNumber || !node.canConvertToLong()) throw EntryException("$name is not a whole number")
        return Instant.ofEpochSecond(node.longValue())
    }

    /** `SeasonDisplay` is a number ("94") or text ("BETA"). Both are kept as text. */
    private fun JsonNode.requireDisplay(): String {
        val node = requireField("SeasonDisplay")
        val text =
            when {
                node.isString -> node.stringValue()
                node.isIntegralNumber -> node.bigIntegerValue().toString()
                else -> throw EntryException("SeasonDisplay is neither a whole number nor text")
            }
        if (text.isBlank()) throw EntryException("SeasonDisplay is empty")
        if (text.length > MAX_SEASON_DISPLAY) {
            throw EntryException("SeasonDisplay is longer than $MAX_SEASON_DISPLAY characters")
        }
        return text
    }

    /** Grand assault: `{"LightArmor": 6, ...}`. The keys are the armor types of the season. */
    private fun JsonNode.requireOpenDifficulty(): Map<ArmorType, Difficulty> {
        val node = requireField("OpenDifficulty")
        if (!node.isObject) throw EntryException("OpenDifficulty is not an object")
        val open =
            node.properties().associate { (name, value) ->
                val armorType =
                    ArmorType.fromSchaleDb(name)
                        ?: throw EntryException("unknown OpenDifficulty armor type ${quote(name)}")
                armorType to difficulty(value, "OpenDifficulty.$name")
            }
        if (open.isEmpty()) throw EntryException("OpenDifficulty is empty")
        return open.toSortedMap()
    }

    private fun difficulty(
        node: JsonNode,
        name: String,
    ): Difficulty {
        if (!isInt(node)) throw EntryException("$name is not a whole number")
        return Difficulty.fromSchaleDb(node.intValue()) ?: throw EntryException("unknown $name ${node.intValue()}")
    }

    private fun isInt(node: JsonNode): Boolean = node.isIntegralNumber && node.canConvertToInt()

    /** Shortened, so that a long unexpected value does not flood the import details. */
    private fun quote(value: String): String = "\"${value.take(MAX_QUOTED)}\""

    private fun fileError(
        message: String,
        cause: Throwable? = null,
    ) = SchaleDbFileException(message, cause)

    companion object {
        /** [ScheduleProblem.source] of the boss skills (`RaidSkills`). */
        const val BOSS_SKILLS = "raids/boss_skills"

        /** The detail problems that come from the localization file. */
        private val LOCALIZATION_PROBLEMS = setOf(SchaleDbDetailParser.CLUBS, SchaleDbDetailParser.SKILL_MARKS)

        /** `import_runs.source_version`. */
        private const val MAX_SOURCE_VERSION = 32

        /** `students.name`, `bosses.name`. */
        private const val MAX_NAME = 100

        /** `bosses.key`. */
        private const val MAX_BOSS_KEY = 32

        /** `seasons.season_display`. */
        private const val MAX_SEASON_DISPLAY = 16

        private const val MAX_QUOTED = 40

        /** A boss skill description longer than this is none (as a student skill's). */
        private const val MAX_SKILL_TEXT = 2000

        /** A boss skill text's own formatting, `<b>`, `<b class=…>`, `</b>`, `<up>`: not the marks. */
        private val FORMAT_TAG = Regex("""</?(?:b|up)(?:\s[^>]*)?>""")

        /** `student_ex_tags.seed_id`. */
        private const val MAX_SEED_ID = 64

        /** A recruit line longer than this is none (the longest, 2026-12-14: 58 characters). */
        private const val MAX_OFFICIAL_LINE = 200

        /** `BirthDay` as "M/D"; whether the date exists is up to `MonthDay`. */
        private val BIRTHDAY = Regex("""(\d{1,2})/(\d{1,2})""")

        /** The `Type` of an extra skill that is another use of the EX skill. */
        private const val EX_TYPE = "Ex"

        /**
         * Used for the import files only. It reads trees, so the application's mapper settings
         * (and any later change to them) do not affect what is imported.
         */
        internal val mapper: JsonMapper =
            JsonMapper
                .builder()
                .enable(DeserializationFeature.FAIL_ON_TRAILING_TOKENS)
                .build()
    }
}
