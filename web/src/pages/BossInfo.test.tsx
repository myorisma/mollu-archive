import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App, routes } from '../App';
import type { Boss, BossSkill } from '../api';
import { fakeServer, notLoggedIn, settle, signupStatus } from '../testing/fakeServer';
import { boss, forecastItem, run, season } from '../testing/raidFixtures';
import { forgetEntryState } from '../useScrollPlace';

// 보스 정보 (direction.md 88.11, 88.12): made-up bosses, numbers and skills on 2026-12-18.

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-18T03:00:00Z'));
});

afterEach(() => {
  vi.useRealTimers();
  cleanup();
  forgetEntryState();
});

type Stats = Boss['stats'][number];
type Enemy = Stats['enemies'][number];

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

const enemy = (changes: Partial<Enemy> = {}): Enemy => ({
  name: null,
  terrain: null,
  hp: 1_000_000,
  attack: 1000,
  defense: 500,
  hpBars: null,
  details: DETAILS,
  ...changes,
});

const BOSSES = [
  boss('solo', {
    name: '가짜 혼자',
    supportsGrandAssault: false,
    stats: [
      { difficulty: 'normal', level: 17, enemies: [enemy({ hp: 500_000 })] },
      {
        difficulty: 'insane',
        level: 90,
        // One enemy per terrain, alike: one row (88.11).
        enemies: [
          enemy({ terrain: 'indoor', hp: 9_000_000 }),
          enemy({ terrain: 'outdoor', hp: 9_000_000 }),
        ],
      },
      {
        difficulty: 'torment',
        level: 90,
        enemies: [enemy({ hp: 35_000_000, hpBars: { count: 175, source: 'computed' } })],
      },
    ],
  }),
  boss('pair', {
    name: '가짜 둘',
    stats: [
      {
        difficulty: 'normal',
        level: 17,
        enemies: [
          enemy({ name: '가짜 하나' }),
          enemy({ name: null, hpBars: { count: 3, source: 'typed' } }),
        ],
      },
    ],
  }),
  boss('split', {
    name: '가짜 지형',
    stats: [
      {
        difficulty: 'insane',
        level: 90,
        enemies: [enemy({ terrain: 'indoor', hp: 1 }), enemy({ terrain: 'outdoor', hp: 2 })],
      },
    ],
  }),
  boss('bare', {
    name: '가짜 빈',
    stats: [{ difficulty: 'normal', level: 17, enemies: [enemy({ details: null })] }],
  }),
];

const SKILLS: BossSkill[] = [
  {
    name: '가짜 스킬 하나',
    description: '토먼트 가짜 설명',
    kind: 'ex',
    descriptions: [
      { difficulty: 'normal', description: '노멀 가짜 설명' },
      { difficulty: 'torment', description: '토먼트 가짜 설명' },
    ],
    iconUrl: '/images/bosses/skill-icon/fake-one.png',
  },
  { name: '가짜 스킬 둘', description: '두 번째 가짜 설명', kind: 'passive', descriptions: [] },
  { name: '가짜 스킬 셋', description: '세 번째 가짜 설명', kind: null, descriptions: [] },
  // On TORMENT only: not shown on NORMAL.
  {
    name: '가짜 스킬 넷',
    description: '네 번째 가짜 설명',
    kind: 'ex',
    descriptions: [{ difficulty: 'torment', description: '네 번째 가짜 설명' }],
  },
];

function serve() {
  return fakeServer({
    'GET /api/v1/me': notLoggedIn,
    'GET /api/v1/signup': () => Response.json(signupStatus()),
    // The 제약해제결전 and 종합전술시험 groups (88.15) have their own test (e2e floor-drill).
    'GET /api/v1/multi-floor-raids': () => Response.json({ bosses: [] }),
    'GET /api/v1/drills': () => Response.json({ drills: [] }),
    'GET /api/v1/seasons': () =>
      Response.json({
        seasons: [
          season(1, { bossKey: 'solo', global: run('80', '2026-11-01T02:00:00Z') }),
          season(2, { bossKey: 'solo', global: run('89', '2026-12-15T02:00:00Z') }),
          season(3, {
            bossKey: 'pair',
            content: 'grand_assault',
            global: run('7', '2027-01-05T02:00:00Z'),
          }),
          // Later than the running one: 「최근 시즌」 stays the running one.
          season(4, { bossKey: 'solo', global: run('90', '2027-02-01T02:00:00Z') }),
          // Japan only, with the 미래시's forecast: 「예상」 after its dates.
          season(5, { bossKey: 'split', jp: run('40', '2026-11-01T02:00:00Z') }),
        ],
      }),
    'GET /api/v1/bosses': () => Response.json({ bosses: BOSSES }),
    'GET /api/v1/forecast': () =>
      Response.json({
        lastImportAt: null,
        collectingSince: null,
        hiddenKinds: [],
        items: [
          forecastItem('forecast', '2027-03-01T02:00:00Z', {
            bossKey: 'split',
            jpStart: '2026-11-01T02:00:00Z',
          }),
        ],
      }),
    'GET /api/v1/bosses/solo/skills': () => Response.json({ skills: SKILLS }),
    'GET /api/v1/bosses/pair/skills': () => Response.json({ skills: [] }),
    'GET /api/v1/bosses/split/skills': () => Response.json({ skills: [] }),
    'GET /api/v1/bosses/bare/skills': () =>
      Response.json({
        skills: [{ name: '가짜 빈 스킬', description: '가짜 설명', kind: null, descriptions: [] }],
      }),
    'GET /api/v1/bosses/solo/rewards': () =>
      Response.json({ rankRewards: [], trophies: [], scoreRewards: [] }),
    'GET /api/v1/bosses/pair/rewards': () =>
      Response.json({ rankRewards: [], trophies: [], scoreRewards: [] }),
    'GET /api/v1/bosses/split/rewards': () =>
      Response.json({ rankRewards: [], trophies: [], scoreRewards: [] }),
    'GET /api/v1/bosses/bare/rewards': () =>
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

const statTable = () =>
  screen.getByRole('heading', { level: 2, name: '능력치' }).closest('section') as HTMLElement;
const rowsOf = (table: HTMLElement) =>
  [...table.querySelectorAll('.raid-stat-table:not(.raid-detail-table) tbody tr')].map((row) =>
    [...row.children].map((cell) => (cell as HTMLElement).textContent),
  );
const skillTexts = () =>
  [...document.querySelectorAll('.raid-skills li p')].map((each) => each.textContent);

describe('/bosses', () => {
  it('comes Back from a boss page to its 콘텐츠 and scroll place', async () => {
    serve();
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    const router = await open('/bosses', '보스 정보');
    fireEvent.click(screen.getByRole('button', { name: '총력전' }));
    vi.spyOn(window, 'scrollY', 'get').mockReturnValue(600);
    fireEvent.scroll(window);
    await act(async () => {
      await router.navigate('/raids/solo');
      await settle();
    });
    scrollTo.mockClear();
    await act(async () => {
      await router.navigate(-1);
      await settle();
    });
    await screen.findByRole('heading', { level: 1, name: '보스 정보' });
    expect(scrollTo).toHaveBeenCalledWith(0, 600);
    expect(screen.getByRole('button', { name: '총력전' }).getAttribute('aria-pressed')).toBe(
      'true',
    );
    vi.restoreAllMocks();
  });

  it('lists every boss as a card to its page, with its latest season, filtered by 콘텐츠', async () => {
    serve();
    await open('/bosses', '보스 정보');
    expect(document.title).toBe('보스 정보 · 몰루 아카이브');
    const cards = () => [...document.querySelectorAll<HTMLElement>('.boss-card')];
    expect(cards()).toHaveLength(4);
    const solo = cards()[0] as HTMLElement;
    expect(within(solo).getByRole('link').getAttribute('href')).toBe('/raids/solo');
    expect(within(solo).getByRole('heading', { level: 2 }).textContent).toBe('가짜 혼자');
    expect(solo.querySelector('.boss-card-season')?.textContent).toBe(
      '최근 시즌총력전시즌 89진행 중2026.12.15 ~ 12.21',
    );
    fireEvent.click(screen.getByRole('button', { name: '대결전' }));
    expect(cards().map((each) => each.querySelector('h2')?.textContent)).toEqual([
      '가짜 둘',
      '가짜 지형',
      '가짜 빈',
    ]);
    expect(cards()[0]?.querySelector('.boss-card-season')?.textContent).toContain('시즌 7');
    fireEvent.click(screen.getByRole('button', { name: '총력전' }));
    // The running season over a later one, and 「예상」 after a forecast's dates.
    expect(cards().map((each) => each.querySelector('.boss-card-season')?.textContent)).toEqual([
      '최근 시즌총력전시즌 89진행 중2026.12.15 ~ 12.21',
      undefined,
      '최근 시즌총력전예정2027.03.01 ~ 03.07예상',
      undefined,
    ]);
  });
});

describe('/raids/{key}', () => {
  it('links back to 보스 정보 and to its seasons in 시즌 정보', async () => {
    serve();
    await open('/raids/solo?tab=seasons', '가짜 혼자');
    expect(screen.getByRole('link', { name: '‹ 보스 정보' }).getAttribute('href')).toBe('/bosses');
    expect(screen.getByRole('link', { name: '시즌 정보에서 보기' }).getAttribute('href')).toBe(
      '/raids?boss=solo',
    );
  });

  it('drives the skill text, the marked row and 상세 능력치 by one difficulty picker', async () => {
    serve();
    await open('/raids/solo', '가짜 혼자');
    const picker = screen.getByRole('radiogroup', { name: '난이도' });
    const radios = within(picker).getAllByRole('radio');
    expect(radios.map((each) => (each.closest('label') as HTMLElement).textContent)).toEqual([
      'NORMAL노멀',
      'INSANE인세인',
      'TORMENT토먼트',
    ]);
    // From the highest difficulty.
    expect((radios[2] as HTMLInputElement).checked).toBe(true);
    expect(skillTexts()).toEqual([
      '토먼트 가짜 설명',
      '두 번째 가짜 설명',
      '세 번째 가짜 설명',
      '네 번째 가짜 설명',
    ]);
    expect(document.querySelector('.raid-basis')?.textContent).toBe('TORMENT토먼트 기준');
    expect(document.querySelector('tbody.is-picked th')?.textContent).toContain('TORMENT');
    expect(document.querySelector('.raid-detail-title')?.textContent).toBe(
      'TORMENT토먼트 상세 능력치',
    );

    fireEvent.click(radios[0] as HTMLElement);
    // 가짜 스킬 넷 is TORMENT's only: gone on NORMAL.
    expect(skillTexts()).toEqual(['노멀 가짜 설명', '두 번째 가짜 설명', '세 번째 가짜 설명']);
    expect(document.querySelector('.raid-basis')?.textContent).toBe('NORMAL노멀 기준');
    expect(document.querySelectorAll('tbody.is-picked')).toHaveLength(1);
    expect(document.querySelector('tbody.is-picked th')?.textContent).toContain('NORMAL');
    expect(document.querySelector('.raid-detail-title')?.textContent).toBe(
      'NORMAL노멀 상세 능력치',
    );
  });

  it('tags the skill kind as EX or 강화', async () => {
    serve();
    await open('/raids/solo', '가짜 혼자');
    expect(
      [...document.querySelectorAll('.raid-skills li')].map(
        (each) => each.querySelector('.plate-tag')?.textContent ?? null,
      ),
    ).toEqual(['EX', '강화', null, 'EX']);
  });

  it('shows a skill icon in its column, and an empty column without one or once it fails', async () => {
    // jsdom loads no image: a stand-in Image keeps each one, and the test fires its error (a 404).
    const loaded: { onerror: (() => void) | null; src: string }[] = [];
    vi.stubGlobal(
      'Image',
      class {
        onerror: (() => void) | null = null;
        crossOrigin: string | null = null;
        src = '';
        constructor() {
          loaded.push(this);
        }
      },
    );
    try {
      serve();
      await open('/raids/solo', '가짜 혼자');
      const columns = () => [...document.querySelectorAll('.raid-skills li .raid-skill-icon')];
      expect(columns().map((each) => each.classList.contains('has-picture'))).toEqual([
        true,
        false,
        false,
        false,
      ]);
      expect(columns()[0]?.getAttribute('style')).toContain(
        '/images/bosses/skill-icon/fake-one.png',
      );
      act(() => {
        for (const image of loaded) image.onerror?.();
      });
      expect(columns()[0]?.classList.contains('has-picture')).toBe(false);
      expect(columns()[0]?.getAttribute('style') ?? '').not.toContain('fake-one');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('shows one boss without a 보스 column, with a worked-out HP bar count as a plain count', async () => {
    serve();
    await open('/raids/solo', '가짜 혼자');
    const section = statTable();
    expect(within(section).queryByRole('columnheader', { name: '보스' })).toBeNull();
    // 페로로지라's alike terrains are one row.
    expect(rowsOf(section)).toEqual([
      ['NORMAL노멀레벨 17', '17', '500,000', '1,000', '500'],
      ['INSANE인세인레벨 90', '90', '9,000,000', '1,000', '500'],
      ['TORMENT토먼트레벨 90, 고른 난이도', '90', '35,000,000 (175줄)', '1,000', '500'],
    ]);
    // One boss: 상세 능력치 as a list of cells, 체력 줄 수 first.
    const cells = [...section.querySelectorAll('.raid-detail-grid > div')].map(
      (each) => each.textContent,
    );
    expect(cells[0]).toBe('체력 줄 수175줄');
    expect(cells).toContain('그로기 지속시간10초');
  });

  it('gives several enemies a 보스 column, by name or 「보스 N」, and a 상세 능력치 table', async () => {
    serve();
    await open('/raids/pair', '가짜 둘');
    const section = statTable();
    expect(within(section).getByRole('columnheader', { name: '보스' })).toBeTruthy();
    expect(rowsOf(section)).toEqual([
      ['NORMAL노멀레벨 17, 고른 난이도', '가짜 하나', '17', '1,000,000', '1,000', '500'],
      ['보스 2', '17', '1,000,000 (3줄)', '1,000', '500'],
    ]);
    const details = section.querySelector('.raid-detail-table') as HTMLElement;
    expect([...details.querySelectorAll('thead th')].map((each) => each.textContent)).toEqual([
      '능력치',
      '가짜 하나',
      '보스 2',
    ]);
    // An unknown bar count is 「—」, heard as 「확인 안 됨」.
    expect(details.querySelector('tbody tr')?.textContent).toBe('체력 줄 수—확인 안 됨3줄');
  });

  it('splits terrain alternatives into 실내 and 야외 where a shown value differs', async () => {
    serve();
    await open('/raids/split', '가짜 지형');
    expect(rowsOf(statTable()).map((row) => row.at(-5))).toEqual(['실내', '야외']);
  });

  it('leaves out 상세 능력치 while the details are missing, and keeps the table', async () => {
    serve();
    await open('/raids/bare', '가짜 빈');
    expect(rowsOf(statTable())).toHaveLength(1);
    expect(screen.queryByText(/상세 능력치/)).toBeNull();
    // A skill with no texts per difficulty: its plain text, and no 기준 line.
    expect(skillTexts()).toEqual(['가짜 설명']);
    expect(document.querySelector('.raid-basis')).toBeNull();
  });
});
