import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import type { Home } from '../api';
import { notLoggedIn, openAt } from '../testing/fakeServer';
import { sampleForecast } from '../testing/forecastFixtures';

function stubFetch(notes: Omit<Home, 'mainStory'>) {
  const home: Home = { mainStory: { kr: null, jp: null }, ...notes };
  const answers: Record<string, () => Response> = {
    '/api/v1/me': notLoggedIn,
    '/api/v1/forecast': () => Response.json(sampleForecast({ items: [] })),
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

const birthday = (id: number, day: number, name: string) => ({
  id,
  name,
  month: 12,
  day,
  collectionUrl: null,
  imageUrl: null,
});

const names = {
  bosses: [],
  events: [{ id: 861, name: '시험 이벤트' }],
  multiFloorRaids: [],
  students: [],
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  // 12월 16일 12:00 in Korea.
  vi.setSystemTime(new Date('2026-12-16T03:00:00Z'));
  openAt('/');
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('the home 이번 달 생일 and 게임 업데이트 노트 (direction.md 50.5)', () => {
  it('lists the birthdays upcoming first, 오늘 and D-n, then the past ones faded with their date', async () => {
    stubFetch({
      birthdays: [birthday(1, 3, '가나'), birthday(2, 19, '다라'), birthday(3, 16, '마바')],
      updateNotes: [],
    });
    render(<App />);
    const block = (await screen.findByRole('heading', { level: 2, name: '이번 달 생일' }))
      .parentElement as HTMLElement;
    const items = within(block).getAllByRole('listitem');
    expect(items.map((each) => each.textContent)).toEqual(['마바오늘', '다라D-3', '가나12월 3일']);
    expect(items.map((each) => each.classList.contains('is-past'))).toEqual([false, false, true]);
    expect(within(items[0]).getByText('오늘').className).toBe('birthday-today');
  });

  it('shows each notice with its date, the maintenance first, the lines and its link', async () => {
    stubFetch({
      birthdays: [],
      updateNotes: [
        {
          noticeDate: '2026-12-08',
          sourceUrl: 'https://example.com/notice/1',
          names,
          entries: [
            {
              kind: 'event',
              eventId: 861,
              runType: 'first',
              startsAt: '2026-12-08T11:00:00+09:00',
              endsAt: '2026-12-22T03:59:00+09:00',
            } as never,
            {
              kind: 'maintenance',
              startsAt: '2026-12-08T03:00:00+09:00',
              endsAt: '2026-12-08T08:00:00+09:00',
            } as never,
          ],
        },
        {
          noticeDate: '2026-12-01',
          sourceUrl: 'https://example.com/notice/0',
          names,
          entries: [
            {
              kind: 'other',
              label: '시험 행사',
              startsAt: '2026-12-01T11:00:00+09:00',
              endsAt: '2026-12-05T03:59:00+09:00',
            } as never,
          ],
        },
      ],
    });
    render(<App />);
    const block = (await screen.findByRole('heading', { level: 2, name: '게임 업데이트 노트' }))
      .parentElement as HTMLElement;
    const notices = block.querySelectorAll('.home-note');
    expect(notices).toHaveLength(2);
    const lines = [...notices[0].querySelectorAll('p, li')].map((each) => each.textContent);
    expect(lines).toEqual([
      '12월 8일',
      '점검 12월 8일 03:00 ~ 08:00',
      '이벤트 시험 이벤트 · 12월 8일 ~ 12월 22일',
    ]);
    const link = within(notices[0] as HTMLElement).getByRole('link', { name: /공식 공지/ });
    expect(link.getAttribute('href')).toBe('https://example.com/notice/1');
    expect(link.getAttribute('target')).toBe('_blank');
    expect(notices[1].querySelector('.home-note-maintenance')).toBeNull();
  });

  it('draws neither block when both are empty', async () => {
    stubFetch({ birthdays: [], updateNotes: [] });
    render(<App />);
    await screen.findByRole('heading', { level: 1, name: '몰루 아카이브' });
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledWith('/api/v1/home', expect.anything()));
    expect(screen.queryByRole('heading', { name: '이번 달 생일' })).toBeNull();
    expect(screen.queryByRole('heading', { name: '게임 업데이트 노트' })).toBeNull();
  });
});
