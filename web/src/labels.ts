import type {
  ArmorType,
  Season,
  Student,
  TacticContent,
  TacticSeason,
  TacticStudent,
  Visibility,
} from './api';

// The Korean words for the codes of the API (plan step 7, section 3.4). Each table takes its keys
// from the generated types, so a code the server adds and the screen has no word for fails the
// type check.

export const CONTENT_LABELS: Record<TacticContent['content'], string> = {
  total_assault: '총력전',
  grand_assault: '대결전',
};

/** The in-game Korean words, lowest first (spec 5). */
export const DIFFICULTY_LABELS: Record<TacticContent['difficulty'], string> = {
  normal: '노멀',
  hard: '하드',
  very_hard: '베리하드',
  hardcore: '하드코어',
  extreme: '익스트림',
  insane: '인세인',
  torment: '토먼트',
  lunatic: '루나틱',
};

/** Who may read a tactic (spec 6.6): only its writer, anyone with the link, or anyone. */
export const VISIBILITY_LABELS: Record<Visibility, string> = {
  private: '비공개',
  link: '링크 공유',
  public: '전체 공개',
};

export const TERRAIN_LABELS: Record<TacticContent['terrain'], string> = {
  street: '시가지',
  outdoor: '야외',
  indoor: '실내',
};

export const ARMOR_TYPE_LABELS: Record<ArmorType, string> = {
  light: '경장갑',
  heavy: '중장갑',
  special: '특수장갑',
  elastic: '탄력장갑',
  composite: '복합장갑',
};

/**
 * The boss condition "타입" (spec 5 "타입", direction.md 2.5): the attack type that works on the
 * boss's armor, by the armor code that the database and the API keep. Bosses have no composite
 * armor; should one come, its armor name stands in.
 */
export const BOSS_TYPE_LABELS: Record<ArmorType, string> = {
  light: '폭발',
  heavy: '관통',
  special: '신비',
  elastic: '진동',
  composite: '복합장갑',
};

/** The type color of an armor type and the attack type that matches it (direction.md 2.5). */
export const TYPE_COLORS: Record<ArmorType, 'red' | 'amber' | 'blue' | 'purple' | 'gray'> = {
  light: 'red',
  heavy: 'amber',
  special: 'blue',
  elastic: 'purple',
  composite: 'gray',
};

/** A student's class (spec 5): the screen reader's words for the class lettering too. */
export const ROLE_LABELS: Record<Student['role'], string> = {
  striker: '스트라이커',
  special: '스페셜',
};

/** A season as the season list (`jp`, `global`) or a tactic's season tag (the two numbers) gives it. */
export type SeasonNumbers =
  | Pick<TacticSeason, 'jpDisplay' | 'globalDisplay'>
  | Pick<Season, 'jp' | 'global'>;

/** "S94" for a number as the game shows it; anything else ("BETA") as it is. */
function seasonNumber(display: string): string {
  return /^\d+$/.test(display) ? `S${display}` : display;
}

/**
 * The name of a merged season (spec 5 "시즌"): the global number Korea plays first, the Japanese
 * one in brackets, "S91 (일본 S94)". The same number once, "S39"; a season not yet in the global
 * schedule "일본 S94"; an early global one without a Japanese partner "S12".
 */
export function seasonLabel(season: SeasonNumbers): string {
  // Either shape; the generated types leave out a field that is null.
  const either: {
    jpDisplay?: string | null;
    globalDisplay?: string | null;
    jp?: { display: string } | null;
    global?: { display: string } | null;
  } = season;
  const jp = either.jpDisplay ?? either.jp?.display ?? null;
  const global = either.globalDisplay ?? either.global?.display ?? null;
  if (global === null) return jp === null ? '' : `일본 ${seasonNumber(jp)}`;
  if (jp === null || jp === global) return seasonNumber(global);
  return `${seasonNumber(global)} (일본 ${seasonNumber(jp)})`;
}

/** The season with its boss, as the editor's season field and the read screen show it: "S91 (일본 S94) 비나". */
export function seasonBossLabel(season: SeasonNumbers, bossName: string | undefined): string {
  return bossName ? `${seasonLabel(season)} ${bossName}` : seasonLabel(season);
}

/** The tactic role that tells apart two students of one name (spec 6.2). */
export const TACTIC_ROLE_LABELS: Record<NonNullable<TacticStudent['tacticRole']>, string> = {
  dealer: '딜러',
  tanker: '탱커',
  healer: '힐러',
  supporter: '서포터',
  vehicle: '택티컬 서포트',
};
