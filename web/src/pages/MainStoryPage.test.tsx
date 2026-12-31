import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App, routes } from '../App';
import type { MainStory } from '../api';
import type { StoryChapter } from '../mainStory';
import { member, notLoggedIn, openAt, settle } from '../testing/fakeServer';

const at = (day: string) => ({ startsAt: `${day}T02:00:00Z` });

function chapter(changes: Partial<StoryChapter> = {}): StoryChapter {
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
const realFocus = HTMLElement.prototype.focus;
/** Each focus call's options, the call itself kept. */
const focused = vi.fn(function (this: HTMLElement, options?: FocusOptions) {
  realFocus.call(this, options);
});

beforeEach(() => {
  scrolled.mockClear();
  Element.prototype.scrollIntoView = scrolled;
  focused.mockClear();
  HTMLElement.prototype.focus = focused;
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-28T00:00:00Z') });
});

afterEach(() => {
  HTMLElement.prototype.focus = realFocus;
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

describe('메인 스토리 /stories/main open in beta (plan 2026-12-28 6.1)', () => {
  it.each(['guest', 'member', 'admin'] as const)(
    'shows the page to a %s, the menu item with its beta tag',
    async (viewer) => {
      stubFetch(viewer, () => Response.json(STORY));
      openPage();
      await screen.findByRole('heading', { level: 2, name: '1부' });
      expect(screen.queryByText('이 화면은 준비 중입니다.')).toBeNull();
      // "{이름}, beta" (direction.md 86.3).
      expect(screen.getAllByRole('link', { name: '메인 스토리, beta' }).length).toBeGreaterThan(0);
    },
  );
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

    // The volume heads: the banner whole, or nothing without one; the span; the volume's original.
    const heads = [...main.querySelectorAll<HTMLElement>('.ms-volume-head')];
    expect(heads[0].querySelector('.ms-banner img')?.getAttribute('src')).toBe(
      '/images/stories/main-volume/test-vol-1.webp',
    );
    expect(heads[1].querySelector('.ms-banner')).toBeNull();
    expect(heads.map((head) => head.querySelector('.ms-span')?.textContent)).toEqual([
      '한국 2025.02.01 ~ 03.01',
      '한국 2026.11.01 ~ 11.15',
      '일본 2026.12.01',
    ]);
    expect(heads[2].querySelector('.ms-original')?.textContent).toBe('Ex. 未来編');
  });

  it('has a jump row of 부 and 최신 장으로, each marking and focusing where it lands', async () => {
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
    // Tab and a screen reader go on from the landed item, and its focus scrolls nothing again.
    const part = document.getElementById('p2') as HTMLElement;
    await waitFor(() => expect(document.activeElement).toBe(part));
    expect(part.tabIndex).toBe(-1);
    expect(scrolled).toHaveBeenCalledTimes(1);
    expect(focused).toHaveBeenLastCalledWith({ preventScroll: true });

    // The latest chapter whose date has come: 2부 Ex. 미래 편 1장, out in Japan on 12.01.
    fireEvent.click(within(jumps).getByRole('link', { name: '최신 장으로' }));
    await waitFor(() =>
      expect(document.getElementById('p2-Ex.-미래-편-c1')?.dataset.landed).toBeDefined(),
    );
    expect(document.getElementById('p2')?.dataset.landed).toBeUndefined();
    const row = document.getElementById('p2-Ex.-미래-편-c1') as HTMLElement;
    await waitFor(() => expect(document.activeElement).toBe(row));
    expect(row.tabIndex).toBe(-1);
    expect(scrolled).toHaveBeenCalledTimes(2);
  });

  it('lands on the chapter an address names, a half-less one on its 전반', async () => {
    stubFetch('admin', () => Response.json(STORY));
    openPage(`/stories/main#${encodeURIComponent('p2-Vol.1-가짜-편-c1')}`);
    await waitFor(() =>
      expect(document.getElementById('p2-Vol.1-가짜-편-c1-first')?.dataset.landed).toBeDefined(),
    );
    expect(document.querySelectorAll('[data-landed]')).toHaveLength(1);
  });

  it('marks a Japanese date no official notice gives, with one note under the jump row', async () => {
    const marked: MainStory = {
      parts: [
        {
          part: 1,
          volumes: [
            {
              volume: 'Vol.1 시험 편',
              chapters: [chapter({ jpDateUnofficial: true }), chapter({ chapter: 2 })],
            },
            {
              volume: 'Ex. 일본 편',
              chapters: [
                chapter({ kr: null, jp: at('2024-10-01') }),
                chapter({ chapter: 2, kr: null, jp: at('2024-11-01'), jpDateUnofficial: true }),
              ],
            },
          ],
        },
      ],
    };
    stubFetch('admin', () => Response.json(marked));
    openPage();
    await screen.findByRole('heading', { level: 2, name: '1부' });
    const [first, second] = rows();
    const jp = [...first.querySelectorAll('.ms-dates li')][1] as HTMLElement;
    // The tag reads 「비공식 날짜」: its hidden 「 날짜」 is inside it (91.2).
    expect(jp.textContent).toBe('일본 2024.08.01비공식 날짜');
    const tag = jp.querySelector('.plate-tag') as HTMLElement;
    expect(tag.className).toBe('plate-tag is-muted is-soft is-s is-plain');
    expect(tag.getAttribute('aria-hidden')).toBeNull();
    expect(tag.querySelector('.visually-hidden')?.textContent).toBe(' 날짜');
    expect(second.querySelector('.plate-tag')).toBeNull();
    // A Japanese span with an unofficial end has the tag; the Korean span does not.
    const spans = [...document.querySelectorAll<HTMLElement>('.ms-span')];
    expect(spans.map((each) => each.textContent)).toEqual([
      '한국 2025.02.01',
      '일본 2024.10.01 ~ 11.01비공식 날짜',
    ]);
    const note = document.querySelector('.ms-unofficial-note') as HTMLElement;
    expect(note.textContent).toBe('비공식 날짜공식 공지에 없는 일본 날짜예요.');
    expect(note.previousElementSibling?.className).toBe('ms-jumps');
    expect(document.querySelectorAll('.ms-unofficial-note')).toHaveLength(1);
  });

  it('writes a prologue as its volume head and 「프롤로그」 where a number goes, no title that repeats it (91.2, 91.3)', async () => {
    const prologue = (title?: string): MainStory => ({
      parts: [
        {
          part: 2,
          volumes: [
            { volume: '프롤로그', chapters: [chapter({ chapter: 0, chapterTitle: title })] },
          ],
        },
      ],
    });
    stubFetch('admin', () => Response.json(prologue('프롤로그')));
    openPage();
    await screen.findByRole('heading', { level: 3, name: '프롤로그' });
    let [row] = rows();
    expect(row.querySelector('.ms-name')?.textContent).toBe('프롤로그');
    expect(row.querySelector('.ms-title')).toBeNull();
    expect(row.id).toBe('p2-프롤로그-c0');
    expect(screen.getAllByText(/프롤로그/)).toHaveLength(2);
    cleanup();

    stubFetch('admin', () => Response.json(prologue('다른 제목')));
    openPage();
    await screen.findByRole('heading', { level: 3, name: '프롤로그' });
    [row] = rows();
    expect(row.querySelector('.ms-name')?.textContent).toBe('프롤로그');
    expect(row.querySelector('.ms-title')?.textContent).toBe('“다른 제목”');
    cleanup();

    // No title at all: the number line still reads 「프롤로그」, nothing under it.
    stubFetch('admin', () => Response.json(prologue()));
    openPage();
    await screen.findByRole('heading', { level: 3, name: '프롤로그' });
    [row] = rows();
    expect(row.querySelector('.ms-name')?.textContent).toBe('프롤로그');
    expect(row.querySelector('.ms-title')).toBeNull();
  });

  it('draws no plate for a volume with no banner, its rows still there to land on', async () => {
    stubFetch('admin', () => Response.json(STORY));
    openPage(`/stories/main#${encodeURIComponent('p2-Vol.1-가짜-편-c1-second')}`);
    const head = await screen.findByRole('heading', { level: 3, name: 'Vol.1 가짜 편' });
    expect(head.closest('.ms-volume-head')?.querySelector('.ms-banner')).toBeNull();
    // The one banner box is the linked volume's.
    expect(document.querySelectorAll('.ms-banner')).toHaveLength(1);
    await waitFor(() =>
      expect(document.getElementById('p2-Vol.1-가짜-편-c1-second')?.dataset.landed).toBeDefined(),
    );
  });

  it('shows the plate for a linked banner while it loads and when it fails (91.3)', async () => {
    stubFetch('admin', () => Response.json(STORY));
    openPage();
    const head = await screen.findByRole('heading', { level: 3, name: 'Vol.1 시험 편' });
    const box = head.closest('.ms-volume-head') as HTMLElement;
    const img = box.querySelector('.ms-banner img') as HTMLImageElement;
    expect(box.querySelector('.ms-banner')?.className).toBe('ms-banner is-plate');
    fireEvent.load(img);
    expect(box.querySelector('.ms-banner')?.className).toBe('ms-banner');
    fireEvent.error(img);
    expect(box.querySelector('.ms-banner')?.className).toBe('ms-banner is-plate');
    expect(box.querySelector('.ms-banner img')).toBeNull();
  });

  it('reads 「프롤로그」 on each prologue row, lands on it from a home link (91.3)', async () => {
    const prologue = (part: number) => ({
      part,
      volumes: [
        { volume: '프롤로그', chapters: [chapter({ chapter: 0, chapterTitle: '프롤로그' })] },
      ],
    });
    stubFetch('admin', () => Response.json({ parts: [prologue(1), prologue(2)] }));
    // The home's link to a chapter (mainStoryHref).
    openPage(`/stories/main#${encodeURIComponent('p2-프롤로그-c0')}`);
    await screen.findByRole('heading', { level: 2, name: '2부' });
    expect(rows().map((row) => row.querySelector('.ms-name')?.textContent)).toEqual([
      '프롤로그',
      '프롤로그',
    ]);
    expect(rows().map((row) => row.querySelector('.ms-title'))).toEqual([null, null]);
    await waitFor(() =>
      expect(document.getElementById('p2-프롤로그-c0')?.dataset.landed).toBeDefined(),
    );
  });

  it('goes back to the top and the h1 when its menu item is pressed further down', async () => {
    stubFetch('admin', () => Response.json(STORY));
    const router = openPage(`/stories/main#p2`);
    await waitFor(() => expect(document.activeElement?.id).toBe('p2'));
    const top = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    await act(() => router.navigate('/stories/main'));
    expect(top).toHaveBeenCalledWith(0, 0);
    expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1 }));
    expect(document.querySelector('[data-landed]')).toBeNull();
  });

  it('keeps the place it is brought back to, not jumping to the hash again', async () => {
    stubFetch('admin', () => Response.json(STORY));
    const router = openPage(`/stories/main#p2`);
    await waitFor(() => expect(document.activeElement?.id).toBe('p2'));
    expect(scrolled).toHaveBeenCalledTimes(1);
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    // The page was left 1200px down, and back (POP) puts it there again (useScrollPlace).
    Object.defineProperty(window, 'scrollY', { configurable: true, value: 1200 });
    await act(() => router.navigate('/stories/events/9001'));
    await act(() => router.navigate(-1));
    await screen.findByRole('heading', { level: 2, name: '1부' });
    await act(() => settle());
    expect(scrolled).toHaveBeenCalledTimes(1);
    Object.defineProperty(window, 'scrollY', { configurable: true, value: 0 });
  });

  it('writes a long volume name one size smaller, the whole name in its title (91.2, rules 6)', async () => {
    const long = 'Vol.9 한 줄에 다 들어가지 않을 만큼 아주 길게 지은 가짜 이름의 시험 편';
    const real = 'Vol.6 흘러간 시간들의 오라토리오 편';
    stubFetch('admin', () =>
      Response.json({
        parts: [
          {
            part: 1,
            volumes: [
              { volume: long, chapters: [chapter()] },
              { volume: real, chapters: [chapter()] },
            ],
          },
        ],
      }),
    );
    openPage();
    const head = await screen.findByRole('heading', { level: 3, name: long });
    expect(head.className).toBe('is-long');
    expect(head.getAttribute('title')).toBe(long);
    // The longest real name keeps the full size.
    expect(screen.getByRole('heading', { level: 3, name: real }).className).toBe('');
  });

  it('has no note when every date is official', async () => {
    stubFetch('admin', () => Response.json(STORY));
    openPage();
    await screen.findByRole('heading', { level: 2, name: '1부' });
    expect(document.querySelector('.ms-unofficial-note')).toBeNull();
    expect(screen.queryByText('비공식')).toBeNull();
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
