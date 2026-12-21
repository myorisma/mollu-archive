package mollu.archive.basedata

import mollu.archive.assets.AssetTakedown
import mollu.archive.assets.AssetsProperties
import mollu.archive.assets.DetailPictureKind
import mollu.archive.jooq.tables.references.DETAIL_PICTURES
import org.jooq.DSLContext
import org.jooq.impl.DSL

/**
 * The code each block looks its `detail_pictures` row up by ([DetailPictureKind]): the school code,
 * `WeaponImg`, the skill `Icon`, `<Category>_T<tier>`, the 애용품 by student ID, a gift by item ID.
 */
internal object DetailPictureCodes {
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
                school?.let { add(DetailPictureKind.SCHOOL.value to it) }
                detail?.weapon?.imageCode?.let { add(DetailPictureKind.WEAPON.value to it) }
                detail?.skills?.forEach { s -> s.icon?.let { add(DetailPictureKind.SKILL.value to it) } }
                detail?.equipment?.forEach { slot ->
                    slot.tiers.forEach {
                        add(DetailPictureKind.EQUIPMENT.value to DetailPictureCodes.equipment(slot.category, it.tier))
                    }
                }
                if (detail?.gear != null) add(DetailPictureKind.GEAR.value to studentId.toString())
                detail?.favoriteGifts?.forEach { add(DetailPictureKind.GIFT.value to it.id.toString()) }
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
            schoolEmblemUrl = pic(DetailPictureKind.SCHOOL.value, school),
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
                        imageUrl = pic(DetailPictureKind.WEAPON.value, it.imageCode),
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
                                            DetailPictureKind.EQUIPMENT.value,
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
                        iconUrl = pic(DetailPictureKind.GEAR.value, studentId.toString()),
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
                        iconUrl = pic(DetailPictureKind.SKILL.value, it.icon),
                    )
                },
            favoriteGifts =
                detail?.favoriteGifts.orEmpty().map {
                    FavoriteGiftResponse(
                        id = it.id,
                        name = giftNames[it.id],
                        iconUrl = pic(DetailPictureKind.GIFT.value, it.id.toString()),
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
        // Each kind's prefix, as the other pictures' (V57 keeps every key under its kind's prefix).
        val takenDown = AssetTakedown.takenDownOf(dsl, DetailPictureKind.entries.map { it.prefix })
        val hiddenKinds = DetailPictureKind.entries.filter { it.prefix in takenDown }.map { it.value }
        return rows
            .filter { it.value1() !in hiddenKinds }
            .associate { (it.value1()!! to it.value2()!!) to assets.urlOf(it.value3())!! }
    }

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
