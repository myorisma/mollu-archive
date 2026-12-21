package mollu.archive.basedata

import mollu.archive.assets.AssetTakedown
import mollu.archive.assets.AssetsProperties
import mollu.archive.jooq.tables.references.DETAIL_PICTURES
import org.jooq.DSLContext
import org.jooq.impl.DSL

/**
 * The `detail_pictures` kinds (V57) and the code each block looks its picture up by (Step 12 plan
 * A4.3, A8): the school code, `WeaponImg`, the skill `Icon`, the equipment category and tier, the
 * 애용품 by student ID, a gift by item ID.
 */
internal object DetailPictureCodes {
    const val SCHOOL = "school"
    const val WEAPON = "weapon"
    const val SKILL = "skill"
    const val EQUIPMENT = "equipment"
    const val GEAR = "gear"
    const val GIFT = "gift"

    /** An equipment tier's code, e.g. `Hat_T1`. */
    fun equipment(
        category: String,
        tier: Int,
    ): String = "${category}_T$tier"
}

/**
 * The detail blocks of `GET /students/{id}` (Step 12 plan A6.2) from one student's stored detail:
 * the game text of a taken-down kind is null (plan A7), a picture URL is null without a filled row,
 * while the row is taken down, or while `assets_taken_down` covers its key. Two statements (the
 * pictures, the takedown flags); the caller holds the snapshot.
 */
internal class StudentDetailBlocks(
    private val dsl: DSLContext,
    private val assets: AssetsProperties,
) {
    fun of(
        studentId: Int,
        school: String?,
        weaponType: String?,
        stored: StudentDetail?,
        hidden: Set<GameTextKind>,
    ): Blocks {
        val detail = stored?.withoutText(hidden)
        val wanted =
            buildList {
                school?.let { add(DetailPictureCodes.SCHOOL to it) }
                detail?.weapon?.imageCode?.let { add(DetailPictureCodes.WEAPON to it) }
                detail?.skills?.forEach { s -> s.icon?.let { add(DetailPictureCodes.SKILL to it) } }
                detail?.equipment?.forEach { slot ->
                    slot.tiers.forEach {
                        add(DetailPictureCodes.EQUIPMENT to DetailPictureCodes.equipment(slot.category, it.tier))
                    }
                }
                if (detail?.gear != null) add(DetailPictureCodes.GEAR to studentId.toString())
                detail?.favoriteGifts?.forEach { add(DetailPictureCodes.GIFT to it.id.toString()) }
            }
        val url = pictureUrls(wanted)

        fun pic(
            kind: String,
            code: String?,
        ) = code?.let { url[kind to it] }

        val text = detail?.text
        val skillText = text?.skills.orEmpty().associateBy { it.kind }
        val equipmentNames = text?.equipment.orEmpty().associate { (it.category to it.tier) to it.name }
        val giftNames = text?.gifts.orEmpty().associate { it.id to it.name }
        return Blocks(
            schoolEmblemUrl = pic(DetailPictureCodes.SCHOOL, school),
            profile =
                detail?.profile?.let {
                    StudentProfileResponse(
                        schoolYear = it.schoolYear,
                        age = it.age,
                        height = it.height,
                        birthday = it.birthday,
                        voiceActor = it.voiceActor,
                        designer = it.designer,
                        illustrator = it.illustrator,
                        hobby = text?.profile?.hobby,
                        intro = text?.profile?.intro,
                    )
                },
            stats = detail?.stats,
            weapon =
                detail?.weapon?.let {
                    StudentWeaponResponse(
                        type = weaponType,
                        name = text?.weapon?.name,
                        description = text?.weapon?.description,
                        imageUrl = pic(DetailPictureCodes.WEAPON, it.imageCode),
                        adaptationTerrain = it.adaptationTerrain,
                        adaptationValue = it.adaptationValue,
                        attack1 = it.attack1,
                        attack100 = it.attack100,
                        maxHp1 = it.maxHp1,
                        maxHp100 = it.maxHp100,
                        heal1 = it.heal1,
                        heal100 = it.heal100,
                        levelUpType = it.levelUpType,
                    )
                },
            equipment =
                detail?.equipment.orEmpty().map { slot ->
                    EquipmentSlotResponse(
                        category = slot.category,
                        tiers =
                            slot.tiers.map {
                                EquipmentTierResponse(
                                    tier = it.tier,
                                    name = equipmentNames[slot.category to it.tier],
                                    iconUrl =
                                        pic(
                                            DetailPictureCodes.EQUIPMENT,
                                            DetailPictureCodes.equipment(slot.category, it.tier),
                                        ),
                                    maxLevel = it.maxLevel,
                                    statTypes = it.statTypes,
                                    statValues = it.statValues,
                                )
                            },
                    )
                },
            gear =
                detail?.gear?.let {
                    StudentGearResponse(
                        name = text?.gear?.name,
                        iconUrl = pic(DetailPictureCodes.GEAR, studentId.toString()),
                        releasedJp = it.releasedJp,
                        releasedGlobal = it.releasedGlobal,
                        statTypes = it.statTypes,
                        statValues = it.statValues,
                        bondRanks = it.bondRanks,
                    )
                },
            skills =
                detail?.skills.orEmpty().sortedBy { it.kind.ordinal }.map {
                    val t = skillText[it.kind]
                    StudentSkillResponse(
                        kind = it.kind,
                        name = t?.name,
                        description = t?.description,
                        parameters = t?.parameters,
                        cost = it.cost,
                        range = it.range,
                        iconUrl = pic(DetailPictureCodes.SKILL, it.icon),
                    )
                },
            favoriteGifts =
                detail?.favoriteGifts.orEmpty().map {
                    FavoriteGiftResponse(
                        id = it.id,
                        name = giftNames[it.id],
                        iconUrl = pic(DetailPictureCodes.GIFT, it.id.toString()),
                        grade = it.grade,
                    )
                },
        )
    }

    /** The shown URL of each wanted (kind, code) that has one. */
    private fun pictureUrls(wanted: List<Pair<String, String>>): Map<Pair<String, String>, String> {
        if (wanted.isEmpty()) return emptyMap()
        val rows =
            dsl
                .select(DETAIL_PICTURES.KIND, DETAIL_PICTURES.CODE, DETAIL_PICTURES.STORAGE_KEY)
                .from(DETAIL_PICTURES)
                .where(
                    DSL
                        .row(
                            DETAIL_PICTURES.KIND,
                            DETAIL_PICTURES.CODE,
                        ).`in`(wanted.distinct().map { DSL.row(it.first, it.second) }),
                    DETAIL_PICTURES.TAKEN_DOWN.isFalse,
                    DETAIL_PICTURES.STORAGE_KEY.isNotNull,
                ).fetch()
        // The folder of each key, checked as the other pictures' prefixes are.
        val takenDown = AssetTakedown.takenDownOf(dsl, rows.map { folderOf(it.value3()!!) }.distinct())
        return rows
            .filter { folderOf(it.value3()!!) !in takenDown }
            .associate { (it.value1()!! to it.value2()!!) to assets.urlOf(it.value3())!! }
    }

    private fun folderOf(key: String) = key.substringBeforeLast('/', "") + "/"

    class Blocks(
        val schoolEmblemUrl: String?,
        val profile: StudentProfileResponse?,
        val stats: StudentStats?,
        val weapon: StudentWeaponResponse?,
        val equipment: List<EquipmentSlotResponse>,
        val gear: StudentGearResponse?,
        val skills: List<StudentSkillResponse>,
        val favoriteGifts: List<FavoriteGiftResponse>,
    )
}
