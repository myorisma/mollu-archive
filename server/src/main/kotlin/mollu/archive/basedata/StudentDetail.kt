package mollu.archive.basedata

import tools.jackson.core.StreamReadConstraints
import tools.jackson.core.StreamReadFeature
import tools.jackson.core.json.JsonFactory
import tools.jackson.databind.DeserializationFeature
import tools.jackson.databind.MapperFeature
import tools.jackson.databind.cfg.CoercionAction
import tools.jackson.databind.cfg.CoercionInputShape
import tools.jackson.databind.cfg.EnumFeature
import tools.jackson.databind.json.JsonMapper
import tools.jackson.databind.type.LogicalType
import tools.jackson.module.kotlin.KotlinModule

/**
 * `students.detail` (V57; spec 6.2, Step 12 plan A4.3): the student detail's blocks in our own
 * shape, written by the import from the SchaleDB files and read back only through [StudentDetailJson].
 *
 * Numbers, codes and picture codes sit in the blocks; every game text sits in [text], one key per
 * [GameTextKind], so a `game_text_hidden` row clears one kind with one update (plan A7). A field
 * the source does not have is null (or an empty list).
 */
data class StudentDetail(
    val stats: StudentStats,
    val weapon: StudentWeapon?,
    /** Null when the student has no 애용품. */
    val gear: StudentGear?,
    /** In the order of [SkillKind]; a kind the student does not have is left out. */
    val skills: List<StudentSkill>,
    /** The student's three equipment slots; [EquipmentSlot.tiers] from `equipment.min.json`. */
    val equipment: List<EquipmentSlot>,
    val profile: StudentProfile,
    val favoriteGifts: List<FavoriteGift>,
    val text: StudentDetailText,
    /** The Korean name of the student club (`localization` `Club`); null when it has none. */
    val clubName: String? = null,
) {
    /** This detail with the text of [kinds] taken out. */
    fun withoutText(kinds: Set<GameTextKind>): StudentDetail =
        if (kinds.isEmpty()) this else copy(text = text.without(kinds))
}

/** The base numbers the stat calculator reads (plan A4.1 "Stats"); `1` is level 1, `100` level 100. */
data class StudentStats(
    val maxHp1: Int?,
    val maxHp100: Int?,
    val attack1: Int?,
    val attack100: Int?,
    val defense1: Int?,
    val defense100: Int?,
    val heal1: Int?,
    val heal100: Int?,
    val accuracy: Int?,
    val dodge: Int?,
    val critical: Int?,
    val criticalDamage: Int?,
    val stability: Int?,
    val range: Int?,
    val regenCost: Int?,
    val ammoCount: Int?,
    val ammoCost: Int?,
    val defensePenetration1: Int?,
    val defensePenetration100: Int?,
    /** `FavorStatType`: the stats the bond raises. */
    val bondStatTypes: List<String>,
    /** `FavorStatValue`: per bond step, one value for each of [bondStatTypes]. */
    val bondStatValues: List<List<Int>>,
)

/** The 고유 무기's numbers (`Weapon`, `WeaponType`, `WeaponImg`). */
data class StudentWeapon(
    /** `WeaponImg`, the code of its picture (`detail_pictures` kind `weapon`). */
    val imageCode: String?,
    /** `AdaptationType`: the terrain the weapon raises at ★3. */
    val adaptationTerrain: Terrain?,
    val adaptationValue: Int?,
    val attack1: Int?,
    val attack100: Int?,
    val maxHp1: Int?,
    val maxHp100: Int?,
    val heal1: Int?,
    val heal100: Int?,
    /** `StatLevelUpType`, as SchaleDB writes it (`Standard`, `LateBloom`, `Premature`). */
    val levelUpType: String?,
)

/** The 애용품 (`Gear`). No description is kept (design 68.7). */
data class StudentGear(
    val releasedJp: Boolean,
    val releasedGlobal: Boolean,
    val statTypes: List<String>,
    /** Per stat of [statTypes], one value per tier (T1, T2). */
    val statValues: List<List<Int>>,
    /** `config.Regions[Jp].GearBondReq`: the bond rank each tier needs. */
    val bondRanks: List<Int>,
)

/** One skill's numbers. Its name, description and parameters are in [StudentDetailText.skills]. */
data class StudentSkill(
    val kind: SkillKind,
    /** EX cost per level; empty for the others. */
    val cost: List<Int>,
    val range: Int?,
    /** `Icon`, the code of its picture (`detail_pictures` kind `skill`). */
    val icon: String?,
)

/** The skill kinds in screen order: 일반 공격, EX, 기본 (+), 강화 (+), 서브 (plan A6.2). */
enum class SkillKind(
    override val code: String,
    val schaleDb: String,
) : BaseDataCode {
    NORMAL("normal", "Normal"),
    EX("ex", "Ex"),
    BASIC("basic", "Public"),

    /** The 기본 skill as the 애용품 T2 turns it. */
    BASIC_PLUS("basicPlus", "GearPublic"),
    ENHANCED("enhanced", "Passive"),

    /** The 강화 skill as the 고유 무기 ★2 turns it. */
    ENHANCED_PLUS("enhancedPlus", "WeaponPassive"),
    SUB("sub", "ExtraPassive"),
}

/** One equipment slot: its category (`Equipment[]`) and the category's tiers. */
data class EquipmentSlot(
    /** SchaleDB's category, e.g. `Shoes`; with the tier, the code of its picture. */
    val category: String,
    /** T1 upward; empty when `equipment.min.json` has never been read. */
    val tiers: List<EquipmentTier>,
)

/** One tier of an equipment category (`equipment.min.json`). */
data class EquipmentTier(
    val tier: Int,
    val maxLevel: Int?,
    val statTypes: List<String>,
    /** Per stat of [statTypes], the value at level 1 and at [maxLevel]. */
    val statValues: List<List<Int>>,
)

/** The 프로필 facts that are not game text (plan A2.2 프로필). */
data class StudentProfile(
    val schoolYear: String?,
    val age: String?,
    val height: String?,
    val birthday: String?,
    /** `CharacterVoice`: the Japanese name only. */
    val voiceActor: String?,
    val designer: String?,
    val illustrator: String?,
)

/** A favourite gift (`items.min.json`, `Category` `Favor`); its name is in [StudentDetailText.gifts]. */
data class FavoriteGift(
    val id: Int,
    val grade: GiftGrade,
)

/** How much the student likes a gift: the count of matching tags (three or more, two, one). */
enum class GiftGrade(
    override val code: String,
) : BaseDataCode {
    BEST("best"),
    LOVE("love"),
    LIKE("like"),
}

/**
 * The game text of the detail (spec 11.1 "Exception: student detail game text"), one key per
 * [GameTextKind]. A kind is null when its flag is on or the source has none.
 */
data class StudentDetailText(
    val skills: List<SkillText>? = null,
    val weapon: WeaponText? = null,
    val profile: ProfileText? = null,
    val equipment: List<EquipmentName>? = null,
    val gear: GearText? = null,
    val gifts: List<GiftName>? = null,
) {
    fun without(kinds: Set<GameTextKind>): StudentDetailText =
        StudentDetailText(
            skills = skills.takeUnless { GameTextKind.SKILLS in kinds },
            weapon = weapon.takeUnless { GameTextKind.WEAPON in kinds },
            profile = profile.takeUnless { GameTextKind.PROFILE in kinds },
            equipment = equipment.takeUnless { GameTextKind.EQUIPMENT in kinds },
            gear = gear.takeUnless { GameTextKind.GEAR in kinds },
            gifts = gifts.takeUnless { GameTextKind.GIFTS in kinds },
        )
}

/** `Name`, `Desc` (with SchaleDB's `<?n>` and `<b:…>` marks) and `Parameters` of one skill. */
data class SkillText(
    val kind: SkillKind,
    val name: String?,
    val description: String?,
    /** Per `<?n>`, one text per level. */
    val parameters: List<List<String>>,
)

data class WeaponText(
    val name: String?,
    val description: String?,
)

/** `ProfileIntroduction` and `Hobby`. */
data class ProfileText(
    val intro: String?,
    val hobby: String?,
)

data class EquipmentName(
    val category: String,
    val tier: Int,
    val name: String,
)

data class GearText(
    val name: String?,
)

data class GiftName(
    val id: Int,
    val name: String,
)

/**
 * The scope of `operation_flags` `game_text_hidden` (V57; plan A7): one kind of game text. The
 * [code] is also the key of [StudentDetailText] in the stored JSON.
 */
enum class GameTextKind(
    override val code: String,
) : BaseDataCode {
    SKILLS("skills"),
    WEAPON("weapon"),
    PROFILE("profile"),
    EQUIPMENT("equipment"),
    GEAR("gear"),
    GIFTS("gifts"),
    ;

    companion object {
        fun fromCode(code: String): GameTextKind? = codeOf<GameTextKind>(code)
    }
}

/**
 * The one strict mapper of `students.detail` (plan A4.3): unknown fields, missing non-null fields
 * and loose coercion are rejected, as with the tactic document (TacticJson, spec 6.5-11). Built
 * from Jackson 3's defaults, not Boot's mapper, so a `spring.jackson.*` setting cannot loosen it.
 */
object StudentDetailJson {
    /** A detail is a few kilobytes (about 10 with the equipment tiers); anything far larger is not one. */
    const val MAX_LENGTH = 256 * 1024

    private const val MAX_NESTING_DEPTH = 8

    private const val MAX_NUMBER_LENGTH = 32

    private val factory: JsonFactory =
        JsonFactory
            .builder()
            .streamReadConstraints(
                StreamReadConstraints
                    .builder()
                    .maxDocumentLength(MAX_LENGTH.toLong())
                    .maxNestingDepth(MAX_NESTING_DEPTH)
                    .maxNumberLength(MAX_NUMBER_LENGTH)
                    .build(),
            ).build()

    val mapper: JsonMapper =
        JsonMapper
            .builder(factory)
            .addModule(KotlinModule.Builder().build())
            .enable(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES)
            .enable(DeserializationFeature.FAIL_ON_NULL_FOR_PRIMITIVES)
            .enable(DeserializationFeature.FAIL_ON_TRAILING_TOKENS)
            .disable(DeserializationFeature.ACCEPT_FLOAT_AS_INT)
            .enable(EnumFeature.FAIL_ON_NUMBERS_FOR_ENUMS)
            .enable(StreamReadFeature.STRICT_DUPLICATE_DETECTION)
            .disable(MapperFeature.ALLOW_COERCION_OF_SCALARS)
            .withCoercionConfig(LogicalType.Textual) {
                it.setCoercion(CoercionInputShape.Integer, CoercionAction.Fail)
                it.setCoercion(CoercionInputShape.Float, CoercionAction.Fail)
                it.setCoercion(CoercionInputShape.Boolean, CoercionAction.Fail)
            }.build()

    fun write(detail: StudentDetail): String = mapper.writeValueAsString(detail)

    fun read(json: String): StudentDetail = mapper.readValue(json, StudentDetail::class.java)
}
