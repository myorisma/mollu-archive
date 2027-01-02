import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App, routes } from '../App';
import type { RankingSeason } from '../api';
import { fakeServer, notLoggedIn, settle, signupStatus } from '../testing/fakeServer';
import { boss, run, season } from '../testing/raidFixtures';

// 일본 서버 순위 on the boss page and the cut's line on /raids (direction.md 88.13): made-up
// seasons, cuts and curves on 2026-12-18.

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
  hasOpeningOrder: true,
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

const card = () =>
  screen
    .getByRole('heading', { level: 2, name: '일본 서버 순위' })
    .closest('section') as HTMLElement;
const cells = (within_: HTMLElement) =>
  [...within_.querySelectorAll('.rank-numbers > div')].map((cell) => [
    cell.querySelector('dt')?.textContent,
    cell.querySelector('dd')?.textContent,
  ]);

async function pick(name: RegExp) {
  fireEvent.click(within(card()).getByRole('combobox', { name: '시즌' }));
  fireEvent.click(screen.getByRole('option', { name }));
  await act(() => settle());
}

const BOTH = [ranking(11), ranking(12, { cut: 30_000_000 })];

describe('일본 서버 순위 on the boss page', () => {
  it('opens on the newest season with data, with its numbers and the past cuts', async () => {
    serve(BOTH);
    await open('/raids/solo', '가짜 혼자');

    expect(within(card()).getByRole('combobox', { name: '시즌' }).textContent).toContain(
      '일본 시즌 93 · 2026.09.30 ~ 10.06',
    );
    expect(card().querySelector('.rank-base')?.textContent).toBe('일본 서버 기준');
    // The band word is the English one; a screen reader hears the Korean after it.
    expect(cells(card())).toEqual([
      ['플래티넘 컷 (20,000위)', '39,366,880점'],
      ['컷이 걸린 난이도', 'TORMENT토먼트'],
      ['기록', '284,374개'],
      ['1위', '52,873,152점'],
    ]);
    expect(within(card()).getByRole('group', { name: '그래프 범위' })).toBeTruthy();
    // 플래티넘 구간 is the score curve, its words in the 「?」 by the title.
    expect(
      within(card()).getByRole('group', { name: /^일본 시즌 93 점수 분포, 플래티넘 컷 20,000위/ }),
    ).toBeTruthy();
    expect(within(card()).getByRole('button', { name: '일본 서버 순위 도움말' })).toBeTruthy();
    // Whole, so 「−」 is off; 「+」 is on.
    expect(within(card()).getByRole('button', { name: '축소' }).getAttribute('aria-disabled')).toBe(
      'true',
    );
    expect(
      within(card()).getByRole('button', { name: '확대' }).getAttribute('aria-disabled'),
    ).toBeNull();

    const past = card().querySelector('.rank-past') as HTMLElement;
    expect(within(past).getByRole('heading', { level: 3 }).textContent).toBe(
      '같은 보스 지난 시즌 플래티넘 컷',
    );
    expect(
      within(past)
        .getAllByRole('listitem')
        .map((row) => [row.textContent, row.getAttribute('aria-current')]),
    ).toEqual([
      ['일본 시즌 932026.09.30 ~ 10.0639,366,880', 'true'],
      ['일본 시즌 802025.06.01 ~ 06.0730,000,000', null],
    ]);
  });

  it('reads every band in 표로 보기, the cut marked by a line and not by colour alone', async () => {
    serve(BOTH);
    await open('/raids/solo', '가짜 혼자');
    fireEvent.click(within(card()).getByRole('button', { name: '표로 보기' }));

    const rows = [...card().querySelectorAll('.rank-table tbody tr')];
    expect(rows.map((row) => [...row.children].map((cell) => cell.textContent))).toEqual([
      ['TORMENT토먼트플래티넘 컷 20,000위1~21,069위', '1~21,069', '3,721만~4,018만'],
      ['INSANE인세인21,070~284,374위', '21,070~284,374', '0~3,000만'],
    ]);
    expect(rows.map((row) => row.className)).toEqual(['is-cut', '']);
    expect(within(card()).queryByRole('group', { name: '그래프 범위' })).toBeNull();
    fireEvent.click(within(card()).getByRole('button', { name: '그래프로 보기' }));
    expect(within(card()).getByRole('group', { name: '그래프 범위' })).toBeTruthy();
  });

  it('keeps the season box and 표로 보기 when another season is picked', async () => {
    serve(BOTH);
    await open('/raids/solo', '가짜 혼자');
    fireEvent.click(within(card()).getByRole('button', { name: '표로 보기' }));
    const box = within(card()).getByRole('combobox', { name: '시즌' });

    await pick(/일본 시즌 80/);
    // The same box, so keyboard focus stays on it; the table stays; the figures are season 80's.
    expect(within(card()).getByRole('combobox', { name: '시즌' })).toBe(box);
    expect(card().querySelector('.rank-table')).not.toBeNull();
    expect(cells(card())[0]).toEqual(['플래티넘 컷 (20,000위)', '30,000,000점']);
  });

  it('comes back to the whole view with as many 「−」 as 「+」, in both views', async () => {
    serve(BOTH);
    await open('/raids/solo', '가짜 혼자');
    const button = (name: string) => within(card()).getByRole('button', { name });
    const on = (name: string) => button(name).getAttribute('aria-disabled') === null;

    for (const view of ['플래티넘 구간', '전체']) {
      for (let n = 1; n <= 10; n++) {
        fireEvent.click(button(view));
        let zooms = 0;
        for (; zooms < n && on('확대'); zooms++) fireEvent.click(button('확대'));
        for (let step = 1; step <= zooms; step++) {
          expect(on('축소'), `${view} n=${n}, before 「−」 ${step}`).toBe(true);
          fireEvent.click(button('축소'));
        }
        expect(on('축소'), `${view} n=${n}, after ${zooms} 「−」`).toBe(false);
        expect(within(card()).queryByRole('button', { name: '처음으로' })).toBeNull();
      }
    }
  });

  it('reads a bar two difficulties share as the higher one, with its exact rank and score', async () => {
    // INSANE's top and TORMENT's lowest score fall in the same 1만 bar, 3,721만.
    const shared = ranking(11, {
      difficulties: [
        band('torment', 1, 21_069, 37_210_000, 40_180_000),
        band('insane', 21_070, 284_374, 0, 37_215_000),
      ],
    });
    serve([shared]);
    const width = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth');
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
      configurable: true,
      get: () => 600,
    });
    try {
      await open('/raids/solo', '가짜 혼자');
      const plot = within(card()).getByRole('group', { name: /점수 분포/ });
      // The first stop is INSANE's 2,999만 bar; the next is the shared one.
      fireEvent.keyDown(plot, { key: 'Home' });
      fireEvent.keyDown(plot, { key: 'ArrowRight' });
      expect(card().querySelector('.rank-read-box')?.textContent).toBe(
        '21,069위3,721만 점 · TORMENT',
      );
      expect(card().querySelector('p[aria-live]')?.textContent).toBe('3,721만 점은 21,069위예요.');
    } finally {
      if (width) Object.defineProperty(HTMLElement.prototype, 'clientWidth', width);
    }
  });

  it('halos a difficulty name on 전체 placed inside the fill, and not one over the line', async () => {
    // TORMENT runs flat just under 1위, with no room over it under the rank row: inside the fill.
    // INSANE slopes down low on the plot, with room over the line.
    const flatTop = [
      [1, 52_873_152],
      [20_000, 52_500_000],
      [21_069, 52_400_000],
      [21_070, 30_000_000],
      [284_374, 0],
    ];
    serve(BOTH, BARS, flatTop);
    const width = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth');
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
      configurable: true,
      get: () => 2000,
    });
    try {
      await open('/raids/solo', '가짜 혼자');
      fireEvent.click(within(card()).getByRole('button', { name: '전체' }));
      const name = (word: string) =>
        [...card().querySelectorAll('svg text')].find((text) => text.textContent === word);
      expect(name('TORMENT')?.getAttribute('class')).toBe('rank-label is-cut is-inside');
      expect(name('INSANE')?.getAttribute('class')).toBe('rank-label is-cut');
    } finally {
      if (width) Object.defineProperty(HTMLElement.prototype, 'clientWidth', width);
    }
  });

  it('keeps the keyboard focus on the switch when it changes the view', async () => {
    serve(BOTH);
    await open('/raids/solo', '가짜 혼자');
    const button = (name: string) => within(card()).getByRole('button', { name });
    for (const view of ['전체', '플래티넘 구간']) {
      button(view).focus();
      fireEvent.click(button(view));
      expect(document.activeElement, view).toBe(button(view));
    }
  });

  it('opens a season without score bars on 전체, with the dotted box on 플래티넘 구간', async () => {
    serve(BOTH, null);
    await open('/raids/solo', '가짜 혼자');
    const button = (name: string) => within(card()).getByRole('button', { name });
    expect(button('전체').getAttribute('aria-pressed')).toBe('true');
    expect(within(card()).getByRole('group', { name: /^일본 시즌 93 순위별 점수/ })).toBeTruthy();
    fireEvent.click(within(card()).getByRole('button', { name: '일본 서버 순위 도움말' }));
    expect(within(card()).getByRole('note').textContent).toContain('가로는 순위, 세로는 점수예요.');

    fireEvent.click(button('플래티넘 구간'));
    expect(card().querySelector('.list-empty')?.textContent).toBe(
      '이 시즌은 점수 분포가 아직 없어요.「전체」를 누르면 이 시즌의 순위 곡선을 볼 수 있어요.',
    );
    expect(within(card()).queryByRole('button', { name: '확대' })).toBeNull();
    expect(within(card()).queryByRole('button', { name: '일본 서버 순위 도움말' })).toBeNull();
    // The numbers and 표로 보기 stay.
    expect(cells(card())[0]).toEqual(['플래티넘 컷 (20,000위)', '39,366,880점']);
    fireEvent.click(button('표로 보기'));
    expect(card().querySelector('.rank-table')).not.toBeNull();
  });

  it('shows a season with score bars and no cut as the score curve alone, with no switch', async () => {
    serve([ranking(11, { cut: null, runs: 12_000 }), ranking(12, { cut: 30_000_000 })]);
    await open('/raids/solo', '가짜 혼자');
    expect(within(card()).queryByRole('group', { name: '그래프 범위' })).toBeNull();
    expect(within(card()).getByRole('group', { name: '일본 시즌 93 점수 분포' })).toBeTruthy();
  });

  it('says why a season has no figures', async () => {
    serve(BOTH);
    await open('/raids/solo', '가짜 혼자');

    await pick(/일본 시즌 95/);
    expect(card().querySelector('.list-empty')?.textContent).toBe(
      '아직 집계 전이에요시즌이 끝나고 며칠 뒤에 올라와요.',
    );
    await pick(/일본 시즌 40/);
    expect(card().querySelector('.list-empty')?.textContent).toBe(
      '이 시즌은 순위 자료가 없어요2022년 12월 이전 시즌은 자료가 없어요.',
    );
  });

  it('shows a season with neither a cut nor score bars as the rank curve alone, with no switch', async () => {
    serve([ranking(11, { cut: null, runs: 12_000 }), ranking(12, { cut: 30_000_000 })], null);
    await open('/raids/solo', '가짜 혼자');

    expect(cells(card())).toEqual([
      ['플래티넘 컷', '컷 자료가 없어요'],
      ['기록', '12,000개'],
      ['1위', '52,873,152점'],
    ]);
    expect(within(card()).queryByRole('group', { name: '그래프 범위' })).toBeNull();
    // Only season 80 has a cut, and it is not the shown one: its row stays.
    expect(
      within(card().querySelector('.rank-past') as HTMLElement).getAllByRole('listitem'),
    ).toHaveLength(1);
  });

  it('leaves the card out for a boss with no Japanese season in the files', async () => {
    serve(BOTH);
    await open('/raids/other', '가짜 남');
    expect(screen.queryByRole('heading', { level: 2, name: '일본 서버 순위' })).toBeNull();
  });
});

describe('the season cards of /raids', () => {
  it('end with their own Japanese run’s cut, and a card without one has no row', async () => {
    serve(BOTH);
    await open('/raids', '시즌 정보');

    const lines = [...document.querySelectorAll('.raid-row')].map(
      (row) => row.querySelector('.raid-jpcut')?.textContent ?? null,
    );
    // 진행 중 season 89 (Japan 93), then 지난 시즌 88 (no Japanese run) and 77 (Japan 80).
    expect(lines).toEqual(['일본 플래티넘 컷39,366,880점', null, '일본 플래티넘 컷30,000,000점']);
  });
});
