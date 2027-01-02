import type { FavoriteGift, MemberSpec, StudentDetail, StudentSkill } from './api';
import { TERRAIN_LABELS } from './labels';
import {
  type CalculatorStudent,
  GAME_RULES,
  type GrowthState,
  levelValue,
  maxGrowthState,
  resolveGrowthState,
  type StatKey,
} from './student/statCalculator';
import { TACTIC_LIMITS } from './tactic/limits';
import { EMPTY_FILTER, filterQuery } from './tactic/listFilter';

// The student detail (spec 7 "Student"; Step 12 plan A2.2, A6a; direction.md 68.6–68.8): what the
// page draws from `GET /students/{id}`. Pure.

/** The id in `/students/{id}`: digits from 1, small enough for the server's Int; else null. */
export function parseStudentId(value: string | undefined): number | null {
  if (value === undefined || !/^[1-9][0-9]{0,8}$/.test(value)) return null;
  return Number(value);
}

// Tabs (68.6) ----------------------------------------------------------------------------------

export const TABS = [
  { value: 'stat', label: '능력치' },
  { value: 'skill', label: '스킬' },
  { value: 'weapon', label: '고유 무기' },
  { value: 'profile', label: '프로필' },
  { value: 'raids', label: '총력전·대결전' },
] as const;

export type Tab = (typeof TABS)[number]['value'];

/** `?tab=`: one of TABS, else 능력치 (the default). */
export function parseTab(query: URLSearchParams): Tab {
  const value = query.get('tab');
  return TABS.find((tab) => tab.value === value)?.value ?? 'stat';
}

/** A student's address on [tab]; 능력치, the default, has no query. */
export function detailHref(id: number, tab: Tab): string {
  return tab === 'stat' ? `/students/${id}` : `/students/${id}?tab=${tab}`;
}

/**
 * A shared portrait's link (direction.md 68.4): the student's detail, or null for a student the
 * base data lacks (the server sends it without a name), whose detail does not exist.
 */
export function portraitHref(student: { id: number; name?: string | null }): string | null {
  return student.name?.trim() ? detailHref(student.id, 'stat') : null;
}

// The tactic link (user 2026-12-22: no tactic numbers on this page) ---------------------------

/** The tactic list with the student included (the list's own student filter). */
export function allTacticsHref(studentId: number): string {
  return `/tactics?${filterQuery({ ...EMPTY_FILTER, include: [{ id: studentId, grade: null }] })}`;
}

// The header (68.6) ----------------------------------------------------------------------------

/** The short aliases shown (5.11): eight, then "외 N개"; null for no line. */
export function aliasLine(aliases: readonly string[]): { shown: string[]; more: number } | null {
  if (aliases.length === 0) return null;
  return { shown: aliases.slice(0, 8), more: Math.max(0, aliases.length - 8) };
}

/**
 * The h1's name (68.21): "{familyName} {name}", or the name alone for a student without a family
 * name or whose name already starts with it (a guard for a name that holds both).
 */
export function fullName(student: Pick<StudentDetail, 'name' | 'familyName'>): string {
  const family = student.familyName;
  if (!family || student.name.startsWith(`${family} `)) return student.name;
  return `${family} ${student.name}`;
}

/** The 예정 line's day (68.21, direction.md 102): "2027.01.14" of a stored release day, else null. */
export function soonDate(releasedOn: string | null | undefined): string | null {
  const day = releasedOn?.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return day ? `${day[1]}.${day[2]}.${day[3]}` : null;
}

/** The club to show: none for a missing name or the data's "없음". */
export function clubShown(clubName: string | null | undefined): string | null {
  return clubName && clubName !== '없음' ? clubName : null;
}

/** Our own colour of each school (68.17), not an official one; ETC's for any other code. */
const SCHOOL_COLOURS: Readonly<Record<string, string>> = {
  Abydos: 'abydos',
  Gehenna: 'gehenna',
  Millennium: 'millennium',
  Trinity: 'trinity',
  Hyakkiyako: 'hyakkiyako',
  Shanhaijing: 'shanhaijing',
  RedWinter: 'redwinter',
  Valkyrie: 'valkyrie',
  SRT: 'srt',
  Arius: 'arius',
  Highlander: 'highlander',
  WildHunt: 'wildhunt',
  Odyssey: 'odyssey',
  Tokiwadai: 'tokiwadai',
  Sakugawa: 'sakugawa',
};

/** The school's colour token for the 전신 frame's wash and the 프로필 emblem (68.17, 68.19). */
export function schoolColour(code: string | null | undefined): string {
  const name = code != null && Object.hasOwn(SCHOOL_COLOURS, code) ? SCHOOL_COLOURS[code] : 'etc';
  return `var(--school-${name})`;
}

export type FormPart = {
  id: number;
  /** "폼 1" (68.6, user). */
  label: string;
  tacticRole: StudentDetail['tacticRole'];
};

/** The parts of "폼 1 | 폼 2" in 폼 order, each with its tactic role (68.6). */
export function formParts(one: StudentDetail, other: StudentDetail): FormPart[] {
  return [one, other]
    .toSorted((a, b) => (a.formNo ?? a.id) - (b.formNo ?? b.id) || a.id - b.id)
    .map((each, index) => ({
      id: each.id,
      label: `폼 ${each.formNo ?? index + 1}`,
      tacticRole: each.tacticRole ?? null,
    }));
}

export type CostumeFace = { id: number; name: string; imageUrl: string | null };

/**
 * 다른 의상 (68.6): every costume, the current one included, in id order (as the mocks); empty
 * when the student has none.
 */
export function costumeFaces(student: StudentDetail): CostumeFace[] {
  if (student.alts.length === 0) return [];
  const faces: CostumeFace[] = student.alts.map((alt) => ({
    id: alt.id,
    name: alt.name,
    imageUrl: alt.imageUrl ?? null,
  }));
  if (!faces.some((face) => face.id === student.id)) {
    faces.push({ id: student.id, name: student.name, imageUrl: student.imageUrl ?? null });
  }
  return faces.toSorted((a, b) => a.id - b.id);
}

/** SchaleDB's ranks d … ss as the calculator's 0–5 and the letters drawn. */
export const RANKS = ['d', 'c', 'b', 'a', 's', 'ss'] as const;
export type Rank = (typeof RANKS)[number];

/** The 학생부 entry a detail was opened from: its filters and its key, for the scroll place. */
export type BookEntry = { key: string; search: string };

/**
 * The entry state of a detail opened from 학생부's grid, handed on by the 폼 and costume links: its
 * "‹ 학생부" opens the list with the same filters at the same scroll place (68.17).
 */
export function fromBook({ key, search }: BookEntry): { fromBook: BookEntry } {
  return { fromBook: { key, search } };
}

/** The 학생부 entry in the entry's [state], or null when it was not opened from there. */
export function bookEntry(state: unknown): BookEntry | null {
  return (state as { fromBook?: BookEntry } | null)?.fromBook ?? null;
}

// The growth state (plan A2.2, 68.7) -----------------------------------------------------------

/** The four skill levels with a slider; 일반 공격 has none. */
export type SkillLevels = { ex: number; basic: number; enhanced: number; sub: number };

/** The page's one growth state: the calculator's and the skill levels. */
export type PageGrowth = Required<GrowthState> & { skills: SkillLevels };

/** A state to resolve: without a weapon level, the level follows the star. */
type GrowthInput = Omit<PageGrowth, 'weaponLevel'> & { weaponLevel?: number };

const TOP_SKILLS: SkillLevels = {
  ex: TACTIC_LIMITS.EX_SKILL_MAX,
  basic: TACTIC_LIMITS.SKILL_MAX,
  enhanced: TACTIC_LIMITS.SKILL_MAX,
  sub: TACTIC_LIMITS.SKILL_MAX,
};

/**
 * The calculator's view of [student], or null without the stats (a student the import has not
 * filled yet: A6a).
 */
export function calculatorStudent(student: StudentDetail): CalculatorStudent | null {
  const stats = student.stats;
  if (!stats) return null;
  const n = (value: number | null | undefined) => value ?? null;
  const weapon = student.weapon;
  const terrain = student.terrain;
  return {
    stats: {
      bondStatTypes: stats.bondStatTypes,
      bondStatValues: stats.bondStatValues,
      maxHp1: n(stats.maxHp1),
      maxHp100: n(stats.maxHp100),
      attack1: n(stats.attack1),
      attack100: n(stats.attack100),
      defense1: n(stats.defense1),
      defense100: n(stats.defense100),
      heal1: n(stats.heal1),
      heal100: n(stats.heal100),
      accuracy: n(stats.accuracy),
      dodge: n(stats.dodge),
      critical: n(stats.critical),
      criticalDamage: n(stats.criticalDamage),
      stability: n(stats.stability),
      range: n(stats.range),
      regenCost: n(stats.regenCost),
      ammoCount: n(stats.ammoCount),
      defensePenetration1: n(stats.defensePenetration1),
      defensePenetration100: n(stats.defensePenetration100),
    },
    weapon: weapon
      ? {
          adaptationTerrain: weapon.adaptationTerrain ?? null,
          adaptationValue: n(weapon.adaptationValue),
          attack1: n(weapon.attack1),
          attack100: n(weapon.attack100),
          maxHp1: n(weapon.maxHp1),
          maxHp100: n(weapon.maxHp100),
          heal1: n(weapon.heal1),
          heal100: n(weapon.heal100),
          levelUpType: weapon.levelUpType ?? null,
        }
      : null,
    gear: student.gear
      ? {
          statTypes: student.gear.statTypes,
          statValues: student.gear.statValues,
          bondRanks: student.gear.bondRanks,
        }
      : null,
    equipment: student.equipment.map((slot) => ({
      tiers: slot.tiers.map((tier) => ({
        tier: tier.tier,
        statTypes: tier.statTypes,
        statValues: tier.statValues,
      })),
    })),
    terrain: {
      street: terrain ? RANKS.indexOf(terrain.street) : 0,
      outdoor: terrain ? RANKS.indexOf(terrain.outdoor) : 0,
      indoor: terrain ? RANKS.indexOf(terrain.indoor) : 0,
    },
  };
}

/** A student without the stats: no weapon, gear or equipment, as the calculator reads it. */
const EMPTY_STUDENT: CalculatorStudent = {
  stats: {
    bondStatTypes: [],
    bondStatValues: [],
    maxHp1: null,
    maxHp100: null,
    attack1: null,
    attack100: null,
    defense1: null,
    defense100: null,
    heal1: null,
    heal100: null,
    accuracy: null,
    dodge: null,
    critical: null,
    criticalDamage: null,
    stability: null,
    range: null,
    regenCost: null,
    ammoCount: null,
    defensePenetration1: null,
    defensePenetration100: null,
  },
  weapon: null,
  gear: null,
  equipment: [],
  terrain: { street: 0, outdoor: 0, indoor: 0 },
};

/** The default: the maximum (plan A2.2, "최대로"); 능력 개방 25, skills at their top. */
export function maxGrowth(student: CalculatorStudent | null): PageGrowth {
  const of = student ?? EMPTY_STUDENT;
  return { ...resolveGrowthState(of, maxGrowthState(of)), skills: { ...TOP_SKILLS } };
}

/**
 * The state clamped to the limits and to what the student has. The weapon level is not a control:
 * it follows the star (its cap, plan A2.2) unless "내 학생 값" brought the member's own, which stays
 * until the stars change (main, 2026-12-22); a star change passes `weaponLevel: undefined`.
 */
export function resolveGrowth(student: CalculatorStudent | null, state: GrowthInput): PageGrowth {
  const of = student ?? EMPTY_STUDENT;
  const resolved = resolveGrowthState(of, state);
  const clampSkill = (value: number, max: number) =>
    Math.max(1, Math.min(max, Math.trunc(value) || 1));
  return {
    ...resolved,
    skills: {
      ex: clampSkill(state.skills.ex, TACTIC_LIMITS.EX_SKILL_MAX),
      basic: clampSkill(state.skills.basic, TACTIC_LIMITS.SKILL_MAX),
      enhanced: clampSkill(state.skills.enhanced, TACTIC_LIMITS.SKILL_MAX),
      sub: clampSkill(state.skills.sub, TACTIC_LIMITS.SKILL_MAX),
    },
  };
}

/** Whether [state] is the maximum ("최대로" is off then). */
export function isMaxGrowth(student: CalculatorStudent | null, state: GrowthInput): boolean {
  return JSON.stringify(maxGrowth(student)) === JSON.stringify(resolveGrowth(student, state));
}

/**
 * "내 학생 값" (plan A2.2): the member's row over [current]; an empty column keeps the current value
 * (AI), each 능력 개방 column on its own.
 */
export function growthFromMyStudent(
  student: CalculatorStudent | null,
  current: PageGrowth,
  spec: MemberSpec,
): PageGrowth {
  const keep = (value: number | null | undefined, before: number) => value ?? before;
  return resolveGrowth(student, {
    ...current,
    level: keep(spec.level, current.level),
    star: keep(spec.star, current.star),
    // A row with a star and no weapon star has the weapon closed.
    weaponStar: spec.weaponStar ?? (spec.star != null ? 0 : current.weaponStar),
    // The member's weapon level, or the star's cap.
    weaponLevel: spec.weaponLevel ?? undefined,
    bond: keep(spec.bondRank, current.bond),
    potential: {
      maxHp: keep(spec.potential?.maxHp, current.potential.maxHp),
      attack: keep(spec.potential?.attack, current.potential.attack),
      healing: keep(spec.potential?.healing, current.potential.healing),
    },
    equipmentTiers: current.equipmentTiers.map((tier, i) => spec.equipmentTiers?.[i] ?? tier),
    gearTier: keep(spec.uniqueItemTier, current.gearTier),
    skills: {
      ex: keep(spec.skills?.ex, current.skills.ex),
      basic: keep(spec.skills?.basic, current.skills.basic),
      enhanced: keep(spec.skills?.enhanced, current.skills.enhanced),
      sub: keep(spec.skills?.sub, current.skills.sub),
    },
  });
}

/** 능력 개방 counts only at Lv90 with 고유 무기 ★1 or more (plan R21). */
export function potentialApplies(state: PageGrowth): boolean {
  return state.level >= GAME_RULES.POTENTIAL_LEVEL && state.weaponStar > 0;
}

/** The hint under 능력 개방 while it does not count (plan R21, 68.7). */
export const POTENTIAL_HINT = 'Lv90·고유 무기 ★1부터 적용';

/** The muted line under the stars (68.7); null for a student without a 고유 무기. */
export function weaponStateLine(hasWeapon: boolean, state: PageGrowth): string | null {
  if (!hasWeapon) return null;
  if (state.star < TACTIC_LIMITS.STAR_MAX) return '고유 무기는 ★5부터';
  if (state.weaponStar === 0) return '고유 무기 미개방';
  return `고유 무기 ★${state.weaponStar} · Lv.${state.weaponLevel}`;
}

/** The growth line on 스킬 and 고유 무기 (68.7): "Lv.90 · ★5 · 고유 무기 ★4 · 인연 50". */
export function growthSummary(state: PageGrowth): string {
  const weapon = state.weaponStar > 0 ? ` · 고유 무기 ★${state.weaponStar}` : '';
  return `Lv.${state.level} · ★${state.star}${weapon} · 인연 ${state.bond}`;
}

// Stats and items (68.7) -----------------------------------------------------------------------

/** The 16 rows' labels (plan A2.2). */
export const STAT_LABELS: Record<StatKey, string> = {
  maxHp: '최대 체력',
  attack: '공격력',
  defense: '방어력',
  heal: '치유력',
  accuracy: '명중 수치',
  dodge: '회피 수치',
  critical: '치명 수치',
  criticalDamage: '치명 대미지',
  stability: '안정 수치',
  range: '일반 공격 사거리',
  regenCost: '코스트 회복',
  ammoCount: '장탄 수',
  defensePenetration: '방어 관통',
  oppressionPower: '군중 제어 강화력',
  oppressionResist: '군중 제어 저항력',
  healEffectiveness: '받는 회복 효과',
};

/** The stats the game writes in 1/100 %. */
const RATE_STATS: ReadonlySet<StatKey> = new Set(['criticalDamage', 'healEffectiveness']);

const number = (value: number) => value.toLocaleString('ko-KR');
const percentOf = (hundredths: number) => `${number(hundredths / 100)}%`;

/** A stat's value as drawn: "79,079", "246%", "8 (1)" (장탄 수 and its cost). */
export function statText(key: StatKey, value: number, ammoCost?: number | null): string {
  if (RATE_STATS.has(key)) return percentOf(value);
  if (key === 'ammoCount' && ammoCost != null) return `${number(value)} (${number(ammoCost)})`;
  return number(value);
}

/** SchaleDB's stat names as our 16 keys (the calculator's table). */
const STAT_NAMES: Readonly<Record<string, StatKey>> = {
  MaxHP: 'maxHp',
  AttackPower: 'attack',
  DefensePower: 'defense',
  HealPower: 'heal',
  AccuracyPoint: 'accuracy',
  DodgePoint: 'dodge',
  CriticalPoint: 'critical',
  CriticalDamageRate: 'criticalDamage',
  StabilityPoint: 'stability',
  Range: 'range',
  RegenCost: 'regenCost',
  AmmoCount: 'ammoCount',
  DefensePenetration: 'defensePenetration',
  OppressionPower: 'oppressionPower',
  OppressionResist: 'oppressionResist',
  HealEffectivenessRate: 'healEffectiveness',
};

/**
 * An item's stat line (68.12), name and value: "공격력" "+50%" for a coefficient, "최대 체력"
 * "+14,000" for a flat one. A stat outside the 16 is left out.
 */
export function itemStat(type: string, value: number): { name: string; value: string } | null {
  const [name, kind = 'Base'] = type.split('_');
  const key = STAT_NAMES[name];
  if (!key) return null;
  const shown = kind === 'Coefficient' || RATE_STATS.has(key) ? percentOf(value) : number(value);
  return { name: STAT_LABELS[key], value: `+${shown}` };
}

/** The equipment slots' names by SchaleDB category; an unknown one shows its code. */
const SLOT_LABELS: Readonly<Record<string, string>> = {
  Hat: '모자',
  Gloves: '장갑',
  Shoes: '신발',
  Bag: '가방',
  Badge: '배지',
  Hairpin: '헤어핀',
  Charm: '부적',
  Watch: '시계',
  Necklace: '목걸이',
};

export function slotLabel(category: string): string {
  return SLOT_LABELS[category] ?? category;
}

/** Whether no tier of any slot has numbers (A6a): the stats leave the equipment out then. */
export function equipmentUncounted(student: StudentDetail): boolean {
  return (
    student.equipment.length > 0 &&
    student.equipment.every((slot) => slot.tiers.every((tier) => tier.statTypes.length === 0))
  );
}

/** The gift groups in order with their labels (user decision 2026-12-22): change the words here. */
export const GIFT_GRADES = [
  { grade: 'best', label: '가장 좋아함' },
  { grade: 'love', label: '아주 좋아함' },
  { grade: 'like', label: '좋아함' },
] as const satisfies readonly { grade: FavoriteGift['grade']; label: string }[];

/** The word for a gift grade. */
export function giftLabel(grade: FavoriteGift['grade']): string {
  return GIFT_GRADES.find((each) => each.grade === grade)?.label ?? grade;
}

/** The gifts in one row, best → love → like (stable inside a grade). */
export function giftsInOrder(gifts: readonly FavoriteGift[]): FavoriteGift[] {
  return GIFT_GRADES.flatMap(({ grade }) => gifts.filter((gift) => gift.grade === grade));
}

// Skills (68.7) --------------------------------------------------------------------------------

export type SkillRow = {
  kind: 'normal' | 'ex' | 'basic' | 'enhanced' | 'sub';
  skill: StudentSkill;
  /** The mark of a "+" skill: "고유 무기 ★2" or "애용품 T2". */
  plus: string | null;
};

export const SKILL_KIND_LABELS: Record<SkillRow['kind'], string> = {
  normal: '일반 공격',
  ex: 'EX 스킬',
  basic: '기본 스킬',
  enhanced: '강화 스킬',
  sub: '서브 스킬',
};

/**
 * The five rows in order (68.7). From 고유 무기 ★2 강화 is its "+" skill; with the 애용품 at T2 (its
 * bond reached) 기본 is its "+" skill (AI: the same rule for the 애용품's skill).
 */
export function skillRows(student: StudentDetail, state: PageGrowth): SkillRow[] {
  const find = (kind: StudentSkill['kind']) => student.skills.find((skill) => skill.kind === kind);
  const gear = student.gear;
  const gearPlus = gear != null && state.gearTier >= 2 && state.bond >= (gear.bondRanks[1] ?? 0);
  const rows: (SkillRow | null)[] = [
    row('normal', find('normal')),
    row('ex', find('ex')),
    gearPlus && find('basicPlus')
      ? row('basic', find('basicPlus'), '애용품 T2')
      : row('basic', find('basic')),
    state.weaponStar >= 2 && find('enhancedPlus')
      ? row('enhanced', find('enhancedPlus'), '고유 무기 ★2')
      : row('enhanced', find('enhanced')),
    row('sub', find('sub')),
  ];
  return rows.filter((each): each is SkillRow => each !== null);
}

function row(kind: SkillRow['kind'], skill: StudentSkill | undefined, plus: string | null = null) {
  return skill ? { kind, skill, plus } : null;
}

/** The EX cost at [level]: the cost list's entry, or its last. */
export function skillCost(skill: StudentSkill, level: number): number | null {
  return skill.cost[level - 1] ?? skill.cost.at(-1) ?? null;
}

export type DescriptionPart =
  | { kind: 'text'; text: string }
  | { kind: 'number'; text: string }
  | { kind: 'buff' | 'debuff' | 'special'; text: string };

/**
 * A skill description as parts (68.7): SchaleDB's `<?n>` becomes the n-th parameter at [level] (its
 * last when the list is shorter), coloured; `<b:…>`, `<d:…>`, `<c:…>` and `<s:…>` are the buff,
 * debuff, crowd-control and special words. The import puts the localization's Korean word in the
 * mark; a key it has no word for keeps its code.
 */
export function describeSkill(
  description: string,
  parameters: readonly (readonly string[])[] | null | undefined,
  level: number,
): DescriptionPart[] {
  const parts: DescriptionPart[] = [];
  const pattern = /<\?(\d+)>|<([bdcs]):([^>]+)>/g;
  let at = 0;
  for (const match of description.matchAll(pattern)) {
    if (match.index > at) parts.push({ kind: 'text', text: description.slice(at, match.index) });
    at = match.index + match[0].length;
    if (match[1] !== undefined) {
      const values = parameters?.[Number(match[1]) - 1] ?? [];
      const value = values[Math.min(level, values.length) - 1];
      if (value !== undefined) parts.push({ kind: 'number', text: value });
    } else {
      const kind = match[2] === 'b' ? 'buff' : match[2] === 's' ? 'special' : 'debuff';
      parts.push({ kind, text: match[3] });
    }
  }
  if (at < description.length) parts.push({ kind: 'text', text: description.slice(at) });
  return parts;
}

// The 고유 무기 (68.7) -----------------------------------------------------------------------------

/** "공격력 +1,032 · 최대 체력 +5,222" at the state's weapon level; null when 미개방. */
export function weaponBonusLine(student: StudentDetail, state: PageGrowth): string | null {
  const weapon = student.weapon;
  if (!weapon || state.weaponStar === 0) return null;
  const at = (v1: number | null | undefined, v100: number | null | undefined) =>
    levelValue(v1 ?? 0, v100 ?? 0, state.weaponLevel, weapon.levelUpType ?? null);
  const parts = [
    ['공격력', at(weapon.attack1, weapon.attack100)],
    ['최대 체력', at(weapon.maxHp1, weapon.maxHp100)],
    ['치유력', at(weapon.heal1, weapon.heal100)],
  ] as const;
  return parts
    .filter(([, value]) => value > 0)
    .map(([label, value]) => `${label} +${number(value)}`)
    .join(' · ');
}

/** ★2 · ★3 · ★4 and what each opens (68.7), from the data. */
export function weaponUnlocks(student: StudentDetail): { star: number; text: string }[] {
  const plus = student.skills.find((skill) => skill.kind === 'enhancedPlus');
  const weapon = student.weapon;
  const cap = (star: number) =>
    `최대 Lv.${GAME_RULES.WEAPON_LEVEL_CAP_BASE + GAME_RULES.WEAPON_LEVEL_CAP_PER_STAR * star}`;
  const two = plus
    ? plus.name
      ? `강화 스킬이 "${plus.name}"로 바뀜 · ${cap(2)}`
      : `강화 스킬이 바뀜 · ${cap(2)}`
    : cap(2);
  const terrain = weapon?.adaptationTerrain;
  const three =
    terrain && weapon?.adaptationValue
      ? `${TERRAIN_LABELS[terrain]} 적성 +${weapon.adaptationValue} · ${cap(3)}`
      : cap(3);
  return [
    { star: 2, text: two },
    { star: 3, text: three },
    { star: 4, text: cap(4) },
  ];
}

/** Text with blank lines as paragraphs (68.7 "paragraphs with normal spacing"). */
export function paragraphs(text: string): string[] {
  return text
    .split(/\n\s*\n|\n/)
    .map((each) => each.trim())
    .filter((each) => each.length > 0);
}
