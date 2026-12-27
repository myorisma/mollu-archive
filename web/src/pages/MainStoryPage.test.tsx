import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App, routes } from '../App';
import type { MainStory, MainStoryChapter } from '../api';
import { member, notLoggedIn, openAt } from '../testing/fakeServer';

const at = (day: string) => ({ startsAt: `${day}T02:00:00Z` });

function chapter(changes: Partial<MainStoryChapter> = {}): MainStoryChapter {
  return { chapter: 1, events: [], kr: at('2025-02-01'), jp: at('2024-08-01'), ...changes };
}

/** Made-up volumes: 1부 with a banner and a picture, 2부 with a Japan-only chapter. */
const STORY: MainStory = {
  parts: [
    {
      part: 1,
      volumes: [
        {
          volume: 'Vol.1 시험 편',
          bannerUrl: '/images/stories/main-volume/test-vol-1.webp',
          chapters: [
            chapter({ chapterTitle: '첫 장의 제목', pictureUrl: '/images/test-c1.webp' }),
            chapter({ chapter: 2, kr: at('2025-03-01'), jp: at('2024-09-01') }),
          ],
        },
      ],
    },
    {
      part: 2,
      volumes: [
        {
          volume: 'Vol.1 가짜 편',
          chapters: [
            chapter({
              half: 'first',
              kr: at('2026-11-01'),
              jp: at('2026-05-01'),
              events: [{ eventId: 9001, name: '가짜 이벤트' }],
            }),
            chapter({ half: 'second', kr: at('2026-11-15'), jp: at('2026-05-15') }),
          ],
        },
        {
          volume: 'Ex. 미래 편',
          volumeOriginal: 'Ex. 未来編',
          chapters: [
            chapter({
              kr: null,
              jp: at('2026-12-01'),
              krForecast: at('2027-06-01'),
              chapterTitle: '임시 제목',
              chapterTitleOriginal: '仮のタイトル',
            }),
          ],
        },
      ],
    },
  ],
};

function stubFetch(viewer: 'guest' | 'member' | 'admin', story: () => Response) {
  const answers: Record<string, () => Response> = {
    '/api/v1/me': viewer === 'guest' ? notLoggedIn : () => Response.json(member({ role: viewer })),
    '/api/v1/stories/main': story,
  };
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const answer = answers[String(input)];
    if (!answer) throw new TypeError(`Unexpected fetch: ${String(input)}`);
    return answer();
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

const scrolled = vi.fn();

beforeEach(() => {
  scrolled.mockClear();
  Element.prototype.scrollIntoView = scrolled;
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-28T00:00:00Z') });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  openAt('/');
});

function openPage(path = '/stories/main') {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<App router={router} />);
  return router;
}

const rows = () => [...document.querySelectorAll<HTMLElement>('.ms-row')];

describe('메인 스토리 /stories/main while held (plan 2026-12-28 6.1)', () => {
  it.each(['guest', 'member'] as const)('is the 준비 중 page for a %s', async (viewer) => {
    const fetchMock = stubFetch(viewer, () => Response.json(STORY));
    openPage();
    const main = screen.getByRole('main');
    await within(main).findByText('이 화면은 준비 중입니다.');
    expect(within(main).getByRole('heading', { level: 1 }).textContent).toBe('메인 스토리');
    expect(fetchMock.mock.calls.map(([url]) => String(url))).not.toContain('/api/v1/stories/main');
  });

  it('shows the built page to the admin, the menu still saying 준비 중', async () => {
    stubFetch('admin', () => Response.json(STORY));
    openPage();
    await screen.findByRole('heading', { level: 2, name: '1부' });
    expect(screen.queryByText('이 화면은 준비 중입니다.')).toBeNull();
    // The menu item has no beta tag yet.
    expect(screen.getAllByRole('link', { name: '메인 스토리' }).length).toBeGreaterThan(0);
    expect(screen.queryByRole('link', { name: '메인 스토리, beta' })).toBeNull();
  });
});

describe('메인 스토리 (direction.md 91, 91.1)', () => {
  it('lists 부, volumes and chapters in the order sent, with their dates, art and links', async () => {
    stubFetch('admin', () => Response.json(STORY));
    openPage();
    const main = screen.getByRole('main');
    expect(within(main).getByRole('heading', { level: 1 }).textContent).toBe('메인 스토리');
    await within(main).findByRole('heading', { level: 2, name: '1부' });
    expect(
      within(main)
        .getAllByRole('heading', { level: 2 })
        .map((h) => h.textContent),
    ).toEqual(['1부', '2부']);
    expect(
      within(main)
        .getAllByRole('heading', { level: 3 })
        .map((h) => h.textContent),
    ).toEqual(['Vol.1 시험 편', 'Vol.1 가짜 편', 'Ex. 미래 편']);
    expect(rows().map((row) => row.querySelector('.ms-name')?.textContent)).toEqual([
      '1장',
      '2장',
      '1장 전반',
      '1장 후반',
      '1장',
    ]);
    expect(rows().map((row) => row.id)).toEqual([
      'p1-Vol.1-시험-편-c1',
      'p1-Vol.1-시험-편-c2',
      'p2-Vol.1-가짜-편-c1-first',
      'p2-Vol.1-가짜-편-c1-second',
      'p2-Ex.-미래-편-c1',
    ]);

    // The first row: its title in quotes, both dates, its key art; the second has none.
    const [first, second, linked, , soon] = rows();
    expect(first.querySelector('.ms-title')?.textContent).toBe('“첫 장의 제목”');
    expect([...first.querySelectorAll('.ms-dates li')].map((li) => li.textContent)).toEqual([
      '한국 2025.02.01',
      '일본 2024.08.01',
    ]);
    expect(first.querySelector('.ms-art img')?.getAttribute('src')).toBe('/images/test-c1.webp');
    expect(second.querySelector('.ms-art img')).toBeNull();

    // An event link line, one line with its full name in title.
    const event = within(linked).getByRole('link', { name: '이벤트 스토리 · 가짜 이벤트' });
    expect(event.getAttribute('href')).toBe('/stories/events/9001');
    expect(event.getAttribute('title')).toBe('이벤트 스토리 · 가짜 이벤트');

    // Japan only: 예정, the original, and the forecast.
    expect(within(soon).getByText('예정')).toBeTruthy();
    expect(soon.querySelector('.ms-original')?.textContent).toBe('仮のタイトル');
    expect(soon.querySelector('.ms-original')?.getAttribute('lang')).toBe('ja');
    expect([...soon.querySelectorAll('.ms-dates li')].map((li) => li.textContent)).toEqual([
      '일본 2026.12.01',
      '한국 예상 2027.06.01',
    ]);

    // The volume heads: the banner whole, or the empty plate; the span; the volume's original.
    const heads = [...main.querySelectorAll<HTMLElement>('.ms-volume-head')];
    expect(heads[0].querySelector('.ms-banner img')?.getAttribute('src')).toBe(
      '/images/stories/main-volume/test-vol-1.webp',
    );
    expect(heads[1].querySelector('.ms-banner img')).toBeNull();
    expect(heads[1].querySelector('.ms-banner')?.textContent).toBe('');
    expect(heads.map((head) => head.querySelector('.ms-span')?.textContent)).toEqual([
      '한국 2025.02.01 ~ 03.01',
      '한국 2026.11.01 ~ 11.15',
      '일본 2026.12.01',
    ]);
    expect(heads[2].querySelector('.ms-original')?.textContent).toBe('Ex. 未来編');
  });

  it('has a jump row of 부 and 최신 장으로, each marking where it lands', async () => {
    stubFetch('admin', () => Response.json(STORY));
    const router = openPage();
    const jumps = await screen.findByRole('navigation', { name: '바로 가기' });
    expect(
      within(jumps)
        .getAllByRole('link')
        .map((link) => link.textContent),
    ).toEqual(['1부', '2부', '최신 장으로']);

    fireEvent.click(within(jumps).getByRole('link', { name: '2부' }));
    await waitFor(() => expect(document.getElementById('p2')?.dataset.landed).toBeDefined());
    expect(router.state.location.hash).toBe('#p2');
    expect(scrolled).toHaveBeenCalled();

    // The latest chapter whose date has come: 2부 Ex. 미래 편 1장, out in Japan on 12.01.
    fireEvent.click(within(jumps).getByRole('link', { name: '최신 장으로' }));
    await waitFor(() =>
      expect(document.getElementById('p2-Ex.-미래-편-c1')?.dataset.landed).toBeDefined(),
    );
    expect(document.getElementById('p2')?.dataset.landed).toBeUndefined();
  });

  it('lands on the chapter an address names, a half-less one on its 전반', async () => {
    stubFetch('admin', () => Response.json(STORY));
    openPage(`/stories/main#${encodeURIComponent('p2-Vol.1-가짜-편-c1')}`);
    await waitFor(() =>
      expect(document.getElementById('p2-Vol.1-가짜-편-c1-first')?.dataset.landed).toBeDefined(),
    );
    expect(document.querySelectorAll('[data-landed]')).toHaveLength(1);
  });

  it('says so when nothing is entered', async () => {
    stubFetch('admin', () => Response.json({ parts: [] }));
    openPage();
    expect(await screen.findByText('아직 기록한 메인 스토리가 없습니다.')).toBeTruthy();
    expect(screen.queryByRole('navigation', { name: '바로 가기' })).toBeNull();
  });

  it('shows a load error with 다시 불러오기', async () => {
    let fail = true;
    stubFetch('admin', () => (fail ? new Response(null, { status: 500 }) : Response.json(STORY)));
    openPage();
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe(
      '메인 스토리를 불러오지 못했습니다. 잠시 뒤 다시 시도해 주세요.',
    );
    fail = false;
    fireEvent.click(screen.getByRole('button', { name: '다시 불러오기' }));
    expect(await screen.findByRole('heading', { level: 2, name: '1부' })).toBeTruthy();
  });
});
