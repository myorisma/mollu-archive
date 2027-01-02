import type { Page } from '@playwright/test';

// The made-up bosses and seasons of the 시즌·보스 정보 specs (direction.md 88.5), served by the
// test on a clock of 2026-12-18 (KST).

const DAY = 86_400_000;
const run = (display: string, start: string) => ({
  display,
  startsAt: start,
  endsAt: new Date(Date.parse(start) + 6 * DAY + 17 * 3_600_000).toISOString(),
});
const face = { x: 50, y: 50, scale: 1 };

const boss = (key: string, name: string, changes: Record<string, unknown> = {}) => ({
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
  ...changes,
});

/** Made-up 상세 능력치 (88.12): rates per 10,000, the groggy time in ms. */
const DETAILS = {
  healPower: 2000,
  defensePenetration: 0,
  accuracy: 700,
  dodge: 1000,
  critical: 200,
  criticalResist: 100,
  criticalDamageRate: 20000,
  criticalDamageResistRate: 5000,
  stability: 2000,
  range: 750,
  damagedRatio: 10000,
  oppressionPower: 100,
  oppressionResist: 200,
  groggyGauge: 1500,
  groggyTime: 10000,
};

const LEVELS = {
  normal: 17,
  hard: 25,
  very_hard: 35,
  hardcore: 50,
  extreme: 70,
  insane: 80,
  torment: 90,
  lunatic: 90,
} as const;

type Who = { name: string | null; terrain?: 'indoor' | 'outdoor'; share?: number };

/**
 * Made-up stats per difficulty up to [last]: each enemy's HP is its share of the difficulty's, up to
 * 1,250,000,000 at LUNATIC (the widest number, 88.12); TORMENT and LUNATIC count bars by HP ÷
 * 200,000 where it divides. [split] gives a difficulty its own enemies.
 */
const statsOf = (
  enemies: Who[],
  last: keyof typeof LEVELS = 'lunatic',
  split: Partial<Record<keyof typeof LEVELS, Who[]>> = {},
) => {
  const all = Object.keys(LEVELS) as (keyof typeof LEVELS)[];
  return all.slice(0, all.indexOf(last) + 1).map((difficulty, at) => ({
    difficulty,
    level: LEVELS[difficulty],
    enemies: (split[difficulty] ?? enemies).map((who) => {
      const hp = Math.round(((1_250_000_000 / 4 ** (7 - at)) * (who.share ?? 1)) / 1000) * 1000;
      return {
        name: who.name,
        terrain: who.terrain ?? null,
        hp,
        attack: 1000 * (at + 1),
        defense: 300 + 100 * at,
        hpBars:
          (difficulty === 'torment' || difficulty === 'lunatic') && hp % 200_000 === 0
            ? { count: hp / 200_000, source: 'computed' }
            : null,
        details: DETAILS,
      };
    }),
  }));
};

export const BOSSES = [
  boss('drum', '드럼통 게', {
    supportsGrandAssault: false,
    subArmorType: 'light',
    terrains: ['street', 'outdoor', 'indoor'],
    maxDifficultyGlobal: 'insane',
    battleSeconds: [180, 180, 180, 180, 180, 240, 270, 270],
    stats: statsOf([{ name: null }]),
  }),
  boss('kaiten', 'KAITEN FX Mk.0', { armorType: 'heavy', attackTypeInsane: 'explosion' }),
  boss('shirokuro', '시로&쿠로', {
    terrains: ['outdoor'],
    maxDifficultyJp: 'torment',
    maxDifficultyGlobal: 'torment',
    stats: statsOf(
      [
        { name: '시로', share: 0.4 },
        { name: '쿠로', share: 0.6 },
      ],
      'torment',
    ),
  }),
  // Made-up enemy names as long as the real ones, to measure the tables (review r1, PR 557).
  boss('hovercraft', '호버크래프트', {
    stats: statsOf([
      { name: '호버크래프트', share: 0.45 },
      { name: '가짜모 (호버크래프트)', share: 0.55 },
    ]),
  }),
  boss('yesod', '예소드', {
    stats: statsOf([
      { name: '예소드', share: 0.6 },
      { name: '예소드의 가짜 손 (첫번째)', share: 0.2 },
      { name: '예소드의 가짜 손 (두번째)', share: 0.2 },
    ]),
  }),
  // INSANE has one enemy per terrain, alike: one row and no 보스 column (88.11).
  boss('perorodzilla', '페로로지라', {
    terrains: ['indoor', 'outdoor'],
    stats: statsOf([{ name: null }], 'lunatic', {
      insane: [
        { name: null, terrain: 'indoor' },
        { name: null, terrain: 'outdoor' },
      ],
    }),
  }),
];

const season = (id: number, bossKey: string, changes: Record<string, unknown> = {}) => ({
  id,
  bossKey,
  content: 'total_assault',
  terrain: 'street',
  armorTypes: [],
  jp: null,
  global: null,
  ...changes,
});

const GRAND_ARMORS = [
  { armorType: 'light', openDifficulty: 'torment' },
  { armorType: 'heavy', openDifficulty: 'insane' },
  { armorType: 'special', openDifficulty: 'torment' },
];

export const SEASONS = [
  // 24 past seasons, rotating the bosses, 총력전 and 대결전.
  ...Array.from({ length: 24 }, (_, at) =>
    season(100 + at, BOSSES[at % 3]?.key ?? 'drum', {
      content: at % 3 === 0 ? 'total_assault' : 'grand_assault',
      terrain: at % 2 ? 'indoor' : 'street',
      armorTypes: at % 3 === 0 ? [] : GRAND_ARMORS,
      jp: run(
        String(at + 1),
        new Date(Date.parse('2023-01-01T02:00:00Z') + at * 30 * DAY).toISOString(),
      ),
      global: run(
        String(at + 1),
        new Date(Date.parse('2023-06-01T02:00:00Z') + at * 30 * DAY).toISOString(),
      ),
    }),
  ),
  season(200, 'drum', { global: run('89', '2026-12-15T02:00:00Z') }),
  season(201, 'kaiten', {
    content: 'grand_assault',
    terrain: 'outdoor',
    armorTypes: GRAND_ARMORS,
    jp: run('40', '2026-09-01T02:00:00Z'),
    global: run('37', '2027-01-05T02:00:00Z'),
  }),
  // Japan only: the 미래시 forecasts it (FORECAST below). Both runs cross a year: the widest dates.
  season(202, 'shirokuro', {
    content: 'grand_assault',
    armorTypes: GRAND_ARMORS,
    jp: run('41', '2025-12-30T02:00:00Z'),
  }),
];

/** The 미래시's answer for season 202: its Japan round moved by the 대결전 lag. */
const FORECAST = {
  lastImportAt: null,
  collectingSince: null,
  hiddenKinds: [],
  items: [
    {
      group: 'upcoming',
      state: 'forecast',
      kind: 'grand_assault',
      startsAt: '2027-12-28T02:00:00Z',
      endsAt: '2028-01-03T19:00:00Z',
      afterMaintenance: false,
      jpStartsAt: '2025-12-30T02:00:00Z',
      late: false,
      assault: {
        bossKey: 'shirokuro',
        terrain: 'street',
        armorTypes: [],
        portraitFace: { x: 50, y: 50, scale: 1 },
      },
      pickups: [],
      students: [],
      timeAttacks: [],
      welfareStudents: [],
    },
  ],
};

/** Made-up boss skills of 드럼통 게 (spec 11.1 allows the real ones on the boss page only). */
export const SKILLS = [
  {
    name: '가짜 집게 공격',
    description: '<b:가짜 능력치>이 오르는 가짜 설명입니다.',
    kind: 'ex',
    descriptions: [
      { difficulty: 'normal', description: '노멀에서 가짜 능력치이 조금 오르는 가짜 설명입니다.' },
      { difficulty: 'lunatic', description: '<b:가짜 능력치>이 오르는 가짜 설명입니다.' },
    ],
    iconUrl: '/e2e-boss-skill/fake-ex.png',
  },
  {
    name: '아주 긴 가짜 스킬 이름',
    description:
      '여러 줄로 이어지는 가짜 설명입니다. 화면이 좁으면 줄이 바뀌고, 넓으면 두 칸으로 나뉘는지 봅니다.',
    kind: 'passive',
    descriptions: [],
    // Served as 404: the picture fails and the column stays empty.
    iconUrl: '/e2e-boss-skill/missing.png',
  },
  {
    name: '가짜 방어 자세',
    description: '짧은 가짜 설명',
    kind: null,
    descriptions: [],
    iconUrl: null,
  },
];

/** A made-up 1 × 1 PNG standing in for a boss skill icon. */
const PIXEL = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64',
);

/** [skills] for 드럼통 게: the made-up list, or null as when the text is taken down. */
export async function serve(page: Page, skills: typeof SKILLS | null = SKILLS): Promise<void> {
  await page.clock.setFixedTime(new Date('2026-12-18T03:00:00Z'));
  await page.route('**/api/v1/seasons', (route) => route.fulfill({ json: { seasons: SEASONS } }));
  await page.route('**/api/v1/bosses', (route) => route.fulfill({ json: { bosses: BOSSES } }));
  await page.route('**/api/v1/forecast', (route) => route.fulfill({ json: FORECAST }));
  // No 제약해제결전 or 종합전술시험 cards on /bosses unless a spec routes its own (floor-drill.spec.ts).
  await page.route('**/api/v1/multi-floor-raids', (route) =>
    route.fulfill({ json: { bosses: [] } }),
  );
  await page.route('**/api/v1/drills', (route) => route.fulfill({ json: { drills: [] } }));
  await page.route('**/api/v1/bosses/*/skills', (route) => {
    const key = new URL(route.request().url()).pathname.split('/')[4];
    if (!BOSSES.some((each) => each.key === key)) return route.fulfill({ status: 404, json: {} });
    return route.fulfill({ json: { skills: key === 'drum' ? skills : [] } });
  });
  // No ranking data unless a spec routes its own (boss-stats-graph.spec.ts).
  await page.route('**/api/v1/ranking-stats/seasons', (route) =>
    route.fulfill({ json: { seasons: [] } }),
  );
  // No rewards unless a spec routes its own (boss-rewards.spec.ts).
  await page.route('**/api/v1/bosses/*/rewards', (route) =>
    route.fulfill({ json: { rankRewards: [], trophies: [], scoreRewards: [] } }),
  );
  await page.route('**/e2e-boss-skill/*.png', (route) =>
    route.request().url().endsWith('/fake-ex.png')
      ? route.fulfill({ contentType: 'image/png', body: PIXEL })
      : route.fulfill({ status: 404, body: '' }),
  );
}
