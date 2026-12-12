package mollu.archive.tactic

import org.junit.jupiter.api.Test
import java.nio.file.Files
import java.nio.file.Path
import kotlin.test.assertEquals

/**
 * Test 3 (plan step 8, section 7): the screen's `web/src/tactic/limits.ts` holds the same limits
 * as [TacticLimits] (spec 6.5: "화면이 같은 값을 쓰고, 서버 테스트가 두 곳이 같은지 본다"). Changing
 * one side alone fails `mollu check`. The file keeps one `NAME: number,` per line.
 */
class TacticLimitsFileTest {
    private val file: Path = Path.of(System.getProperty("mollu.webLimitsFile"))

    /** Every limit the screen repeats, by the name both sides use. */
    private val expected: Map<String, Long> =
        mapOf(
            "TITLE" to TacticLimits.TITLE,
            "DESCRIPTION" to TacticLimits.DESCRIPTION,
            "PARTY_NAME" to TacticLimits.PARTY_NAME,
            "MEMO" to TacticLimits.MEMO,
            "LABEL" to TacticLimits.LABEL,
            "VARIANT" to TacticLimits.VARIANT,
            "SCORE" to TacticLimits.SCORE,
            "CLEAR_TIME" to TacticLimits.CLEAR_TIME,
            "VIDEO_URL" to TacticLimits.VIDEO_URL,
            "PARTIES" to TacticLimits.PARTIES,
            "STEPS_PER_PARTY" to TacticLimits.STEPS_PER_PARTY,
            "BLOCKS_PER_CARD" to TacticLimits.BLOCKS_PER_CARD,
            "EQUIPMENT_TIERS" to TacticLimits.EQUIPMENT_TIERS,
            "ASSISTS_PER_TACTIC" to TacticLimits.ASSISTS_PER_TACTIC,
            "START_SKILLS" to TacticLimits.START_SKILLS,
            "START_SKILLS_IN_HAND" to TacticLimits.START_SKILLS_IN_HAND,
            "LEVEL_MIN" to TacticLimits.LEVEL_MIN,
            "LEVEL_MAX" to TacticLimits.LEVEL_MAX,
            "STAR_MIN" to TacticLimits.STAR_MIN,
            "STAR_MAX" to TacticLimits.STAR_MAX,
            "WEAPON_STAR_MIN" to TacticLimits.WEAPON_STAR_MIN,
            "WEAPON_STAR_MAX" to TacticLimits.WEAPON_STAR_MAX,
            "WEAPON_LEVEL_MIN" to TacticLimits.WEAPON_LEVEL_MIN,
            "WEAPON_LEVEL_MAX" to TacticLimits.WEAPON_LEVEL_MAX,
            "EX_SKILL_MIN" to TacticLimits.EX_SKILL_MIN,
            "EX_SKILL_MAX" to TacticLimits.EX_SKILL_MAX,
            "SKILL_MIN" to TacticLimits.SKILL_MIN,
            "SKILL_MAX" to TacticLimits.SKILL_MAX,
            "EQUIPMENT_TIER_MIN" to TacticLimits.EQUIPMENT_TIER_MIN,
            "EQUIPMENT_TIER_MAX" to TacticLimits.EQUIPMENT_TIER_MAX,
            "UNIQUE_ITEM_TIER_MIN" to TacticLimits.UNIQUE_ITEM_TIER_MIN,
            "UNIQUE_ITEM_TIER_MAX" to TacticLimits.UNIQUE_ITEM_TIER_MAX,
            "BOND_RANK_MIN" to TacticLimits.BOND_RANK_MIN,
            "BOND_RANK_MAX" to TacticLimits.BOND_RANK_MAX,
            "POTENTIAL_MIN" to TacticLimits.POTENTIAL_MIN,
            "POTENTIAL_MAX" to TacticLimits.POTENTIAL_MAX,
            "MAX_COST" to TacticLimits.MAX_COST,
            // Card pictures (Step 14b, spec 6.5 limits).
            "PICTURES_PER_TACTIC" to TacticLimits.PICTURES_PER_TACTIC,
            "PENDING_PICTURES_PER_TACTIC" to TacticLimits.PENDING_PICTURES_PER_TACTIC,
            "PICTURES_PER_MEMBER" to TacticLimits.PICTURES_PER_MEMBER,
            "PICTURE_BYTES_PER_MEMBER" to TacticLimits.PICTURE_BYTES_PER_MEMBER,
            "PICTURE_UPLOADS_PER_HOUR" to TacticLimits.PICTURE_UPLOADS_PER_HOUR,
            "PICTURE_REQUEST_BYTES" to TacticLimits.PICTURE_REQUEST_BYTES,
            "PICTURE_PIXELS" to TacticLimits.PICTURE_PIXELS,
        ).mapValues { it.value.toLong() }

    @Test
    fun `the screen's limits are the server's`() {
        val text = Files.readString(file)
        val block =
            checkNotNull(BLOCK.find(text)) { "No `export const TACTIC_LIMITS = { ... } as const;` in $file" }
                .groupValues[1]
        val found =
            block
                .lines()
                .map { it.trim() }
                .filter { it.isNotEmpty() && !it.startsWith("//") && !it.startsWith("/**") && !it.startsWith("*") }
                .associate { line ->
                    val match = checkNotNull(ENTRY.matchEntire(line)) { "Not `NAME: number,`: $line" }
                    match.groupValues[1] to match.groupValues[2].replace("_", "").toLong()
                }
        assertEquals(expected, found)
    }

    private companion object {
        val BLOCK = Regex("""export const TACTIC_LIMITS = \{(.*?)\} as const;""", RegexOption.DOT_MATCHES_ALL)
        val ENTRY = Regex("""^([A-Z_]+): ([0-9_]+),$""")
    }
}
