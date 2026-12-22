import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import type { Home } from '../api';
import { notLoggedIn, openAt } from '../testing/fakeServer';
import { sampleForecast } from '../testing/forecastFixtures';

function stubFetch(changes: Partial<Home>) {
  const home: Home = {
    birthdays: [],
    updateNotes: [],
    mainStory: { kr: null, jp: null },
    tacticalChallengeNext: null,
    officialMarks: { xBlackUrl: null, xWhiteUrl: null, youtubeUrl: null },
    ...changes,
  };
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

describe('the home 이번 달 생일 and 게임 업데이트 노트 (direction.md 50.5, 62.4)', () => {
  it('lists the birthdays in calendar order, each with its name, date and D-day, past ones in place', async () => {
    stubFetch({
      birthdays: [birthday(1, 3, '가나'), birthday(2, 19, '다라'), birthday(3, 16, '마바')],
      updateNotes: [],
    });
    render(<App />);
    const block = await screen.findByRole('region', { name: '이번 달 생일' });
    const items = within(block).getAllByRole('listitem');
    expect(items.map((each) => each.textContent)).toEqual([
      '가나12월 3일',
      '마바12월 16일오늘',
      '다라12월 19일D-3',
    ]);
    // Nothing fades (62.4): a past one keeps its empty third line.
    expect(block.querySelectorAll('.is-past')).toHaveLength(0);
    expect(items[0].querySelector('.birthday-dday')?.textContent).toBe('');
    expect(within(items[1]).getByText('오늘').className).toBe('birthday-today');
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
    const block = await screen.findByRole('region', { name: '게임 업데이트 노트' });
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
    expect(link.firstElementChild?.matches('svg.external-icon[aria-hidden="true"]')).toBe(true);
    expect(notices[1].querySelector('.home-note-maintenance')).toBeNull();
  });

  it('draws neither block when both are empty', async () => {
    stubFetch({});
    render(<App />);
    await screen.findByRole('heading', { level: 1, name: '몰루 아카이브' });
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledWith('/api/v1/home', expect.anything()));
    expect(screen.queryByRole('heading', { name: '이번 달 생일' })).toBeNull();
    expect(screen.queryByRole('heading', { name: '게임 업데이트 노트' })).toBeNull();
  });
});

describe('the home 메인 스토리 and 공식 링크 (direction.md 62.8, 62.9)', () => {
  it('shows the volume banner and one line per region, then the link to the 메인 스토리 page', async () => {
    stubFetch({
      mainStory: {
        kr: {
          part: 2,
          volume: 'Vol.4 시험 편',
          chapter: 3,
          half: 'first',
          chapterTitle: '가짜 제목',
          startsAt: '2026-12-09T02:00:00Z',
          pictureUrl: '/images/stories/main-volume/vol-4-abc.webp',
        },
        jp: {
          part: 2,
          volume: 'Vol.4 시험 편',
          chapter: 4,
          volumeOriginal: '仮の編',
          startsAt: '2026-11-25T02:00:00Z',
          pictureUrl: null,
        },
      },
    });
    render(<App />);
    const block = await screen.findByRole('region', { name: '메인 스토리' });
    expect(block.querySelector('.home-story-art')?.getAttribute('src')).toBe(
      '/images/stories/main-volume/vol-4-abc.webp',
    );
    expect(
      within(block)
        .getAllByRole('listitem')
        .map((each) => each.textContent),
    ).toEqual([
      '한국2부 Vol.4 시험 편 3장 전반“가짜 제목”12월 9일 업데이트 7일 전',
      '일본2부 Vol.4 시험 편 4장仮の編 第4章11월 25일 업데이트 21일 전',
    ]);
    expect(block.querySelector('.home-story-original')?.getAttribute('lang')).toBe('ja');
    expect(within(block).getByRole('link', { name: '메인 스토리 ›' }).getAttribute('href')).toBe(
      '/stories/main',
    );
  });

  it("shows no banner when Korea's latest has none, even if Japan's has one", async () => {
    const chapter = {
      part: 2,
      volume: 'Vol.4 시험 편',
      chapter: 3,
      startsAt: '2026-12-09T02:00:00Z',
    };
    stubFetch({
      mainStory: {
        kr: { ...chapter, pictureUrl: null },
        jp: { ...chapter, chapter: 4, pictureUrl: '/images/stories/main-volume/vol-4-abc.webp' },
      },
    });
    render(<App />);
    const block = await screen.findByRole('region', { name: '메인 스토리' });
    expect(block.querySelector('.home-story-art')).toBeNull();
  });

  it('draws no 메인 스토리 without a chapter, and always the eight official links in new tabs', async () => {
    stubFetch({});
    render(<App />);
    const links = await screen.findByRole('region', { name: '공식 링크' });
    expect(screen.queryByRole('region', { name: '메인 스토리' })).toBeNull();
    const all = within(links).getAllByRole('link');
    expect(all).toHaveLength(8);
    expect(all.every((each) => each.getAttribute('target') === '_blank')).toBe(true);
    // direction.md 51.2b: the external-link icon before the words, no trailing ↗.
    expect(all[0].textContent).toBe('X 블루 아카이브 (새 탭)');
    expect(all.every((each) => each.firstElementChild?.matches('svg.external-icon'))).toBe(true);
    expect([...links.querySelectorAll('dt')].map((each) => each.textContent)).toEqual([
      '한국',
      '일본',
    ]);
  });
});
