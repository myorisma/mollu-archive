import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App, routes } from '../App';
import type { Gimmick, Season } from '../api';
import { fakeServer, notLoggedIn, settle, signupStatus } from '../testing/fakeServer';
import { boss, season } from '../testing/raidFixtures';

// 시즌·보스 정보 (direction.md 88.2, 88.3, 88.5): made-up seasons and bosses on 2026-12-18.

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-18T03:00:00Z'));
});

afterEach(() => {
  vi.useRealTimers();
  cleanup();
});

const DAY = 86_400_000;
const run = (display: string, start: string) => ({
  display,
  startsAt: start,
  endsAt: new Date(Date.parse(start) + 6 * DAY).toISOString(),
});

const BOSSES = [
  boss('drum', {
    name: '드럼통 게',
    armorType: 'special',
    subArmorType: 'light',
    terrains: ['street', 'indoor'],
    supportsGrandAssault: false,
    maxDifficultyGlobal: 'insane',
    battleSeconds: [180, 180, 180, 180, 180, 240, 270, 270],
  }),
  boss('kaiten', { name: 'KAITEN FX Mk.0', maxDifficultyGlobal: null }),
];

/** 25 past 총력전 seasons of 드럼통 게, one now, one soon, and a 대결전 with its armors. */
const SEASONS: Season[] = [
  ...Array.from({ length: 25 }, (_, at) =>
    season(100 + at, {
      bossKey: 'drum',
      global: run(
        String(at + 1),
        new Date(Date.parse('2024-01-01T02:00:00Z') + at * 20 * DAY).toISOString(),
      ),
    }),
  ),
  season(200, { bossKey: 'drum', global: run('89', '2026-12-15T02:00:00Z') }),
  season(201, {
    bossKey: 'kaiten',
    content: 'grand_assault',
    terrain: 'outdoor',
    armorTypes: [
      { armorType: 'light', openDifficulty: 'torment' },
      { armorType: 'heavy', openDifficulty: 'insane' },
    ],
    jp: run('40', '2026-09-01T02:00:00Z'),
    global: run('37', '2027-01-05T02:00:00Z'),
  }),
];

const GIMMICK: Gimmick = {
  id: 1,
  name: '가짜 기믹',
  active: true,
  arrowBefore: false,
  displayOrder: 1,
  playerAction: true,
  studentTarget: false,
};

function serve(gimmicks: Gimmick[] = [GIMMICK]) {
  return fakeServer({
    'GET /api/v1/me': notLoggedIn,
    'GET /api/v1/signup': () => Response.json(signupStatus()),
    'GET /api/v1/seasons': () => Response.json({ seasons: SEASONS }),
    'GET /api/v1/bosses': () => Response.json({ bosses: BOSSES }),
    'GET /api/v1/forecast': () =>
      Response.json({ lastImportAt: null, collectingSince: null, hiddenKinds: [], items: [] }),
    'GET /api/v1/bosses/drum/gimmicks': () => Response.json({ gimmicks }),
    'GET /api/v1/bosses/kaiten/gimmicks': () => Response.json({ gimmicks: [] }),
    'GET /api/v1/bosses/nope/gimmicks': () => new Response(null, { status: 404 }),
  });
}

async function open(at: string, heading: string) {
  const router = createMemoryRouter(routes, { initialEntries: [at] });
  render(<App router={router} />);
  await screen.findByRole('heading', { level: 1, name: heading });
  await act(() => settle());
  return router;
}

const group = (name: string) => screen.getByRole('region', { name });
const rowsOf = (name: string) => [...group(name).querySelectorAll<HTMLElement>('.raid-row')];

describe('/raids', () => {
  it('groups the seasons, pages 지난 시즌 by 20 and links each row', async () => {
    serve();
    await open('/raids', '시즌·보스 정보');
    expect(document.title).toBe('시즌·보스 정보 · 몰루 아카이브');
    // The beta tag only after the h1, on no card (88.6).
    const main = screen.getByRole('main');
    expect(within(main).getByRole('heading', { level: 1 }).nextElementSibling?.textContent).toBe(
      'beta',
    );
    expect(within(main).getAllByText('beta')).toHaveLength(1);
    expect(screen.getAllByRole('heading', { level: 2 }).map((each) => each.textContent)).toEqual([
      '진행 중',
      '예정',
      '지난 시즌',
    ]);
    const now = rowsOf('진행 중');
    expect(now).toHaveLength(1);
    expect(now[0]?.textContent).toContain('12.15 ~ 12.21');
    // 「이 보스 택틱 보기」 by boss only (88.6).
    expect(
      within(now[0] as HTMLElement)
        .getByRole('link', { name: '이 보스 택틱 보기' })
        .getAttribute('href'),
    ).toBe('/tactics?boss=drum');
    expect(screen.queryByRole('link', { name: '이 시즌 택틱 보기' })).toBeNull();
    const soon = rowsOf('예정')[0] as HTMLElement;
    expect(within(soon).getByRole('link', { name: '이 보스 택틱 보기' }).getAttribute('href')).toBe(
      '/tactics?boss=kaiten',
    );
    expect(soon.textContent).toContain('일본 09.01 ~ 09.07');
    expect(within(soon).getByRole('list', { name: '방어 타입별 열린 난이도' }).textContent).toBe(
      '경장 토먼트중장 인세인',
    );
    expect(within(soon).getByRole('link', { name: '보스 정보' }).getAttribute('href')).toBe(
      '/raids/kaiten',
    );

    expect(rowsOf('지난 시즌')).toHaveLength(20);
    expect(group('지난 시즌').textContent).toContain('20 / 25');
    fireEvent.click(screen.getByRole('button', { name: '더 보기' }));
    expect(rowsOf('지난 시즌')).toHaveLength(25);
    expect(screen.queryByRole('button', { name: '더 보기' })).toBeNull();
  });

  it('writes the filters to the address, reads them back, and 초기화 clears both', async () => {
    serve();
    const router = await open('/raids?content=grand_assault', '시즌·보스 정보');
    expect(screen.getByRole('button', { name: '대결전' }).getAttribute('aria-pressed')).toBe(
      'true',
    );
    expect(screen.queryByRole('region', { name: '지난 시즌' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '총력전' }));
    expect(router.state.location.search).toBe('?content=total_assault');
    // The filters replace the address entry (88.2), as the tactic list's.
    expect(router.state.historyAction).toBe('REPLACE');

    await act(() => router.navigate('/raids?content=grand_assault&boss=drum'));
    expect(screen.getByText('조건에 맞는 시즌이 없습니다.')).toBeTruthy();
    expect(screen.getByRole('link', { name: '보스 정보' }).getAttribute('href')).toBe(
      '/raids/drum',
    );
    fireEvent.click(screen.getAllByRole('button', { name: '초기화' })[0] as HTMLElement);
    expect(router.state.location.search).toBe('');
  });

  it('says so when there is no season at all', async () => {
    fakeServer({
      'GET /api/v1/me': notLoggedIn,
      'GET /api/v1/signup': () => Response.json(signupStatus()),
      'GET /api/v1/seasons': () => Response.json({ seasons: [] }),
      'GET /api/v1/bosses': () => Response.json({ bosses: BOSSES }),
      'GET /api/v1/forecast': () =>
        Response.json({ lastImportAt: null, collectingSince: null, hiddenKinds: [], items: [] }),
    });
    await open('/raids', '시즌·보스 정보');
    expect(screen.getByText('아직 불러온 시즌이 없습니다.')).toBeTruthy();
    expect(screen.getByRole('link', { name: '택틱 보기' }).getAttribute('href')).toBe('/tactics');
  });
});

describe('/raids/{key}', () => {
  it('shows the head card, the facts, the gimmicks and the seasons', async () => {
    serve();
    await open('/raids/drum', '드럼통 게');
    expect(document.title).toBe('드럼통 게 · 몰루 아카이브');
    // No 난이도 table and no 최고 난이도 (88.6).
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.queryByRole('heading', { name: '난이도' })).toBeNull();
    expect(screen.queryByText('최고 난이도')).toBeNull();
    expect(
      [...document.querySelectorAll('.raid-facts dt')].map((each) => each.textContent),
    ).toEqual(['콘텐츠', '방어 타입', '지형']);
    // The h1 and the beta tag in a title row; the head card has neither, and keeps its one attack
    // chip (88.6).
    const h1 = screen.getByRole('heading', { level: 1 });
    expect(h1.closest('.raid-title')).toBeTruthy();
    expect(h1.nextElementSibling?.textContent).toBe('beta');
    expect(within(screen.getByRole('main')).getAllByText('beta')).toHaveLength(1);
    const card = document.querySelector('.raid-head .future-card') as HTMLElement;
    expect(card.querySelector('h1')).toBeNull();
    expect(document.querySelectorAll('.future-card.is-boss .plate-tag')).toHaveLength(0);
    expect(card.textContent).toContain('관통');
    expect(card.textContent).not.toContain('beta');
    expect(screen.getByRole('heading', { level: 2, name: '기믹' })).toBeTruthy();
    expect(screen.getByText('가짜 기믹').closest('li')?.textContent).toBe(
      '플레이어 조작, 가짜 기믹',
    );
    // One tactic link, the page's, under the facts: no per-season link (88.6).
    expect(
      screen
        .getAllByRole('link', { name: /택틱 보기/ })
        .map((each) => [each.textContent, each.getAttribute('href')]),
    ).toEqual([['이 보스 택틱 보기', '/tactics?boss=drum']]);
    expect(screen.queryByRole('link', { name: '보스 정보' })).toBeNull();
    // 시즌 stays as built (88.3 groups) until the dated list lands; its cards have no links.
    expect(screen.getByRole('region', { name: '진행 중' })).toBeTruthy();
    // Both contents: only one here, so no toggle.
    expect(screen.queryByRole('group', { name: '콘텐츠' })).toBeNull();
  });

  it('leaves out the 기믹 section without gimmicks', async () => {
    serve();
    await open('/raids/kaiten', 'KAITEN FX Mk.0');
    expect(screen.queryByRole('heading', { name: '기믹' })).toBeNull();
  });

  it('says an unknown boss is missing and stays at its address', async () => {
    serve();
    const router = await open('/raids/nope', '없는 보스입니다.');
    expect(document.title).toBe('없는 보스 · 몰루 아카이브');
    expect(router.state.location.pathname).toBe('/raids/nope');
  });
});
