import type { TacticDocument } from '../../api';
import { TACTIC_LIMITS } from '../limits';
import { readSpec, SPEC_PATHS, type SpecPath } from '../spec';

// The game ranges of a member's spec (spec 6.5, plan step 9, section 3.1), checked while one types
// as the composition rules are (rules.ts): the server refuses a save outside them.

type RangeName =
  | 'LEVEL'
  | 'STAR'
  | 'WEAPON_STAR'
  | 'WEAPON_LEVEL'
  | 'EX_SKILL'
  | 'SKILL'
  | 'EQUIPMENT_TIER'
  | 'UNIQUE_ITEM_TIER'
  | 'BOND_RANK'
  | 'POTENTIAL';

function range(name: RangeName, subject: string) {
  return { min: TACTIC_LIMITS[`${name}_MIN`], max: TACTIC_LIMITS[`${name}_MAX`], subject };
}

/** A value's range, both ends included, and its name with its particle, for the sentences. */
export const SPEC_RANGES: Record<SpecPath, { min: number; max: number; subject: string }> = {
  star: range('STAR', '성급은'),
  weaponStar: range('WEAPON_STAR', '전용무기 성급은'),
  level: range('LEVEL', '레벨은'),
  weaponLevel: range('WEAPON_LEVEL', '전용무기 레벨은'),
  'skills.ex': range('EX_SKILL', 'EX 스킬은'),
  'skills.basic': range('SKILL', '기본 스킬은'),
  'skills.enhanced': range('SKILL', '강화 스킬은'),
  'skills.sub': range('SKILL', '서브 스킬은'),
  'equipmentTiers.0': range('EQUIPMENT_TIER', '1칸 장비 티어는'),
  'equipmentTiers.1': range('EQUIPMENT_TIER', '2칸 장비 티어는'),
  'equipmentTiers.2': range('EQUIPMENT_TIER', '3칸 장비 티어는'),
  uniqueItemTier: range('UNIQUE_ITEM_TIER', '애용품은'),
  bondRank: range('BOND_RANK', '인연 랭크는'),
  'potential.maxHp': range('POTENTIAL', '최대 체력은'),
  'potential.attack': range('POTENTIAL', '공격력은'),
  'potential.healing': range('POTENTIAL', '치유력은'),
};

/** What is wrong with [value] at [path], or null when the server takes it. */
export function specProblem(path: SpecPath, value: number): string | null {
  const { min, max, subject } = SPEC_RANGES[path];
  if (!Number.isInteger(value)) return `${subject} 정수로 입력해 주세요.`;
  if (value < min) return `${subject} ${min}부터입니다.`;
  if (value > max) return `${subject} ${max}까지입니다.`;
  return null;
}

/** A value out of its range: the JSON Pointer of it from the document's root, and why. */
export type SpecBreak = { path: string; text: string };

/** Every spec value of [document] outside its range. */
export function specBreaks(document: TacticDocument): SpecBreak[] {
  return document.parties.flatMap((party, p) =>
    party.members.flatMap((member, m) =>
      SPEC_PATHS.flatMap((at) => {
        const value = readSpec(member.spec, at);
        const text = value === undefined ? null : specProblem(at, value);
        const path = `/parties/${p}/members/${m}/spec/${at.replace('.', '/')}`;
        return text === null ? [] : [{ path, text }];
      }),
    ),
  );
}

/**
 * The unique item tiers written for a student with no unique item (spec 6.5-2, direction.md 5.8
 * "성장 표"): the server refuses them at the save, so the table counts them for one to clear.
 * [hasUniqueItem] says whether the student has one.
 */
export function uniqueItemBreaks(
  document: TacticDocument,
  hasUniqueItem: (studentId: number) => boolean,
): string[] {
  return document.parties.flatMap((party, p) =>
    party.members.flatMap((member, m) =>
      readSpec(member.spec, 'uniqueItemTier') !== undefined && !hasUniqueItem(member.studentId)
        ? [`/parties/${p}/members/${m}/spec/uniqueItemTier`]
        : [],
    ),
  );
}
