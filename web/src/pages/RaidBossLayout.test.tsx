import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App, routes } from '../App';
import type { Boss, BossRewards, BossSkill, Season } from '../api';
import { fakeServer, notLoggedIn, problem, settle, signupStatus } from '../testing/fakeServer';
import { boss, run, season } from '../testing/raidFixtures';

// The boss page's head card, 최근 시즌, 플래티넘 컷 and tabs (direction.md 88.16), on made-up data
// of 2026-12-18. The widths are the e2e's (boss-page-layout.spec.ts).

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-18T03:00:00Z'));
});

afterEach(() => {
  vi.useRealTimers();
  cleanup();
});

const SEASONS: Season[] = [
  season(100, {
    jp: run('90', '2026-06-01T02:00:00Z'),
    global: run('85', '2026-10-01T02:00:00Z'),
  }),
  // Open now in Korea, with a Japanese run.
  season(101, {
    content: 'grand_assault',
    jp: run('40', '2026-09-01T02:00:00Z'),
    global: run('37', '2026-12-15T02:00:00Z'),
  }),
];

const NO_REWARDS: BossRewards = { rankRewards: [], trophies: [], scoreRewards: [] };

const ranking = (seasonId: number, cut: number | null) => ({
  seasonId,
  content: 'total_assault',
  source: 'plana',
  runs: 100_000,
  teamRuns: 20_000,
  teamsCompleteToRank: 20_000,
  hasOpeningOrder: true,
  platinumRank: 20_000,
  cut,
  difficulties: [],
  importedAt: '2026-12-10T00:00:00Z',
});

/** One skill, so the 스킬·능력치 tab is there unless a test asks for none. */
const SKILL: BossSkill = { name: '가짜 스킬', description: '가짜 설명', descriptions: [] };

function serve({
  changes = {},
  rewards = () => Response.json(NO_REWARDS),
  rankings = [ranking(100, 105_048_626)],
  skills = [SKILL],
}: {
  changes?: Partial<Boss>;
  rewards?: () => Response | Promise<Response>;
  skills?: BossSkill[];
  rankings?: ReturnType<typeof ranking>[];
} = {}) {
  return fakeServer({
    'GET /api/v1/me': notLoggedIn,
    'GET /api/v1/signup': () => Response.json(signupStatus()),
    'GET /api/v1/seasons': () => Response.json({ seasons: SEASONS }),
    'GET /api/v1/bosses': () =>
      Response.json({ bosses: [boss('a', { name: '가짜 보스', ...changes })] }),
    'GET /api/v1/forecast': () =>
      Response.json({ lastImportAt: null, collectingSince: null, hiddenKinds: [], items: [] }),
    'GET /api/v1/bosses/a/skills': () => Response.json({ skills }),
    'GET /api/v1/bosses/a/rewards': rewards,
    'GET /api/v1/ranking-stats/seasons': () => Response.json({ seasons: rankings }),
    'GET /api/v1/ranking-stats/seasons/100': () =>
      Response.json({ season: rankings[0], curve: [], scoreBars: null }),
  });
}

async function open(at = '/raids/a') {
  const router = createMemoryRouter(routes, { initialEntries: [at] });
  render(<App router={router} />);
  await screen.findByRole('heading', { level: 1, name: '가짜 보스' });
  await act(() => settle());
  return router;
}

const head = () => document.querySelector('.raid-head') as HTMLElement;

describe('the head card', () => {
  it('shows the tall picture alone, with no text', async () => {
    serve({ changes: { portraitUrl: '/tall/a.webp', bannerUrl: '/banner/a.webp' } });
    await open();
    // A background with no text and no img: nothing for a screen reader (the h1 names the boss).
    const picture = head().querySelector('.raid-picture.is-tall') as HTMLElement;
    expect(picture.style.getPropertyValue('--raid-tall')).toBe('url("/tall/a.webp")');
    expect(head().querySelector('img')).toBeNull();
    expect(head().textContent).toBe('');
    expect(document.querySelector('.raid-boss')?.className).toBe('raid-boss has-tall');
  });

  // A tall picture that fails falls back the same way: the e2e serves one that fails.
  it('falls back to today’s picture whole, then to the card of 52.1', async () => {
    serve({ changes: { bannerUrl: '/banner/a.webp' } });
    await open();
    const today = head().querySelector('.raid-picture:not(.is-tall) img') as HTMLImageElement;
    expect(today.getAttribute('src')).toBe('/banner/a.webp');
    expect(head().textContent).toBe('');
    expect(document.querySelector('.raid-boss')?.className).toBe('raid-boss');

    fireEvent.error(today);
    expect(head().querySelector('.future-card')).toBeTruthy();
    expect(head().textContent).toContain('가짜 보스');
  });
});

describe('최근 시즌 and 플래티넘 컷', () => {
  it('names the running season with both servers, and the latest Japanese cut', async () => {
    serve();
    await open();
    const [recent, cut] = [...document.querySelectorAll('.raid-glance-card')].map(
      (each) => each.textContent,
    );
    expect(recent).toBe(
      '최근 시즌대결전시즌 37진행 중한국2026.12.15 ~ 12.21일본2026.09.01 ~ 09.07',
    );
    expect(cut).toBe('플래티넘 컷105,048,626점총력전 시즌 90 · 20,000위');
  });

  it('leaves out the cut card when no Japanese season has a cut', async () => {
    serve({ rankings: [ranking(100, null)] });
    await open();
    expect(document.querySelectorAll('.raid-glance-card')).toHaveLength(1);
  });
});

describe('the tabs', () => {
  it('opens on 스킬·능력치 and keeps the tab in the address; 보상 only with rewards', async () => {
    serve();
    const router = await open();
    const tabs = within(screen.getByRole('tablist', { name: '보스 정보 탭' })).getAllByRole('tab');
    expect(tabs.map((each) => each.textContent)).toEqual(['스킬·능력치', '시즌']);
    expect(tabs[0]?.getAttribute('aria-selected')).toBe('true');
    fireEvent.click(tabs[1] as HTMLElement);
    expect(router.state.location.search).toBe('?tab=seasons');
    expect(screen.getByRole('heading', { level: 2, name: '시즌' })).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: '스킬·능력치' }));
    expect(router.state.location.search).toBe('');
  });

  it('shows 보상 when the rewards fail, with the panel that asks again', async () => {
    serve({ rewards: () => problem(500) });
    await open('/raids/a?tab=rewards');
    expect(screen.getByRole('tab', { name: '보상' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('alert').textContent).toContain('보상 정보를 불러오지 못했습니다.');
  });

  it('opens the first tab for an unknown key', async () => {
    serve();
    await open('/raids/a?tab=rewards');
    expect(screen.getByRole('tab', { name: '스킬·능력치' }).getAttribute('aria-selected')).toBe(
      'true',
    );
  });

  it('opens the first tab for a key no tab has', async () => {
    serve();
    const router = await open('/raids/a?tab=nothing');
    expect(screen.getByRole('tab', { name: '스킬·능력치' }).getAttribute('aria-selected')).toBe(
      'true',
    );
    expect(router.state.location.search).toBe('?tab=nothing');
  });

  it('waits for the rewards only when the address opens on 보상, or when 시즌 would be alone', async () => {
    serve({ rewards: () => new Promise<Response>(() => undefined) });
    await open();
    expect(screen.getByRole('tab', { name: '스킬·능력치' })).toBeTruthy();
    expect(screen.queryByRole('tab', { name: '보상' })).toBeNull();
    cleanup();
    serve({ rewards: () => new Promise<Response>(() => undefined) });
    render(
      <App router={createMemoryRouter(routes, { initialEntries: ['/raids/a?tab=rewards'] })} />,
    );
    await act(() => settle());
    expect(screen.getByRole('status').textContent).toBe('불러오는 중입니다.');
    expect(screen.queryByRole('heading', { level: 1 })).toBeNull();
    cleanup();
    // With no skills and no 능력치 too: 시즌 alone would get a whole tab row above it later.
    serve({ skills: [], rewards: () => new Promise<Response>(() => undefined) });
    render(<App router={createMemoryRouter(routes, { initialEntries: ['/raids/a'] })} />);
    await act(() => settle());
    expect(screen.getByRole('status').textContent).toBe('불러오는 중입니다.');
    expect(screen.queryByRole('heading', { level: 1 })).toBeNull();
  });

  it('moves the focus to the first tab when a retry finds no rewards', async () => {
    let fail = true;
    serve({ rewards: () => (fail ? problem(500) : Response.json(NO_REWARDS)) });
    await open('/raids/a?tab=rewards');
    const again = screen.getByRole('button', { name: '다시 불러오기' });
    again.focus();
    fail = false;
    fireEvent.click(again);
    await act(() => settle());
    expect(screen.queryByRole('tab', { name: '보상' })).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('tab', { name: '스킬·능력치' }));
  });

  it('leaves out 스킬·능력치 with neither: 시즌 first, also for an old ?tab=skills', async () => {
    // A failed 보상 keeps its tab (rules §12), so two tabs are left.
    for (const at of ['/raids/a', '/raids/a?tab=skills']) {
      serve({ skills: [], rewards: () => problem(500) });
      await open(at);
      expect(screen.getAllByRole('tab').map((each) => each.textContent)).toEqual(['시즌', '보상']);
      expect(screen.getByRole('tab', { name: '시즌' }).getAttribute('aria-selected')).toBe('true');
      cleanup();
    }
  });

  it('draws no tab row when 시즌 is alone, the 시즌 panel under its h2 and nothing after it', async () => {
    serve({ skills: [] });
    const router = await open();
    expect(screen.queryByRole('tablist')).toBeNull();
    expect(screen.queryByRole('tabpanel')).toBeNull();
    const title = screen.getByRole('heading', { level: 2, name: '시즌' });
    const panel = title.closest('.raid-panel') as HTMLElement;
    expect(panel).toBeTruthy();
    expect(router.state.location.search).toBe('');
    // 일본 서버 순위 moved to 보스 통계 (88.17): the panel is the last.
    expect(panel.nextElementSibling).toBeNull();
    expect(screen.queryByRole('heading', { level: 2, name: '일본 서버 순위' })).toBeNull();
  });

  it('gives 보스 스킬 the whole panel when there are no 능력치', async () => {
    serve({ skills: [SKILL] });
    await open();
    const skills = document.querySelector('.raid-skills') as HTMLElement;
    expect(skills.parentElement?.className).toBe('raid-panel');
    expect(document.querySelector('.raid-pair')).toBeNull();
    expect(document.querySelector('.raid-stats')).toBeNull();
  });

  it('gives 능력치 the whole panel when there are no skills', async () => {
    const enemy = {
      name: null,
      terrain: null,
      hp: 1_000_000,
      attack: 1000,
      defense: 500,
      hpBars: null,
      details: null,
    };
    serve({
      skills: [],
      changes: { stats: [{ difficulty: 'normal', level: 17, enemies: [enemy] }] },
    });
    await open();
    const stats = document.querySelector('.raid-stats') as HTMLElement;
    expect(stats.parentElement?.className).toBe('raid-panel');
    expect(document.querySelector('.raid-pair')).toBeNull();
  });

  it('links to 보스 통계 beside the tactics', async () => {
    serve();
    await open();
    expect(screen.getByRole('link', { name: '보스 통계 ›' }).getAttribute('href')).toBe(
      '/stats?boss=a',
    );
  });
});
