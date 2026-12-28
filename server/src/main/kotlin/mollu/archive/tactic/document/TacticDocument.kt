package mollu.archive.tactic.document

import com.fasterxml.jackson.annotation.JsonInclude
import com.fasterxml.jackson.annotation.JsonTypeInfo
import com.fasterxml.jackson.annotation.JsonTypeName
import io.swagger.v3.oas.annotations.media.Schema
import java.math.BigDecimal

// The tactic document of spec 6.3 (plan step 6, section 3). Only TacticJson.mapper reads and
// writes it, for requests and for the jsonb column alike.
//
// - No Kotlin default values anywhere: a missing non-null item (an ID, a list, a boolean) is
//   rejected and a missing nullable one reads as null, so OpenAPI's `required` matches the server.
//   Exceptions: Block.Ex.secondTarget and Party.clearTime default to null, so the code that builds
//   those types did not change when the fields were added.
// - Every type carries @JsonInclude(NON_NULL): null items are left out inside the document (spec
//   6.3 "비운 항목"), while the request and response envelopes still write their nulls. On a
//   sealed interface the annotation reaches its subtypes.
// - Subtypes share simple names (Block.Gimmick and Target.Gimmick), so each has a schema name.

/**
 * Raising it takes a migration that moves the stored documents and changes the column check. 2:
 * the starting HP became `{ bars, man }` (spec 6.3, V17); the server reads only version 2.
 */
const val CURRENT_SCHEMA_VERSION = 2

@JsonInclude(JsonInclude.Include.NON_NULL)
data class TacticDocument(
    val schemaVersion: Int,
    val parties: List<Party>,
)

@JsonInclude(JsonInclude.Include.NON_NULL)
data class Party(
    val name: String?,
    val members: List<Member>,
    /** Student IDs of this party's members (spec 6.5-3). */
    val startSkills: List<Int>,
    val startHp: StartHp?,
    val steps: List<Step>,
    /** The time this party spent, free text (spec 6.3 "Clear time per party"); read only for now. */
    val clearTime: String? = null,
)

@JsonInclude(JsonInclude.Include.NON_NULL)
data class Member(
    val slot: Slot,
    val studentId: Int,
    val assist: Boolean,
    val spec: MemberSpec?,
    /**
     * 퍼펙트 적용 is on for this member (spec 6.3). Missing means off. It only marks: [spec] keeps the
     * values typed under it, and the screens show the 퍼펙트 ones while it is on.
     */
    val perfect: Boolean?,
)

@JsonInclude(JsonInclude.Include.NON_NULL)
data class MemberSpec(
    /** The student level (spec 6.3). Added within schema version 1: older documents lack it. */
    val level: Int?,
    val star: Int?,
    val weaponStar: Int?,
    val weaponLevel: Int?,
    val skills: SkillLevels?,
    val equipmentTiers: List<Int>?,
    val uniqueItemTier: Int?,
    val bondRank: Int?,
    val potential: Potential?,
)

/** EX, basic, enhanced and sub skill, in the in-game order. */
@JsonInclude(JsonInclude.Include.NON_NULL)
data class SkillLevels(
    val ex: Int?,
    val basic: Int?,
    val enhanced: Int?,
    val sub: Int?,
)

/**
 * The potential levels (능력 개방 단계) of max HP, attack and healing (plan step 9, section 3.2,
 * decision 4). They took the place of step 6's `stats`, which meant other numbers; V7 removed it
 * from the stored documents.
 */
@JsonInclude(JsonInclude.Include.NON_NULL)
data class Potential(
    val maxHp: Int?,
    val attack: Int?,
    val healing: Int?,
)

/**
 * The boss's HP when the party goes in (spec 6.3): the number of HP bars (줄) and the HP in ten
 * thousands (만). Either may be empty; the screen shows them together as "111줄/1000만".
 */
@JsonInclude(JsonInclude.Include.NON_NULL)
data class StartHp(
    val bars: BigDecimal?,
    val man: BigDecimal?,
)

enum class Slot(
    override val code: String,
) : CodeValue {
    STRIKER1("striker1"),
    STRIKER2("striker2"),
    STRIKER3("striker3"),
    STRIKER4("striker4"),
    SPECIAL1("special1"),
    SPECIAL2("special2"),
}

@JsonInclude(JsonInclude.Include.NON_NULL)
@JsonTypeInfo(use = JsonTypeInfo.Id.NAME, include = JsonTypeInfo.As.PROPERTY, property = "kind")
sealed interface Step {
    /** Made by the screen; unique among the steps and blocks of one document (spec 6.3). */
    val id: String

    @JsonTypeName("card")
    @Schema(name = "CardStep")
    data class Card(
        override val id: String,
        val timing: Timing,
        val blocks: List<Block>,
        val memo: String?,
        /**
         * The card's picture (Step 14b, spec 6.3): only the ID the upload gave. The address, size and
         * state are read from `card_pictures` and answered in the side map `pictures`. Optional, so
         * `schemaVersion` stays.
         */
        val picture: CardPictureRef?,
    ) : Step

    @JsonTypeName("divider")
    @Schema(name = "DividerStep")
    data class Divider(
        override val id: String,
        val label: String,
    ) : Step
}

/** `{ "id": "p_…" }`: a card picture's ID, `p_` and 16 hex digits, checked on save (spec 6.5-14). */
@JsonInclude(JsonInclude.Include.NON_NULL)
@Schema(name = "CardPictureRef")
data class CardPictureRef(
    val id: String,
)

@JsonInclude(JsonInclude.Include.NON_NULL)
@JsonTypeInfo(use = JsonTypeInfo.Id.NAME, include = JsonTypeInfo.As.PROPERTY, property = "type")
sealed interface Timing {
    @JsonTypeName("cost")
    @Schema(name = "CostTiming")
    data class Cost(
        val value: BigDecimal,
    ) : Timing

    /** `mm:ss.SSS`, checked by the validator. */
    @JsonTypeName("timeRemaining")
    @Schema(name = "TimeRemainingTiming")
    data class TimeRemaining(
        val value: String,
    ) : Timing

    /** `Auto` (spec 6.3). Provisional, like [Immediate]: settled once the editor has been used. */
    @JsonTypeName("auto")
    @Schema(name = "AutoTiming")
    data object Auto : Timing

    /** Right after the card before it (`즉시`, spec 6.3). */
    @JsonTypeName("immediate")
    @Schema(name = "ImmediateTiming")
    data object Immediate : Timing

    /**
     * The timing is left empty: the card's first block tells when (a groggy block before an EX
     * skill), or the author did not write one. "Right after the card before it" is [Immediate];
     * a none saved before step 8 stays none, as its meaning is not known (spec 6.3).
     */
    @JsonTypeName("none")
    @Schema(name = "NoneTiming")
    data object None : Timing
}

@JsonInclude(JsonInclude.Include.NON_NULL)
@JsonTypeInfo(use = JsonTypeInfo.Id.NAME, include = JsonTypeInfo.As.PROPERTY, property = "type")
sealed interface Block {
    /** Made by the screen; unique among the steps and blocks of one document (spec 6.3). */
    val id: String

    /**
     * No target (null or missing) means "none". [exTagId] names one of the student's EX step tags
     * (`student_ex_tags`, spec 6.3 "EX 단계 태그"); without one the block is a plain EX. Only `ex`
     * has it: the strict mapper refuses it on `basic` and `copy`. [secondTarget] is a second
     * student beside a student [target], only when the tag has `target_count` 2 (spec 6.3 "Second
     * target of an EX block"); the validator checks it.
     */
    @JsonTypeName("ex")
    @Schema(name = "ExBlock")
    data class Ex(
        override val id: String,
        val studentId: Int,
        val variant: String?,
        val target: Target?,
        val exTagId: Long?,
        val secondTarget: Target? = null,
    ) : Block

    @JsonTypeName("basic")
    @Schema(name = "BasicBlock")
    data class Basic(
        override val id: String,
        val studentId: Int,
        val variant: String?,
        val target: Target?,
    ) : Block

    /**
     * A copied skill (사본, spec 6.3): [studentId] is the student whose skill was copied, not the
     * copier. It has no `variant`, so the strict mapper refuses one. Whether the party has the
     * copier, or the student is a member, is not checked on save (spec 6.3, 6.5).
     */
    @JsonTypeName("copy")
    @Schema(name = "CopyBlock")
    data class Copy(
        override val id: String,
        val studentId: Int,
        val target: Target?,
    ) : Block

    /**
     * [target] is allowed only of kind `student`, only when the gimmick has the student target flag,
     * and only for a member of the party (퇴각, spec 6.3, 6.5-2); the validator checks it.
     */
    @JsonTypeName("gimmick")
    @Schema(name = "GimmickBlock")
    data class Gimmick(
        override val id: String,
        val gimmickId: Long,
        val target: Target?,
    ) : Block

    @JsonTypeName("custom")
    @Schema(name = "CustomBlock")
    data class Custom(
        override val id: String,
        val label: String,
    ) : Block
}

@JsonInclude(JsonInclude.Include.NON_NULL)
@JsonTypeInfo(use = JsonTypeInfo.Id.NAME, include = JsonTypeInfo.As.PROPERTY, property = "kind")
sealed interface Target {
    @JsonTypeName("student")
    @Schema(name = "StudentTarget")
    data class Student(
        val studentId: Int,
    ) : Target

    @JsonTypeName("boss")
    @Schema(name = "BossTarget")
    data object Boss : Target

    @JsonTypeName("gimmick")
    @Schema(name = "GimmickTarget")
    data class Gimmick(
        val gimmickId: Long,
    ) : Target

    @JsonTypeName("custom")
    @Schema(name = "CustomTarget")
    data class Custom(
        val label: String,
    ) : Target
}
