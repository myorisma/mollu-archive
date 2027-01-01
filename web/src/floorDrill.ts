import type { BossAttackType, FloorDrillRun } from './api';
import { BOSS_ATTACK_LABELS } from './labels';
import { RAIDS_PATH } from './raids';
import { objectOf } from './tactic/particles';

// The 제약해제결전 and 종합전술시험 boss pages (direction.md 88.15). Pure, so the tests check it by hand.

export const floorPagePath = (bossKey: string) =>
  `${RAIDS_PATH}/floor/${encodeURIComponent(bossKey)}`;

export const drillPagePath = (dungeonType: string) =>
  `${RAIDS_PATH}/drill/${encodeURIComponent(dungeonType)}`;

/** A season as both pages list it: its number (null: 「—」) and its two runs. */
export type PageSeason = {
  season?: number | null;
  jp?: FloorDrillRun | null;
  kr?: FloorDrillRun | null;
};

export type SeasonState = 'now' | 'soon' | 'past';

/** The run the state and the order go by: the Korean one, else the Japanese one. */
const runOf = (season: PageSeason) => (season.kr ?? season.jp) as FloorDrillRun;

const time = (value: string) => Date.parse(value);

/**
 * [all] is the page's seasons: a run with no known end runs on only until a later one of them has
 * started on the same server (a Japan-only round from months ago is not 진행 중).
 */
export function seasonState(
  season: PageSeason,
  now: Date,
  all: readonly PageSeason[] = [],
): SeasonState {
  const run = runOf(season);
  const today = now.getTime();
  const start = time(run.startsAt);
  // A forecast stays 예정 until it is confirmed, as on the 총력전·대결전 page (88.2).
  if (run.forecast || start > today) return 'soon';
  if (run.endsAt !== null && run.endsAt !== undefined)
    return today < time(run.endsAt) ? 'now' : 'past';
  const server = season.kr ? 'kr' : 'jp';
  const overtaken = all.some((each) => {
    // A season with no run on that server gives NaN, which is neither later nor started.
    const other = time(each[server]?.startsAt ?? '');
    return other > start && other <= today;
  });
  return overtaken ? 'past' : 'now';
}

/**
 * 88.12's 「최근 시즌」: the running season, else the nearest coming one, else the latest past one.
 * Only a season with a Korean run counts while any has one.
 */
export function featuredSeason<T extends PageSeason>(
  seasons: readonly T[],
  now: Date,
): T | undefined {
  const korean = seasons.filter((each) => each.kr);
  const list = korean.length > 0 ? korean : seasons;
  const start = (each: T) => time(runOf(each).startsAt);
  const of = (state: SeasonState) =>
    list.filter((each) => seasonState(each, now, seasons) === state);
  return (
    of('now').sort((a, b) => start(b) - start(a))[0] ??
    of('soon').sort((a, b) => start(a) - start(b))[0] ??
    of('past').sort((a, b) => start(b) - start(a))[0]
  );
}

/** 「1~24단계」 (88.15: 단계, never 층). */
export const floorRange = (from: number, to: number) => `${from}~${to}단계`;

/** A level range: 「25」 or 「25~50」. */
export const levelRange = (min: number, max: number) => (min === max ? `${min}` : `${min}~${max}`);

/** 「3:00」. */
export const timeLimit = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

/**
 * The muted line under the 공격 타입 chip (88.15): where the attack first differs from the lowest
 * 구간's, 「50단계부터, 그 아래는 일반」; null when every 구간 has one attack.
 */
export function attackFromLine(
  sections: readonly { fromFloor: number; attackType: BossAttackType }[],
): string | null {
  const first = sections[0];
  const other = sections.find((each) => each.attackType !== first?.attackType);
  if (!first || !other) return null;
  return `${other.fromFloor}단계부터, 그 아래는 ${BOSS_ATTACK_LABELS[first.attackType]}`;
}

/** `?season=` of a drill page; null when absent or not a number. */
export function readSeasonParam(search: string): number | null {
  const value = new URLSearchParams(search).get('season');
  return value && /^[1-9][0-9]*$/.test(value) ? Number(value) : null;
}

/** The live line for a picked season with no 단계 (88.15): [season] is 「시즌 N」 or 「{date} 시즌」. */
export const noStepsLine = (season: string) =>
  `${objectOf(season)} 보여 줘요. 이 시즌은 단계 정보가 아직 없어요.`;
