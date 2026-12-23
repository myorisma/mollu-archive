import type { Boss, Season } from '../api';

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
  lobbyBackgrounds: [],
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
