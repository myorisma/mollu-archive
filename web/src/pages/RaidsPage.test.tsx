import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App, routes } from '../App';
import type { BossSkill, Season } from '../api';
import { fakeServer, notLoggedIn, settle, signupStatus } from '../testing/fakeServer';
import { boss, season } from '../testing/raidFixtures';
import { forgetEntryState } from '../useScrollPlace';

// 시즌·보스 정보 (direction.md 88.2, 88.3, 88.5): made-up seasons and bosses on 2026-12-18.

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-18T03:00:00Z'));
});

afterEach(() => {
  vi.useRealTimers();
  cleanup();
  forgetEntryState();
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

/** Made-up skills (spec 11.1 allows the real ones on this page only). */
const SKILLS: BossSkill[] = [
  {
    name: '가짜 스킬 하나',
    description: '<b:가짜 능력치>이 오르는 가짜 설명<?1>\n둘째 줄',
    descriptions: [],
  },
  { name: '가짜 스킬 둘', description: '두 번째 가짜 설명', descriptions: [] },
];

function serve(skills: BossSkill[] | null = SKILLS) {
  return fakeServer({
    'GET /api/v1/me': notLoggedIn,
    'GET /api/v1/signup': () => Response.json(signupStatus()),
    'GET /api/v1/seasons': () => Response.json({ seasons: SEASONS }),
    'GET /api/v1/bosses': () => Response.json({ bosses: BOSSES }),
    'GET /api/v1/forecast': () =>
      Response.json({ lastImportAt: null, collectingSince: null, hiddenKinds: [], items: [] }),
    'GET /api/v1/bosses/drum/skills': () => Response.json({ skills }),
    'GET /api/v1/bosses/kaiten/skills': () => Response.json({ skills: [] }),
    'GET /api/v1/bosses/nope/skills': () => new Response(null, { status: 404 }),
    'GET /api/v1/bosses/drum/rewards': () =>
      Response.json({ rankRewards: [], trophies: [], scoreRewards: [] }),
    'GET /api/v1/bosses/kaiten/rewards': () =>
      Response.json({ rankRewards: [], trophies: [], scoreRewards: [] }),
    'GET /api/v1/bosses/nope/rewards': () =>
      Response.json({ rankRewards: [], trophies: [], scoreRewards: [] }),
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
    await open('/raids', '시즌 정보');
    expect(document.title).toBe('시즌 정보 · 몰루 아카이브');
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
    expect(soon.textContent).toContain('일본 2026.09.01 ~ 09.07');
    expect(within(soon).getByRole('list', { name: '방어 타입별 열린 난이도' }).textContent).toBe(
      '경장 TORMENT토먼트중장 INSANE인세인',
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

  // Back to the list (or its 「‹ 시즌 정보」 from 보스 통계, 88.19) finds the rows it showed, so the
  // scroll place can be put back.
  it('keeps the rows 더 보기 added when the reader comes back', async () => {
    serve();
    const router = await open('/raids', '시즌 정보');
    fireEvent.click(screen.getByRole('button', { name: '더 보기' }));
    expect(rowsOf('지난 시즌')).toHaveLength(25);
    await act(() => router.navigate('/raids/drum'));
    await screen.findByRole('heading', { level: 1, name: '드럼통 게' });
    await act(() => router.navigate(-1));
    await screen.findByRole('heading', { level: 1, name: '시즌 정보' });
    await act(() => settle());
    expect(rowsOf('지난 시즌')).toHaveLength(25);
  });

  // direction.md 88.7: the kind is a word in its kind ink, not a tag; the state stays a tag.
  it('names the kind with a plain word in its ink and keeps the state tag', async () => {
    serve();
    await open('/raids', '시즌 정보');
    const line = (row: HTMLElement) => row.querySelector('.raid-kind') as HTMLElement;
    const now = line(rowsOf('진행 중')[0] as HTMLElement);
    const soon = line(rowsOf('예정')[0] as HTMLElement);
    for (const [kindLine, word, tone] of [
      [now, '총력전', 'k-total'],
      [soon, '대결전', 'k-grand'],
    ] as const) {
      expect(
        [...kindLine.querySelectorAll('.kind-word')].map((each) => [
          each.className,
          each.textContent,
        ]),
      ).toEqual([[`kind-word ${tone}`, word]]);
      expect(
        [...kindLine.querySelectorAll('.plate-tag')].map((tag) => tag.textContent),
      ).not.toContain(word);
    }
    expect(within(now).getByText('진행 중').closest('.plate-tag')).not.toBeNull();
  });

  it('writes the filters to the address, reads them back, and 초기화 clears both', async () => {
    serve();
    const router = await open('/raids?content=grand_assault', '시즌 정보');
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
    await open('/raids', '시즌 정보');
    expect(screen.getByText('아직 불러온 시즌이 없습니다.')).toBeTruthy();
    expect(screen.getByRole('link', { name: '택틱 보기' }).getAttribute('href')).toBe('/tactics');
  });
});

describe('/raids/{key}', () => {
  it('shows the head card, the facts, the boss skills and the seasons', async () => {
    serve();
    await open('/raids/drum', '드럼통 게');
    expect(document.title).toBe('드럼통 게 · 몰루 아카이브');
    // No 난이도 table and no 최고 난이도 (88.6).
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.queryByRole('heading', { name: '난이도' })).toBeNull();
    expect(screen.queryByText('최고 난이도')).toBeNull();
    expect(
      [...document.querySelectorAll('.raid-facts dt')].map((each) => each.textContent),
    ).toEqual(['콘텐츠', '방어 타입', '지형', '공격 타입']);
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
    // 보스 스킬 in place of 기믹 (88.6): the name as h3, the text with the mark as its word, its own
    // line break, and no number slot (no Parameters are kept).
    expect(screen.queryByRole('heading', { name: '기믹' })).toBeNull();
    const skills = screen.getByRole('heading', { level: 2, name: '보스 스킬' }).closest('section');
    expect(
      [...(skills?.querySelectorAll('li') ?? [])].map((each) => [
        within(each).getByRole('heading', { level: 3 }).textContent,
        each.querySelector('p')?.textContent,
      ]),
    ).toEqual([
      ['가짜 스킬 하나', '가짜 능력치이 오르는 가짜 설명\n둘째 줄'],
      ['가짜 스킬 둘', '두 번째 가짜 설명'],
    ]);
    // One tactic link, the page's, under the facts: no per-season link (88.6).
    expect(
      screen
        .getAllByRole('link', { name: /택틱 보기/ })
        .map((each) => [each.textContent, each.getAttribute('href')]),
    ).toEqual([['이 보스 택틱 보기', '/tactics?boss=drum']]);
    // The seasons in their tab (88.16).
    fireEvent.click(screen.getByRole('tab', { name: '시즌' }));
    expect(document.querySelectorAll('.raid-seasons ol > li')).toHaveLength(20);
    expect(screen.queryByRole('link', { name: '보스 정보' })).toBeNull();
    // Both contents: only one here, so no toggle.
    expect(screen.queryByRole('group', { name: '콘텐츠' })).toBeNull();
  });

  // direction.md 88.7: the 콘텐츠 line and the dated rows show the kind word with its strip piece.
  it('names the contents and each dated row with the kind word and its piece, not a tag', async () => {
    serve();
    await open('/raids/drum?tab=seasons', '드럼통 게');
    const contents = document.querySelector('.raid-facts dd') as HTMLElement;
    expect(
      [...contents.querySelectorAll('.kind-word')].map((each) => [
        each.className,
        each.textContent,
      ]),
    ).toEqual([['kind-word k-total has-piece', '총력전']]);
    expect(contents.querySelector('.plate-tag')).toBeNull();
    const kinds = [...document.querySelectorAll('.raid-dated-kind')];
    expect(kinds).toHaveLength(20);
    for (const kind of kinds) {
      expect(kind.querySelector('.plate-tag')).toBeNull();
      expect(kind.querySelector('.kind-word')?.className).toBe('kind-word k-total has-piece');
    }
  });

  it('leaves out 보스 스킬 without skills', async () => {
    serve();
    await open('/raids/kaiten', 'KAITEN FX Mk.0');
    expect(screen.queryByRole('heading', { name: '보스 스킬' })).toBeNull();
  });

  it('leaves out 보스 스킬 while the text is taken down (null), the rest as before', async () => {
    serve(null);
    await open('/raids/drum', '드럼통 게');
    expect(screen.queryByRole('heading', { name: '보스 스킬' })).toBeNull();
    expect(screen.queryByText('가짜 스킬 하나')).toBeNull();
    // Nothing else for 스킬·능력치 and no rewards: 시즌 alone, with no tab row (88.16).
    expect(screen.queryByRole('tablist')).toBeNull();
    expect(screen.getByRole('heading', { level: 2, name: '시즌' })).toBeTruthy();
  });

  it('says an unknown boss is missing and stays at its address', async () => {
    serve();
    const router = await open('/raids/nope', '없는 보스입니다.');
    expect(document.title).toBe('없는 보스 · 몰루 아카이브');
    expect(router.state.location.pathname).toBe('/raids/nope');
  });
});
