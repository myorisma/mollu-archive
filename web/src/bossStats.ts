import type { Boss, BossSkill, Difficulty } from './api';
import { TERRAIN_LABELS } from './labels';
import { DIFFICULTIES } from './tactic/editor/conditions';

// The boss page's 능력치 and 상세 능력치 (direction.md 88.11, 88.12), from `GET /bosses`' stats.
// Pure, so the tests check it by hand.

export type DifficultyStats = Boss['stats'][number];
export type BossEnemy = DifficultyStats['enemies'][number];
type Details = NonNullable<BossEnemy['details']>;

/** A row of a difficulty: who it is (the 보스 column) and the enemy. */
export type StatRow = { who: string; enemy: BossEnemy };

const shownValues = (enemy: BossEnemy, details: boolean) => [
  enemy.hp,
  enemy.attack,
  enemy.defense,
  enemy.hpBars?.count,
  enemy.hpBars?.source,
  ...(details ? DETAIL_FIELDS.map(([key]) => enemy.details?.[key]) : []),
];

/**
 * The rows of one difficulty, in the API's order (88.11 "Other bosses with several enemies"). An
 * enemy per terrain (페로로지라 INSANE) is one row while every shown value is equal, and a row per
 * terrain, named by our terrain word, where one differs; [details] counts 상세 능력치's values as
 * shown too. Any other enemy is named by its name, else 「보스 N」.
 */
export function statRows(stats: DifficultyStats, details = false): StatRow[] {
  const byTerrain = stats.enemies.filter((enemy) => enemy.terrain);
  const first = byTerrain[0];
  const alike =
    first !== undefined &&
    byTerrain.every(
      (enemy) => shownValues(enemy, details).join() === shownValues(first, details).join(),
    );
  const enemies = alike
    ? stats.enemies.filter((enemy) => !enemy.terrain || enemy === first)
    : stats.enemies;
  return enemies.map((enemy, at) => ({
    who: enemy.terrain && !alike ? TERRAIN_LABELS[enemy.terrain] : (enemy.name ?? `보스 ${at + 1}`),
    enemy,
  }));
}

/** The 보스 column stands only when some difficulty has more than one row (88.11). */
export const hasBossColumn = (all: readonly DifficultyStats[]) =>
  all.some((stats) => statRows(stats).length > 1);

const NUMBER = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 2 });

/** Comma thousands (88.11). */
export const numberText = (value: number) => NUMBER.format(value);

/**
 * 「175줄」, typed or worked out from the HP alike (plan 5: HP ÷ 200,000 is the user's rule);
 * null where the count is not known (88.12 "HP bars").
 */
export function barsText(bars: BossEnemy['hpBars']): string | null {
  if (!bars) return null;
  return `${numberText(bars.count)}줄`;
}

/** Rates per 10,000 as a percentage; the groggy time in ms as seconds. */
const percent = (value: number) => `${numberText(value / 100)}%`;
const seconds = (value: number) => `${numberText(value / 1000)}초`;
/**
 * 받는 대미지량 as its signed difference from 100% (88.12): 16,000 is 「+60%」, 8,000 「−20%」 (U+2212),
 * 10,000 「0%」.
 */
export function damagedText(value: number): string {
  const step = value - 10000;
  if (step === 0) return '0%';
  return `${step > 0 ? '+' : '−'}${percent(Math.abs(step))}`;
}

/**
 * The stats 상세 능력치 shows after 체력 줄 수, in the order of plan 2 (SchaleDB's page), with
 * their units.
 */
export const DETAIL_FIELDS: readonly (readonly [
  keyof Details,
  string,
  (value: number) => string,
])[] = [
  ['healPower', '치유력', numberText],
  ['accuracy', '명중 수치', numberText],
  ['dodge', '회피 수치', numberText],
  ['critical', '치명 수치', numberText],
  ['criticalResist', '치명 저항력', numberText],
  ['criticalDamageRate', '치명 대미지', percent],
  ['criticalDamageResistRate', '치명 대미지 저항률', percent],
  ['stability', '안정 수치', numberText],
  ['range', '일반공격 사거리', numberText],
  ['defensePenetration', '방어 관통', numberText],
  ['damagedRatio', '받는 대미지량', damagedText],
  ['oppressionPower', '군중 제어 강화력', numberText],
  ['oppressionResist', '군중 제어 저항력', numberText],
  ['groggyGauge', '그로기 게이지', numberText],
  ['groggyTime', '그로기 지속시간', seconds],
];

/** A 상세 능력치 cell: its label and value; a null value is an unknown (「—」). */
export type DetailCell = { label: string; value: string | null };

/**
 * 상세 능력치 of one difficulty (88.12): a column per row of [statRows] with details, each 체력
 * 줄 수 first, then [DETAIL_FIELDS]. Null while an enemy has no details (before the next import):
 * the part is not drawn.
 */
export function detailColumns(
  stats: DifficultyStats,
): { who: string; cells: DetailCell[] }[] | null {
  const rows = statRows(stats, true);
  if (rows.length === 0 || rows.some((row) => !row.enemy.details)) return null;
  return rows.map(({ who, enemy }) => ({
    who,
    cells: [
      { label: '체력 줄 수', value: barsText(enemy.hpBars) },
      ...DETAIL_FIELDS.map(([key, label, format]) => ({
        label,
        value: format((enemy.details as Details)[key]),
      })),
    ],
  }));
}

/** The picker's difficulties (88.12): those of the stats and of the skill texts, lowest first. */
export function difficultyOptions(
  stats: readonly DifficultyStats[],
  skills: readonly BossSkill[],
): Difficulty[] {
  const known = new Set<Difficulty>([
    ...stats.map((each) => each.difficulty),
    ...skills.flatMap((skill) => skill.descriptions.map((each) => each.difficulty)),
  ]);
  return DIFFICULTIES.filter((each) => known.has(each));
}

/**
 * The skills the boss has on [difficulty]: a skill's texts list only the difficulties that have it,
 * so one with texts but none for it is left out. A skill with no texts (before the next import)
 * stays, with its plain text.
 */
export const skillsFor = (skills: readonly BossSkill[], difficulty: Difficulty | null) =>
  skills.filter(
    (skill) =>
      difficulty === null ||
      skill.descriptions.length === 0 ||
      skill.descriptions.some((each) => each.difficulty === difficulty),
  );

/** A skill's text for [difficulty]; the plain text (the highest's) for a skill with no texts. */
export const skillText = (skill: BossSkill, difficulty: Difficulty | null) =>
  skill.descriptions.find((each) => each.difficulty === difficulty)?.description ??
  skill.description;
