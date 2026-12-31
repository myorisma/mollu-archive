package mollu.archive.tactic

import mollu.archive.basedata.ArmorType
import mollu.archive.basedata.Content
import mollu.archive.basedata.Difficulty
import mollu.archive.basedata.Terrain
import mollu.archive.jooq.tables.references.STUDENT_EX_TAGS
import mollu.archive.tactic.TacticSamples.card
import mollu.archive.tactic.TacticSamples.content
import mollu.archive.tactic.TacticSamples.document
import mollu.archive.tactic.TacticSamples.ex
import mollu.archive.tactic.TacticSamples.gimmick
import mollu.archive.tactic.TacticSamples.member
import mollu.archive.tactic.TacticSamples.party
import mollu.archive.tactic.TacticTestData.ALPHA_GIMMICK
import mollu.archive.tactic.TacticTestData.BRAVO
import mollu.archive.tactic.TacticTestData.BRAVO_GIMMICK
import mollu.archive.tactic.TacticTestData.COMMON_GIMMICK
import mollu.archive.tactic.TacticTestData.EX_TAG_10001
import mollu.archive.tactic.TacticTestData.EX_TAG_10001_OFF
import mollu.archive.tactic.TacticTestData.EX_TAG_20001
import mollu.archive.tactic.TacticTestData.SPECIAL_20001
import mollu.archive.tactic.TacticTestData.STRIKER_10001
import mollu.archive.tactic.document.Block
import mollu.archive.tactic.document.Slot
import mollu.archive.tactic.document.Target
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import kotlin.test.assertEquals

/**
 * Test 14 (plan step 6, section 9): the validator with the jOOQ [TacticReferences] against the
 * rows of [TacticTestData], for spec 6.5-2 and 6.5-4 to 6.5-7. Test 2 uses a fake and would pass
 * even if the queries read the wrong columns. No service or controller is involved.
 *
 * Unless a case says otherwise the tactic is alpha, total assault, outdoor, heavy, insane.
 */
class TacticReferencesDbTest : TacticDbTest() {
    @Autowired
    lateinit var validator: TacticValidator

    private fun errors(tactic: TacticContent): List<TacticError> = validator.validateSave(tactic, Visibility.PRIVATE)

    private fun only(
        reason: TacticReason,
        path: String,
    ) = listOf(TacticError(reason, path))

    private val blocks = "/tactic/document/parties/0/steps/0/blocks"

    @Test
    fun `6_5-2 students and gimmicks come from their tables`() {
        val unknownStudent =
            content(
                document =
                    document(
                        listOf(
                            party(
                                members = listOf(member(Slot.STRIKER1, 99999), member(Slot.SPECIAL1, SPECIAL_20001)),
                                startSkills = emptyList(),
                            ),
                        ),
                    ),
            )
        assertEquals(
            only(TacticReason.UNKNOWN_STUDENT, "/tactic/document/parties/0/members/0/studentId"),
            errors(unknownStudent),
        )

        fun withBlocks(vararg list: Block) =
            content(document = document(listOf(party(steps = listOf(card("s1", blocks = list.toList()))))))

        assertEquals(only(TacticReason.UNKNOWN_GIMMICK, "$blocks/0/gimmickId"), errors(withBlocks(gimmick("b1", 99))))
        assertEquals(
            only(TacticReason.GIMMICK_OF_OTHER_BOSS, "$blocks/0/gimmickId"),
            errors(withBlocks(gimmick("b1", BRAVO_GIMMICK))),
        )
        // The common one, and alpha's own although it is switched off.
        assertEquals(
            emptyList(),
            errors(
                withBlocks(
                    gimmick("b1", COMMON_GIMMICK),
                    gimmick("b2", ALPHA_GIMMICK),
                    ex("b3", STRIKER_10001, target = Target.Gimmick(ALPHA_GIMMICK)),
                ),
            ),
        )
        assertEquals(emptyList(), errors(content(document = TacticExample.document())))

        // EX step tags: the block's student's own, a switched-off one too; not another's or none.
        assertEquals(
            emptyList(),
            errors(
                withBlocks(
                    ex("b1", STRIKER_10001, exTagId = EX_TAG_10001),
                    ex("b2", STRIKER_10001, exTagId = EX_TAG_10001_OFF),
                    ex("b3", SPECIAL_20001, exTagId = EX_TAG_20001),
                ),
            ),
        )
        assertEquals(
            listOf(
                TacticError(TacticReason.UNKNOWN_EX_TAG, "$blocks/0/exTagId"),
                TacticError(TacticReason.UNKNOWN_EX_TAG, "$blocks/1/exTagId"),
            ),
            errors(
                withBlocks(
                    ex("b1", SPECIAL_20001, exTagId = EX_TAG_10001),
                    ex("b2", STRIKER_10001, exTagId = 999),
                ),
            ),
        )

        // A second target needs a tag of target_count 2, read from the table.
        val two =
            ex(
                "b1",
                STRIKER_10001,
                exTagId = EX_TAG_10001,
                target = Target.Student(STRIKER_10001),
                secondTarget = Target.Student(TacticTestData.SAME_NAME_TANKER),
            )
        assertEquals(
            listOf(TacticError(TacticReason.SECOND_TARGET_NOT_ALLOWED, "$blocks/0/secondTarget")),
            errors(withBlocks(two)),
        )
        dsl
            .update(STUDENT_EX_TAGS)
            .set(STUDENT_EX_TAGS.TARGET_COUNT, 2.toShort())
            .where(STUDENT_EX_TAGS.ID.eq(EX_TAG_10001))
            .execute()
        assertEquals(emptyList(), errors(withBlocks(two)))
    }

    @Test
    fun `6_5-4 the boss, its contents, terrains and main armor type`() {
        assertEquals(emptyList(), errors(content()))
        assertEquals(
            only(TacticReason.TERRAIN_NOT_FOR_BOSS, "/tactic/terrain"),
            errors(content(terrain = Terrain.INDOOR)),
        )
        assertEquals(
            only(TacticReason.ARMOR_TYPE_NOT_BOSS_ARMOR, "/tactic/armorType"),
            errors(content(armorType = ArmorType.LIGHT)),
        )
        assertEquals(only(TacticReason.UNKNOWN_BOSS, "/tactic/bossKey"), errors(content(bossKey = "zulu")))
        // bravo has no grand assault; indoor is its terrain, and the armor check is total assault's.
        assertEquals(
            only(TacticReason.CONTENT_NOT_FOR_BOSS, "/tactic/content"),
            errors(content(bossKey = BRAVO, content = Content.GRAND_ASSAULT, terrain = Terrain.INDOOR)),
        )
    }

    @Test
    fun `6_5-5 the higher of the two regions' highest difficulty`() {
        // alpha: jp torment, global insane.
        assertEquals(emptyList(), errors(content(difficulty = Difficulty.TORMENT)))
        assertEquals(
            only(TacticReason.DIFFICULTY_TOO_HIGH, "/tactic/difficulty"),
            errors(content(difficulty = Difficulty.LUNATIC)),
        )
    }

    @Test
    fun `6_5-6 the season's boss, content, terrain and armor types`() {
        assertEquals(emptyList(), errors(content(seasonId = seasons.jpTotalAssault)))
        assertEquals(
            only(TacticReason.SEASON_MISMATCH, "/tactic/seasonId"),
            errors(content(seasonId = seasons.jpTotalAssault, terrain = Terrain.STREET)),
        )

        val grand = content(content = Content.GRAND_ASSAULT, seasonId = seasons.globalGrandAssault)
        assertEquals(emptyList(), errors(grand))
        assertEquals(emptyList(), errors(grand.copy(armorType = ArmorType.LIGHT)))
        assertEquals(
            only(TacticReason.SEASON_MISMATCH, "/tactic/seasonId"),
            errors(grand.copy(armorType = ArmorType.SPECIAL)),
        )

        val unknown = seasons.jpTotalAssault + seasons.globalGrandAssault + 1000
        assertEquals(only(TacticReason.UNKNOWN_SEASON, "/tactic/seasonId"), errors(content(seasonId = unknown)))
    }

    @Test
    fun `6_5-6 a global row with a Japanese partner is not the season's tag`() {
        assertEquals(
            only(TacticReason.SEASON_NOT_REPRESENTATIVE, "/tactic/seasonId"),
            errors(content(seasonId = seasons.pairedGlobalTotalAssault)),
        )
        // An unpaired global row represents itself.
        assertEquals(
            emptyList(),
            errors(content(content = Content.GRAND_ASSAULT, seasonId = seasons.globalGrandAssault)),
        )
    }
}
