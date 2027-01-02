import type { Boss, ForecastItem, Season } from '../api';

// Made-up bosses and seasons for the 시즌·보스 정보 tests (direction.md 88).

const DAY = 86_400_000;

export const boss = (key: string, changes: Partial<Boss> = {}): Boss => ({
  key,
  name: `보스 ${key}`,
  supportsTotalAssault: true,
  supportsGrandAssault: true,
  armorType: 'special',
  subArmorType: null,
  terrains: ['street'],
  maxDifficultyJp: 'lunatic',
  maxDifficultyGlobal: 'torment',
  attackType: 'normal',
  attackTypeInsane: 'pierce',
  battleSeconds: [],
  bannerUrl: null,
  bannerFace: { x: 50, y: 50, scale: 1 },
  insaneUrl: null,
  insaneFace: { x: 50, y: 50, scale: 1 },
  portraitUrl: null,
  lobbyBackgrounds: [],
  stats: [],
  ...changes,
});

export const run = (display: string, start: string, days = 6) => ({
  display,
  startsAt: start,
  endsAt: new Date(Date.parse(start) + days * DAY).toISOString(),
});

export const season = (id: number, changes: Partial<Season> = {}): Season => ({
  id,
  bossKey: 'a',
  content: 'total_assault',
  terrain: 'street',
  armorTypes: [],
  jp: null,
  global: null,
  ...changes,
});

/** A 미래시 item of an assault (`GET /forecast`), as the server sends it. */
export const forecastItem = (
  state: ForecastItem['state'],
  start: string,
  changes: {
    kind?: 'total_assault' | 'grand_assault';
    bossKey?: string;
    terrain?: Season['terrain'];
    jpStart?: string;
    season?: number;
    days?: number;
  } = {},
): ForecastItem => ({
  group: 'upcoming',
  state,
  kind: changes.kind ?? 'total_assault',
  startsAt: start,
  endsAt: new Date(Date.parse(start) + (changes.days ?? 6) * DAY).toISOString(),
  afterMaintenance: false,
  jpStartsAt: changes.jpStart ?? null,
  late: false,
  assault: {
    bossKey: changes.bossKey ?? 'a',
    terrain: changes.terrain ?? 'street',
    armorTypes: [],
    portraitFace: { x: 50, y: 50, scale: 1 },
    season: changes.season ?? null,
  },
  pickups: [],
  students: [],
  timeAttacks: [],
  welfareStudents: [],
});
