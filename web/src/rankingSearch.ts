import type {
  ArmorType,
  Difficulty,
  MemberSpec,
  RankingParty,
  RankingSeason,
  RankingStudentSeason,
  Season,
} from './api';
import { japanSeasonName } from './components/raids/RankingCard';
import { ARMOR_TYPE_LABELS, DIFFICULTY_GAME_WORDS, seasonDates } from './labels';

// 보스 통계 (`/stats`, direction.md 88.14 and 88.17; plan 2026-12-28-japan-ranking-stats 8 and 11):
// the pure parts, so the tests check them by hand.

/** The page's address: dev's pick, as 88.14 names none and it must not read as a boss page. */
export const STATS_PATH = '/stats';

/** As in the tactic list: at most 10 to include, 20 to exclude (the API's limits). */
export const PICK_LIMIT = { include: 10, exclude: 20 } as const;

export type RankingGroup = RankingSeason['difficulties'][number];

/** The tabs of 88.17: 요약 has no key in the address. */
export type StatsTab = 'summary' | 'rank' | 'comps' | 'usage';

export const TABS: readonly { value: StatsTab; label: string }[] = [
  { value: 'summary', label: '요약' },
  { value: 'rank', label: '순위별' },
  { value: 'comps', label: '많이 쓴 편성' },
  { value: 'usage', label: '학생 사용률' },
];

/**
 * What the address holds; null and empty mean "the page's own start" (88.14, 88.17). [armor] null
 * is 종합 on 요약 and the first type elsewhere; [difficulty] null is 「플래티넘 안」 where the season
 * has it, else the difficulty with the most clears.
 */
export type SearchState = {
  boss: string | null;
  season: number | null;
  armor: ArmorType | null;
  difficulty: Difficulty | null;
  include: number[];
  exclude: number[];
  tab: StatsTab;
  page: number;
};

/** Lowest first, as the game counts them. */
const DIFFICULTIES = Object.keys(DIFFICULTY_GAME_WORDS) as Difficulty[];
const ARMORS = Object.keys(ARMOR_TYPE_LABELS) as ArmorType[];
const TAB_KEYS: readonly StatsTab[] = ['rank', 'comps', 'usage'];

const ids = (value: string | null, limit: number) =>
  [
    ...new Set(
      (value ?? '')
        .split(',')
        .map(Number)
        .filter((id) => Number.isSafeInteger(id) && id > 0),
    ),
  ].slice(0, limit);

export function readSearch(search: string): SearchState {
  const query = new URLSearchParams(search);
  const season = Number(query.get('season'));
  const page = Number(query.get('page'));
  const armor = query.get('armor') as ArmorType | null;
  const difficulty = query.get('difficulty') as Difficulty | null;
  const include = ids(query.get('include'), PICK_LIMIT.include);
  return {
    boss: query.get('boss') || null,
    season: Number.isSafeInteger(season) && season > 0 ? season : null,
    armor: armor && ARMORS.includes(armor) ? armor : null,
    difficulty: difficulty && DIFFICULTIES.includes(difficulty) ? difficulty : null,
    include,
    exclude: ids(query.get('exclude'), PICK_LIMIT.exclude).filter((id) => !include.includes(id)),
    tab: tabOf(query),
    page: Number.isSafeInteger(page) && page > 1 ? page : 1,
  };
}

/** `?tab=rank|comps|usage`; the released `?view=students` opens 학생 사용률, any other 요약 (88.17). */
function tabOf(query: URLSearchParams): StatsTab {
  const tab = query.get('tab') as StatsTab | null;
  if (tab && TAB_KEYS.includes(tab)) return tab;
  return query.get('view') === 'students' ? 'usage' : 'summary';
}

export function searchAddress(state: SearchState): string {
  const query = new URLSearchParams();
  if (state.boss) query.set('boss', state.boss);
  if (state.season !== null) query.set('season', String(state.season));
  if (state.armor) query.set('armor', state.armor);
  if (state.difficulty) query.set('difficulty', state.difficulty);
  if (state.include.length > 0) query.set('include', state.include.join(','));
  if (state.exclude.length > 0) query.set('exclude', state.exclude.join(','));
  if (state.tab !== 'summary') query.set('tab', state.tab);
  if (state.page > 1) query.set('page', String(state.page));
  const text = query.toString();
  return text ? `${STATS_PATH}?${text}` : STATS_PATH;
}

/** Whether any group of the season has teams: the 많이 쓴 편성 and 학생 사용률 tabs need them. */
export const hasTeams = (ranking: RankingSeason) =>
  ranking.difficulties.some((group) => group.teamClears > 0);

/** [short] and [detail] are the Dropdown's narrow form; [ranking] null: no ranking data (88.17). */
export type SeasonChoice = {
  ranking: RankingSeason | null;
  season: Season;
  label: string;
  short: string;
  detail: string;
};

/**
 * The boss's Japanese seasons, newest Japanese start first, each with its ranking data or none
 * (88.13 moved to 88.17: a season with a cut but no teams stays, plan 11): 「일본 시즌 93 ·
 * 2026.09.30 ~ 10.07」.
 */
export function seasonChoices(
  rankings: readonly RankingSeason[],
  seasons: readonly Season[],
  bossKey: string,
): SeasonChoice[] {
  const byId = new Map(rankings.map((ranking) => [ranking.seasonId, ranking]));
  return seasons
    .filter((season) => season.bossKey === bossKey && season.jp)
    .toSorted((a, b) => Date.parse(b.jp?.startsAt ?? '') - Date.parse(a.jp?.startsAt ?? ''))
    .map((season) => {
      const short = japanSeasonName(season);
      const detail = season.jp ? seasonDates(season.jp) : '';
      return {
        ranking: byId.get(season.id) ?? null,
        season,
        label: `${short} · ${detail}`,
        short,
        detail,
      };
    });
}

/** The clears inside platinum with teams of one armour type ([armor] null for 총력전); 0: none. */
export function platinumClears(ranking: RankingSeason, armor: ArmorType | null): number {
  return ranking.platinumTeamClears.find((each) => (each.armorType ?? null) === armor)?.clears ?? 0;
}

/**
 * The difficulties with teams of one armour type ([armor] null for 총력전), highest first, and the
 * group to start on: the most clears (88.14). [options] is empty for a season whose teams are
 * stored without a difficulty; [start] is then that group.
 */
export function difficultyChoices(
  ranking: RankingSeason,
  armor: ArmorType | null,
): { options: Difficulty[]; groups: RankingGroup[]; start: RankingGroup | null } {
  const groups = ranking.difficulties.filter(
    (group) => (group.armorType ?? null) === armor && group.teamClears > 0,
  );
  const start = groups.reduce<RankingGroup | null>(
    (best, group) => (best === null || group.teamClears > best.teamClears ? group : best),
    null,
  );
  const options = groups
    .flatMap((group) => (group.difficulty ? [group.difficulty] : []))
    .toSorted((a, b) => DIFFICULTIES.indexOf(b) - DIFFICULTIES.indexOf(a));
  return { options, groups, start };
}

const number = (value: number) => value.toLocaleString('ko-KR');

/**
 * The base line under the count (88.14 "Count row"): 「일본 서버, {armor} {DIFFICULTY} {rest}」, the
 * difficulty drawn by the screen as the game word. A 총력전 difficulty ends its range at the last
 * rank with every run's teams and says so; a 대결전 and a season without difficulties always name
 * that limit.
 */
export function baseLine(
  ranking: RankingSeason,
  group: RankingGroup,
  armor: ArmorType | null,
  filtered: boolean,
): { armor: string | null; difficulty: Difficulty | null; rest: string } {
  const limit = ranking.teamsCompleteToRank;
  const basis = filtered ? '클리어 중 조건에 맞는 클리어 기준' : '클리어 기준';
  const noted = `(편성 자료 ${number(limit)}위까지)`;
  const { rankFrom, rankTo } = group;
  let rest = limit > 0 ? `${basis} ${noted}` : basis;
  if (
    ranking.content === 'total_assault' &&
    group.difficulty &&
    rankFrom != null &&
    rankTo != null
  ) {
    if (limit >= rankFrom) {
      const end = Math.min(rankTo, limit);
      rest = `${number(rankFrom)}~${number(end)}위 ${basis}${limit < rankTo ? ` ${noted}` : ''}`;
    }
  }
  return {
    armor: armor ? ARMOR_TYPE_LABELS[armor] : null,
    difficulty: group.difficulty ?? null,
    rest,
  };
}

/** 「21.7%」: one decimal; nothing counted is 0. */
export function percent(part: number, whole: number): string {
  return `${(whole > 0 ? (part / whole) * 100 : 0).toFixed(1)}%`;
}

/** A party in slot order, its strikers and specials apart for the board's two lines. */
export function boardOf(
  students: readonly number[],
  role: (id: number) => 'striker' | 'special',
): { strikers: number[]; specials: number[] } {
  return {
    strikers: students.filter((id) => role(id) === 'striker'),
    specials: students.filter((id) => role(id) === 'special'),
  };
}

/**
 * The set's 조력자 (plan 7): the student borrowed in the most clears, summed over its parties, marked
 * in the party where it was borrowed most; null when nobody was.
 */
export function assistMark(
  parties: readonly RankingParty[],
): { party: number; studentId: number; clears: number } | null {
  // Per student: the clears it was borrowed in over the set, and the party where it was most.
  const sums = new Map<number, { party: number; most: number; clears: number }>();
  parties.forEach((party, at) => {
    for (const assist of party.assists) {
      if (assist.clears <= 0) continue;
      const sum = sums.get(assist.studentId);
      if (!sum)
        sums.set(assist.studentId, { party: at, most: assist.clears, clears: assist.clears });
      else {
        sum.clears += assist.clears;
        if (assist.clears > sum.most) Object.assign(sum, { party: at, most: assist.clears });
      }
    }
  });
  let best: { party: number; studentId: number; clears: number } | null = null;
  for (const [studentId, sum] of sums) {
    if (best === null || sum.clears > best.clears)
      best = { party: sum.party, studentId, clears: sum.clears };
  }
  return best;
}

/** A build code (`star1` to `weapon4`) as the card's star: 전용무기 n stands on 5성. */
export function buildSpec(build: string): MemberSpec {
  const weapon = /^weapon([1-4])$/.exec(build);
  if (weapon) return { star: 5, weaponStar: Number(weapon[1]) };
  const star = /^star([1-5])$/.exec(build);
  return star ? { star: Number(star[1]) } : {};
}

/** 「4성」 or 「전용무기 2」, after the name of the fewest card's student (88.14 "Names"). */
export function buildWords(build: string): string {
  const spec = buildSpec(build);
  if (spec.weaponStar) return `전용무기 ${spec.weaponStar}`;
  return spec.star ? `${spec.star}성` : '';
}

const SHOWN_FROM = DIFFICULTIES.indexOf('insane');

export type StudentSeasonRow = {
  seasonId: number;
  lines: { armor: string | null; difficulty: Difficulty; share: string }[];
};

/**
 * One student's seasons (88.14 "One student"): a row per season with a share in INSANE or above,
 * in the answer's order (newest first, then armour type and difficulty from the highest).
 */
export function studentSeasonRows(seasons: readonly RankingStudentSeason[]): StudentSeasonRow[] {
  const rows: StudentSeasonRow[] = [];
  for (const each of seasons) {
    const difficulty = each.difficulty ?? null;
    if (difficulty === null || DIFFICULTIES.indexOf(difficulty) < SHOWN_FROM) continue;
    let row = rows.find((one) => one.seasonId === each.seasonId);
    if (!row) {
      row = { seasonId: each.seasonId, lines: [] };
      rows.push(row);
    }
    row.lines.push({
      armor: each.armorType ? ARMOR_TYPE_LABELS[each.armorType] : null,
      difficulty,
      share: percent(each.clears, each.teamClears),
    });
  }
  return rows;
}
