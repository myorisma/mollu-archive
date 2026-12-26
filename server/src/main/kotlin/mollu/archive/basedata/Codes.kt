package mollu.archive.basedata

import com.fasterxml.jackson.annotation.JsonValue

/**
 * Code values of the base data (plan step 3, section 2). The database, the API and the
 * corrections file all use the same lowercase [code]. The mapping to SchaleDB values lives here
 * and nowhere else; an unknown SchaleDB value makes that one item fail.
 */
interface BaseDataCode {
    @get:JsonValue
    val code: String
}

/** Looks up an enum constant by its lowercase code. Null when the code is unknown. */
inline fun <reified E> codeOf(code: String): E? where E : Enum<E>, E : BaseDataCode =
    enumValues<E>().firstOrNull { it.code == code }

/** Student role (`SquadType`). */
enum class Role(
    override val code: String,
    val schaleDb: String,
) : BaseDataCode {
    STRIKER("striker", "Main"),
    SPECIAL("special", "Support"),
    ;

    companion object {
        fun fromCode(code: String): Role? = codeOf<Role>(code)

        fun fromSchaleDb(value: String): Role? = entries.firstOrNull { it.schaleDb == value }
    }
}

/** Attack type of a student (`BulletType`). */
enum class AttackType(
    override val code: String,
    val schaleDb: String,
) : BaseDataCode {
    EXPLOSION("explosion", "Explosion"),
    PIERCE("pierce", "Pierce"),
    MYSTIC("mystic", "Mystic"),
    SONIC("sonic", "Sonic"),
    CHEMICAL("chemical", "Chemical"),
    ;

    companion object {
        fun fromCode(code: String): AttackType? = codeOf<AttackType>(code)

        fun fromSchaleDb(value: String): AttackType? = entries.firstOrNull { it.schaleDb == value }
    }
}

/**
 * Attack type of a boss (`BulletType`, `BulletTypeInsane`; spec 5 "공격 타입 (boss)"). Apart from
 * [AttackType] because only a boss has `normal` (일반).
 */
enum class BossAttackType(
    override val code: String,
    val schaleDb: String,
) : BaseDataCode {
    NORMAL("normal", "Normal"),
    EXPLOSION("explosion", "Explosion"),
    PIERCE("pierce", "Pierce"),
    MYSTIC("mystic", "Mystic"),
    SONIC("sonic", "Sonic"),
    CHEMICAL("chemical", "Chemical"),
    ;

    companion object {
        fun fromCode(code: String): BossAttackType? = codeOf<BossAttackType>(code)

        fun fromSchaleDb(value: String): BossAttackType? = entries.firstOrNull { it.schaleDb == value }
    }
}

/**
 * Armor type: the defense type of a student and the armor type of a boss (`ArmorType`,
 * `SubArmorType`, the keys of `OpenDifficulty`).
 */
enum class ArmorType(
    override val code: String,
    val schaleDb: String,
) : BaseDataCode {
    LIGHT("light", "LightArmor"),
    HEAVY("heavy", "HeavyArmor"),
    SPECIAL("special", "Unarmed"),
    ELASTIC("elastic", "ElasticArmor"),
    COMPOSITE("composite", "CompositeArmor"),
    ;

    companion object {
        fun fromCode(code: String): ArmorType? = codeOf<ArmorType>(code)

        fun fromSchaleDb(value: String): ArmorType? = entries.firstOrNull { it.schaleDb == value }
    }
}

/** Tactic role of a student (`TacticRole`). Tells apart students with the same name. */
enum class TacticRole(
    override val code: String,
    val schaleDb: String,
) : BaseDataCode {
    DEALER("dealer", "DamageDealer"),
    TANKER("tanker", "Tanker"),
    HEALER("healer", "Healer"),
    SUPPORTER("supporter", "Supporter"),
    VEHICLE("vehicle", "Vehicle"),
    ;

    companion object {
        fun fromCode(code: String): TacticRole? = codeOf<TacticRole>(code)

        fun fromSchaleDb(value: String): TacticRole? = entries.firstOrNull { it.schaleDb == value }
    }
}

/** A student's position (SchaleDB `Position`, spec 6.2 `students.position`; my students plan 3). */
enum class Position(
    override val code: String,
    val schaleDb: String,
) : BaseDataCode {
    FRONT("front", "Front"),
    MIDDLE("middle", "Middle"),
    BACK("back", "Back"),
    ;

    companion object {
        fun fromSchaleDb(value: String): Position? = entries.firstOrNull { it.schaleDb == value }
    }
}

/**
 * How a student is recruited (`IsLimited`, design standard 43.5 item 6): the pickup band's kind.
 * [schaleDb] is the value at the global slot. 아카이브 (4) is a launch-era student moved out of the
 * regular pool.
 */
enum class RecruitKind(
    override val code: String,
    val schaleDb: Int,
) : BaseDataCode {
    REGULAR("regular", 0),
    LIMITED("limited", 1),
    WELFARE("welfare", 2),
    FES("fes", 3),
    ARCHIVE("archive", 4),
    ;

    companion object {
        fun fromCode(code: String): RecruitKind? = codeOf<RecruitKind>(code)

        fun fromSchaleDb(value: Int): RecruitKind? = entries.firstOrNull { it.schaleDb == value }
    }
}

/** Terrain of a boss or a season (`Terrain`). Declaration order is the API order. */
enum class Terrain(
    override val code: String,
    val schaleDb: String,
) : BaseDataCode {
    STREET("street", "Street"),
    OUTDOOR("outdoor", "Outdoor"),
    INDOOR("indoor", "Indoor"),
    ;

    companion object {
        fun fromCode(code: String): Terrain? = codeOf<Terrain>(code)

        fun fromSchaleDb(value: String): Terrain? = entries.firstOrNull { it.schaleDb == value }
    }
}

/**
 * A student's terrain aptitude (`StreetBattleAdaptation`, `OutdoorBattleAdaptation`,
 * `IndoorBattleAdaptation`; Step 12 plan A4.1). The columns keep SchaleDB's number; this is the
 * one place that turns it into a rank. Checked against the data on 2026-12-21: the base numbers
 * run 0–4 and never 5, and every 고유 무기 `AdaptationValue` added to its terrain's number stays
 * at most 5 (221 of 284 reach exactly 5), so 5 is SS, reached only through the weapon, and 0 is D.
 */
enum class TerrainAptitude(
    override val code: String,
    val schaleDb: Int,
) : BaseDataCode {
    D("d", 0),
    C("c", 1),
    B("b", 2),
    A("a", 3),
    S("s", 4),
    SS("ss", 5),
    ;

    companion object {
        fun fromSchaleDb(value: Int): TerrainAptitude? = entries.firstOrNull { it.schaleDb == value }
    }
}

/**
 * Schedule region. [schaleDb] is `config.Regions[].Name`; [schaleDbIndex] is the position in
 * `RaidSeasons`, `IsReleased` and `MaxDifficulty`. Index 2 (China) is not read.
 */
enum class Region(
    override val code: String,
    val schaleDb: String,
    val schaleDbIndex: Int,
) : BaseDataCode {
    JP("jp", "Jp", 0),
    GLOBAL("global", "Global", 1),
    ;

    companion object {
        fun fromCode(code: String): Region? = codeOf<Region>(code)
    }
}

/** Content. [schaleDb] is the list name inside one `RaidSeasons` entry. */
enum class Content(
    override val code: String,
    val schaleDb: String,
) : BaseDataCode {
    TOTAL_ASSAULT("total_assault", "Seasons"),
    GRAND_ASSAULT("grand_assault", "EliminateSeasons"),
    ;

    companion object {
        fun fromCode(code: String): Content? = codeOf<Content>(code)
    }
}

/** A boss skill's kind, SchaleDB `RaidSkills[].SkillType` (boss info plan 6: EX or 강화). */
enum class BossSkillKind(
    override val code: String,
    val schaleDb: String,
) : BaseDataCode {
    EX("ex", "Ex"),
    PASSIVE("passive", "Passive"),
    ;

    companion object {
        fun fromCode(code: String): BossSkillKind? = codeOf<BossSkillKind>(code)

        fun fromSchaleDb(value: String): BossSkillKind? = entries.firstOrNull { it.schaleDb == value }
    }
}

/** Where a [BossHpBars] count comes from (boss info plan 5): typed in from a clear video, or worked out. */
enum class HpBarSource(
    override val code: String,
) : BaseDataCode {
    TYPED("typed"),
    COMPUTED("computed"),
}

/** Difficulty. SchaleDB writes it as the index 0..7, which is the declaration order here. */
enum class Difficulty(
    override val code: String,
) : BaseDataCode {
    NORMAL("normal"),
    HARD("hard"),
    VERY_HARD("very_hard"),
    HARDCORE("hardcore"),
    EXTREME("extreme"),
    INSANE("insane"),
    TORMENT("torment"),
    LUNATIC("lunatic"),
    ;

    val schaleDbIndex: Int get() = ordinal

    companion object {
        fun fromCode(code: String): Difficulty? = codeOf<Difficulty>(code)

        fun fromSchaleDb(index: Int): Difficulty? = entries.getOrNull(index)
    }
}
