import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App, routes } from '../../App';
import type { BossRewards, ForecastItem, RewardItem, Season } from '../../api';
import { fakeServer, notLoggedIn, problem, settle, signupStatus } from '../../testing/fakeServer';
import { boss, forecastItem, run, season } from '../../testing/raidFixtures';

// The boss page's 순위 보상 and 점수 보상 (spec 4.1; direction.md 88.8 to 88.10): rows of picture,
// name and amount, the text fallback, the fold of the other kind, and the season picker. Made-up
// rewards on 2026-12-18.

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-18T03:00:00Z'));
});

afterEach(() => {
  vi.useRealTimers();
  cleanup();
});

const item = (id: number, name: string | null, amount: number, changes: Partial<RewardItem> = {}) =>
  ({
    kind: 'item',
    id,
    amount,
    name,
    imageUrl: `/pictures/item-${id}.png`,
    expires: false,
    ...changes,
  }) as RewardItem;

const GRADES = ['platinum', 'gold', 'silver', 'bronze'] as const;

/** A table of four grades: [bands] per grade (null for 확인 안 됨), the same made-up rewards. */
const table = (
  content: 'total_assault' | 'grand_assault',
  server: 'kr' | 'jp',
  bands: ([number, number | null] | null)[],
) => ({
  content,
  server,
  grades: GRADES.map((grade, at) => ({
    grade,
    fromRank: bands[at]?.[0] ?? null,
    toRank: bands[at]?.[1] ?? null,
    imageUrl: grade === 'bronze' ? null : `/pictures/grade-${grade}.png`,
    rewards:
      content === 'grand_assault' && server === 'kr'
        ? [item(1, '가짜 휘석', 1000 - at * 100), item(5, '가짜 모집 티켓', 1, { expires: true })]
        : [item(1, '가짜 휘석', 1200 - at * 200, { kind: 'currency' }), item(2, '가짜 코인', 300)],
    trophies: GRADES.slice(at),
  })),
});

const KR = [
  [1, 12000],
  [12001, 55000],
  [55001, 100000],
  [100001, null],
] as [number, number | null][];
const JP = [
  [1, 20000],
  [20001, 120000],
  [120001, 240000],
  [240001, null],
] as [number, number | null][];

const tiers = (count: number) =>
  Array.from({ length: count }, (_, at) => ({
    score: 250_000 * (at + 1),
    rewards: [
      item(100 + at, `가짜 재료 ${at + 1}`, 10 + at),
      ...(at === 1 ? [item(999, '가짜 그림 없는 재료', 20, { imageUrl: null })] : []),
      ...(at === 2 ? [item(998, null, 5)] : []),
    ],
  }));

const REWARDS: BossRewards = {
  rankRewards: [
    table('total_assault', 'kr', KR),
    table('total_assault', 'jp', JP),
    table('grand_assault', 'kr', KR),
    table('grand_assault', 'jp', [null, null, null, null]),
  ],
  trophies: [
    { terrain: 'outdoor', grade: 'platinum', imageUrl: '/pictures/trophy-outdoor.png' },
    { terrain: 'street', grade: 'platinum', imageUrl: '/pictures/trophy-street-platinum.png' },
    { terrain: 'street', grade: 'gold', imageUrl: null },
  ],
  scoreRewards: [
    { seasonId: 200, region: 'global', tiers: tiers(15) },
    { seasonId: 200, region: 'jp', tiers: tiers(2) },
    { seasonId: 101, region: 'global', tiers: tiers(3) },
  ],
};

const SEASONS: Season[] = [
  season(100, { global: run('1', '2024-06-01T02:00:00Z') }),
  season(101, { content: 'grand_assault', global: run('2', '2025-06-01T02:00:00Z') }),
  // Open now: 총력전.
  season(200, { global: run('89', '2026-12-15T02:00:00Z') }),
];

function serve(
  rewards: () => Response | Promise<Response> = () => Response.json(REWARDS),
  seasons = SEASONS,
  forecast: ForecastItem[] = [],
) {
  return fakeServer({
    'GET /api/v1/me': notLoggedIn,
    'GET /api/v1/signup': () => Response.json(signupStatus()),
    'GET /api/v1/seasons': () => Response.json({ seasons }),
    'GET /api/v1/bosses': () => Response.json({ bosses: [boss('a', { name: '가짜 보스' })] }),
    'GET /api/v1/forecast': () =>
      Response.json({
        lastImportAt: null,
        collectingSince: null,
        hiddenKinds: [],
        items: forecast,
      }),
    'GET /api/v1/bosses/a/skills': () => Response.json({ skills: [] }),
    'GET /api/v1/bosses/a/rewards': rewards,
  });
}

async function open() {
  render(<App router={createMemoryRouter(routes, { initialEntries: ['/raids/a?tab=rewards'] })} />);
  await screen.findByRole('heading', { level: 1, name: '가짜 보스' });
  await act(() => settle());
}

const rankList = (kind: string) => screen.getByRole('list', { name: `${kind} 순위 보상` });
const rows = (list: HTMLElement) => within(list).getAllByRole('listitem');
/** The picker's whole value (the box also holds the narrow form, shown under 19rem by CSS). */
const shownValue = (box: HTMLElement) => box.querySelector('.is-full')?.textContent;
/** A row's rewards as "name ×amount" (and 「기한 있음」), each with or without its picture. */
const rewardsOf = (row: HTMLElement) =>
  [...row.querySelectorAll('.raid-reward')].map((each) => ({
    text: each.textContent,
    picture: each.querySelector('.raid-reward-picture')?.className ?? null,
  }));

describe('순위 보상', () => {
  it('opens the kind of the season on now, one row per grade with bands, pictures and trophies', async () => {
    serve();
    await open();
    expect(screen.getByRole('heading', { level: 2, name: '순위 보상' })).toBeTruthy();
    expect(screen.getByText('모든 시즌 같음 · 트로피는 이 보스')).toBeTruthy();
    expect(screen.getByRole('heading', { level: 3, name: '총력전' })).toBeTruthy();

    const [platinum, , , bronze] = rows(rankList('총력전'));
    expect(platinum?.querySelector('.raid-rank-grade')?.textContent).toBe('플래티넘');
    // The grade picture before the word; none for a grade without one (no square).
    expect(
      platinum?.querySelector('.raid-rank-grade .raid-grade-picture.has-picture'),
    ).toBeTruthy();
    expect(bronze?.querySelector('.raid-grade-picture')).toBeNull();
    expect(platinum?.querySelector('.raid-rank-bands')?.textContent).toBe(
      '한국1~12,000위일본1~20,000위',
    );
    expect(bronze?.querySelector('.raid-rank-bands')?.textContent).toBe(
      '한국100,001위~일본240,001위~',
    );
    // Rewards then one trophy per grade down, ×1, named by the boss and the grade.
    expect(rewardsOf(platinum as HTMLElement).map((each) => each.text)).toEqual([
      '가짜 휘석×1,200',
      '가짜 코인×300',
      '가짜 보스 플래티넘 트로피×1',
      '가짜 보스 골드 트로피×1',
      '가짜 보스 실버 트로피×1',
      '가짜 보스 브론즈 트로피×1',
    ]);
    const pictures = rewardsOf(platinum as HTMLElement).map((each) => each.picture);
    // An item's picture; the trophy of the boss's first terrain; a missing one is the square.
    expect(pictures[0]).toContain('has-picture');
    const trophy = (platinum as HTMLElement).querySelectorAll<HTMLElement>(
      '.raid-reward-picture',
    )[2];
    expect(trophy?.style.getPropertyValue('--reward-picture')).toContain('trophy-street-platinum');
    expect(pictures[3]).not.toContain('has-picture');
    expect(pictures[4]).not.toContain('has-picture');
  });

  it('folds the other kind behind its button, which opens it', async () => {
    serve();
    await open();
    expect(screen.getByRole('heading', { level: 3, name: '대결전' })).toBeTruthy();
    const button = screen.getByRole('button', { name: '대결전 순위 보상 보기' });
    expect(button.getAttribute('aria-expanded')).toBe('false');
    const folded = document.getElementById(button.getAttribute('aria-controls') ?? '');
    expect(folded?.hidden).toBe(true);

    fireEvent.click(button);
    expect(button.getAttribute('aria-expanded')).toBe('true');
    expect(folded?.hidden).toBe(false);
    // Japan bands unknown: one note, and the rows show only the Korean band.
    expect(within(folded as HTMLElement).getByText('일본 순위 구간은 확인 안 됨')).toBeTruthy();
    const [platinum] = rows(rankList('대결전'));
    expect(platinum?.querySelector('.raid-rank-bands')?.textContent).toBe('한국1~12,000위');
    expect(rewardsOf(platinum as HTMLElement)[1]?.text).toBe('가짜 모집 티켓×1기한 있음');
  });

  it('a one-kind boss shows one table with no kind word and no fold', async () => {
    serve(() =>
      Response.json({
        ...REWARDS,
        rankRewards: REWARDS.rankRewards.filter((each) => each.content === 'total_assault'),
      }),
    );
    await open();
    expect(rankList('총력전')).toBeTruthy();
    expect(screen.queryByRole('heading', { level: 3, name: '총력전' })).toBeNull();
    expect(screen.queryByRole('button', { name: /순위 보상 보기/ })).toBeNull();
  });
});

describe('점수 보상', () => {
  it('opens on the season on now, 12 tiers, then all of them and 접기', async () => {
    serve();
    await open();
    expect(screen.getByRole('heading', { level: 2, name: '점수 보상' })).toBeTruthy();
    const picker = screen.getByRole('combobox', { name: '시즌' });
    expect(shownValue(picker)).toBe('총력전 시즌 89 2026.12.15 ~ 12.21');
    // The narrow form for a box under 19rem (88.8): the kind and 시즌 N.
    expect(picker.querySelector('.is-short')?.textContent).toBe('총력전 시즌 89');
    const list = () => screen.getByRole('list', { name: '총력전 시즌 89 점수 보상' });
    expect(rows(list())).toHaveLength(12);
    const [first, second, third] = rows(list());
    expect(first?.querySelector('.raid-score')?.textContent).toBe('250,000점 이상');
    expect(rewardsOf(first as HTMLElement)).toEqual([
      { text: '가짜 재료 1×10', picture: 'raid-reward-picture has-picture' },
    ]);
    // A missing picture is the square beside the name.
    expect(rewardsOf(second as HTMLElement)[1]).toEqual({
      text: '가짜 그림 없는 재료×20',
      picture: 'raid-reward-picture',
    });
    // A reward with no name keeps its picture and amount (spec 11.1 "Takedown").
    expect(rewardsOf(third as HTMLElement)[1]).toEqual({
      text: '×5',
      picture: 'raid-reward-picture has-picture',
    });
    expect(screen.getByText('12 / 15')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: '모든 구간 보기' }));
    expect(rows(list())).toHaveLength(15);
    fireEvent.click(screen.getByRole('button', { name: '접기' }));
    expect(rows(list())).toHaveLength(12);
  });

  it('a season without tiers stays in the picker and says so', async () => {
    serve();
    await open();
    const picker = screen.getByRole('combobox', { name: '시즌' });
    fireEvent.click(picker);
    const options = screen.getAllByRole('option').map((each) => each.getAttribute('aria-label'));
    expect(options).toEqual([
      '총력전 시즌 89 2026.12.15 ~ 12.21',
      '대결전 시즌 2 2025.06.01 ~ 06.07',
      '총력전 시즌 1 2024.06.01 ~ 06.07',
    ]);
    fireEvent.click(screen.getByRole('option', { name: '총력전 시즌 1 2024.06.01 ~ 06.07' }));
    expect(screen.getByText('이 시즌의 점수 보상 정보가 없습니다.')).toBeTruthy();
  });

  it('is not drawn when no season has tiers', async () => {
    serve(() => Response.json({ ...REWARDS, scoreRewards: [] }));
    await open();
    expect(screen.getByRole('heading', { level: 2, name: '순위 보상' })).toBeTruthy();
    expect(screen.queryByRole('heading', { level: 2, name: '점수 보상' })).toBeNull();
  });
});

describe('the rewards section', () => {
  it('is not drawn with no rewards, nor for a boss the server does not know', async () => {
    serve(() => Response.json({ rankRewards: [], trophies: [], scoreRewards: [] }));
    await open();
    // No 보상 tab (88.16): the address falls back to the first tab.
    expect(screen.getByRole('tab', { name: '스킬·능력치' }).getAttribute('aria-selected')).toBe(
      'true',
    );
    expect(screen.queryByRole('tab', { name: '보상' })).toBeNull();
    expect(screen.queryByRole('heading', { level: 2, name: '순위 보상' })).toBeNull();
    cleanup();
    serve(() => problem(404));
    await open();
    expect(screen.queryByRole('heading', { level: 2, name: '순위 보상' })).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('a load error says so and loads again', async () => {
    let fail = true;
    serve(() => (fail ? problem(500) : Response.json(REWARDS)));
    await open();
    expect(screen.getByRole('alert').textContent).toBe(
      '보상 정보를 불러오지 못했습니다. 잠시 뒤 다시 시도해 주세요.',
    );
    fail = false;
    fireEvent.click(screen.getByRole('button', { name: '다시 불러오기' }));
    await act(() => settle());
    expect(screen.getByRole('heading', { level: 2, name: '순위 보상' })).toBeTruthy();
  });
});

describe('which kind opens and which season the picker shows', () => {
  it('with no current or next season, the kind of the newest season opens', async () => {
    serve(undefined, [
      season(100, { global: run('1', '2024-06-01T02:00:00Z') }),
      season(101, { content: 'grand_assault', global: run('2', '2025-06-01T02:00:00Z') }),
    ]);
    await open();
    expect(screen.getByRole('button', { name: '총력전 순위 보상 보기' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: '대결전 순위 보상 보기' })).toBeNull();
  });

  it('with both kinds live, both are open and nothing folds', async () => {
    serve(undefined, [
      ...SEASONS,
      season(300, { content: 'grand_assault', global: run('3', '2027-01-10T02:00:00Z') }),
    ]);
    await open();
    expect(screen.queryByRole('button', { name: /순위 보상 보기/ })).toBeNull();
    expect(rows(rankList('총력전'))).toHaveLength(4);
    expect(rows(rankList('대결전'))).toHaveLength(4);
  });

  it('with no season on now, the picker opens on the newest season that has tiers', async () => {
    serve(undefined, [
      season(100, { global: run('1', '2024-06-01T02:00:00Z') }),
      season(101, { content: 'grand_assault', global: run('2', '2025-06-01T02:00:00Z') }),
      // Newer, but without tiers.
      season(400, { global: run('88', '2026-11-01T02:00:00Z') }),
    ]);
    await open();
    expect(shownValue(screen.getByRole('combobox', { name: '시즌' }))).toBe(
      '대결전 시즌 2 2025.06.01 ~ 06.07',
    );
  });

  it('marks a forecast season 예상, as the season list, and leaves out 시즌 without a number', async () => {
    serve(
      undefined,
      [
        ...SEASONS,
        season(202, { content: 'grand_assault', jp: run('41', '2026-10-01T02:00:00Z') }),
      ],
      [
        forecastItem('forecast', '2027-01-21T02:00:00Z', {
          kind: 'grand_assault',
          jpStart: '2026-10-01T02:00:00Z',
        }),
      ],
    );
    await open();
    fireEvent.click(screen.getByRole('combobox', { name: '시즌' }));
    const [forecast] = screen.getAllByRole('option');
    expect(forecast?.getAttribute('aria-label')).toBe('대결전 2027.01.21 ~ 01.27 예상');
    // Narrow: 예상 stays on line 1, the dates with the year on line 2.
    expect(
      [...(forecast?.querySelectorAll('.dropdown-two > *') ?? [])].map((line) => line.textContent),
    ).toEqual(['대결전 예상', '2027.01.21 ~ 01.27']);
  });
});

describe('with the names taken down (spec 11.1 "Takedown")', () => {
  it('both blocks keep the pictures and amounts, with no names', async () => {
    const hide = (items: RewardItem[]) => items.map((each) => ({ ...each, name: null }));
    serve(() =>
      Response.json({
        ...REWARDS,
        rankRewards: REWARDS.rankRewards.map((each) => ({
          ...each,
          grades: each.grades.map((grade) => ({ ...grade, rewards: hide(grade.rewards) })),
        })),
        scoreRewards: REWARDS.scoreRewards.map((each) => ({
          ...each,
          tiers: each.tiers.map((tier) => ({ ...tier, rewards: hide(tier.rewards) })),
        })),
      }),
    );
    await open();
    const [platinum] = rows(rankList('총력전'));
    expect(
      rewardsOf(platinum as HTMLElement)
        .slice(0, 3)
        .map((each) => each.text),
    ).toEqual(['×1,200', '×300', '가짜 보스 플래티넘 트로피×1']);
    const list = screen.getByRole('list', { name: '총력전 시즌 89 점수 보상' });
    expect(rows(list)).toHaveLength(12);
    expect(rewardsOf(rows(list)[0] as HTMLElement)).toEqual([
      { text: '×10', picture: 'raid-reward-picture has-picture' },
    ]);
  });
});

describe('다시 불러오기', () => {
  it('keeps the failed panel busy, the focus on its button, until the answer comes', async () => {
    let answer: (response: Response) => void = () => {};
    let calls = 0;
    serve(() => {
      calls += 1;
      return calls === 1
        ? problem(500)
        : new Promise<Response>((done) => {
            answer = done;
          });
    });
    await open();
    const button = screen.getByRole('button', { name: '다시 불러오기' });
    button.focus();
    fireEvent.click(button);
    await act(() => settle());
    expect(screen.getByRole('alert')).toBeTruthy();
    expect(button.closest('section')?.getAttribute('aria-busy')).toBe('true');
    expect(document.activeElement).toBe(button);
    answer(Response.json(REWARDS));
    await act(() => settle());
    // The panel is gone: the focus goes to the section's first heading.
    expect(document.activeElement).toBe(
      screen.getByRole('heading', { level: 2, name: '순위 보상' }),
    );
  });

  it('moves no focus when the retry button did not have it', async () => {
    let calls = 0;
    serve(() => {
      calls += 1;
      return calls === 1 ? problem(500) : Response.json(REWARDS);
    });
    await open();
    fireEvent.click(screen.getByRole('button', { name: '다시 불러오기' }));
    await act(() => settle());
    expect(screen.getByRole('heading', { level: 2, name: '순위 보상' })).toBeTruthy();
    expect(document.activeElement).toBe(document.body);
  });
});
