import type { ArmorType, RankingSeason, RankingStudentSeasons, Season } from './api';
import { seoulDay } from './forecast';
import { ARMOR_TYPE_LABELS } from './labels';

// 학생 상세's tab 「총력전·대결전」 (direction.md 106.6; plan 2027-01-02-recruitment-guide 2, 5, 6):
// the last year of Japan's seasons for one student, worked out from the student's rows, the
// seasons' bases and the season list. Pure.

export type GroupKey = 'top1000' | 'platinum' | 'lunatic' | 'tormentUp';

export const GROUPS: readonly { key: GroupKey; label: string }[] = [
  { key: 'top1000', label: '1,000위 안' },
  { key: 'platinum', label: '플래티넘 안' },
  { key: 'lunatic', label: 'LUNATIC' },
  { key: 'tormentUp', label: 'TORMENT 이상' },
];

/** One group in one row: the student's clears over the base; null where the season lacks the group. */
export type Share = { clears: number; own: number; assist: number; base: number } | null;

/** A row: a 총력전, or one armour type of a 대결전. [builds]: own teams at TORMENT 이상. */
export type Row = { armor: ArmorType | null; shares: Record<GroupKey, Share>; builds: Builds };

export type SeasonEntry =
  | { season: Season; state: 'shown'; rows: Row[] }
  /** 「이 시즌의 파일이 없습니다」 / 「편성을 아는 기록이 없습니다」 (106.6). */
  | { season: Season; state: 'noFile' | 'noTeams' };

/** A group over the range: plain averages of the rows' fractions (plan 2), and its seasons. */
export type GroupSummary = { share: number; own: number; assist: number; seasons: number };

export type RankingTab = {
  heading: '최근 1년' | '일본에 나온 뒤';
  /** Seoul day numbers (seoulDay) of the range's first and last day. */
  from: number;
  to: number;
  /** Newest Japanese start first. */
  seasons: SeasonEntry[];
  /** The seasons with data, the 「시즌 N개」. */
  counted: number;
  groups: Record<GroupKey, GroupSummary | null>;
};

const ARMORS = Object.keys(ARMOR_TYPE_LABELS) as ArmorType[];
const DAY = 86_400_000;
const sameArmor = (a: ArmorType | null | undefined, b: ArmorType | null) => (a ?? null) === b;

/**
 * The tab's figures at [now]. The range is the last year, or from [RankingStudentSeasons.jpReleasedOn]
 * when that is later; a season counts once it has ended in Japan (plan 5 "Which seasons").
 */
export function rankingTab(
  answer: RankingStudentSeasons,
  rankings: readonly RankingSeason[],
  seasons: readonly Season[],
  now: Date,
): RankingTab {
  const today = seoulDay(now);
  const day = new Date(today * DAY);
  const yearAgo = Date.UTC(day.getUTCFullYear() - 1, day.getUTCMonth(), day.getUTCDate()) / DAY;
  const released = answer.jpReleasedOn ? Date.parse(answer.jpReleasedOn) / DAY : null;
  const recent = released !== null && released > yearAgo;
  const from = recent ? released : yearAgo;
  const byId = new Map(rankings.map((each) => [each.seasonId, each]));
  // No day to count from: the student is not known in Japan, so nothing counts (never 0%).
  const listed =
    released === null
      ? []
      : seasons
          .filter(
            (season) =>
              season.jp?.endsAt &&
              Date.parse(season.jp.endsAt) <= now.getTime() &&
              seoulDay(season.jp.startsAt) >= from,
          )
          .toSorted((a, b) => Date.parse(b.jp?.startsAt ?? '') - Date.parse(a.jp?.startsAt ?? ''));
  const entries = listed.map((season): SeasonEntry => {
    const ranking = byId.get(season.id);
    if (!ranking) return { season, state: 'noFile' };
    const rows = armorsOf(ranking).map((armor) => rowOf(answer, ranking, armor));
    return rows.length > 0 ? { season, state: 'shown', rows } : { season, state: 'noTeams' };
  });
  const shown = entries.flatMap((entry) =>
    entry.state === 'shown' ? entry.rows.map((row) => ({ id: entry.season.id, row })) : [],
  );
  const groups = Object.fromEntries(
    GROUPS.map(({ key }) => {
      const parts = shown.flatMap(({ id, row }) => {
        const share = row.shares[key];
        return share ? [{ id, share }] : [];
      });
      if (parts.length === 0) return [key, null];
      const mean = (of: (share: NonNullable<Share>) => number) =>
        parts.reduce((sum, { share }) => sum + of(share) / share.base, 0) / parts.length;
      return [
        key,
        {
          share: mean((share) => share.clears),
          own: mean((share) => share.own),
          assist: mean((share) => share.assist),
          seasons: new Set(parts.map(({ id }) => id)).size,
        },
      ];
    }),
  ) as Record<GroupKey, GroupSummary | null>;
  return {
    heading: recent ? '일본에 나온 뒤' : '최근 1년',
    from,
    to: today - 1,
    seasons: entries,
    counted: entries.filter((entry) => entry.state === 'shown').length,
    groups,
  };
}

/** A 총력전's one row, or the armour types of a 대결전 with teams, in the game's order. */
function armorsOf(ranking: RankingSeason): (ArmorType | null)[] {
  const withTeams = [
    ...ranking.difficulties.filter((each) => each.teamClears > 0),
    ...ranking.platinumTeamClears.filter((each) => each.clears > 0),
    ...ranking.top1000TeamClears.filter((each) => each.clears > 0),
  ].map((each) => each.armorType ?? null);
  if (ranking.content === 'total_assault') return withTeams.includes(null) ? [null] : [];
  return ARMORS.filter((armor) => withTeams.includes(armor));
}

const UP = new Set(['torment', 'lunatic']);

function rowOf(
  answer: RankingStudentSeasons,
  ranking: RankingSeason,
  armor: ArmorType | null,
): Row {
  const id = ranking.seasonId;
  const difficulty = (test: (difficulty: string) => boolean) => {
    const base = ranking.difficulties
      .filter(
        (each) => sameArmor(each.armorType, armor) && each.difficulty && test(each.difficulty),
      )
      .reduce((sum, each) => sum + each.teamClears, 0);
    const mine = answer.seasons.filter(
      (each) =>
        each.seasonId === id &&
        sameArmor(each.armorType, armor) &&
        each.difficulty &&
        test(each.difficulty),
    );
    return { base, mine };
  };
  const within = (key: 'top1000' | 'platinum') => {
    const list = key === 'top1000' ? ranking.top1000TeamClears : ranking.platinumTeamClears;
    const base = list.find((each) => sameArmor(each.armorType, armor))?.clears ?? 0;
    const mine = answer.rankGroups.filter(
      (each) => each.seasonId === id && sameArmor(each.armorType, armor) && each.within === key,
    );
    return { base, mine };
  };
  const up = difficulty((each) => UP.has(each));
  const lunatic =
    ranking.content === 'total_assault' ? difficulty((each) => each === 'lunatic') : null;
  const builds: Builds = {};
  for (const each of up.mine) {
    for (const [code, count] of Object.entries(each.ownBuilds))
      builds[code] = (builds[code] ?? 0) + count;
  }
  return {
    armor,
    shares: {
      top1000: shareOf(within('top1000')),
      platinum: shareOf(within('platinum')),
      lunatic: lunatic && shareOf(lunatic),
      tormentUp: shareOf(up),
    },
    builds,
  };
}

function shareOf({
  base,
  mine,
}: {
  base: number;
  mine: readonly { clears: number; ownClears: number; assistClears: number }[];
}): Share {
  if (base <= 0) return null;
  const sum = (of: (each: (typeof mine)[number]) => number) =>
    mine.reduce((total, each) => total + of(each), 0);
  return {
    clears: sum((each) => each.clears),
    own: sum((each) => each.ownClears),
    assist: sum((each) => each.assistClears),
    base,
  };
}

/**
 * A share as the pages write it (106.3): one decimal, 「<0.1%」 under 0.05%; nothing at all is
 * 「0%」, so a real zero does not read as a little.
 */
export function shareText(fraction: number): string {
  if (fraction <= 0) return '0%';
  if (fraction < 0.0005) return '<0.1%';
  return `${(fraction * 100).toFixed(1)}%`;
}

/** Build code (`star1` to `weapon4`) to how often. */
export type Builds = Record<string, number>;

export type BuildCell = { label: string; count: number; share: string };

/**
 * 육성, opened (106.6): 성급 3성 to 5성 and 「5성의 고유 무기」 없음 to 4성 over [total], the own
 * teams; a 5성 counts its 고유 무기 stars too. Whole percents, 「—」 for none (the sheet).
 */
export function buildCells(builds: Builds): {
  total: number;
  stars: BuildCell[];
  weapons: BuildCell[];
} {
  const total = Object.values(builds).reduce((sum, count) => sum + count, 0);
  const of = (codes: readonly string[]) =>
    codes.reduce((sum, code) => sum + (builds[code] ?? 0), 0);
  const cell = (label: string, count: number): BuildCell => ({
    label,
    count,
    share: count > 0 && total > 0 ? `${Math.round((count / total) * 100)}%` : '—',
  });
  const weapons = ['weapon1', 'weapon2', 'weapon3', 'weapon4'];
  return {
    total,
    stars: [
      cell('3성', of(['star3'])),
      cell('4성', of(['star4'])),
      cell('5성', of(['star5', ...weapons])),
    ],
    weapons: [
      cell('없음', of(['star5'])),
      ...weapons.map((code, at) => cell(`${at + 1}성`, of([code]))),
    ],
  };
}
