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

/** Made-up volumes: 1부 with a banner and a picture, 2부 with a split 장 and a Japan-only one. */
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
              episodes: { from: 1, to: 8 },
              pictureUrl: '/images/test-first.webp',
              events: [{ eventId: 9001, name: '가짜 이벤트' }],
            }),
            chapter({
              half: 'second',
              kr: at('2026-11-15'),
              jp: at('2026-05-15'),
              events: [{ eventId: 9001, name: '가짜 이벤트' }],
            }),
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

const blocks = () => [...document.querySelectorAll<HTMLElement>('.ms-chapter')];
const rows = () => [...document.querySelectorAll<HTMLElement>('.ms-row')];
const dates = (row: Element) =>
  [...row.querySelectorAll('.ms-dates li')].map((li) => li.textContent);

describe('메인 스토리 /stories/main open in beta (plan 2026-12-28 6.1)', () => {
  it.each(['guest', 'member', 'admin'] as const)(
    'shows the page to a %s, the menu item with its beta tag',
    async (viewer) => {
      stubFetch(viewer, () => Response.json(STORY));
      openPage();
      await screen.findByRole('heading', { level: 2, name: '2부' });
      expect(screen.queryByText('이 화면은 준비 중입니다.')).toBeNull();
      // "{이름}, beta" (direction.md 86.3).
      expect(screen.getAllByRole('link', { name: '메인 스토리, beta' }).length).toBeGreaterThan(0);
    },
  );
});

describe('메인 스토리 (direction.md 91, 91.4)', () => {
  it('shows one 부 under the tabs, its volumes and 장 blocks in the order sent, art only where there is some', async () => {
    stubFetch('admin', () => Response.json(STORY));
    openPage('/stories/main?part=1');
    const main = screen.getByRole('main');
    expect(within(main).getByRole('heading', { level: 1 }).textContent).toBe('메인 스토리');
    await within(main).findByRole('heading', { level: 2, name: '1부' });
    // Only the chosen 부; its h2 is for screen readers.
    expect(within(main).getAllByRole('heading', { level: 2 })).toHaveLength(1);
    expect(within(main).getByRole('heading', { level: 2 }).className).toBe('visually-hidden');
    expect(
      within(main)
        .getAllByRole('heading', { level: 3 })
        .map((h) => h.textContent),
    ).toEqual(['Vol.1 시험 편']);
    expect(blocks().map((block) => block.id)).toEqual([
      'p1-Vol.1-시험-편-c1',
      'p1-Vol.1-시험-편-c2',
    ]);
    const [first, second] = rows();
    expect(first.querySelector('.ms-head')?.textContent).toBe('1장 “첫 장의 제목”');
    expect(dates(first)).toEqual(['한국 2025.02.01', '일본 2024.08.01']);
    expect(first.className).toBe('ms-row has-art');
    expect(first.querySelector('.ms-art img')?.getAttribute('src')).toBe('/images/test-c1.webp');
    // No picture: no box at all (91.4).
    expect(second.className).toBe('ms-row');
    expect(second.querySelector('.ms-art')).toBeNull();

    // The volume head: the banner whole and the span.
    const head = main.querySelector('.ms-volume-head') as HTMLElement;
    expect(head.querySelector('.ms-banner img')?.getAttribute('src')).toBe(
      '/images/stories/main-volume/test-vol-1.webp',
    );
    expect(head.querySelector('.ms-span')?.textContent).toBe('한국 2025.02.01 ~ 03.01');
  });

  it('writes a split 장 once, then a row per half with its picture, episodes and dates', async () => {
    stubFetch('admin', () => Response.json(STORY));
    openPage('/stories/main?part=2');
    await screen.findByRole('heading', { level: 2, name: '2부' });
    expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual([
      'Vol.1 가짜 편',
      'Ex. 미래 편',
    ]);
    const [split, soon] = blocks();
    // The head line once, the event link right under it, then the halves.
    expect(split.querySelectorAll('.ms-head')).toHaveLength(1);
    expect(split.querySelector('.ms-head')?.textContent).toBe('1장');
    const event = within(split).getByRole('link', { name: '이벤트 스토리 · 가짜 이벤트' });
    expect(event.getAttribute('href')).toBe('/stories/events/9001');
    expect(event.getAttribute('title')).toBe('이벤트 스토리 · 가짜 이벤트');
    const halves = [...split.querySelectorAll<HTMLElement>('.ms-row')];
    expect(halves.map((row) => row.id)).toEqual([
      'p2-Vol.1-가짜-편-c1-first',
      'p2-Vol.1-가짜-편-c1-second',
    ]);
    // With episodes 「전반 1~8화」; while they are not known the half alone.
    expect(halves.map((row) => row.querySelector('.ms-half-line')?.textContent)).toEqual([
      '전반 1~8화',
      '후반',
    ]);
    expect(halves.map((row) => row.querySelector('.ms-art img')?.getAttribute('src'))).toEqual([
      '/images/test-first.webp',
      undefined,
    ]);
    expect(dates(halves[1])).toEqual(['한국 2026.11.15', '일본 2026.05.15']);

    // Japan only: 예정 on the head line, the original, then 「한국 예상」 before the Japanese date.
    const head = soon.querySelector('.ms-head') as HTMLElement;
    expect(head.textContent).toBe('1장 예정 “임시 제목”');
    expect(within(head).getByText('예정')).toBeTruthy();
    expect(soon.querySelector('.ms-original')?.textContent).toBe('仮のタイトル');
    expect(soon.querySelector('.ms-original')?.getAttribute('lang')).toBe('ja');
    expect(dates(soon)).toEqual(['한국 예상 2027.06.01', '일본 2026.12.01']);
    expect(soon.querySelector('.ms-dates .is-jp')?.textContent).toBe('일본 2026.12.01');
    const head2 = document.querySelectorAll<HTMLElement>('.ms-volume-head')[1];
    expect(head2.querySelector('.ms-original')?.textContent).toBe('Ex. 未来編');
    // No 「비공식」 anywhere (91.4).
    expect(document.querySelector('.ms')?.textContent).not.toContain('비공식');
  });

  it("opens the newest chapter's 부, keeps the tab in the address, and a press drops the hash and its mark", async () => {
    stubFetch('admin', () => Response.json(STORY));
    const router = openPage();
    await screen.findByRole('heading', { level: 2, name: '2부' });
    await waitFor(() => expect(router.state.location.search).toBe('?part=2'));
    const tabs = screen.getByRole('radiogroup', { name: '부' });
    expect(
      within(tabs)
        .getAllByRole('radio')
        .map((radio) => radio.closest('label')?.textContent),
    ).toEqual(['1부', '2부']);
    expect(within(tabs).getByRole('radio', { name: '2부' })).toHaveProperty('checked', true);

    act(() => {
      router.navigate(`/stories/main?part=2#${encodeURIComponent('p2-Ex.-미래-편-c1')}`);
    });
    await waitFor(() =>
      expect(document.getElementById('p2-Ex.-미래-편-c1')?.dataset.landed).toBeDefined(),
    );
    const radio = within(tabs).getByRole('radio', { name: '1부' });
    radio.focus();
    fireEvent.click(radio);
    await screen.findByRole('heading', { level: 2, name: '1부' });
    expect(router.state.location.search).toBe('?part=1');
    expect(router.state.location.hash).toBe('');
    expect(router.state.historyAction).toBe('REPLACE');
    expect(document.querySelector('[data-landed]')).toBeNull();
    // The focus stays on the tab.
    expect(document.activeElement).toBe(radio);
  });

  it("opens ?part=1 without a hash, and the newest chapter's 부 for a 부 it does not have", async () => {
    stubFetch('admin', () => Response.json(STORY));
    openPage('/stories/main?part=1');
    expect(await screen.findByRole('heading', { level: 2, name: '1부' })).toBeTruthy();
    cleanup();
    stubFetch('admin', () => Response.json(STORY));
    const router = openPage('/stories/main?part=3');
    expect(await screen.findByRole('heading', { level: 2, name: '2부' })).toBeTruthy();
    await waitFor(() => expect(router.state.location.search).toBe('?part=2'));
  });

  it('opens the 부 of the chapter an address names over ?part=, marking and focusing it', async () => {
    stubFetch('admin', () => Response.json(STORY));
    const router = openPage(
      `/stories/main?part=1#${encodeURIComponent('p2-Vol.1-가짜-편-c1-second')}`,
    );
    await waitFor(() =>
      expect(document.getElementById('p2-Vol.1-가짜-편-c1-second')?.dataset.landed).toBeDefined(),
    );
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('2부');
    const row = document.getElementById('p2-Vol.1-가짜-편-c1-second') as HTMLElement;
    await waitFor(() => expect(document.activeElement).toBe(row));
    expect(row.tabIndex).toBe(-1);
    expect(focused).toHaveBeenLastCalledWith({ preventScroll: true });
    expect(document.querySelectorAll('[data-landed]')).toHaveLength(1);
    // The address names the 부 shown, the hash kept.
    await waitFor(() => expect(router.state.location.search).toBe('?part=2'));
    expect(router.state.location.hash).toBe(`#${encodeURIComponent('p2-Vol.1-가짜-편-c1-second')}`);
  });

  it("lands on the 장's block for a chapter linked without its half (an event's link)", async () => {
    stubFetch('admin', () => Response.json(STORY));
    openPage(`/stories/main#${encodeURIComponent('p2-Vol.1-가짜-편-c1')}`);
    await waitFor(() =>
      expect(document.getElementById('p2-Vol.1-가짜-편-c1')?.dataset.landed).toBeDefined(),
    );
    expect(document.getElementById('p2-Vol.1-가짜-편-c1')?.className).toBe('ms-chapter');
    expect(document.querySelectorAll('[data-landed]')).toHaveLength(1);
    expect(scrolled).toHaveBeenCalledTimes(1);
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
    let [block] = blocks();
    expect(block.querySelector('.ms-name')?.textContent).toBe('프롤로그');
    expect(block.querySelector('.ms-title')).toBeNull();
    expect(block.id).toBe('p2-프롤로그-c0');
    expect(screen.getAllByText(/프롤로그/)).toHaveLength(2);
    cleanup();

    stubFetch('admin', () => Response.json(prologue('다른 제목')));
    openPage();
    await screen.findByRole('heading', { level: 3, name: '프롤로그' });
    [block] = blocks();
    expect(block.querySelector('.ms-name')?.textContent).toBe('프롤로그');
    expect(block.querySelector('.ms-title')?.textContent).toBe('“다른 제목”');
    cleanup();

    // No title at all: the number line still reads 「프롤로그」, nothing under it.
    stubFetch('admin', () => Response.json(prologue()));
    openPage();
    await screen.findByRole('heading', { level: 3, name: '프롤로그' });
    [block] = blocks();
    expect(block.querySelector('.ms-name')?.textContent).toBe('프롤로그');
    expect(block.querySelector('.ms-title')).toBeNull();
  });

  it('draws no plate for a volume with no banner', async () => {
    stubFetch('admin', () => Response.json(STORY));
    openPage('/stories/main?part=2');
    const head = await screen.findByRole('heading', { level: 3, name: 'Vol.1 가짜 편' });
    expect(head.closest('.ms-volume-head')?.querySelector('.ms-banner')).toBeNull();
    expect(document.querySelectorAll('.ms-banner')).toHaveLength(0);
  });

  it('shows the plate for a linked banner while it loads and when it fails (91.3)', async () => {
    stubFetch('admin', () => Response.json(STORY));
    openPage('/stories/main?part=1');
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

  it('keeps the room of a chapter picture that fails to load, as the plate (91.3)', async () => {
    stubFetch('admin', () => Response.json(STORY));
    openPage('/stories/main?part=1');
    await screen.findByRole('heading', { level: 2, name: '1부' });
    const [first] = rows();
    fireEvent.error(first.querySelector('.ms-art img') as HTMLImageElement);
    // Nothing under it moves: the box stays, with the plate and no picture.
    expect(first.className).toBe('ms-row has-art');
    expect(first.querySelector('.ms-art')?.className).toBe('ms-art is-plate');
    expect(first.querySelector('.ms-art img')).toBeNull();
  });

  it("writes a split 장's Japanese original only while Korea has none of it (91.1)", async () => {
    const half = (changes: Partial<StoryChapter>) =>
      chapter({ chapterTitle: '한국 제목', chapterTitleOriginal: '日本の題', ...changes });
    const page = (second: Partial<StoryChapter>): MainStory => ({
      parts: [
        {
          part: 1,
          volumes: [
            {
              volume: 'Vol.1 시험 편',
              chapters: [
                half({ half: 'first', kr: null, jp: at('2024-08-01') }),
                half({ half: 'second', ...second }),
              ],
            },
          ],
        },
      ],
    });
    // Both halves only in Japan: the Japanese original under the title.
    stubFetch('admin', () => Response.json(page({ kr: null, jp: at('2024-09-01') })));
    openPage();
    await screen.findByRole('heading', { level: 2, name: '1부' });
    expect(document.querySelector('.ms-original')?.textContent).toBe('日本の題');
    cleanup();
    // The 전반 out in Korea, the 후반 only in Japan: the Korean title alone.
    stubFetch('admin', () =>
      Response.json({
        parts: [
          {
            part: 1,
            volumes: [
              {
                volume: 'Vol.1 시험 편',
                chapters: [
                  half({ half: 'first' }),
                  half({ half: 'second', kr: null, jp: at('2024-09-01') }),
                ],
              },
            ],
          },
        ],
      }),
    );
    openPage();
    await screen.findByRole('heading', { level: 2, name: '1부' });
    expect(document.querySelector('.ms-head')?.textContent).toBe('1장 “한국 제목”');
    expect(document.querySelector('.ms-original')).toBeNull();
  });

  it('goes to the chapter of the other 부 on Back, even while scrolled', async () => {
    stubFetch('admin', () => Response.json(STORY));
    const router = openPage(`/stories/main#${encodeURIComponent('p2-Ex.-미래-편-c1')}`);
    await waitFor(() => expect(document.activeElement?.id).toBe('p2-Ex.-미래-편-c1'));
    await act(() => router.navigate(`/stories/main#${encodeURIComponent('p1-Vol.1-시험-편-c2')}`));
    await waitFor(() => expect(document.activeElement?.id).toBe('p1-Vol.1-시험-편-c2'));
    expect(scrolled).toHaveBeenCalledTimes(2);
    Object.defineProperty(window, 'scrollY', { configurable: true, value: 1200 });
    await act(() => router.navigate(-1));
    await waitFor(() => expect(document.activeElement?.id).toBe('p2-Ex.-미래-편-c1'));
    expect(scrolled).toHaveBeenCalledTimes(3);
    expect(document.getElementById('p2-Ex.-미래-편-c1')?.dataset.landed).toBeDefined();
    Object.defineProperty(window, 'scrollY', { configurable: true, value: 0 });
  });

  it('goes back to the top and the h1 when its menu item is pressed further down', async () => {
    stubFetch('admin', () => Response.json(STORY));
    const router = openPage(`/stories/main#${encodeURIComponent('p2-Ex.-미래-편-c1')}`);
    await waitFor(() => expect(document.activeElement?.id).toBe('p2-Ex.-미래-편-c1'));
    const top = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    await act(() => router.navigate('/stories/main'));
    expect(top).toHaveBeenCalledWith(0, 0);
    expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1 }));
    expect(document.querySelector('[data-landed]')).toBeNull();
  });

  it('keeps the place it is brought back to, not jumping to the hash again', async () => {
    stubFetch('admin', () => Response.json(STORY));
    const router = openPage(`/stories/main#${encodeURIComponent('p2-Ex.-미래-편-c1')}`);
    await waitFor(() => expect(document.activeElement?.id).toBe('p2-Ex.-미래-편-c1'));
    expect(scrolled).toHaveBeenCalledTimes(1);
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    // The page was left 1200px down, and back (POP) puts it there again (useScrollPlace).
    Object.defineProperty(window, 'scrollY', { configurable: true, value: 1200 });
    await act(() => router.navigate('/stories/events/9001'));
    await act(() => router.navigate(-1));
    await screen.findByRole('heading', { level: 2, name: '2부' });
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

  it('says so when nothing is entered', async () => {
    stubFetch('admin', () => Response.json({ parts: [] }));
    openPage();
    expect(await screen.findByText('아직 기록한 메인 스토리가 없습니다.')).toBeTruthy();
    expect(screen.queryByRole('radiogroup')).toBeNull();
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
    expect(await screen.findByRole('heading', { level: 2, name: '2부' })).toBeTruthy();
  });
});
