import type { ArmorType, Boss, Difficulty, ForecastItem, Season } from './api';
import { DIFFICULTY_LABELS } from './labels';
import { bossAttackType } from './tactic/editor/preview';
import { EMPTY_FILTER, filterQuery } from './tactic/listFilter';

// 시즌·보스 정보 (`/raids`, direction.md 88): the season rows of `GET /seasons` as Korea sees them,
// in three groups, and the boss page's difficulty table. Pure, so the tests check it by hand.

export const RAIDS_PATH = '/raids';

export type RaidContent = Season['content'];

export type RaidState = 'now' | 'soon' | 'past';

/**
 * One season as Korea sees it: its Korean run, a confirmed Korean entry, or the 미래시's forecast
 * of its Japan run (`forecast`, 88.2). [display] is the Korean "시즌 N"; null for a forecast.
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

const overlaps = (a: [number, number | null], b: [number, number | null]) =>
  a[0] < (b[1] ?? Number.POSITIVE_INFINITY) && b[0] < (a[1] ?? Number.POSITIVE_INFINITY);

/**
 * The 미래시's own answer for each Japan-only season, so /raids reuses its rule (88.2, spec 4.1)
 * instead of a copy: a confirmed Korean entry the season list has no row for yet (the entry wins
 * over 예상), else the forecast of that Japan round. The server forecasts only Japan rounds after
 * the latest pair, hides a kind whose order broke, and borrows the event lag for a kind with no
 * pair; a Japan-only season it gives nothing for is not listed. The 미래시 keeps only what has
 * not ended, so an ended Japan-only season drops out too.
 */
function koreanRuns(seasons: readonly Season[], forecast: readonly ForecastItem[]) {
  const runs = new Map<number, { item: ForecastItem; confirmed: boolean }>();
  const japanOnly = seasons.filter((season) => season.jp && !season.global);
  for (const item of forecast) {
    const content =
      item.kind === 'total_assault' || item.kind === 'grand_assault' ? item.kind : null;
    const assault = content ? item.assault : null;
    if (!content || !assault || !item.startsAt) continue;
    const span: [number, number | null] = [
      time(item.startsAt),
      item.endsAt ? time(item.endsAt) : null,
    ];
    const same = (season: Season) =>
      season.content === content &&
      season.bossKey === assault.bossKey &&
      season.terrain === assault.terrain;
    if (item.state === 'forecast') {
      const jpStart = item.jpStartsAt ? time(item.jpStartsAt) : null;
      const season = japanOnly.find(
        (each) => same(each) && each.jp && time(each.jp.startsAt) === jpStart,
      );
      if (season && !runs.has(season.id)) runs.set(season.id, { item, confirmed: false });
      continue;
    }
    // A confirmed entry already on a Korean season row is that row.
    const onKorean = seasons.some(
      (each) =>
        same(each) &&
        each.global &&
        overlaps(span, [
          time(each.global.startsAt),
          each.global.endsAt ? time(each.global.endsAt) : null,
        ]),
    );
    if (onKorean) continue;
    // Else the latest Japan-only season of the same boss and terrain that opened before it.
    const season = japanOnly
      .filter((each) => same(each) && each.jp && time(each.jp.startsAt) <= span[0])
      .sort((a, b) => time(b.jp?.startsAt ?? '') - time(a.jp?.startsAt ?? ''))[0];
    // The first confirmed entry wins; a confirmed one wins over a forecast.
    if (season && !runs.get(season.id)?.confirmed) runs.set(season.id, { item, confirmed: true });
  }
  return runs;
}

const stateOf = (startsAt: number, endsAt: number | null, today: number): RaidState =>
  startsAt > today ? 'soon' : endsAt === null || today < endsAt ? 'now' : 'past';

/**
 * Every season with a Korean run, or with the 미래시's Korean run for its Japan round ([forecast],
 * `GET /forecast`'s items; 88.1, 88.2). A season of a boss `GET /bosses` does not return is left
 * out.
 */
export function raidRows(
  seasons: readonly Season[],
  bosses: readonly Boss[],
  now: Date,
  forecast: readonly ForecastItem[],
): RaidRow[] {
  const byKey = new Map(bosses.map((boss) => [boss.key, boss]));
  const today = now.getTime();
  const korean = koreanRuns(seasons, forecast);
  const rows: RaidRow[] = [];
  for (const season of seasons) {
    const boss = byKey.get(season.bossKey);
    if (!boss) continue;
    if (season.global) {
      const startsAt = time(season.global.startsAt);
      const endsAt = season.global.endsAt ? time(season.global.endsAt) : null;
      rows.push({
        season,
        boss,
        state: stateOf(startsAt, endsAt, today),
        startsAt,
        endsAt,
        forecast: false,
        display: season.global.display,
      });
      continue;
    }
    const found = korean.get(season.id);
    if (!found?.item.startsAt) continue;
    const startsAt = time(found.item.startsAt);
    const endsAt = found.item.endsAt ? time(found.item.endsAt) : null;
    // A forecast stays 예정 until its predicted end passes, as the 미래시's late 예상 (88.2).
    const state = found.confirmed ? stateOf(startsAt, endsAt, today) : 'soon';
    const number = found.item.assault?.season;
    rows.push({
      season,
      boss,
      state,
      startsAt,
      endsAt,
      forecast: !found.confirmed,
      display: found.confirmed && number != null ? String(number) : null,
    });
  }
  return rows;
}

/** The boss page's one dated list (88.6): newest Korean start first, a forecast's counting. */
export const newestFirst = (rows: readonly RaidRow[]): RaidRow[] =>
  [...rows].sort((a, b) => b.startsAt - a.startsAt || b.season.id - a.season.id);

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
 * [fullYear] writes the start's year always (the boss page's dated list, 88.6).
 */
export function spanText(
  startsAt: number,
  endsAt: number | null,
  now: Date,
  fullYear = false,
): string {
  const [thisYear] = kst(now.getTime());
  const [year, month, day] = kst(startsAt);
  const head = year === thisYear && !fullYear ? `${month}.${day}` : `${year}.${month}.${day}`;
  if (endsAt === null) return `${head} ~`;
  const [endYear, endMonth, endDay] = kst(endsAt);
  return `${head} ~ ${endYear !== year ? `${endYear}.` : ''}${endMonth}.${endDay}`;
}

/** A run in epoch milliseconds; [endsAt] null for no end. */
export type RunSpan = { startsAt: number; endsAt: number | null };

/**
 * A row's two runs (88.6): [jp] from the season list (null for a Korea-only season), [kr] the
 * row's Korean run, `confirmed` (the season list or a schedule entry) or the 미래시's `forecast`.
 * A row always has a Korean run: a Japan-only season with no forecast has no row (88.1).
 */
export type SeasonDates = {
  jp: RunSpan | null;
  kr: RunSpan & { kind: 'confirmed' | 'forecast' };
};

export function seasonDates(row: RaidRow): SeasonDates {
  const { jp } = row.season;
  return {
    jp: jp ? { startsAt: time(jp.startsAt), endsAt: jp.endsAt ? time(jp.endsAt) : null } : null,
    kr: {
      startsAt: row.startsAt,
      endsAt: row.endsAt,
      kind: row.forecast ? 'forecast' : 'confirmed',
    },
  };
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
