import { act, cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import type { ForecastItem, Home, HomeOffer } from '../api';
import { notLoggedIn, openAt } from '../testing/fakeServer';
import { item, pickup, sampleForecast, student } from '../testing/forecastFixtures';
import { offerEnd } from './HomeOffers';

// 쿠폰 · 접속 선물 on the home (design standard 105), with made-up codes and gifts, on
// 2026-12-28 12:00 in Korea.

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-28T03:00:00Z'));
  openAt('/');
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const coupon = (code: string, endsAt: string): HomeOffer => ({
  kind: 'coupon',
  code,
  title: null,
  rewards: [
    { item: 'pyroxene', amount: 300 },
    { item: 'credit', amount: 100_000 },
  ],
  endsAt,
});

const gift = (title: string, endsAt: string): HomeOffer => ({
  kind: 'gift',
  code: null,
  title,
  rewards: [{ item: 'other', amount: 5, label: '시험 보상' }],
  endsAt,
});

function stubFetch(
  openOffers: HomeOffer[],
  openOffersTotal = openOffers.length,
  items: ForecastItem[] = [],
) {
  const home: Home = {
    birthdays: [],
    updateNews: { kr: [], jp: [] },
    mainStory: { kr: null, jp: null },
    officialMarks: { xBlackUrl: null, xWhiteUrl: null, youtubeUrl: null },
    campaigns: [],
    openOffers,
    openOffersTotal,
  };
  const answers: Record<string, () => Response> = {
    '/api/v1/me': notLoggedIn,
    '/api/v1/forecast': () => Response.json(sampleForecast({ items })),
    '/api/v1/home': () => Response.json(home),
  };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const answer = answers[String(input)];
      if (!answer) throw new TypeError(`Unexpected fetch: ${String(input)}`);
      return answer();
    }),
  );
}

const box = () => screen.findByRole('region', { name: '쿠폰 · 접속 선물' });
const rows = (region: HTMLElement) => [...region.querySelectorAll<HTMLElement>('.home-offer')];

describe('the home 쿠폰 · 접속 선물 box (105)', () => {
  it('is not drawn while nothing is open', async () => {
    stubFetch([]);
    render(<App />);
    await screen.findByRole('heading', { level: 2, name: /지금 진행 중/ });
    await act(async () => {});
    expect(screen.queryByRole('region', { name: '쿠폰 · 접속 선물' })).toBeNull();
  });

  it('draws a row per coupon or gift in the server order, with its kind, code or title, rewards and end', async () => {
    stubFetch([coupon('GOOD1', '2027-01-08T14:59:00Z'), gift('새해 선물', '2027-01-09T14:59:00Z')]);
    render(<App />);
    const region = await box();
    const [first, second] = rows(region) as [HTMLElement, HTMLElement];
    expect(first.querySelector('.home-offer-label')?.textContent).toBe('쿠폰');
    expect(first.querySelector('.home-offer-code')?.textContent).toBe('GOOD1');
    expect(within(first).getByRole('button', { name: '쿠폰 코드 복사' })).toBeTruthy();
    expect(first.querySelector('.home-offer-rewards')?.textContent).toBe(
      '청휘석 ×300 · 크레딧 ×100,000',
    );
    expect(first.querySelector('.home-offer-end')?.textContent).toBe('2027.01.08까지');
    expect(second.querySelector('.home-offer-label')?.textContent).toBe('접속 선물');
    expect(second.querySelector('.home-offer-title')?.textContent).toBe('새해 선물');
    expect(within(second).queryByRole('button')).toBeNull();
    expect(second.querySelector('.home-offer-rewards')?.textContent).toBe('시험 보상 ×5');
    // The box's only link.
    const links = within(region).getAllByRole('link');
    expect(links.map((each) => [each.textContent, each.getAttribute('href')])).toEqual([
      ['쿠폰 페이지 ›', '/coupons'],
    ]);
  });

  it('puts the 「·」 inside the reward before it, with each amount apart from its words', async () => {
    stubFetch([coupon('GOOD1', '2027-01-08T14:59:00Z')]);
    render(<App />);
    const [row] = rows(await box()) as [HTMLElement];
    const items = [...row.querySelectorAll('.home-offer-reward')];
    expect(items.map((each) => each.textContent?.trim())).toEqual([
      '청휘석 ×300 ·',
      '크레딧 ×100,000',
    ]);
    expect(items.map((each) => each.querySelector('.reward-amount')?.textContent)).toEqual([
      '×300',
      '×100,000',
    ]);
  });

  it('counts the ones past the three in its link', async () => {
    const end = '2027-01-08T14:59:00Z';
    stubFetch([coupon('GOOD1', end), coupon('GOOD2', end), gift('새해 선물', end)], 5);
    render(<App />);
    const region = await box();
    expect(rows(region)).toHaveLength(3);
    expect(within(region).getByRole('link').textContent).toBe('쿠폰 페이지 · 외 2개 ›');
  });

  it('drops a row once its end passes, moving the focus to the link, and the box with the last one', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    vi.setSystemTime(new Date('2026-12-28T03:00:00Z'));
    stubFetch([coupon('GOOD1', '2026-12-28T03:00:10Z'), gift('새해 선물', '2026-12-28T03:00:40Z')]);
    render(<App />);
    const region = await box();
    within(region).getByRole('button', { name: '쿠폰 코드 복사' }).focus();
    act(() => {
      vi.advanceTimersByTime(30_000);
    });
    expect(rows(region).map((row) => row.querySelector('.home-offer-label')?.textContent)).toEqual([
      '접속 선물',
    ]);
    expect(document.activeElement).toBe(within(region).getByRole('link'));
    act(() => {
      vi.advanceTimersByTime(30_000);
    });
    expect(screen.queryByRole('region', { name: '쿠폰 · 접속 선물' })).toBeNull();
  });

  it('moves the focus on its link to the 픽업 학생 heading when the box goes', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    vi.setSystemTime(new Date('2026-12-28T03:00:00Z'));
    const running = item({
      group: 'ongoing',
      kind: 'pickup',
      startsAt: '2026-12-22T02:00:00Z',
      endsAt: '2027-01-05T02:00:00Z',
      pickups: [
        pickup({
          startsAt: '2026-12-22T02:00:00Z',
          endsAt: '2027-01-05T02:00:00Z',
          students: [student(1, '가나')],
        }),
      ],
      students: [student(1, '가나')],
    });
    stubFetch([coupon('GOOD1', '2026-12-28T03:00:10Z')], 1, [running]);
    render(<App />);
    const region = await box();
    const heading = await screen.findByRole('heading', { level: 3, name: '픽업 학생' });
    within(region).getByRole('link').focus();
    act(() => {
      vi.advanceTimersByTime(30_000);
    });
    expect(screen.queryByRole('region', { name: '쿠폰 · 접속 선물' })).toBeNull();
    expect(document.activeElement).toBe(heading);
  });

  it('moves the focus on its link to the page heading when the box goes and no 픽업 학생 is drawn', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    vi.setSystemTime(new Date('2026-12-28T03:00:00Z'));
    stubFetch([coupon('GOOD1', '2026-12-28T03:00:10Z')]);
    render(<App />);
    const region = await box();
    expect(document.getElementById('home-pickups')).toBeNull();
    within(region).getByRole('link').focus();
    act(() => {
      vi.advanceTimersByTime(30_000);
    });
    expect(screen.queryByRole('region', { name: '쿠폰 · 접속 선물' })).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1 }));
  });

  it('keeps two gifts with the same title and end as two rows', async () => {
    const end = '2027-01-08T14:59:00Z';
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    stubFetch([gift('새해 선물', end), gift('새해 선물', end)]);
    render(<App />);
    expect(rows(await box())).toHaveLength(2);
    expect(errors.mock.calls.flat().join(' ')).not.toMatch(/same key/);
    errors.mockRestore();
  });
});

describe('offerEnd', () => {
  const now = new Date('2026-12-28T03:00:00Z');
  it('writes the date, and 오늘 with the time on the last day (89.2, 102)', () => {
    expect(offerEnd('2027-01-08T14:59:00Z', now)).toBe('2027.01.08까지');
    expect(offerEnd('2026-12-28T14:59:00Z', now)).toBe('오늘 23:59까지');
  });

  it('reads an end at 00:00 as the day before, as the until line does (89.2)', () => {
    // 2027-01-09 00:00 in Korea: open through the 8th.
    expect(offerEnd('2027-01-08T15:00:00Z', now)).toBe('2027.01.08까지');
    expect(offerEnd('2027-01-08T15:00:00Z', new Date('2027-01-08T03:00:00Z'))).toBe(
      '오늘 24:00까지',
    );
  });
});
