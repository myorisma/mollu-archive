import type { Page } from '@playwright/test';

// The made-up Japan ranking data of the 통계 검색 spec (direction.md 88.14): names as long as the
// real ones, four parties in the first set, a 대결전 of three armour types.

const run = (display: string, start: string, end: string) => ({
  display,
  startsAt: `${start}T02:00:00Z`,
  endsAt: `${end}T19:00:00Z`,
});
const face = { x: 50, y: 50, scale: 1 };
const boss = (key: string, name: string) => ({
  key,
  name,
  supportsTotalAssault: true,
  supportsGrandAssault: true,
  armorType: 'special',
  subArmorType: null,
  terrains: ['street'],
  maxDifficultyJp: 'lunatic',
  maxDifficultyGlobal: 'lunatic',
  attackType: 'normal',
  attackTypeInsane: 'pierce',
  battleSeconds: [],
  bannerUrl: null,
  bannerFace: face,
  insaneUrl: null,
  insaneFace: face,
  lobbyBackgrounds: [],
  stats: [],
});
const BOSSES = [boss('binah', '비나'), boss('kaiten', 'KAITEN FX Mk.0'), boss('hod', '호드')];
const SEASONS = [
  {
    id: 93,
    bossKey: 'binah',
    content: 'total_assault',
    terrain: 'street',
    armorTypes: [],
    jp: run('93', '2026-12-16', '2026-12-23'),
    global: null,
  },
  {
    id: 40,
    bossKey: 'kaiten',
    content: 'grand_assault',
    terrain: 'outdoor',
    armorTypes: [
      { armorType: 'light', openDifficulty: 'lunatic' },
      { armorType: 'heavy', openDifficulty: 'torment' },
      { armorType: 'special', openDifficulty: 'torment' },
    ],
    jp: run('40', '2026-09-30', '2026-10-07'),
    global: null,
  },
  // A season of 호드 that has no ranking data: the boss shows 「아직 집계된 시즌이 없어요」.
  {
    id: 7,
    bossKey: 'hod',
    content: 'total_assault',
    terrain: 'indoor',
    armorTypes: [],
    jp: run('7', '2022-01-01', '2022-01-08'),
    global: null,
  },
];

// Strikers 10 to 19, specials 20 to 29: the longest names among them.
const NAMES = [
  '스나오오카미 시로코(라이딩)',
  '쇼쿠호 미사키',
  '미사카 미코토',
  '하루카(드레스)',
  '호시노(무장)',
  '아리스(메이드)',
  '가짜 학생',
  '나',
  '다',
  '라',
];
export const STUDENTS = [
  ...NAMES.map((name, at) => ({ id: 10 + at, name, role: 'striker' })),
  ...NAMES.map((name, at) => ({ id: 20 + at, name: `${name} 지원`, role: 'special' })),
  // Four more past the first 20 rows of 학생 사용률, for 더 보기, with one share: a short name and
  // a long one draw the same bar.
  ...['학생 1', '학생 2', '학생 3', '아주 긴 이름의 연습 학생(수영복)'].map((name, at) => ({
    id: 40 + at,
    name,
    role: 'striker',
  })),
].map((student) => ({
  ...student,
  aliases: [],
  attackType: 'explosion',
  defenseType: 'light',
  exTags: [],
  hasUniqueItem: false,
  releasedGlobal: true,
  releasedJp: true,
  imageUrl: null,
}));

const group = (changes: Record<string, unknown>) => ({
  armorType: null,
  difficulty: null,
  runs: 1000,
  teamClears: 1000,
  rankFrom: null,
  rankTo: null,
  scoreFrom: 1,
  scoreTo: 2,
  ...changes,
});
const RANKINGS = [
  {
    seasonId: 93,
    content: 'total_assault',
    cut: 39_366_880,
    difficulties: [
      group({ difficulty: 'lunatic', teamClears: 822, rankFrom: 1, rankTo: 822 }),
      group({ difficulty: 'torment', teamClears: 20_247, rankFrom: 823, rankTo: 21_069 }),
    ],
    hasOpeningOrder: true,
    importedAt: '2026-12-28T00:00:00Z',
    platinumRank: 20_000,
    runs: 284_374,
    source: 'plana',
    teamRuns: 284_374,
    teamsCompleteToRank: 284_374,
  },
  {
    seasonId: 40,
    content: 'grand_assault',
    cut: 104_888_897,
    difficulties: [
      group({ armorType: 'light', difficulty: 'lunatic', teamClears: 300 }),
      group({ armorType: 'light', difficulty: 'torment', teamClears: 9_000 }),
      group({ armorType: 'heavy', difficulty: 'insane', teamClears: 7_000 }),
      group({ armorType: 'special', difficulty: 'torment', teamClears: 5_000 }),
    ],
    hasOpeningOrder: true,
    importedAt: '2026-12-28T00:00:00Z',
    platinumRank: 20_000,
    runs: 226_636,
    source: 'plana',
    teamRuns: 226_636,
    teamsCompleteToRank: 226_636,
  },
];

const party = (strikers: number[], specials: number[], assist: number | null = null) => {
  const students = [...strikers, ...specials];
  return {
    students,
    assists: assist === null ? [] : [{ studentId: assist, clears: 3_000 }],
    opening: students.map((_, at) => (at + 2) % students.length),
    openingClears: 3_800,
  };
};
/** Four parties in the first set: a fourth one starts a new row. */
const COMPOSITIONS = {
  items: [
    {
      clears: 4_385,
      bestRank: 823,
      parties: [
        party([10, 11, 12, 13], [20, 21], 13),
        party([14, 15, 16, 17], [22, 23]),
        party([18, 19, 10, 11], [24, 25]),
        party([12, 13, 14, 15], [26, 27]),
      ],
    },
    ...Array.from({ length: 19 }, (_, at) => ({
      clears: 900 - at * 10,
      bestRank: 900 + at,
      parties: [party([10, 11, 12, 13], [20, 21]), party([14, 15, 16, 17], [22, 23])],
    })),
  ],
  page: 1,
  totalPages: 222,
  totalCount: 4_440,
};
/** With each member's place in the opening order (`opening`), as an import stores it now. */
const FEWEST = {
  weapons: 1,
  rank: 6_738,
  score: 39_937_440,
  parties: [
    [
      { studentId: 10, build: 'star3', assist: false, opening: 2 },
      { studentId: 11, build: 'weapon2', assist: false, opening: 0 },
      { studentId: 12, build: 'star5', assist: true, opening: 1 },
      { studentId: 13, build: 'star4', assist: false, opening: 5 },
      { studentId: 20, build: 'star3', assist: false, opening: 3 },
      { studentId: 21, build: 'star2', assist: false, opening: 4 },
    ],
    [
      { studentId: 14, build: 'star3', assist: false, opening: 1 },
      { studentId: 15, build: 'star3', assist: false, opening: 0 },
      { studentId: 22, build: 'star3', assist: false, opening: 2 },
    ],
  ],
};
/** The 대결전's: stored before the order was kept, so no member has its place (opening null). */
const FEWEST_WITHOUT_ORDER = {
  ...FEWEST,
  parties: FEWEST.parties.map((party) => party.map(({ opening: _, ...member }) => member)),
};
const usage = (studentId: number, clears: number) => ({
  studentId,
  clears,
  ownClears: clears - 10,
  assistClears: 20,
  ownBuilds: null,
  assistBuilds: null,
});
const USAGE = (filtered: boolean, clears: number, fewest: object = FEWEST) => ({
  clears,
  students: STUDENTS.map((student, at) =>
    usage(student.id, student.id >= 40 ? 500 : Math.max(1, clears - at * 700)),
  ),
  fewestWeapons: filtered ? null : fewest,
});
const STUDENT_SEASONS = {
  studentId: 10,
  seasons: [
    {
      seasonId: 40,
      content: 'grand_assault',
      armorType: 'light',
      difficulty: 'torment',
      clears: 8_100,
      ownClears: 8_000,
      assistClears: 100,
      teamClears: 9_000,
    },
    {
      seasonId: 93,
      content: 'total_assault',
      armorType: null,
      difficulty: 'lunatic',
      clears: 800,
      ownClears: 790,
      assistClears: 10,
      teamClears: 822,
    },
    {
      seasonId: 93,
      content: 'total_assault',
      armorType: null,
      difficulty: 'torment',
      clears: 19_000,
      ownClears: 18_000,
      assistClears: 1_000,
      teamClears: 20_247,
    },
  ],
};

type Served = { failStats?: boolean };

export async function serve(page: Page, { failStats = false }: Served = {}) {
  await page.route('**/api/v1/seasons', (route) => route.fulfill({ json: { seasons: SEASONS } }));
  await page.route('**/api/v1/bosses', (route) => route.fulfill({ json: { bosses: BOSSES } }));
  await page.route('**/api/v1/students', (route) =>
    route.fulfill({ json: { anyReleasedOn: false, students: STUDENTS } }),
  );
  await page.route('**/api/v1/ranking-stats/seasons', (route) =>
    route.fulfill({ json: { seasons: RANKINGS } }),
  );
  await page.route('**/api/v1/ranking-stats/seasons/*/students?*', (route) => {
    if (failStats) return route.fulfill({ status: 500, body: '' });
    const query = new URL(route.request().url()).searchParams;
    const filtered = query.has('include') || query.has('exclude');
    // One made-up student who stands in no clear: the filter that includes them matches nothing.
    if (query.getAll('include').includes('19')) return route.fulfill({ json: USAGE(true, 0) });
    if (query.get('difficulty') === 'lunatic') return route.fulfill({ json: USAGE(filtered, 822) });
    const fewest = query.has('armorType') ? FEWEST_WITHOUT_ORDER : FEWEST;
    return route.fulfill({ json: USAGE(filtered, filtered ? 8_628 : 20_247, fewest) });
  });
  // About as many pages as a real 총력전 season; past the last one the list is empty.
  await page.route('**/api/v1/ranking-stats/seasons/*/compositions?*', (route) => {
    const asked = Number(new URL(route.request().url()).searchParams.get('page') ?? 1);
    const items = asked > COMPOSITIONS.totalPages ? [] : COMPOSITIONS.items;
    return route.fulfill({ json: { ...COMPOSITIONS, items, page: asked } });
  });
  await page.route('**/api/v1/ranking-stats/students/*', (route) =>
    route.fulfill({ json: STUDENT_SEASONS }),
  );
}
