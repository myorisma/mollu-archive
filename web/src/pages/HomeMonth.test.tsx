import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import type { Home } from '../api';
import { notLoggedIn, openAt } from '../testing/fakeServer';
import { sampleForecast } from '../testing/forecastFixtures';
import { StoryPicture } from './HomeMonth';

function stubFetch(changes: Partial<Home>) {
  const home: Home = {
    birthdays: [],
    updateNotes: [],
    updateNews: { kr: [], jp: [] },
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

/** An accessible name without its spaces: jsdom drops the space a hidden span starts with. */
const squeeze = (name: string) => name.replace(/\s/g, '');

const birthday = (id: number, day: number, name: string) => ({
  id,
  name,
  month: 12,
  day,
  collectionUrl: null,
  imageUrl: null,
});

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

describe('the home 이번 달 생일 and 업데이트 소식 (direction.md 62.4, 71.5)', () => {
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

  it("shows each server's notices with the official title whole in its name, and the board link", async () => {
    const long = '(완료) 12/14(월) 임시점검 예정 안내 (12:30~14:30) (추가) 아주 긴 공식 공지 제목';
    stubFetch({
      updateNews: {
        kr: [
          {
            title: '12/22(화) 업데이트 상세 안내',
            noticeDate: '2026-12-21',
            sourceUrl: 'https://example.com/kr/2',
          },
          { title: long, noticeDate: '2026-12-14', sourceUrl: 'https://example.com/kr/1' },
        ],
        jp: [
          {
            title: 'テストのお知らせ',
            noticeDate: '2026-12-08',
            sourceUrl: 'https://example.com/jp/1',
          },
        ],
      },
    });
    render(<App />);
    const block = await screen.findByRole('region', { name: '업데이트 소식' });
    const korea = within(block).getByRole('region', { name: /^한국\s?서버$/ });
    const japan = within(block).getByRole('region', { name: /^일본\s?서버$/ });
    // 한국 then 일본.
    expect(korea.compareDocumentPosition(japan) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(korea).getByRole('heading', { level: 4 }).textContent).toBe('한국 서버');

    const board = within(korea).getByRole('link', { name: /^공지 게시판 ›\s?\(새 탭\)$/ });
    expect(board.getAttribute('href')).toBe(
      'https://forum.nexon.com/bluearchive/board_list?board=1076',
    );
    expect(board.getAttribute('target')).toBe('_blank');
    expect(
      within(japan)
        .getByRole('link', { name: /^공지 게시판 ›\s?\(새 탭\)$/ })
        .getAttribute('href'),
    ).toBe('https://bluearchive.jp/news/newsJump');

    const lines = within(korea).getAllByRole('listitem');
    expect(lines.map((line) => line.querySelector('time')?.textContent)).toEqual([
      '12월 21일',
      '12월 14일',
    ]);
    // The whole official title in the link's name and its title, however it is cut on screen.
    const cutLink = within(lines[1]).getByRole('link', {
      name: (name) => squeeze(name) === squeeze(`${long} (새 탭)`),
    });
    expect(cutLink.getAttribute('title')).toBe(long);
    expect(cutLink.getAttribute('href')).toBe('https://example.com/kr/1');
    expect(cutLink.getAttribute('target')).toBe('_blank');
    expect(cutLink.getAttribute('rel')).toBe('noopener noreferrer');
    expect(cutLink.querySelector('svg.external-icon')).not.toBeNull();
    const jpLink = within(japan).getByRole('link', {
      name: (name) => squeeze(name) === 'テストのお知らせ(새탭)',
    });
    // Only the title is Japanese; the hidden " (새 탭)" stays in the page's Korean.
    expect(jpLink.getAttribute('lang')).toBeNull();
    expect(jpLink.querySelector('.home-updates-title')?.getAttribute('lang')).toBe('ja');
    expect(
      jpLink.querySelector('.visually-hidden')?.closest('[lang]')?.getAttribute('lang'),
    ).not.toBe('ja');
    expect(within(block).queryByText('아직 올린 공지가 없습니다.')).toBeNull();
  });

  it("keeps an empty server's head and board link, with one empty line", async () => {
    stubFetch({
      updateNews: {
        kr: [],
        jp: [{ title: 'テスト', noticeDate: '2026-12-08', sourceUrl: 'https://example.com/jp/1' }],
      },
    });
    render(<App />);
    const block = await screen.findByRole('region', { name: '업데이트 소식' });
    const korea = within(block).getByRole('region', { name: /^한국\s?서버$/ });
    expect(within(korea).getByText('아직 올린 공지가 없습니다.')).toBeTruthy();
    expect(within(korea).getByRole('link', { name: /^공지 게시판 ›\s?\(새 탭\)$/ })).toBeTruthy();
    expect(within(korea).queryByRole('list')).toBeNull();
    const japan = within(block).getByRole('region', { name: /^일본\s?서버$/ });
    expect(within(japan).queryByText('아직 올린 공지가 없습니다.')).toBeNull();
  });

  it('draws 업데이트 소식 with both empty lines when neither server has a notice', async () => {
    stubFetch({});
    render(<App />);
    const block = await screen.findByRole('region', { name: '업데이트 소식' });
    expect(within(block).getAllByText('아직 올린 공지가 없습니다.')).toHaveLength(2);
    // 게임 업데이트 노트 is gone (design 71.1).
    expect(screen.queryByRole('heading', { name: '게임 업데이트 노트' })).toBeNull();
  });

  it('draws no 이번 달 생일 without a birthday', async () => {
    stubFetch({});
    render(<App />);
    await screen.findByRole('heading', { level: 1, name: '몰루 아카이브' });
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledWith('/api/v1/home', expect.anything()));
    expect(screen.queryByRole('heading', { name: '이번 달 생일' })).toBeNull();
  });
});

describe('the home 메인 스토리 and 공식 링크 (direction.md 71.4, 62.9)', () => {
  it('shows one row per server with its chapter plate, never the old volume banner, and 전체 보기', async () => {
    stubFetch({
      mainStory: {
        kr: {
          part: 2,
          volume: 'Vol.4 시험 편',
          chapter: 3,
          half: 'first',
          chapterTitle: '가짜 제목',
          startsAt: '2026-12-09T02:00:00Z',
          // A volume banner: not drawn on the home (design 71.4).
          pictureUrl: '/images/stories/main-volume/vol-4-abc.webp',
        },
        jp: {
          part: 2,
          volume: 'Ex. 시험 편',
          chapter: 4,
          volumeOriginal: '仮の編',
          startsAt: '2026-11-25T02:00:00Z',
          pictureUrl: null,
        },
      },
    });
    render(<App />);
    const block = await screen.findByRole('region', { name: '메인 스토리' });
    const rows = within(block).getAllByRole('listitem');
    // The words (the plate is hidden from readers).
    expect(rows.map((each) => each.querySelector('.home-story-text')?.textContent)).toEqual([
      '한국2부 Vol.4 시험 편 3장 전반“가짜 제목”12월 9일 업데이트 · 7일 전',
      '일본2부 Ex. 시험 편 4장仮の編 第4章11월 25일 업데이트 · 21일 전',
    ]);
    expect(block.querySelector('img')).toBeNull();
    const plates = rows.map((each) => each.querySelector('.home-story-plate'));
    expect(plates.map((plate) => plate?.getAttribute('aria-hidden'))).toEqual(['true', 'true']);
    expect(
      plates.map((plate) => [
        plate?.querySelector('small')?.textContent,
        plate?.querySelector('b')?.textContent,
      ]),
    ).toEqual([
      ['2부 Vol.4', '3장 전반'],
      ['2부 Ex.', '4장'],
    ]);
    expect(rows.map((each) => each.querySelector('.home-server-tag')?.className)).toEqual([
      'home-server-tag is-kr',
      'home-server-tag is-jp',
    ]);
    expect(block.querySelector('.home-story-original')?.getAttribute('lang')).toBe('ja');
    expect(rows[0].querySelector('.home-story-text b')?.getAttribute('title')).toBe(
      '2부 Vol.4 시험 편 3장 전반',
    );
    expect(within(block).getByRole('link', { name: '전체 보기 ›' }).getAttribute('href')).toBe(
      '/stories/main',
    );
    expect(within(block).queryByRole('link', { name: '메인 스토리 ›' })).toBeNull();
  });

  it("draws each server's chapter key art from GET /home, and the plate for the other", async () => {
    stubFetch({
      mainStory: {
        kr: {
          part: 2,
          volume: 'Vol.4 시험 편',
          chapter: 3,
          startsAt: '2026-12-09T02:00:00Z',
          pictureUrl: '/images/stories/main-chapter/kr-p2-vol4-test-c3-0123456789ab.webp',
        },
        jp: {
          part: 2,
          volume: 'Ex. 시험 편',
          chapter: 4,
          startsAt: '2026-11-25T02:00:00Z',
          pictureUrl: null,
        },
      },
    });
    render(<App />);
    const block = await screen.findByRole('region', { name: '메인 스토리' });
    const rows = within(block).getAllByRole('listitem');
    expect(rows[0].querySelector('.home-story-pic img')?.getAttribute('src')).toBe(
      '/images/stories/main-chapter/kr-p2-vol4-test-c3-0123456789ab.webp',
    );
    expect(rows[0].querySelector('.home-story-plate')).toBeNull();
    expect(rows[1].querySelector('img')).toBeNull();
    expect(rows[1].querySelector('.home-story-plate b')?.textContent).toBe('4장');
  });

  it('draws the key art whole in its box, and the plate once it fails to load', () => {
    const chapter = {
      part: 1,
      volume: 'Vol.2 시험 편',
      chapter: 1,
      half: 'second' as const,
      startsAt: '2026-12-09T02:00:00Z',
    };
    const { container } = render(
      <StoryPicture chapter={chapter} pictureUrl="/images/stories/chapter/fake.webp" />,
    );
    const image = container.querySelector('.home-story-pic img') as HTMLImageElement;
    expect(image.getAttribute('src')).toBe('/images/stories/chapter/fake.webp');
    expect(image.getAttribute('alt')).toBe('');
    fireEvent.error(image);
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('.home-story-plate')?.textContent).toBe('1부 Vol.21장 후반');
  });

  it('draws one row with both tags when both servers are on the same chapter', async () => {
    const chapter = {
      part: 2,
      volume: 'Vol.4 시험 편',
      chapter: 3,
      startsAt: '2026-12-09T02:00:00Z',
      pictureUrl: null,
    };
    stubFetch({ mainStory: { kr: chapter, jp: chapter } });
    render(<App />);
    const block = await screen.findByRole('region', { name: '메인 스토리' });
    const rows = within(block).getAllByRole('listitem');
    expect(rows).toHaveLength(1);
    expect([...rows[0].querySelectorAll('.home-server-tag')].map((tag) => tag.textContent)).toEqual(
      ['한국', '일본'],
    );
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
