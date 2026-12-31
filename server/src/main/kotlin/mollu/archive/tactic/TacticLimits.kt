package mollu.archive.tactic

import mollu.archive.picture.CardPictureCodec
import mollu.archive.tactic.document.TacticJson
import java.math.BigDecimal

/**
 * The limits of spec 6.5-8: set in step 6 and made final with the same values in step 8 (plan step
 * 8, decision 5), the counts of the composition rules (plan step 8, section 3.5) and the game
 * ranges of a member's spec (plan step 9, section 3.1, decision 2). They live
 * here rather than in the database so that changing one needs no migration.
 *
 * The screen uses the same values: `web/src/tactic/limits.ts` repeats the text lengths, the counts,
 * the composition counts and the spec ranges, and TacticLimitsFileTest fails when the two differ.
 *
 * Text lengths count code points, as the display name does. The document and draft sizes count
 * UTF-16 units of the shape jsonb gives back ([TacticJson.storedLength]); they must stay below
 * the parser's [REQUEST_BYTES], or what is stored would no longer read back.
 */
object TacticLimits {
    // Text, in code points.
    const val TITLE = 100
    const val DESCRIPTION = 5_000
    const val PARTY_NAME = 30
    const val MEMO = 500

    /** A divider's label and a custom block's or custom target's label. */
    const val LABEL = 100
    const val VARIANT = 50

    /** Free text since 2026-12-03 (spec 6.5), such as "4006+". */
    const val SCORE = 30
    const val CLEAR_TIME = 30
    const val VIDEO_URL = 2_048

    // Counts.
    const val PARTIES = 20
    const val STEPS_PER_PARTY = 300
    const val BLOCKS_PER_CARD = 30

    /** The equipment slots of a student: three (step 9 lowered it from 10). */
    const val EQUIPMENT_TIERS = 3

    // The composition rules (spec 6.5; checked in game).

    /** Assists in the whole tactic: one borrowed student per total or grand assault. */
    const val ASSISTS_PER_TACTIC = 1

    /** The start order of a party: at most five distinct members. */
    const val START_SKILLS = 5

    /** The first ones of the start order are in hand at the start; the rest come in after. */
    const val START_SKILLS_IN_HAND = 3

    // The game ranges of a member's spec, both ends included (plan step 9, section 3.1). Saving
    // (`PUT`) refuses a value outside; the draft does not look. Zero is not "empty" (spec 6.3
    // "비운 항목"), so a level starts at 1; potential has a level 0 in the game.

    /** The student level. Raise it with the game's highest level. */
    const val LEVEL_MIN = 1
    const val LEVEL_MAX = 90
    const val STAR_MIN = 1
    const val STAR_MAX = 5
    const val WEAPON_STAR_MIN = 1
    const val WEAPON_STAR_MAX = 4
    const val WEAPON_LEVEL_MIN = 1
    const val WEAPON_LEVEL_MAX = 60

    /** The EX skill. */
    const val EX_SKILL_MIN = 1
    const val EX_SKILL_MAX = 5

    /** The basic, enhanced and sub skills. */
    const val SKILL_MIN = 1
    const val SKILL_MAX = 10

    /** The tier of each equipment slot. */
    const val EQUIPMENT_TIER_MIN = 1
    const val EQUIPMENT_TIER_MAX = 10
    const val UNIQUE_ITEM_TIER_MIN = 1
    const val UNIQUE_ITEM_TIER_MAX = 2
    const val BOND_RANK_MIN = 1
    const val BOND_RANK_MAX = 100

    /** Each of the three potential levels (max HP, attack, healing). */
    const val POTENTIAL_MIN = 0
    const val POTENTIAL_MAX = 25

    // Sizes.
    const val DOCUMENT_LENGTH = 256 * 1024
    const val DRAFT_LENGTH = 512 * 1024

    /** The request body, in UTF-8 bytes; also the parser's limit for a stored value read back. */
    const val REQUEST_BYTES = TacticJson.MAX_REQUEST_LENGTH

    // Numbers of the document. Each decimal (cost, starting HP) is at least 0.
    val MAX_COST: BigDecimal = BigDecimal(11)
    const val DECIMAL_SCALE = 3

    /** The decimal written without an exponent, as jsonb gives it back. */
    const val DECIMAL_PLAIN_LENGTH = 20

    /** Every number of a draft is finite and at most this long without an exponent. */
    const val DRAFT_NUMBER_PLAIN_LENGTH = 32

    // Card pictures (Step 14b, spec 6.5 limits). Attached and pending are counted apart, so replacing a
    // picture a few times does not fill the attached quota.

    /** Attached pictures of one tactic: the pictures its saved document names. */
    const val PICTURES_PER_TACTIC = 5

    /** Pending pictures of one tactic its document or stored draft names: uploaded, not saved yet. */
    const val PENDING_PICTURES_PER_TACTIC = 5

    /** Attached pictures of one member over all tactics; the pending ones are held to it apart. */
    const val PICTURES_PER_MEMBER = 200

    /** The large pictures' bytes of one member's attached pictures, and apart of the pending ones: 50 MiB. */
    const val PICTURE_BYTES_PER_MEMBER = 50 * 1024 * 1024

    /** Uploads of one member in any hour (copies of a fork are not uploads). */
    const val PICTURE_UPLOADS_PER_HOUR = 20

    /** One upload request, as `CardPictureCodec.MAX_BYTES`. */
    const val PICTURE_REQUEST_BYTES = 8 * 1024 * 1024

    /** The pixels of one upload, as `CardPictureCodec.MAX_PIXELS`. */
    const val PICTURE_PIXELS = 8_388_608

    /** The validator collects every error and gives at most this many. */
    const val ERRORS = 100

    init {
        // What is stored must read back under the parser's limit (plan step 6, section 4).
        check(DOCUMENT_LENGTH < REQUEST_BYTES && DRAFT_LENGTH < REQUEST_BYTES)
        check(
            PICTURE_REQUEST_BYTES == CardPictureCodec.MAX_BYTES &&
                PICTURE_PIXELS.toLong() == CardPictureCodec.MAX_PIXELS,
        )
    }
}
