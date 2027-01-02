import { act, cleanup, render, screen } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App, routes } from '../App';
import type { RankingSeason } from '../api';
import { fakeServer, notLoggedIn, settle, signupStatus } from '../testing/fakeServer';
import { boss, run, season } from '../testing/raidFixtures';

// The Japanese run's cut on the season cards of /raids (direction.md 88.13): made-up seasons,
// cuts and curves on 2026-12-18.

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-18T03:00:00Z'));
});

afterEach(() => {
  vi.useRealTimers();
  cleanup();
});

const ranking = (seasonId: number, changes: Partial<RankingSeason> = {}): RankingSeason => ({
  seasonId,
  content: 'total_assault',
  source: 'plana',
  runs: 284_374,
  teamRuns: 20_000,
  teamsCompleteToRank: 20_000,
  platinumRank: 20_000,
  cut: 39_366_880,
  difficulties: [
    band('torment', 1, 21_069, 37_210_000, 40_180_000),
    band('insane', 21_070, 284_374, 0, 30_000_000),
  ],
  importedAt: '2026-12-10T00:00:00Z',
  armorCuts: [],
  platinumTeamClears: [],
  top1000TeamClears: [],
  ...changes,
});

function band(
  difficulty: 'torment' | 'insane',
  rankFrom: number,
  rankTo: number,
  from: number,
  to: number,
) {
  return {
    armorType: null,
    difficulty,
    runs: rankTo - rankFrom + 1,
    teamClears: 0,
    rankFrom,
    rankTo,
    scoreFrom: from,
    scoreTo: to,
  };
}

const CURVE = [
  [1, 52_873_152],
  [20_000, 39_366_880],
  [21_069, 37_210_000],
  [21_070, 30_000_000],
  [284_374, 0],
];

/** Made-up score bars for 284,374 runs: 1위 in 5,287만, the cut's bar 3,936만. */
const BARS = {
  width: 10_000,
  bars: [
    [29_990_000, 263_305],
    [37_210_000, 500],
    [38_000_000, 800],
    [39_360_000, 15_000],
    [40_000_000, 3_000],
    [52_870_000, 1_769],
  ],
};

function serve(
  list: RankingSeason[],
  scoreBars: typeof BARS | null = BARS,
  curve: readonly (readonly number[])[] = CURVE,
) {
  return fakeServer({
    'GET /api/v1/me': notLoggedIn,
    'GET /api/v1/signup': () => Response.json(signupStatus()),
    'GET /api/v1/seasons': () =>
      Response.json({
        seasons: [
          // Newest in Japan, not collected yet: the card opens on season 93 instead.
          season(13, { bossKey: 'solo', jp: run('95', '2026-12-02T02:00:00Z') }),
          season(11, {
            bossKey: 'solo',
            jp: run('93', '2026-09-30T02:00:00Z'),
            global: run('89', '2026-12-15T02:00:00Z'),
          }),
          season(12, {
            bossKey: 'solo',
            jp: run('80', '2025-06-01T02:00:00Z'),
            global: run('77', '2025-11-01T02:00:00Z'),
          }),
          // Before the first files.
          season(14, { bossKey: 'solo', jp: run('40', '2022-06-01T02:00:00Z') }),
          season(21, { bossKey: 'other', global: run('88', '2026-11-20T02:00:00Z') }),
        ],
      }),
    'GET /api/v1/bosses': () =>
      Response.json({
        bosses: [
          boss('solo', { name: '가짜 혼자', supportsGrandAssault: false }),
          boss('other', { name: '가짜 남' }),
        ],
      }),
    'GET /api/v1/forecast': () =>
      Response.json({ lastImportAt: null, collectingSince: null, hiddenKinds: [], items: [] }),
    'GET /api/v1/bosses/solo/skills': () => Response.json({ skills: [] }),
    'GET /api/v1/bosses/other/skills': () => Response.json({ skills: [] }),
    'GET /api/v1/bosses/solo/rewards': () =>
      Response.json({ rankRewards: [], trophies: [], scoreRewards: [] }),
    'GET /api/v1/bosses/other/rewards': () =>
      Response.json({ rankRewards: [], trophies: [], scoreRewards: [] }),
    'GET /api/v1/ranking-stats/seasons': () => Response.json({ seasons: list }),
    'GET /api/v1/ranking-stats/seasons/11': () =>
      Response.json({ season: list.find((each) => each.seasonId === 11), curve, scoreBars }),
    'GET /api/v1/ranking-stats/seasons/12': () =>
      Response.json({ season: list.find((each) => each.seasonId === 12), curve, scoreBars }),
  });
}

async function open(at: string, heading: string) {
  render(<App router={createMemoryRouter(routes, { initialEntries: [at] })} />);
  await screen.findByRole('heading', { level: 1, name: heading });
  await act(() => settle());
}

const BOTH = [ranking(11), ranking(12, { cut: 30_000_000 })];

describe('the season cards of /raids', () => {
  it('end with their own Japanese run’s cut, and a card without one has no row', async () => {
    serve(BOTH);
    await open('/raids', '시즌 정보');

    const lines = [...document.querySelectorAll('.raid-row')].map(
      (row) => row.querySelector('.raid-jpcut')?.textContent ?? null,
    );
    // 진행 중 season 89 (Japan 93), then 지난 시즌 88 (no Japanese run) and 77 (Japan 80).
    expect(lines).toEqual([
      '일본 플래티넘 컷39,366,880점통계 보기\u00a0›',
      null,
      '일본 플래티넘 컷30,000,000점통계 보기\u00a0›',
    ]);
  });

  // direction.md 88.19: 「통계 보기 ›」 opens the season's statistics, and only where the stored list
  // has the season; the › is not read.
  it('lead into 보스 통계 for the season, only for a season with ranking data', async () => {
    serve([ranking(12, { cut: 30_000_000 })]);
    await open('/raids', '시즌 정보');

    const links = screen.getAllByRole('link', { name: '통계 보기' });
    expect(links.map((link) => link.getAttribute('href'))).toEqual(['/stats?boss=solo&season=12']);
    expect(document.querySelectorAll('.raid-jpcut')).toHaveLength(1);
  });

  it('put 「보스 통계 ›」 at the end of the head, to /stats with no query', async () => {
    serve(BOTH);
    await open('/raids', '시즌 정보');

    const head = document.querySelector('.raid-title');
    const link = screen.getByRole('link', { name: '보스 통계 ›' });
    expect(head?.lastElementChild).toBe(link);
    expect(link.getAttribute('href')).toBe('/stats');
  });
});
