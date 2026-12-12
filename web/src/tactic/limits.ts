// The input limits of spec 6.5-8, the counts of the composition rules (plan step 8, sections 3.4
// and 3.5) and the game ranges of a member's spec (plan step 9, section 3.1), the same values as the
// server's TacticLimits. The server test TacticLimitsFileTest reads
// this file and fails when one side changes alone. Keep one `NAME: number,` per line.
//
// Text lengths count code points, as the server does: `[...text].length`, not `text.length`.

export const TACTIC_LIMITS = {
  // Text, in code points.
  TITLE: 100,
  DESCRIPTION: 5_000,
  PARTY_NAME: 30,
  MEMO: 500,
  /** A divider's label and a custom block's or custom target's label. */
  LABEL: 100,
  VARIANT: 50,
  /** Free text (spec 6.5), such as "4006+". */
  SCORE: 30,
  CLEAR_TIME: 30,
  VIDEO_URL: 2_048,

  // Counts.
  PARTIES: 20,
  STEPS_PER_PARTY: 300,
  BLOCKS_PER_CARD: 30,
  /** The equipment slots of a student. */
  EQUIPMENT_TIERS: 3,

  // The composition rules (spec 6.5).
  /** Assists in the whole tactic. */
  ASSISTS_PER_TACTIC: 1,
  /** The start order of a party: at most five distinct members. */
  START_SKILLS: 5,
  /** The first ones of the start order are in hand at the start. */
  START_SKILLS_IN_HAND: 3,

  // The game ranges of a member's spec, both ends included (spec 6.5). Zero is not "empty": leave
  // the item out instead. Potential has a level 0 in the game.
  /** The student level. */
  LEVEL_MIN: 1,
  LEVEL_MAX: 90,
  STAR_MIN: 1,
  STAR_MAX: 5,
  WEAPON_STAR_MIN: 1,
  WEAPON_STAR_MAX: 4,
  WEAPON_LEVEL_MIN: 1,
  WEAPON_LEVEL_MAX: 60,
  /** The EX skill. */
  EX_SKILL_MIN: 1,
  EX_SKILL_MAX: 5,
  /** The basic, enhanced and sub skills. */
  SKILL_MIN: 1,
  SKILL_MAX: 10,
  /** The tier of each equipment slot. */
  EQUIPMENT_TIER_MIN: 1,
  EQUIPMENT_TIER_MAX: 10,
  UNIQUE_ITEM_TIER_MIN: 1,
  UNIQUE_ITEM_TIER_MAX: 2,
  BOND_RANK_MIN: 1,
  BOND_RANK_MAX: 100,
  /** Each of the three potential levels (max HP, attack, healing). */
  POTENTIAL_MIN: 0,
  POTENTIAL_MAX: 25,

  // Numbers of the document.
  /** A card's cost timing, at most; 0 or more, three digits after the point at most. */
  MAX_COST: 11,

  // Card pictures (spec 6.5 limits). Attached and pending are counted apart.
  PICTURES_PER_TACTIC: 50,
  PENDING_PICTURES_PER_TACTIC: 20,
  PICTURES_PER_MEMBER: 500,
  /** 200 MiB of large pictures. */
  PICTURE_BYTES_PER_MEMBER: 209_715_200,
  PICTURE_UPLOADS_PER_HOUR: 30,
  /** 8 MiB. */
  PICTURE_REQUEST_BYTES: 8_388_608,
  PICTURE_PIXELS: 8_388_608,
} as const;

/** A text's length as the server counts it: in code points. */
export function textLength(text: string): number {
  return [...text].length;
}
