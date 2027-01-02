import type { Page } from '@playwright/test';
import { SEASONS, serve as serveSearch } from './ranking-data';

// The made-up 보스 통계 data (direction.md 88.17) over ranking-data.ts's bosses, seasons and students:
// 비나's 총력전 seasons 93 (read again, 플래티넘 안) and 92 (ranked to 15,000), KAITEN's 대결전
// seasons 40 (type cuts, type graphs) and 39 (not read again), and 호드's season without data.

type Point = [number, number];

/** A curve from [top] at 1위 down to [cut] at the platinum rank, then on to [runs]. */
function curve(top: number, cut: number, platinum: number, runs: number): Point[] {
  const points: Point[] = [];
  for (let rank = 1; rank <= 100; rank++) points.push([rank, top - rank * 2_000]);
  const start = top - 200_000;
  for (let rank = 200; rank <= platinum; rank += 200)
    points.push([rank, Math.round(start - ((rank - 100) / (platinum - 100)) * (start - cut))]);
  for (let rank = platinum + 2_000; rank < runs; rank += 4_000)
    points.push([rank, Math.round(cut * (1 - (rank - platinum) / (runs - platinum)))]);
  points.push([runs, 1_000]);
  return points;
}

/** Score bars of [width] that match [points], from the lowest score up (only bars with runs). */
function barsOf(points: Point[], width: number, from = 0) {
  const rankAt = (score: number) => {
    const first = points[0] as Point;
    if (score > first[1]) return 0;
    for (let at = 1; at < points.length; at++) {
      const [r1, s1] = points[at - 1] as Point;
      const [r2, s2] = points[at] as Point;
      if (score >= s2) return s1 === s2 ? r2 : r1 + ((s1 - score) / (s1 - s2)) * (r2 - r1);
    }
    return (points.at(-1) as Point)[0];
  };
  const bars: [number, number][] = [];
  const low = Math.max(from, Math.floor((points.at(-1) as Point)[1] / width) * width);
  for (let score = low; score <= (points[0] as Point)[1]; score += width) {
    const count = Math.round(rankAt(score)) - Math.round(rankAt(score + width));
    if (count > 0) bars.push([score, count]);
  }
  return { width, bars };
}

const group = (changes: Record<string, unknown>) => ({
  armorType: null,
  difficulty: null,
  runs: 1000,
  teamClears: 1000,
  rankFrom: null,
  rankTo: null,
  scoreFrom: null,
  scoreTo: null,
  ...changes,
});

type ArmorCut = { armorType: string; cut: number; runs: number };
type Ranking = {
  seasonId: number;
  cut: number;
  armorCuts: ArmorCut[];
  [key: string]: unknown;
};

const season = (changes: Record<string, unknown> & { seasonId: number; cut: number }): Ranking => ({
  content: 'total_assault',
  importedAt: '2027-01-01T00:00:00Z',
  platinumRank: 20_000,
  source: 'plana',
  armorCuts: [],
  platinumTeamClears: [],
  ...changes,
});

const TOTAL_CURVE = curve(52_000_000, 39_366_880, 20_000, 284_374);
const OLD_CURVE = curve(48_000_000, 35_000_000, 15_000, 200_000);
const GRAND_CURVE = curve(110_000_000, 104_888_897, 20_000, 226_636);
const TYPE_CURVES: Record<string, Point[]> = {
  light: curve(38_000_000, 35_123_456, 20_000, 90_000),
  heavy: curve(37_000_000, 34_567_890, 20_000, 80_000),
  special: curve(36_500_000, 36_012_345, 20_000, 70_000),
};

export const RANKINGS = [
  season({
    seasonId: 93,
    cut: 39_366_880,
    runs: 284_374,
    teamRuns: 284_374,
    teamsCompleteToRank: 284_374,
    difficulties: [
      group({ difficulty: 'lunatic', runs: 822, teamClears: 822, rankFrom: 1, rankTo: 822 }),
      group({
        difficulty: 'torment',
        runs: 20_247,
        teamClears: 20_247,
        rankFrom: 823,
        rankTo: 21_069,
      }),
      group({
        difficulty: 'insane',
        runs: 263_305,
        teamClears: 0,
        rankFrom: 21_070,
        rankTo: 284_374,
      }),
    ],
    platinumTeamClears: [{ armorType: null, clears: 20_000 }],
  }),
  season({
    seasonId: 40,
    content: 'grand_assault',
    cut: 104_888_897,
    runs: 226_636,
    teamRuns: 226_636,
    teamsCompleteToRank: 226_636,
    difficulties: [
      group({
        armorType: 'light',
        difficulty: 'torment',
        runs: 20_000,
        teamClears: 9_000,
        scoreFrom: 30_000_000,
        scoreTo: 38_000_000,
      }),
      group({
        armorType: 'heavy',
        difficulty: 'torment',
        runs: 12_000,
        teamClears: 7_000,
        scoreFrom: 30_000_000,
        scoreTo: 37_000_000,
      }),
      group({ armorType: 'heavy', difficulty: 'insane', runs: 60_000, teamClears: 0 }),
      group({ armorType: 'special', difficulty: 'insane', runs: 70_000, teamClears: 5_000 }),
    ],
    armorCuts: [
      { armorType: 'light', cut: 35_123_456, runs: 90_000 },
      { armorType: 'heavy', cut: 34_567_890, runs: 80_000 },
      { armorType: 'special', cut: 36_012_345, runs: 70_000 },
    ],
    platinumTeamClears: [
      { armorType: 'light', clears: 20_000 },
      { armorType: 'heavy', clears: 19_800 },
      { armorType: 'special', clears: 19_500 },
    ],
  }),
  season({
    seasonId: 92,
    cut: 35_000_000,
    platinumRank: 15_000,
    runs: 200_000,
    teamRuns: 200_000,
    teamsCompleteToRank: 200_000,
    difficulties: [
      group({ difficulty: 'lunatic', runs: 500, teamClears: 500, rankFrom: 1, rankTo: 500 }),
      group({
        difficulty: 'torment',
        runs: 15_000,
        teamClears: 15_000,
        rankFrom: 501,
        rankTo: 15_500,
      }),
    ],
  }),
  // Not read again: no type cuts, no 플래티넘 안, no bands.
  season({
    seasonId: 39,
    content: 'grand_assault',
    cut: 100_000_000,
    runs: 200_000,
    teamRuns: 200_000,
    teamsCompleteToRank: 200_000,
    difficulties: [
      group({ armorType: 'light', difficulty: 'torment', runs: 8_000, teamClears: 8_000 }),
    ],
  }),
];

export const EXTRA_SEASONS = [
  { id: 92, bossKey: 'binah', jp: ['92', '2026-10-01', '2026-10-08'] },
  { id: 39, bossKey: 'kaiten', jp: ['39', '2026-06-01', '2026-06-08'] },
].map(({ id, bossKey, jp: [display, start, end] }) => ({
  id,
  bossKey,
  content: bossKey === 'kaiten' ? 'grand_assault' : 'total_assault',
  terrain: bossKey === 'kaiten' ? 'outdoor' : 'street',
  armorTypes:
    bossKey === 'kaiten'
      ? ['light', 'heavy', 'special'].map((armorType) => ({ armorType, openDifficulty: 'torment' }))
      : [],
  jp: { display, startsAt: `${start}T02:00:00Z`, endsAt: `${end}T19:00:00Z` },
  global: null,
}));

const BANDS = [100, 500, 1_000, 2_000, 5_000, 10_000, 15_000, 20_000];
const partyCounts = (armorType: string | null, upTo = 20_000) =>
  BANDS.filter((rankTo) => rankTo <= upTo).map((rankTo, at) => ({
    armorType,
    rankTo,
    clears: rankTo,
    counts: [
      { parties: 1, clears: Math.round(rankTo * (0.7 - at * 0.05)) },
      { parties: 2, clears: Math.round(rankTo * (0.25 + at * 0.03)) },
      {
        parties: 3,
        clears:
          rankTo - Math.round(rankTo * (0.7 - at * 0.05)) - Math.round(rankTo * (0.25 + at * 0.03)),
      },
    ],
  }));

function detail(seasonId: number) {
  const ranking = RANKINGS.find((each) => each.seasonId === seasonId);
  if (!ranking) return null;
  const points = seasonId === 93 ? TOTAL_CURVE : seasonId === 92 ? OLD_CURVE : GRAND_CURVE;
  const bars = barsOf(points, 10_000);
  const near = barsOf(points, seasonId === 40 ? 5_000 : 2_000, (ranking.cut as number) - 500_000);
  const rankPartyCounts =
    seasonId === 93
      ? partyCounts(null)
      : seasonId === 92
        ? partyCounts(null, 15_000)
        : seasonId === 40
          ? ['light', 'heavy', 'special'].flatMap((armor) => partyCounts(armor))
          : [];
  return { season: ranking, curve: points, scoreBars: { ...bars, near }, rankPartyCounts };
}

/** Fifty records a page from 1위, a rank missing at 7 (left out), the platinum rank the last. */
function clears(armorType: string | null, page: number) {
  const ranks = Array.from({ length: 20_000 }, (_, at) => at + 1).filter((rank) => rank !== 7);
  const items = ranks.slice((page - 1) * 50, page * 50).map((rank) => ({
    rank,
    score: 40_000_000 - rank * 100,
    totalScore: armorType === null ? null : 105_000_000 - rank * 300,
    parties: [
      [
        { studentId: 10, build: 'weapon2', assist: false },
        { studentId: 11, build: 'star5', assist: rank === 1 },
        { studentId: 12, build: 'star4', assist: false },
        { studentId: 13, build: 'star3', assist: false },
        { studentId: 20, build: 'weapon1', assist: false },
        { studentId: 21, build: 'star5', assist: false },
      ],
      ...(armorType === null
        ? [
            [
              { studentId: 14, build: 'star5', assist: false },
              { studentId: 22, build: 'star5', assist: false },
            ],
          ]
        : []),
    ],
  }));
  const totalPages = Math.ceil(ranks.length / 50);
  return { items, page, totalPages, totalCount: ranks.length };
}

export async function serve(page: Page) {
  await serveSearch(page);
  await page.route('**/api/v1/seasons', (route) =>
    route.fulfill({ json: { seasons: [...SEASONS, ...EXTRA_SEASONS] } }),
  );
  await page.route('**/api/v1/ranking-stats/seasons', (route) =>
    route.fulfill({ json: { seasons: RANKINGS } }),
  );
  await page.route(/\/api\/v1\/ranking-stats\/seasons\/\d+$/, (route) => {
    const id = Number(new URL(route.request().url()).pathname.split('/').at(-1));
    const json = detail(id);
    return json
      ? route.fulfill({ json })
      : route.fulfill({
          status: 404,
          contentType: 'application/problem+json',
          json: { status: 404 },
        });
  });
  await page.route(/\/api\/v1\/ranking-stats\/seasons\/\d+\/armors\/\w+$/, (route) => {
    const parts = new URL(route.request().url()).pathname.split('/');
    const [id, armor] = [Number(parts.at(-3)), parts.at(-1) as string];
    const ranking = RANKINGS.find((each) => each.seasonId === id);
    const cut = ranking?.armorCuts.find((each) => each.armorType === armor);
    if (!cut)
      return route.fulfill({
        status: 404,
        contentType: 'application/problem+json',
        json: { status: 404, code: 'rankingArmorNotFound' },
      });
    const points = TYPE_CURVES[armor] as Point[];
    const near = barsOf(points, armor === 'special' ? 200 : 2_000, cut.cut - 400_000);
    return route.fulfill({
      json: {
        armorType: armor,
        cut: cut.cut,
        runs: cut.runs,
        curve: points,
        scoreBars: { ...barsOf(points, 10_000), near },
      },
    });
  });
  await page.route('**/api/v1/ranking-stats/seasons/*/clears?*', (route) => {
    const address = new URL(route.request().url());
    // Season 39 is not read again: it has no clear pages yet.
    if (address.pathname.split('/').at(-2) === '39')
      return route.fulfill({ json: { items: [], page: 1, totalPages: 0, totalCount: 0 } });
    const query = address.searchParams;
    const armor = query.get('armorType');
    const rank = Number(query.get('rank') ?? 0);
    // A rank names its page; 7 is left out, so 8 and after sit one place earlier.
    const asked =
      rank > 0 ? Math.ceil((rank > 7 ? rank - 1 : rank) / 50) : Number(query.get('page') ?? 1);
    return route.fulfill({ json: clears(armor, asked) });
  });
}
