import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App, routes } from '../App';
import type { Season } from '../api';
import { fakeServer, notLoggedIn, settle, signupStatus } from '../testing/fakeServer';
import { boss, forecastItem, run, season } from '../testing/raidFixtures';

// The boss page's 시즌 (direction.md 88.6 "Boss page layout"): one dated list, newest Korean start
// first, each row with its Japan and Korean runs. Made-up seasons on 2026-12-18.

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-18T03:00:00Z'));
});

afterEach(() => {
  vi.useRealTimers();
  cleanup();
});

const DAY = 86_400_000;

const SEASONS: Season[] = [
  // 22 past seasons with both runs.
  ...Array.from({ length: 22 }, (_, at) =>
    season(100 + at, {
      jp: run(
        String(at + 4),
        new Date(Date.parse('2024-01-01T02:00:00Z') + at * 20 * DAY).toISOString(),
      ),
      global: run(
        String(at + 1),
        new Date(Date.parse('2024-06-01T02:00:00Z') + at * 20 * DAY).toISOString(),
      ),
    }),
  ),
  // Open now, Korea only.
  season(200, { global: run('89', '2026-12-15T02:00:00Z') }),
  // A confirmed Korean run ahead.
  season(201, {
    terrain: 'outdoor',
    jp: run('93', '2026-09-01T02:00:00Z'),
    global: run('90', '2026-12-29T02:00:00Z'),
  }),
  // Japan only: the 미래시 forecasts it.
  season(202, {
    content: 'grand_assault',
    armorTypes: [{ armorType: 'light', openDifficulty: 'torment' }],
    jp: run('41', '2026-10-01T02:00:00Z'),
  }),
];

function serve() {
  return fakeServer({
    'GET /api/v1/me': notLoggedIn,
    'GET /api/v1/signup': () => Response.json(signupStatus()),
    'GET /api/v1/seasons': () => Response.json({ seasons: SEASONS }),
    'GET /api/v1/bosses': () => Response.json({ bosses: [boss('a', { name: '가짜 보스' })] }),
    'GET /api/v1/forecast': () =>
      Response.json({
        lastImportAt: null,
        collectingSince: null,
        hiddenKinds: [],
        items: [
          forecastItem('forecast', '2027-01-21T02:00:00Z', {
            kind: 'grand_assault',
            jpStart: '2026-10-01T02:00:00Z',
          }),
        ],
      }),
    'GET /api/v1/bosses/a/skills': () => Response.json({ skills: [] }),
    'GET /api/v1/bosses/a/rewards': () =>
      Response.json({ rankRewards: [], trophies: [], scoreRewards: [] }),
  });
}

async function open() {
  render(<App router={createMemoryRouter(routes, { initialEntries: ['/raids/a?tab=seasons'] })} />);
  await screen.findByRole('heading', { level: 1, name: '가짜 보스' });
  await act(() => settle());
}

const section = () => document.querySelector('.raid-seasons') as HTMLElement;
const items = () => [...section().querySelectorAll<HTMLElement>('ol > li')];

describe('the boss page 시즌 list', () => {
  it('is one list, newest Korean start first, with no group heads and no tactic link', async () => {
    serve();
    await open();
    expect(section().querySelectorAll('ol')).toHaveLength(1);
    // list-style: none drops the list role in Safari; the role keeps it.
    expect(section().querySelector('ol')?.getAttribute('role')).toBe('list');
    expect(screen.queryByRole('heading', { name: '진행 중' })).toBeNull();
    expect(screen.queryByRole('heading', { name: '지난 시즌' })).toBeNull();
    // The one link is 「시즌 정보에서 보기」 in the heading row (88.12).
    expect([...section().querySelectorAll('a')].map((each) => each.textContent)).toEqual([
      '시즌 정보에서 보기',
    ]);
    // No cards and no 대결전 open difficulty per armor here (the list page keeps them).
    expect(section().querySelector('.future-card, .raid-open')).toBeNull();
    const [forecast, ahead, now, past] = items();
    // The forecast: no Korean number, the 예정 tag, the Korean dates with 예상.
    expect(forecast?.textContent).toBe(
      '—없음예정대결전시가지일본2026.10.01 ~ 10.07한국2027.01.21 ~ 01.27예상',
    );
    expect(forecast?.classList.contains('is-forecast')).toBe(true);
    // 80.3: the same shared tag here.
    expect(forecast?.querySelector('.plate-tag.is-muted')?.textContent).toBe('예상');
    // A confirmed run ahead: the 예정 tag only, a solid row.
    expect(ahead?.textContent).toBe(
      '시즌 90예정총력전야외일본2026.09.01 ~ 09.07한국2026.12.29 ~ 2027.01.04',
    );
    expect(ahead?.classList.contains('is-forecast')).toBe(false);
    // Open now, Korea only: no Japan run.
    expect(now?.textContent).toBe('시즌 89진행 중총력전시가지일본—없음한국2026.12.15 ~ 12.21');
    // A past season: no state tag.
    expect(past?.textContent).toMatch(/^시즌 22총력전시가지일본2025\.\d{2}\.\d{2} ~ /);
  });

  it('shows 20 rows, then 더 보기 adds the rest with the count', async () => {
    serve();
    await open();
    expect(items()).toHaveLength(20);
    expect(section().querySelector('.raid-count')?.textContent).toBe('20 / 25');
    fireEvent.click(screen.getByRole('button', { name: '더 보기' }));
    expect(items()).toHaveLength(25);
    expect(screen.queryByRole('button', { name: '더 보기' })).toBeNull();
    // The button is gone: focus lands on the first newly shown row, not on the page body.
    expect(document.activeElement).toBe(items()[20]);
  });
});
