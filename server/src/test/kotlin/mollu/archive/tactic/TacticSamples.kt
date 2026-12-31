package mollu.archive.tactic

import mollu.archive.basedata.ArmorType
import mollu.archive.basedata.Content
import mollu.archive.basedata.Difficulty
import mollu.archive.basedata.Terrain
import mollu.archive.tactic.document.Block
import mollu.archive.tactic.document.CURRENT_SCHEMA_VERSION
import mollu.archive.tactic.document.CardPictureRef
import mollu.archive.tactic.document.Member
import mollu.archive.tactic.document.MemberSpec
import mollu.archive.tactic.document.Party
import mollu.archive.tactic.document.Potential
import mollu.archive.tactic.document.SkillLevels
import mollu.archive.tactic.document.Slot
import mollu.archive.tactic.document.StartHp
import mollu.archive.tactic.document.Step
import mollu.archive.tactic.document.TacticDocument
import mollu.archive.tactic.document.Target
import mollu.archive.tactic.document.Timing
import java.math.BigDecimal

/**
 * Builders of tactic content for the validator tests. The document types have no default values
 * (plan step 6, section 3), so the defaults live here. By default the content is valid for the
 * base data of [TacticTestData]: boss alpha, total assault, outdoor, heavy, insane, one party of
 * 10001 and 20001 and one card.
 */
object TacticSamples {
    fun content(
        title: String = "제목",
        description: String = "",
        bossKey: String = TacticTestData.ALPHA,
        content: Content = Content.TOTAL_ASSAULT,
        terrain: Terrain = Terrain.OUTDOOR,
        armorType: ArmorType = ArmorType.HEAVY,
        difficulty: Difficulty = Difficulty.INSANE,
        seasonId: Long? = null,
        videoUrl: String? = null,
        score: String? = null,
        clearTime: String? = null,
        document: TacticDocument = document(),
    ): TacticContent =
        TacticContent(
            title,
            description,
            bossKey,
            content,
            terrain,
            armorType,
            difficulty,
            seasonId,
            videoUrl,
            score,
            clearTime,
            document,
        )

    fun document(
        parties: List<Party> = listOf(party()),
        schemaVersion: Int = CURRENT_SCHEMA_VERSION,
    ): TacticDocument = TacticDocument(schemaVersion, parties)

    fun party(
        members: List<Member> =
            listOf(
                member(Slot.STRIKER1, TacticTestData.STRIKER_10001),
                member(Slot.SPECIAL1, TacticTestData.SPECIAL_20001),
            ),
        startSkills: List<Int> = members.take(1).map { it.studentId },
        steps: List<Step> = listOf(card("s1", blocks = listOf(ex("b1")))),
        name: String? = null,
        // Required on save for a party with a student (Q17).
        startHp: StartHp? = StartHp(BigDecimal("111"), BigDecimal("1000")),
    ): Party = Party(name, members, startSkills, startHp, steps)

    fun emptyParty(): Party = Party(null, emptyList(), emptyList(), null, emptyList())

    fun member(
        slot: Slot,
        studentId: Int,
        assist: Boolean = false,
        spec: MemberSpec? = null,
        perfect: Boolean? = null,
    ): Member = Member(slot, studentId, assist, spec, perfect)

    fun spec(
        level: Int? = null,
        star: Int? = null,
        weaponStar: Int? = null,
        weaponLevel: Int? = null,
        skills: SkillLevels? = null,
        equipmentTiers: List<Int>? = null,
        uniqueItemTier: Int? = null,
        bondRank: Int? = null,
        potential: Potential? = null,
    ): MemberSpec =
        MemberSpec(
            level = level,
            star = star,
            weaponStar = weaponStar,
            weaponLevel = weaponLevel,
            skills = skills,
            equipmentTiers = equipmentTiers,
            uniqueItemTier = uniqueItemTier,
            bondRank = bondRank,
            potential = potential,
        )

    fun card(
        id: String,
        timing: Timing = Timing.None,
        blocks: List<Block> = emptyList(),
        memo: String? = null,
        picture: String? = null,
    ): Step.Card = Step.Card(id, timing, blocks, memo, picture?.let(::CardPictureRef))

    fun divider(
        id: String,
        label: String = "구분",
    ): Step.Divider = Step.Divider(id, label)

    fun ex(
        id: String,
        studentId: Int = TacticTestData.STRIKER_10001,
        variant: String? = null,
        target: Target? = null,
        exTagId: Long? = null,
        secondTarget: Target? = null,
    ): Block.Ex = Block.Ex(id, studentId, variant, target, exTagId, secondTarget)

    fun gimmick(
        id: String,
        gimmickId: Long,
        target: Target? = null,
    ): Block.Gimmick = Block.Gimmick(id, gimmickId, target)

    fun cost(value: String): Timing.Cost = Timing.Cost(BigDecimal(value))
}
