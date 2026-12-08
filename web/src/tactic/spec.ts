import type { Member, MemberSpec } from '../api';
import { TACTIC_LIMITS } from './limits';

// A member's spec (spec 6.3, plan step 9, sections 4.5 and 4.6): the places a value can be at, and
// how the read screen writes them. The editor's growth table, the checks and the read screen name a
// value by the same path, which is also the end of the server's pointer to it.

export type SpecPath =
  | 'star'
  | 'weaponStar'
  | 'level'
  | 'weaponLevel'
  | 'skills.ex'
  | 'skills.basic'
  | 'skills.enhanced'
  | 'skills.sub'
  | 'equipmentTiers.0'
  | 'equipmentTiers.1'
  | 'equipmentTiers.2'
  | 'uniqueItemTier'
  | 'bondRank'
  | 'potential.maxHp'
  | 'potential.attack'
  | 'potential.healing';

export const SKILL_KEYS = ['ex', 'basic', 'enhanced', 'sub'] as const;
export const POTENTIAL_KEYS = ['maxHp', 'attack', 'healing'] as const;

/** The equipment slots' paths, front first: the list's places (spec 6.3). */
export const EQUIPMENT_PATHS = (
  ['equipmentTiers.0', 'equipmentTiers.1', 'equipmentTiers.2'] as const
).slice(0, TACTIC_LIMITS.EQUIPMENT_TIERS);

/** Every place, in the growth table's order (direction.md 5.8 "성장 표"). */
export const SPEC_PATHS: readonly SpecPath[] = [
  'star',
  'weaponStar',
  'level',
  'weaponLevel',
  'bondRank',
  ...SKILL_KEYS.map((key) => `skills.${key}` as const),
  ...EQUIPMENT_PATHS,
  'uniqueItemTier',
  ...POTENTIAL_KEYS.map((key) => `potential.${key}` as const),
];

/** The value at [path], or undefined when it is left out. Null and missing are the same. */
export function readSpec(spec: MemberSpec | null | undefined, path: SpecPath): number | undefined {
  const [key, sub] = path.split('.');
  let value: unknown = (spec as Record<string, unknown> | null | undefined)?.[key];
  if (sub !== undefined) value = (value as Record<string, unknown> | null | undefined)?.[sub];
  return typeof value === 'number' ? value : undefined;
}

/** Whether anything is written in [spec]. */
export function hasSpec(spec: MemberSpec | null | undefined): boolean {
  return SPEC_PATHS.some((path) => readSpec(spec, path) !== undefined);
}

/**
 * The one line under a student (direction.md 5.7): the star and the unique weapon's star, as drawn
 * ("5성 · 전무 4") and as said ("5성, 전용무기 4성", "전무" being short). Null with neither.
 */
export function specSummary(
  spec: MemberSpec | null | undefined,
): { shown: string; spoken: string } | null {
  const star = readSpec(spec, 'star');
  const weapon = readSpec(spec, 'weaponStar');
  const shown: string[] = [];
  const spoken: string[] = [];
  if (star !== undefined) {
    shown.push(`${star}성`);
    spoken.push(`${star}성`);
  }
  if (weapon !== undefined) {
    shown.push(`전무 ${weapon}`);
    spoken.push(`전용무기 ${weapon}성`);
  }
  return shown.length === 0 ? null : { shown: shown.join(' · '), spoken: spoken.join(', ') };
}

/** One row of the spec table: each column's words, or null for an empty one. */
export type SpecRow = {
  level: string | null;
  star: string | null;
  weapon: string | null;
  skills: string | null;
  equipment: string | null;
  uniqueItem: string | null;
  bond: string | null;
  potential: string | null;
};

/** The values in their order joined with "/", "—" for one left out; null when all are. */
function grouped(values: readonly (number | undefined)[]): string | null {
  if (values.every((value) => value === undefined)) return null;
  return values.map((value) => value ?? '—').join('/');
}

export function specRow(spec: MemberSpec | null | undefined): SpecRow {
  const at = (path: SpecPath) => readSpec(spec, path);
  const written = (value: number | undefined, words: (value: number) => string) =>
    value === undefined ? null : words(value);
  const weapon = [
    written(at('weaponStar'), (value) => `${value}성`),
    written(at('weaponLevel'), (value) => `Lv${value}`),
  ].filter((part) => part !== null);
  const equipment = (spec?.equipmentTiers ?? []).map((tier) => `T${tier}`);
  return {
    level: written(at('level'), String),
    star: written(at('star'), (value) => `${value}성`),
    weapon: weapon.length === 0 ? null : weapon.join(' '),
    skills: grouped(SKILL_KEYS.map((key) => at(`skills.${key}`))),
    equipment: equipment.length === 0 ? null : equipment.join(' '),
    uniqueItem: written(at('uniqueItemTier'), (value) => `${value}단계`),
    bond: written(at('bondRank'), String),
    potential: grouped(POTENTIAL_KEYS.map((key) => at(`potential.${key}`))),
  };
}

/**
 * "퍼펙트" (plan 3.4, direction.md 5.8 "성장 표"): [spec] with the highest values shown over the
 * old ones. The bond and the potential stay as they are, and the unique item goes in only for a
 * student who has one. The values are the ceilings of limits.ts, so they follow the game's.
 */
export function perfectSpec(
  spec: MemberSpec | null | undefined,
  hasUniqueItem: boolean,
): MemberSpec {
  const next: MemberSpec = {
    ...spec,
    level: TACTIC_LIMITS.LEVEL_MAX,
    star: TACTIC_LIMITS.STAR_MAX,
    weaponStar: TACTIC_LIMITS.WEAPON_STAR_MAX,
    weaponLevel: TACTIC_LIMITS.WEAPON_LEVEL_MAX,
    skills: {
      ex: TACTIC_LIMITS.EX_SKILL_MAX,
      basic: TACTIC_LIMITS.SKILL_MAX,
      enhanced: TACTIC_LIMITS.SKILL_MAX,
      sub: TACTIC_LIMITS.SKILL_MAX,
    },
    equipmentTiers: Array(TACTIC_LIMITS.EQUIPMENT_TIERS).fill(TACTIC_LIMITS.EQUIPMENT_TIER_MAX),
  };
  if (hasUniqueItem) next.uniqueItemTier = TACTIC_LIMITS.UNIQUE_ITEM_TIER_MAX;
  return next;
}

/**
 * The spec a member shows: the 퍼펙트 values while 퍼펙트 적용 is on (spec 6.3 `perfect`), else the
 * stored ones. The switch never writes them, so the stored values come back when it goes off.
 */
export function shownSpec(
  member: Pick<Member, 'spec' | 'perfect'>,
  hasUniqueItem: boolean,
): MemberSpec | null | undefined {
  return member.perfect ? perfectSpec(member.spec, hasUniqueItem) : member.spec;
}
