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

export const BOSSES = [
  boss('drum', '드럼통 게', {
    supportsGrandAssault: false,
    subArmorType: 'light',
    terrains: ['street', 'outdoor', 'indoor'],
    maxDifficultyGlobal: 'insane',
    battleSeconds: [180, 180, 180, 180, 180, 240, 270, 270],
  }),
  boss('kaiten', 'KAITEN FX Mk.0', { armorType: 'heavy', attackTypeInsane: 'explosion' }),
  boss('shirokuro', '시로&쿠로', {
    terrains: ['outdoor'],
    maxDifficultyJp: 'torment',
    maxDifficultyGlobal: 'torment',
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
  { name: '가짜 집게 공격', description: '<b:가짜 능력치>이 오르는 가짜 설명입니다.' },
  {
    name: '아주 긴 가짜 스킬 이름',
    description:
      '여러 줄로 이어지는 가짜 설명입니다. 화면이 좁으면 줄이 바뀌고, 넓으면 두 칸으로 나뉘는지 봅니다.',
  },
  { name: '가짜 방어 자세', description: '짧은 가짜 설명' },
];

/** [skills] for 드럼통 게: the made-up list, or null as when the text is taken down. */
export async function serve(page: Page, skills: typeof SKILLS | null = SKILLS): Promise<void> {
  await page.clock.setFixedTime(new Date('2026-12-18T03:00:00Z'));
  await page.route('**/api/v1/seasons', (route) => route.fulfill({ json: { seasons: SEASONS } }));
  await page.route('**/api/v1/bosses', (route) => route.fulfill({ json: { bosses: BOSSES } }));
  await page.route('**/api/v1/forecast', (route) => route.fulfill({ json: FORECAST }));
  await page.route('**/api/v1/bosses/*/skills', (route) => {
    const key = new URL(route.request().url()).pathname.split('/')[4];
    if (!BOSSES.some((each) => each.key === key)) return route.fulfill({ status: 404, json: {} });
    return route.fulfill({ json: { skills: key === 'drum' ? skills : [] } });
  });
}
