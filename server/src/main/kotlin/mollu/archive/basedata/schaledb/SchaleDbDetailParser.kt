package mollu.archive.basedata.schaledb

import mollu.archive.basedata.EquipmentName
import mollu.archive.basedata.EquipmentSlot
import mollu.archive.basedata.EquipmentTier
import mollu.archive.basedata.FavoriteGift
import mollu.archive.basedata.GearText
import mollu.archive.basedata.GiftGrade
import mollu.archive.basedata.GiftName
import mollu.archive.basedata.ProfileText
import mollu.archive.basedata.Region
import mollu.archive.basedata.SkillKind
import mollu.archive.basedata.SkillText
import mollu.archive.basedata.StudentDetail
import mollu.archive.basedata.StudentDetailText
import mollu.archive.basedata.StudentGear
import mollu.archive.basedata.StudentProfile
import mollu.archive.basedata.StudentSkill
import mollu.archive.basedata.StudentStats
import mollu.archive.basedata.StudentWeapon
import mollu.archive.basedata.Terrain
import mollu.archive.basedata.TerrainAptitude
import mollu.archive.basedata.WeaponText
import tools.jackson.core.JacksonException
import tools.jackson.databind.JsonNode

/**
 * Reads the student detail's fields (Step 12 plan A4.1) from the student file, with the tables it
 * needs from `config.min.json`, `items.min.json` and `equipment.min.json`. Everything is lenient:
 * a field of another shape is null or empty and never fails the student, as `SearchTags` is.
 *
 * The output is our own shape ([StudentDetail]); SchaleDB's field names stay in this file.
 */
internal class SchaleDbDetailParser(
    config: JsonNode,
    items: OptionalFile,
    equipment: OptionalFile,
    localization: OptionalFile,
) {
    /** `CommonFavorItemTags`: tags every student counts. */
    private val commonGiftTags: Set<String> = config.field("CommonFavorItemTags").strings().toSet()

    /** `Regions[Jp].GearBondReq`. Japan, as for [SchaleDbStudent.hasUniqueItem]. */
    private val gearBondRanks: List<Int> =
        config
            .field("Regions")
            ?.get(Region.JP.schaleDbIndex)
            ?.field("GearBondReq")
            .ints()

    private val giftsRead: Pair<List<Gift>?, String?> = readGifts(items)

    /** The gifts of `items.min.json`; null when the file could not be had or holds none. */
    private val gifts: List<Gift>? = giftsRead.first

    /** Why an items file that was read gave no gifts; null when it did or was not had. */
    val giftsProblem: String? = giftsRead.second

    private val equipmentRead: Pair<Map<String, List<Tier>>?, String?> = readEquipment(equipment)

    /** Why the equipment file could not be used; null when it was. */
    val equipmentProblem: String? = equipmentRead.second

    val giftsUsable: Boolean = gifts != null

    /** `localization.min.json` `Club`: the Korean names by club code; null when it could not be read. */
    private val clubsRead: Pair<Map<String, String>?, String?> = readClubNames(localization)
    private val clubNames: Map<String, String>? = clubsRead.first

    /** Why a localization file that was read gave no club names; null when it did or was not had. */
    val clubsProblem: String? = clubsRead.second

    val clubsUsable: Boolean = clubNames != null

    /** `localization.min.json` `BuffName`: the skill marks' words; null when the file could not be had. */
    private val markNames: Map<String, String>? = readMarkNames(localization)

    /** The marks met in [detail] with no word in [markNames], as `b:Key`, in the order met. */
    private val unnamedMarks = linkedSetOf<String>()

    private val tiersByCategory: Map<String, List<Tier>> = equipmentRead.first.orEmpty()

    fun detail(node: JsonNode): SchaleDbStudentDetail {
        val skills = node.field("Skills")?.takeIf { it.isObject }
        val presentSkills =
            SkillKind.entries.mapNotNull { kind ->
                skills?.field(kind.schaleDb)?.takeIf { it.isObject }?.let {
                    kind to
                        it
                }
            }
        val weapon = node.field("Weapon")?.takeIf { it.isObject && !it.isEmpty }
        val gear = node.field("Gear")?.takeIf { it.isObject && !it.isEmpty }
        val categories = node.field("Equipment").strings()
        val studentGifts = gifts?.let { favoriteGifts(node, it) }
        val club = node.text("Club", MAX_CLUB)
        return SchaleDbStudentDetail(
            school = node.text("School", MAX_SCHOOL),
            club = club,
            weaponType = node.text("WeaponType", MAX_WEAPON_TYPE),
            streetAdaptation = node.adaptation("StreetBattleAdaptation"),
            outdoorAdaptation = node.adaptation("OutdoorBattleAdaptation"),
            indoorAdaptation = node.adaptation("IndoorBattleAdaptation"),
            favorAlts = node.field("FavorAlts").ints().distinct(),
            familyName = node.text("FamilyName", MAX_FAMILY_NAME),
            detail =
                StudentDetail(
                    stats = node.stats(),
                    weapon = weapon?.let { node.weapon(it) },
                    gear = gear?.gear(),
                    skills =
                        presentSkills.map { (kind, skill) ->
                            StudentSkill(
                                kind = kind,
                                cost = skill.field("Cost").ints(),
                                range = skill.int("Range"),
                                icon = skill.text("Icon", MAX_CODE),
                            )
                        },
                    equipment = categories.map { EquipmentSlot(it, tiersByCategory[it].orEmpty().map(Tier::tier)) },
                    profile =
                        StudentProfile(
                            schoolYear = node.text("SchoolYear", MAX_FACT),
                            age = node.text("CharacterAge", MAX_FACT),
                            height = node.text("CharHeightMetric", MAX_FACT),
                            birthday = node.text("Birthday", MAX_FACT),
                            voiceActor = node.text("CharacterVoice", MAX_FACT),
                            designer = node.text("Designer", MAX_FACT),
                            illustrator = node.text("Illustrator", MAX_FACT),
                        ),
                    favoriteGifts = studentGifts?.map { FavoriteGift(it.first.id, it.second) }.orEmpty(),
                    text =
                        StudentDetailText(
                            skills =
                                presentSkills.map { (kind, skill) ->
                                    SkillText(
                                        kind = kind,
                                        name = skill.text("Name", MAX_TEXT),
                                        description =
                                            skill
                                                .text("Desc", MAX_TEXT)
                                                ?.let(::nameMarks)
                                                ?.takeIf { it.length <= MAX_TEXT },
                                        parameters =
                                            skill
                                                .field(
                                                    "Parameters",
                                                )?.takeIf { it.isArray }
                                                ?.values()
                                                ?.map { it.strings() }
                                                .orEmpty(),
                                    )
                                },
                            weapon = weapon?.let { WeaponText(it.text("Name", MAX_TEXT), it.text("Desc", MAX_TEXT)) },
                            profile =
                                ProfileText(
                                    node.text("ProfileIntroduction", MAX_TEXT),
                                    node.text("Hobby", MAX_TEXT),
                                ),
                            equipment =
                                categories.flatMap { category ->
                                    tiersByCategory[category].orEmpty().mapNotNull { tier ->
                                        tier.name?.let { EquipmentName(category, tier.tier.tier, it) }
                                    }
                                },
                            gear = gear?.let { GearText(it.text("Name", MAX_TEXT)) },
                            gifts = studentGifts?.mapNotNull { (gift, _) -> gift.name?.let { GiftName(gift.id, it) } },
                        ),
                    clubName = club?.let { clubNames?.get(it) },
                ),
        )
    }

    private fun JsonNode.stats() =
        StudentStats(
            maxHp1 = int("MaxHP1"),
            maxHp100 = int("MaxHP100"),
            attack1 = int("AttackPower1"),
            attack100 = int("AttackPower100"),
            defense1 = int("DefensePower1"),
            defense100 = int("DefensePower100"),
            heal1 = int("HealPower1"),
            heal100 = int("HealPower100"),
            accuracy = int("AccuracyPoint"),
            dodge = int("DodgePoint"),
            critical = int("CriticalPoint"),
            criticalDamage = int("CriticalDamageRate"),
            stability = int("StabilityPoint"),
            range = int("Range"),
            regenCost = int("RegenCost"),
            ammoCount = int("AmmoCount"),
            ammoCost = int("AmmoCost"),
            defensePenetration1 = int("DefensePenetration1"),
            defensePenetration100 = int("DefensePenetration100"),
            bondStatTypes = field("FavorStatType").strings(),
            bondStatValues = field("FavorStatValue").intLists(),
        )

    private fun JsonNode.weapon(weapon: JsonNode) =
        StudentWeapon(
            imageCode = text("WeaponImg", MAX_CODE),
            adaptationTerrain = weapon.text("AdaptationType", MAX_CODE)?.let(Terrain::fromSchaleDb),
            adaptationValue = weapon.int("AdaptationValue"),
            attack1 = weapon.int("AttackPower1"),
            attack100 = weapon.int("AttackPower100"),
            maxHp1 = weapon.int("MaxHP1"),
            maxHp100 = weapon.int("MaxHP100"),
            heal1 = weapon.int("HealPower1"),
            heal100 = weapon.int("HealPower100"),
            levelUpType = weapon.text("StatLevelUpType", MAX_CODE),
        )

    private fun JsonNode.gear(): StudentGear {
        val released = field("Released")?.takeIf { it.isArray }

        fun slot(region: Region) = released?.get(region.schaleDbIndex)?.takeIf { it.isBoolean }?.booleanValue() == true
        return StudentGear(
            releasedJp = slot(Region.JP),
            releasedGlobal = slot(Region.GLOBAL),
            statTypes = field("StatType").strings(),
            statValues = field("StatValue").intLists(),
            bondRanks = gearBondRanks,
        )
    }

    /** A number 0–5 ([TerrainAptitude]); any other value is none. */
    private fun JsonNode.adaptation(name: String): Int? = int(name)?.takeIf { TerrainAptitude.fromSchaleDb(it) != null }

    /**
     * Puts the Korean word in each `<b:…>`, `<d:…>`, `<c:…>` and `<s:…>` mark: the mark's own label
     * (`<s:Key='word'>`), else the localization's `BuffName` (`Buff_`, `Debuff_`, `CC_` or `Special_`
     * and the key). A key with no word keeps its code and is told by [problems].
     */
    private fun nameMarks(description: String): String =
        MARK.replace(description) { match ->
            val (kind, key) = match.destructured
            val word =
                LABELLED.matchEntire(key)?.groupValues?.get(1)
                    ?: markNames?.get(MARK_PREFIXES.getValue(kind) + key)
                    ?: key.also { if (markNames != null) unnamedMarks += "$kind:$it" }
            "<$kind:$word>"
        }

    /** The `BuffName` words; empty when a file that was read has none, null when it was not had. */
    private fun readMarkNames(localization: OptionalFile): Map<String, String>? {
        val bytes = (localization as? OptionalFile.Read)?.bytes ?: return null
        val names = readObject(bytes)?.field("BuffName")?.takeIf { it.isObject } ?: return emptyMap()
        return names
            .properties()
            .mapNotNull { (key, name) ->
                name
                    .takeIf { it.isString }
                    ?.stringValue()
                    ?.trim()
                    ?.takeIf { it.isNotEmpty() && it.length <= MAX_FACT && '<' !in it && '>' !in it }
                    ?.let { key to it }
            }.toMap()
    }

    // -----------------------------------------------------------------------------------------
    // Favourite gifts
    // -----------------------------------------------------------------------------------------

    private class Gift(
        val id: Int,
        val name: String?,
        val tags: Set<String>,
    )

    /**
     * The gifts with at least one of the student's own tags (`FavorItemTags`, `FavorItemUniqueTags`),
     * in file order. The grade counts the gift's tags that are the student's or common
     * (`CommonFavorItemTags`): three or more is [GiftGrade.BEST], two [GiftGrade.LOVE], one
     * [GiftGrade.LIKE]. A gift that
     * only common tags match (one every student gets) is not listed.
     */
    private fun favoriteGifts(
        node: JsonNode,
        gifts: List<Gift>,
    ): List<Pair<Gift, GiftGrade>> {
        val own = (node.field("FavorItemTags").strings() + node.field("FavorItemUniqueTags").strings()).toSet()
        if (own.isEmpty()) return emptyList()
        return gifts.mapNotNull { gift ->
            if (gift.tags.none { it in own }) return@mapNotNull null
            val count = gift.tags.count { it in own || it in commonGiftTags }
            gift to
                when {
                    count >= 3 -> GiftGrade.BEST
                    count == 2 -> GiftGrade.LOVE
                    else -> GiftGrade.LIKE
                }
        }
    }

    /**
     * `Category` `Favor` entries of the items file. None when the file was not had (its problem is
     * the schedule part's), or with a problem when it is not an object or has no gift: the import
     * then keeps the stored gifts.
     */
    private fun readGifts(items: OptionalFile): Pair<List<Gift>?, String?> {
        val bytes = (items as? OptionalFile.Read)?.bytes ?: return null to null
        val root = readObject(bytes) ?: return null to "items: not a JSON object"
        val gifts =
            root
                .values()
                .filter {
                    it.isObject &&
                        it.field("Category")?.takeIf { c -> c.isString }?.stringValue() == FAVOR_CATEGORY
                }.mapNotNull { item ->
                    val id = item.int("Id") ?: return@mapNotNull null
                    Gift(id, item.text("Name", MAX_TEXT), item.field("Tags").strings().toSet())
                }
        return if (gifts.isEmpty()) null to "items: no gift (Category Favor)" else gifts to null
    }

    // -----------------------------------------------------------------------------------------
    // Equipment tiers
    // -----------------------------------------------------------------------------------------

    private class Tier(
        val tier: EquipmentTier,
        val name: String?,
    )

    /**
     * The club names by code. A file we could not have is not told here (the schedule reports it);
     * a file that was read but has no `Club` map is a problem. Either way the import keeps the stored names.
     */
    private fun readClubNames(localization: OptionalFile): Pair<Map<String, String>?, String?> {
        val bytes = (localization as? OptionalFile.Read)?.bytes ?: return null to null
        val root = readObject(bytes) ?: return null to "localization: not a JSON object"
        val club =
            root.field("Club")?.takeIf { it.isObject }
                ?: return null to "localization: Club is missing or not an object"
        val names =
            club
                .properties()
                .mapNotNull { (code, name) ->
                    name
                        .takeIf { it.isString }
                        ?.stringValue()
                        ?.trim()
                        ?.takeIf { it.isNotEmpty() && it.length <= MAX_FACT }
                        ?.let { code to it }
                }.toMap()
        return names to null
    }

    /**
     * The equipment itself (tiers 1 upward with stats), by category and in tier order; blueprints
     * and the like (no `StatType`) are left out. A file that cannot be read or has no such entry is
     * a problem: the import then keeps what is stored.
     */
    private fun readEquipment(equipment: OptionalFile): Pair<Map<String, List<Tier>>?, String?> {
        val bytes =
            when (equipment) {
                is OptionalFile.Read -> equipment.bytes
                is OptionalFile.Unavailable -> return null to equipment.reason
            }
        val root = readObject(bytes) ?: return null to "equipment: not a JSON object"
        val tiers =
            root
                .values()
                .filter { it.isObject }
                .mapNotNull { item ->
                    val category = item.text("Category", MAX_CODE) ?: return@mapNotNull null
                    val tier = item.int("Tier")?.takeIf { it >= 1 } ?: return@mapNotNull null
                    val statTypes = item.field("StatType").strings()
                    if (statTypes.isEmpty()) return@mapNotNull null
                    category to
                        Tier(
                            EquipmentTier(tier, item.int("MaxLevel"), statTypes, item.field("StatValue").intLists()),
                            item.text("Name", MAX_TEXT),
                        )
                }
        if (tiers.isEmpty()) return null to "equipment: no equipment with a tier and stats"
        val byCategory =
            tiers
                .groupBy({ it.first }, { it.second })
                .mapValues { (_, list) -> list.distinctBy { it.tier.tier }.sortedBy { it.tier.tier } }
        return byCategory to null
    }

    private fun readObject(bytes: ByteArray): JsonNode? =
        try {
            SchaleDbParser.mapper.readTree(bytes)?.takeIf { it.isObject }
        } catch (_: JacksonException) {
            null
        }

    /**
     * The problems of this part, for the run details and one ERROR line each (as the schedule's).
     * Call it after [detail] has read every student: the unnamed skill marks are known only then.
     */
    fun problems(): List<ScheduleProblem> =
        listOfNotNull(
            equipmentProblem?.let { ScheduleProblem(EQUIPMENT, it) },
            giftsProblem?.let { ScheduleProblem(GIFTS, it) },
            clubsProblem?.let { ScheduleProblem(CLUBS, it) },
            unnamedMarksProblem()?.let { ScheduleProblem(SKILL_MARKS, it) },
        )

    private fun unnamedMarksProblem(): String? {
        if (unnamedMarks.isEmpty()) return null
        val more = if (unnamedMarks.size > MAX_LISTED) " and ${unnamedMarks.size - MAX_LISTED} more" else ""
        return "localization: no BuffName for ${unnamedMarks.take(MAX_LISTED).joinToString(", ")}$more"
    }

    companion object {
        /** [ScheduleProblem.source] of the equipment file. */
        const val EQUIPMENT = "student_detail/equipment"

        /** [ScheduleProblem.source] of the favourite gifts. */
        const val GIFTS = "student_detail/gifts"

        /** [ScheduleProblem.source] of the club names. */
        const val CLUBS = "student_detail/clubs"

        /** [ScheduleProblem.source] of the skill marks' names. */
        const val SKILL_MARKS = "student_detail/skill_marks"

        private const val FAVOR_CATEGORY = "Favor"

        /** A skill mark: its kind letter, then its key or `Key='label'`. */
        private val MARK = Regex("<([bdcs]):([^>]+)>")

        /** A mark with its own label: `FormChange='label'`. */
        private val LABELLED = Regex("""\w+='([^']+)'""")

        private val MARK_PREFIXES = mapOf("b" to "Buff_", "d" to "Debuff_", "c" to "CC_", "s" to "Special_")

        /** How many unnamed marks one problem lists. */
        private const val MAX_LISTED = 20

        /** `students.school`, `club`, `weapon_type` (V57). */
        private const val MAX_SCHOOL = 32
        private const val MAX_CLUB = 64
        private const val MAX_WEAPON_TYPE = 16

        /** `students.family_name` (V73). */
        private const val MAX_FAMILY_NAME = 100

        /** A code such as an icon name. */
        private const val MAX_CODE = 100

        /** A profile fact such as "17세". */
        private const val MAX_FACT = 100

        /** A name or a description; the longest skill description is a few hundred characters. */
        private const val MAX_TEXT = 2000

        private fun JsonNode?.field(name: String): JsonNode? = this?.get(name)?.takeUnless { it.isNull }

        private fun JsonNode.int(name: String): Int? =
            field(name)
                ?.takeIf {
                    it.isIntegralNumber && it.canConvertToInt()
                }?.intValue()

        /** Text that is not blank and at most [max] characters, trimmed. */
        private fun JsonNode.text(
            name: String,
            max: Int,
        ): String? =
            field(name)
                ?.takeIf { it.isString }
                ?.stringValue()
                ?.trim()
                ?.takeIf { it.isNotEmpty() && it.length <= max }

        /** The texts of a list; a value that is not text is left out. */
        private fun JsonNode?.strings(): List<String> =
            this
                ?.takeIf { it.isArray }
                ?.values()
                ?.filter { it.isString }
                ?.map { it.stringValue() }
                .orEmpty()

        /** The whole numbers of a list; any other value is left out. */
        private fun JsonNode?.ints(): List<Int> =
            this
                ?.takeIf { it.isArray }
                ?.values()
                ?.filter { it.isIntegralNumber && it.canConvertToInt() }
                ?.map { it.intValue() }
                .orEmpty()

        private fun JsonNode?.intLists(): List<List<Int>> =
            this
                ?.takeIf { it.isArray }
                ?.values()
                ?.filter { it.isArray }
                ?.map { it.ints() }
                .orEmpty()
    }
}
