import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { NEWS } from '../news';
import { notLoggedIn, openAt } from '../testing/fakeServer';
import { sampleForecast } from '../testing/forecastFixtures';

// Four entries, newest first as NEWS is: the home shows three.
vi.mock('../news', async (original) => {
  const news = await original<typeof import('../news')>();
  return {
    ...news,
    NEWS: news.sortNews({
      './n/2026-12-20-patch.json': {
        kind: 'patch',
        date: '2026-12-20',
        title: '12월 20일 업데이트',
        added: ['새 화면'],
        changed: ['바뀐 화면', '바뀐 목록'],
      },
      './n/2026-12-19-open.json': {
        kind: 'notice',
        date: '2026-12-19',
        title: '열었습니다',
        body: ['첫 줄', '둘째 줄'],
      },
      './n/2026-12-10-b.json': { kind: 'update', date: '2026-12-10', title: '셋째', body: ['b'] },
      './n/2026-12-01-a.json': { kind: 'notice', date: '2026-12-01', title: '넷째', body: ['a'] },
    }),
  };
});

function stubFetch() {
  const answers: Record<string, () => Response> = {
    '/api/v1/me': notLoggedIn,
    '/api/v1/forecast': () => Response.json(sampleForecast({ items: [] })),
    '/api/v1/home': () =>
      Response.json({
        birthdays: [],
        updateNews: { kr: [], jp: [] },
        mainStory: { kr: null, jp: null },
        campaigns: [],
        openOffers: [],
        openOffersTotal: 0,
      }),
  };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => answers[String(input)]()),
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('몰루 아카이브 소식 (spec 7, design 50.5)', () => {
  it('shows the latest three on the home, one line each, linking to their entries', async () => {
    stubFetch();
    openAt('/');
    render(<App />);
    const block = await screen.findByRole('region', { name: '몰루 아카이브 소식' });
    const items = within(block).getAllByRole('listitem');
    expect(items.map((each) => each.textContent)).toEqual([
      '2026.12.20패치 노트새로 생긴 것 1 · 바뀐 것 2',
      '2026.12.19공지열었습니다',
      '2026.12.10업데이트셋째',
    ]);
    // The kind is the shared tag, soft s (direction.md 69): muted, but 업데이트 info with the up glyph.
    expect(items.map((each) => each.querySelector('.plate-tag')?.className)).toEqual([
      'plate-tag is-muted is-soft is-s is-plain',
      'plate-tag is-muted is-soft is-s is-plain',
      'plate-tag is-info is-soft is-s',
    ]);
    expect(items[2].querySelector('.plate-tag-icon')).not.toBeNull();
    expect(within(items[1]).getByRole('link').getAttribute('href')).toBe('/news#2026-12-19-open');
    expect(within(block).getByRole('link', { name: '전체 보기 ›' }).getAttribute('href')).toBe(
      '/news',
    );
  });

  it('lists every entry in full on /news, newest first, and focuses the one in the address', async () => {
    stubFetch();
    openAt('/news#2026-12-19-open');
    render(<App />);
    expect((await screen.findByRole('heading', { level: 1 })).textContent).toBe(
      '몰루 아카이브 소식',
    );
    expect(document.title).toBe('몰루 아카이브 소식 · 몰루 아카이브');
    expect(screen.getAllByRole('heading', { level: 2 }).map((each) => each.textContent)).toEqual([
      '12월 20일 업데이트',
      '열었습니다',
      '셋째',
      '넷째',
    ]);
    const open = screen.getByRole('region', { name: '열었습니다' });
    expect(within(open).getByText('2026년 12월 19일').getAttribute('dateTime')).toBe('2026-12-19');
    expect(within(open).getByText('공지')).toBeTruthy();
    expect(within(open).getByText('둘째 줄')).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: '열었습니다' }));
    const patch = screen.getByRole('region', { name: '12월 20일 업데이트' });
    expect(
      within(patch)
        .getAllByRole('heading', { level: 3 })
        .map((each) => each.textContent),
    ).toEqual(['새로 생긴 것', '바뀐 것']);
    expect(within(patch).getAllByRole('listitem')).toHaveLength(3);
  });

  it('goes back to the top and the h1 when 소식 is pressed on an entry', async () => {
    stubFetch();
    const scrollTo = vi.fn();
    vi.stubGlobal('scrollTo', scrollTo);
    openAt('/news#2026-12-19-open');
    render(<App />);
    await screen.findByRole('heading', { level: 1 });
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: '열었습니다' }));
    const side = screen.getByRole('complementary', { name: '사이드 메뉴' });
    fireEvent.click(within(side).getByRole('link', { name: '소식' }));
    expect(window.location.hash).toBe('');
    expect(scrollTo).toHaveBeenCalledWith(0, 0);
    expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1 }));
  });

  it('says there is no news under the h1 when there are no entries (design 73)', async () => {
    stubFetch();
    openAt('/news');
    const entries = NEWS.splice(0, NEWS.length);
    try {
      render(<App />);
      const line = await screen.findByText('아직 올린 소식이 없습니다.');
      expect(line.previousElementSibling?.tagName).toBe('H1');
      expect(screen.queryAllByRole('region')).toHaveLength(0);
    } finally {
      NEWS.push(...entries);
    }
  });
});
