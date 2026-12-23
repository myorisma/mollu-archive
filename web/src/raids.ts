import type { ArmorType, Boss, Difficulty, Season } from './api';
import { DIFFICULTY_LABELS } from './labels';
import { bossAttackType } from './tactic/editor/preview';
import { EMPTY_FILTER, filterQuery } from './tactic/listFilter';

// 시즌·보스 정보 (`/raids`, direction.md 88): the season rows of `GET /seasons` as Korea sees them,
// in three groups, and the boss page's difficulty table. Pure, so the tests check it by hand.

export const RAIDS_PATH = '/raids';

export type RaidContent = Season['content'];

export type RaidState = 'now' | 'soon' | 'past';

/**
 * One season as Korea sees it: its Korean run, or a Japan-only run moved by the content's latest
 * Japan → Korea lag (`forecast`, 88.2). [display] is the Korean "시즌 N"; null for a forecast.
 */
export type RaidRow = {
  season: Season;
  boss: Boss;
  state: RaidState;
  startsAt: number;
  /** Null for no end. */
  endsAt: number | null;
  forecast: boolean;
  display: string | null;
};

const time = (value: string) => Date.parse(value);

/**
 * Per content, Korea's start minus Japan's of the season paired on both sides with the latest
 * Korean start: the 미래시's rule of the latest pair (spec 4.1). Missing with no pair.
 */
export function lagsOf(seasons: readonly Season[]): Partial<Record<RaidContent, number>> {
  const lags: Partial<Record<RaidContent, number>> = {};
  const latest: Partial<Record<RaidContent, number>> = {};
  for (const season of seasons) {
    if (!season.jp || !season.global) continue;
    const start = time(season.global.startsAt);
    if (start <= (latest[season.content] ?? Number.NEGATIVE_INFINITY)) continue;
    latest[season.content] = start;
    lags[season.content] = start - time(season.jp.startsAt);
  }
  return lags;
}

/**
 * Every season with a Korean run, or with a Japan run whose predicted Korean end is still ahead
 * (88.1, 88.2); a season of a boss `GET /bosses` does not return is left out. [lags] defaults to
 * the seasons' own; the boss page passes the full list's, as its seasons are only one boss's.
 */
export function raidRows(
  seasons: readonly Season[],
  bosses: readonly Boss[],
  now: Date,
  lags = lagsOf(seasons),
): RaidRow[] {
  const byKey = new Map(bosses.map((boss) => [boss.key, boss]));
  const today = now.getTime();
  const rows: RaidRow[] = [];
  for (const season of seasons) {
    const boss = byKey.get(season.bossKey);
    if (!boss) continue;
    if (season.global) {
      const startsAt = time(season.global.startsAt);
      const endsAt = season.global.endsAt ? time(season.global.endsAt) : null;
      const state = startsAt > today ? 'soon' : endsAt === null || today < endsAt ? 'now' : 'past';
      rows.push({
        season,
        boss,
        state,
        startsAt,
        endsAt,
        forecast: false,
        display: season.global.display,
      });
      continue;
    }
    const lag = lags[season.content];
    if (!season.jp || lag === undefined) continue;
    const startsAt = time(season.jp.startsAt) + lag;
    const endsAt = season.jp.endsAt ? time(season.jp.endsAt) + lag : null;
    if (endsAt !== null && endsAt <= today) continue;
    rows.push({ season, boss, state: 'soon', startsAt, endsAt, forecast: true, display: null });
  }
  return rows;
}

/** 진행 중 and 예정 by start, soonest first; 지난 시즌 newest first (88.2). */
export function groupRows(rows: readonly RaidRow[]): Record<RaidState, RaidRow[]> {
  const of = (state: RaidState) => rows.filter((row) => row.state === state);
  const byStart = (a: RaidRow, b: RaidRow) => a.startsAt - b.startsAt || a.season.id - b.season.id;
  return {
    now: of('now').sort(byStart),
    soon: of('soon').sort(byStart),
    past: of('past').sort((a, b) => byStart(b, a)),
  };
}

const KST = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Seoul',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

const kst = (at: number) => KST.format(new Date(at)).split('-');

/**
 * "12.09 ~ 12.16" in Korean days; the year is written on a date not in this Korean year, and on
 * the end when it is in another year than the start ("12.29 ~ 2027.01.05"). No end: "12.09 ~".
 */
export function spanText(startsAt: number, endsAt: number | null, now: Date): string {
  const [thisYear] = kst(now.getTime());
  const [year, month, day] = kst(startsAt);
  const head = year === thisYear ? `${month}.${day}` : `${year}.${month}.${day}`;
  if (endsAt === null) return `${head} ~`;
  const [endYear, endMonth, endDay] = kst(endsAt);
  return `${head} ~ ${endYear !== year ? `${endYear}.` : ''}${endMonth}.${endDay}`;
}

/** The card's armors: a 총력전's boss armor then its sub armor, a 대결전's open armors (88.2). */
export function rowArmors(row: RaidRow): ArmorType[] {
  if (row.season.content === 'grand_assault')
    return row.season.armorTypes.map((each) => each.armorType);
  return [row.boss.armorType, ...(row.boss.subArmorType ? [row.boss.subArmorType] : [])];
}

/** "이 시즌 택틱 보기": boss, content, terrain, and for 총력전 the armors (the home's rule, 88.2). */
export function seasonTacticsHref(row: RaidRow): string {
  return `/tactics?${filterQuery({
    ...EMPTY_FILTER,
    boss: row.boss.key,
    content: row.season.content,
    terrain: row.season.terrain,
    armorTypes: row.season.content === 'total_assault' ? rowArmors(row) : [],
  })}`;
}

export const bossTacticsHref = (bossKey: string) =>
  `/tactics?${filterQuery({ ...EMPTY_FILTER, boss: bossKey })}`;

export const bossPagePath = (bossKey: string) => `${RAIDS_PATH}/${encodeURIComponent(bossKey)}`;

const DIFFICULTIES = Object.keys(DIFFICULTY_LABELS) as Difficulty[];

/** "3분", "4분 30초" (88.3). */
export function secondsText(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  if (minutes === 0) return `${rest}초`;
  return rest ? `${minutes}분 ${rest}초` : `${minutes}분`;
}

export type DifficultyRow = {
  difficulty: Difficulty;
  attackType: ReturnType<typeof bossAttackType>;
  /** Null when `battleSeconds` has no value for it. */
  seconds: number | null;
  openInKorea: boolean;
};

/** One row per difficulty, 노멀 to the higher of the two servers' maxima (88.3). */
export function difficultyRows(boss: Boss): DifficultyRow[] {
  const index = (value: Difficulty | null | undefined) =>
    value ? DIFFICULTIES.indexOf(value) : -1;
  const top = Math.max(index(boss.maxDifficultyJp), index(boss.maxDifficultyGlobal));
  const korea = index(boss.maxDifficultyGlobal);
  return DIFFICULTIES.slice(0, top + 1).map((difficulty, at) => ({
    difficulty,
    attackType: bossAttackType(boss, difficulty),
    seconds: boss.battleSeconds[at] ?? null,
    openInKorea: at <= korea,
  }));
}

/** The list's filter in the address (`?content=…&boss=…`, 88.2); an unknown value is none. */
export type RaidFilter = { content: RaidContent | null; boss: string | null };

export function readRaidFilter(search: string): RaidFilter {
  const query = new URLSearchParams(search);
  const content = query.get('content');
  return {
    content: content === 'total_assault' || content === 'grand_assault' ? content : null,
    boss: query.get('boss') || null,
  };
}

export function raidFilterQuery(filter: RaidFilter): string {
  const query = new URLSearchParams();
  if (filter.content) query.set('content', filter.content);
  if (filter.boss) query.set('boss', filter.boss);
  const text = query.toString();
  return text ? `?${text}` : '';
}

/** The number of 지난 시즌 rows shown at first and added by each "더 보기" (88.2). */
export const PAGE_SIZE = 20;
