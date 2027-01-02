import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import type { EventDetail, EventItem } from '../api';
import {
  type ChallengeGuide,
  GUIDE_VIDEOS,
  type GuideSourceVideo,
  OFFICIAL_VIDEOS,
} from '../eventVideos';
import { GUIDES } from '../guides';
import {
  clearCsrfCookie,
  member,
  notLoggedIn,
  openAt,
  problem,
  setCsrfCookie,
} from '../testing/fakeServer';
import { forgetEntryState } from '../useScrollPlace';
import { EventMainStoryLinks } from './EventPage';

// 이벤트 스토리 on screen (direction.md 90.1–90.3, 90.5), with made-up events and students.

type Answer = () => Response | Promise<Response>;

function stubFetch(answers: Record<string, Answer>) {
  const all: Record<string, Answer> = {
    '/api/v1/me': notLoggedIn,
    '/api/v1/forecast': () => Response.json({ items: [] }),
    ...answers,
  };
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const answer = all[String(input)];
    if (!answer) throw new TypeError(`Unexpected fetch: ${String(input)}`);
    return answer();
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

const span = (startsAt: string, endsAt: string | null = null) => ({ startsAt, endsAt });

const RUNNING: EventItem = {
  eventId: 801,
  name: '가짜 축제 ~첫눈의 약속~',
  runs: [{ runType: 'first', global: span('2026-12-03T02:00:00Z', '2026-12-17T02:00:00Z') }],
  bannerUrl: '/images/events/banner/801.webp',
};
const JAPAN_ONLY: EventItem = {
  eventId: 802,
  name: '가짜 원정',
  runs: [{ runType: 'first', global: null, jp: span('2026-10-01T02:00:00Z') }],
};
const PERMANENT: EventItem = {
  eventId: 803,
  name: '가짜 상설',
  runs: [
    { runType: 'first', global: span('2025-03-01T02:00:00Z', '2025-03-15T02:00:00Z') },
    { runType: 'permanent', global: span('2026-11-01T02:00:00Z') },
  ],
};
const PAST = (index: number): EventItem => ({
  eventId: 700 + index,
  name: `지난 가짜 이벤트 ${index}`,
  runs: [
    {
      runType: index % 2 === 1 ? 'rerun' : 'first',
      global: span(
        `2025-02-${String(index).padStart(2, '0')}T02:00:00Z`,
        `2025-02-${String(index + 1).padStart(2, '0')}T01:00:00Z`,
      ),
    },
  ],
});

// The video lists as entered, kept aside: these made-up events show none (EventVideos.test.tsx does).
const entered = { official: [...OFFICIAL_VIDEOS], guides: [...GUIDE_VIDEOS] };

beforeEach(() => {
  forgetEntryState();
  OFFICIAL_VIDEOS.length = 0;
  GUIDE_VIDEOS.length = 0;
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-10T03:00:00Z'));
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  OFFICIAL_VIDEOS.splice(0, Infinity, ...entered.official);
  GUIDE_VIDEOS.splice(0, Infinity, ...entered.guides);
  openAt('/');
});

const section = (name: string) => screen.getByRole('region', { name });
const cards = (name: string) => within(section(name)).getAllByRole('listitem');

describe('the list (90.1)', () => {
  it('shows its title with the beta tag, and the cards in three sections', async () => {
    openAt('/stories/events');
    const events = [
      RUNNING,
      JAPAN_ONLY,
      PERMANENT,
      ...Array.from({ length: 13 }, (_, i) => PAST(i + 1)),
    ];
    stubFetch({ '/api/v1/events': () => Response.json({ events }) });
    render(<App />);

    const main = screen.getByRole('main');
    const h1 = await within(main).findByRole('heading', { level: 1, name: '이벤트 스토리' });
    expect(h1.nextElementSibling?.textContent).toBe('beta');
    expect(document.title).toBe('이벤트 스토리 · 몰루 아카이브');
    await screen.findByRole('region', { name: '진행 중' });
    expect(
      within(main)
        .getAllByRole('heading', { level: 2 })
        .map((h) => h.textContent),
    ).toEqual(['진행 중', '예정', '지난 이벤트']);

    // The lone running card keeps its layout: its name on two lines, a link to its page, no date.
    const now = cards('진행 중');
    expect(now).toHaveLength(1);
    expect(section('진행 중').querySelector('.ev-grid.is-lone')).not.toBeNull();
    expect([...now[0].querySelectorAll('.ev-line')].map((line) => line.textContent)).toEqual([
      '가짜 축제',
      '~첫눈의 약속~',
    ]);
    expect(now[0].textContent).toBe('가짜 축제~첫눈의 약속~');
    expect(within(now[0]).getByRole('link').getAttribute('href')).toBe('/stories/events/801');

    // Not in Korea yet: only the 예정 tag, no Japan date; the fallback card stands in for no picture.
    const soon = cards('예정')[0];
    expect(soon.querySelector('.ev-card-text')?.textContent).toBe('가짜 원정예정');
    expect(soon.querySelector('.ev-fallback')?.getAttribute('aria-hidden')).toBe('true');

    // 지난 이벤트: 12, then 더 보기 adds the rest. No date, 복각, 예상 or 신규 on any card.
    // Permanently open: in 지난 이벤트 by its last run (2025-03), with 상시 개방.
    expect(cards('지난 이벤트')).toHaveLength(12);
    const text = (card: HTMLElement) => card.querySelector('.ev-card-text')?.textContent;
    expect(text(cards('지난 이벤트')[0])).toBe('가짜 상설상시 개방');
    expect(text(cards('지난 이벤트')[1])).toBe('지난 가짜 이벤트 13');
    const sections = [...main.querySelectorAll('.ev-section')].map((each) => each.textContent);
    for (const word of ['복각', '예상', '신규', '월', '일본'])
      expect(sections.join('')).not.toContain(word);

    // The page help names no source (90.1).
    fireEvent.click(within(main).getByRole('button', { name: '이벤트 스토리 도움말' }));
    expect(within(main).getByRole('note').textContent).toBe(
      '한국 서버 목록이 없는 재화는 일본 서버 목록에서 한국에 나온 학생만 보여 줘요.',
    );
    await act(async () => {
      fireEvent.click(within(main).getByRole('button', { name: '더 보기' }));
    });
    expect(cards('지난 이벤트')).toHaveLength(14);
    expect(within(main).queryByRole('button', { name: '더 보기' })).toBeNull();
    // The button is gone: the focus goes to the first card it brought (59.1), not to the body.
    expect(document.activeElement).toBe(within(cards('지난 이벤트')[12]).getByRole('link'));
    // The foot link is a 44px text action, to the newest preset event's simulator (92.2).
    const treasure = within(main).getByRole('link', { name: '보물찾기 시뮬레이터' });
    expect(treasure.classList.contains('text-action')).toBe(true);
    expect(treasure.getAttribute('href')).toBe('/stories/events/861/treasure');
  });

  it('shows the banner on a card, else the key art, else the name card (90.1)', async () => {
    openAt('/stories/events');
    const keyArtUrl = '/images/events/key-art/801.webp';
    const events = [
      { ...PAST(3), keyArtUrl, bannerUrl: '/images/events/banner/703.webp' },
      { ...PAST(2), keyArtUrl },
      PAST(1),
    ];
    stubFetch({ '/api/v1/events': () => Response.json({ events }) });
    render(<App />);
    await screen.findByRole('region', { name: '지난 이벤트' });
    const [both, keyArtOnly, neither] = cards('지난 이벤트');
    const picture = (card: HTMLElement) => card.querySelector('img')?.getAttribute('src');
    expect(picture(both)).toBe('/images/events/banner/703.webp');
    expect(picture(keyArtOnly)).toBe(keyArtUrl);
    expect(neither.querySelector('.ev-fallback')).not.toBeNull();
    // A banner that fails gives way to the key art.
    fireEvent.error(both.querySelector('img') as HTMLImageElement);
    expect(picture(both)).toBe(keyArtUrl);
  });

  it('frames key art standing in for a banner, at its focus; a banner wins (90.1)', async () => {
    openAt('/stories/events');
    const keyArtUrl = '/images/events/key-art/801.webp';
    const events = [
      { ...PAST(3), keyArtUrl, keyArtFocusY: 15 },
      { ...PAST(2), keyArtUrl },
      { ...PAST(1), keyArtUrl, keyArtFocusY: 15, bannerUrl: '/images/events/banner/701.webp' },
    ];
    stubFetch({ '/api/v1/events': () => Response.json({ events }) });
    render(<App />);
    await screen.findByRole('region', { name: '지난 이벤트' });
    const [focused, plain, banner] = cards('지난 이벤트').map(
      (card) => card.querySelector('.ev-art') as HTMLElement,
    );
    const focus = (art: HTMLElement) =>
      (art.querySelector('img') as HTMLImageElement).style.getPropertyValue('--ev-focus-y');
    expect(focused.className).toBe('ev-art is-keyArt is-framed');
    expect(focus(focused)).toBe('15%');
    // No focus given: the foot of the picture.
    expect(plain.className).toBe('ev-art is-keyArt is-framed');
    expect(focus(plain)).toBe('100%');
    // A real banner shows as itself, whole, with no frame.
    expect(banner.className).toBe('ev-art is-banner');
    expect(focus(banner)).toBe('');
  });

  it('says so when there are no events, and offers 다시 불러오기 on a failure', async () => {
    openAt('/stories/events');
    stubFetch({ '/api/v1/events': () => Response.json({ events: [] }) });
    render(<App />);
    expect(await screen.findByText('아직 불러온 이벤트가 없습니다.')).toBeTruthy();
    cleanup();

    openAt('/stories/events');
    let calls = 0;
    stubFetch({
      '/api/v1/events': () => {
        calls += 1;
        return calls === 1 ? problem(500) : Response.json({ events: [RUNNING] });
      },
    });
    render(<App />);
    expect((await screen.findByRole('alert')).textContent).toContain(
      '이벤트를 불러오지 못했습니다',
    );
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '다시 불러오기' }));
    });
    expect(await screen.findByRole('region', { name: '진행 중' })).toBeTruthy();
    // The pressed button is gone: the focus is on the h1, not the body.
    expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1 }));
  });
});

const DETAIL: EventDetail = {
  ...RUNNING,
  runs: [
    { runType: 'first', global: span('2024-03-05T02:00:00Z', '2024-03-19T02:00:00Z') },
    { runType: 'rerun', global: span('2026-12-03T02:00:00Z', '2026-12-17T02:00:00Z') },
  ],
  currencies: [
    {
      itemId: 10,
      order: 1,
      name: null,
      region: 'jp',
      list: 'rerun',
      students: [
        { studentId: 1, bonusBp: 1000 },
        { studentId: 2, bonusBp: 2000 },
      ],
    },
    { itemId: 11, order: 2, name: null, region: 'jp', list: 'rerun', students: [] },
    {
      itemId: 12,
      order: 3,
      name: '가짜 재화',
      region: 'global',
      list: 'rerun',
      students: [{ studentId: 3, bonusBp: 1250 }],
    },
  ],
  pickups: [],
  olderRuns: [],
  stages: [],
  rerunDiffers: false,
  mainStoryChapters: [],
  treasures: [],
};

const STUDENTS = {
  anyReleasedOn: false,
  students: [
    { id: 1, name: '하나' },
    { id: 2, name: '두리' },
  ],
};

describe('the event page (90.2, 90.3)', () => {
  it('keeps the key art first in the head, then the banner', async () => {
    openAt('/stories/events/801');
    const keyArtUrl = '/images/events/key-art/801.webp';
    stubFetch({
      '/api/v1/events/801': () => Response.json({ ...DETAIL, keyArtUrl }),
      '/api/v1/students': () => Response.json(STUDENTS),
    });
    render(<App />);
    await screen.findByRole('heading', { level: 1, name: '가짜 축제' });
    const picture = () => document.querySelector('.ev-head > .ev-art > img') as HTMLImageElement;
    expect(picture().getAttribute('src')).toBe(keyArtUrl);
    // The banner frame is for the list card only: the head keeps the key art whole.
    expect(picture().parentElement?.className).toBe('ev-art is-keyArt');
    fireEvent.error(picture());
    expect(picture().getAttribute('src')).toBe(RUNNING.bannerUrl);
  });

  it('links each main story chapter now 메인 스토리 is open, and none while it is 준비 중 (90.2)', async () => {
    openAt('/stories/events/801');
    const chapters = [{ part: 1, volume: 'Ex. 시험 편', chapter: 3 }];
    stubFetch({
      '/api/v1/events/801': () => Response.json({ ...DETAIL, mainStoryChapters: chapters }),
      '/api/v1/students': () => Response.json(STUDENTS),
    });
    render(<App />);
    await screen.findByRole('heading', { level: 1, name: '가짜 축제' });
    const link = screen.getByRole('link', { name: '메인 스토리 · Ex. 시험 편 3장' });
    expect(link.getAttribute('href')).toBe(
      `/stories/main#${encodeURIComponent('p1-Ex.-시험-편-c3')}`,
    );
    expect(link.getAttribute('title')).toBe('메인 스토리 · Ex. 시험 편 3장');
    cleanup();

    render(
      <MemoryRouter>
        <EventMainStoryLinks chapters={chapters} linked={false} />
      </MemoryRouter>,
    );
    expect(screen.queryByRole('link', { name: /^메인 스토리 ·/ })).toBeNull();
  });

  it('shows the head, then each currency with a bonus list and no source line', async () => {
    openAt('/stories/events/801');
    stubFetch({
      '/api/v1/events/801': () => Response.json(DETAIL),
      '/api/v1/students': () => Response.json(STUDENTS),
    });
    render(<App />);

    const main = screen.getByRole('main');
    // By name: while it loads, the page's h1 is 이벤트 스토리.
    const h1 = await within(main).findByRole('heading', { level: 1, name: '가짜 축제' });
    // The main name; the subtitle on its own line under the title row (77).
    expect(h1.textContent).toBe('가짜 축제');
    expect(h1.getAttribute('title')).toBe('가짜 축제 ~첫눈의 약속~');
    expect(main.querySelector('p.ev-line.is-sub')?.textContent).toBe('~첫눈의 약속~');
    expect(h1.nextElementSibling?.textContent).toBe('beta');
    expect(document.title).toBe('가짜 축제 ~첫눈의 약속~ · 몰루 아카이브');
    const runs = [...main.querySelectorAll('.ev-runs li')].map((li) => li.textContent);
    expect(runs).toEqual(['2024.03.05 ~ 03.19', '2026.12.03 ~ 12.17복각']);

    // One h2 per block (90.8): no pickups, so no 픽업 학생; 스테이지 keeps its h2 with one line.
    expect(
      within(main)
        .getAllByRole('heading', { level: 2 })
        .map((h) => h.textContent),
    ).toEqual(['재화 보너스 학생', '스테이지']);
    expect(main.textContent).toContain('이 이벤트의 스테이지 정보가 아직 없어요.');
    // The empty currency is not drawn; the others keep their "재화 n" by order, a tab each (90.10),
    // named by the h2, the first chosen.
    const tabs = screen.getByRole('radiogroup', { name: '재화 보너스 학생' });
    expect(
      within(tabs)
        .getAllByRole('radio')
        .map((radio) => radio.closest('label')?.textContent),
    ).toEqual(['재화 1', '가짜 재화']);
    expect(within(tabs).getByRole('radio', { name: '재화 1' })).toHaveProperty('checked', true);
    // Only the chosen currency's list, its h3 for screen readers alone.
    const h3s = () => within(main).getAllByRole('heading', { level: 3 });
    expect(h3s().map((h) => h.textContent)).toEqual(['재화 1']);
    expect(h3s()[0].classList.contains('visually-hidden')).toBe(true);
    expect(screen.queryByRole('region', { name: '가짜 재화' })).toBeNull();
    const first = screen.getByRole('region', { name: '재화 1' });
    expect(
      within(first)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual(['두리+20%', '하나+10%']);
    fireEvent.click(within(tabs).getByRole('radio', { name: '가짜 재화' }));
    expect(h3s().map((h) => h.textContent)).toEqual(['가짜 재화']);
    expect(screen.queryByRole('region', { name: '재화 1' })).toBeNull();
    const named = screen.getByRole('region', { name: '가짜 재화' });
    // A student the list lacks: "학생 {ID}".
    expect(named.textContent).toContain('학생 3+12.5%');
    // No source line and no SchaleDB name on the event page (90.1); 참고 자료 carries the credit.
    expect(main.textContent).not.toContain('SchaleDB');
    expect(main.querySelector('.ev-source')).toBeNull();
  });

  it('reloads after a failure and keeps the focus on the h1', async () => {
    openAt('/stories/events/801');
    let calls = 0;
    stubFetch({
      '/api/v1/events/801': () => {
        calls += 1;
        return calls === 1 ? problem(500) : Response.json(DETAIL);
      },
      '/api/v1/students': () => Response.json(STUDENTS),
    });
    render(<App />);
    expect((await screen.findByRole('alert')).textContent).toContain(
      '이벤트를 불러오지 못했습니다',
    );
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '다시 불러오기' }));
    });
    const h1 = await screen.findByRole('heading', { level: 1, name: '가짜 축제' });
    expect(document.activeElement).toBe(h1);
  });

  it('says so when no currency has a list', async () => {
    openAt('/stories/events/801');
    stubFetch({
      '/api/v1/events/801': () => Response.json({ ...DETAIL, currencies: [] }),
      '/api/v1/students': () => Response.json(STUDENTS),
    });
    render(<App />);
    expect(await screen.findByText('이 이벤트는 보너스 학생 정보가 없습니다.')).toBeTruthy();
  });

  it('puts no 「예상」 beside the h2 of an event with no bonus list, not even before a Korean run', async () => {
    openAt('/stories/events/801');
    stubFetch({
      '/api/v1/events/801': () =>
        Response.json({
          ...DETAIL,
          currencies: [],
          runs: [{ runType: 'first', global: null, jp: span('2026-10-01T02:00:00Z') }],
        }),
      '/api/v1/students': () => Response.json(STUDENTS),
    });
    render(<App />);
    await screen.findByText('이 이벤트는 보너스 학생 정보가 없습니다.');
    expect(document.querySelector('.ev-block-head')?.textContent).toBe('재화 보너스 학생');
  });

  it('puts the currency picture in its heading, and the square without one or once it fails', async () => {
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
    openAt('/stories/events/801');
    const pictureUrl = '/images/items/currency/10.png';
    stubFetch({
      '/api/v1/events/801': () =>
        Response.json({
          ...DETAIL,
          currencies: [{ ...DETAIL.currencies[0], pictureUrl }, DETAIL.currencies[2]],
        }),
      '/api/v1/students': () => Response.json(STUDENTS),
    });
    render(<App />);
    await screen.findByRole('heading', { level: 1, name: '가짜 축제' });
    // Two currencies: the pictures are in the tabs (90.10).
    const pictures = () => [...document.querySelectorAll('.ev-currency-tabs .ev-currency-pic')];
    expect(pictures().map((each) => each?.classList.contains('has-picture'))).toEqual([
      true,
      false,
    ]);
    expect(pictures()[0]?.getAttribute('style')).toContain(pictureUrl);
    expect(pictures()[0]?.getAttribute('aria-hidden')).toBe('true');
    // The picture adds no words: the tab's and the section's names stay the currency's.
    expect(screen.getByRole('radio', { name: '재화 1' })).toBeTruthy();
    expect(screen.getByRole('region', { name: '재화 1' })).toBeTruthy();
    // The Image is made in an effect, which can run after the heading shows: wait for it.
    await waitFor(() => expect(loaded.map((image) => image.src)).toEqual([pictureUrl]));
    act(() => {
      for (const image of loaded) image.onerror?.();
    });
    expect(pictures()[0]?.classList.contains('has-picture')).toBe(false);
  });

  it('links the 보물찾기 simulator only for an event with a preset (92.2), with no request more', async () => {
    openAt('/stories/events/801');
    const plain = stubFetch({
      '/api/v1/events/801': () => Response.json(DETAIL),
      '/api/v1/students': () => Response.json(STUDENTS),
    });
    render(<App />);
    await screen.findByRole('heading', { level: 1, name: '가짜 축제' });
    expect(screen.queryByRole('link', { name: '보물찾기 시뮬레이터' })).toBeNull();
    const asked = (mock: typeof plain) =>
      [...new Set(mock.mock.calls.map(([url]) => String(url)))].sort();
    const plainAsked = asked(plain);
    cleanup();

    openAt('/stories/events/861');
    const fetch = stubFetch({
      '/api/v1/events/861': () => Response.json({ ...DETAIL, eventId: 861 }),
      '/api/v1/students': () => Response.json(STUDENTS),
    });
    render(<App />);
    await screen.findByRole('heading', { level: 1, name: '가짜 축제' });
    const link = screen.getByRole('link', { name: '보물찾기 시뮬레이터' });
    expect(link.getAttribute('href')).toBe('/stories/events/861/treasure');
    // A white game button under the head: after the run lines, before the first currency (90.2).
    expect(link.classList.contains('ig-sub')).toBe(true);
    expect(link.classList.contains('is-small')).toBe(true);
    const main = screen.getByRole('main');
    const runs = main.querySelector('.ev-runs') as Element;
    const firstSection = main.querySelector('.ev-currency') as Element;
    expect(runs.compareDocumentPosition(link) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(
      link.compareDocumentPosition(firstSection) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    // No request more than an event without a preset makes.
    expect(asked(fetch)).toEqual(plainAsked.map((url) => url.replace('801', '861')));
  });

  it('sends an unknown event home with the not-found notice', async () => {
    openAt('/stories/events/999');
    stubFetch({
      '/api/v1/events/999': () => problem(404, 'eventNotFound'),
      '/api/v1/students': () => Response.json(STUDENTS),
      '/api/v1/home': () => problem(500),
    });
    render(<App />);
    expect(await screen.findByText('없는 주소라 홈으로 왔어요')).toBeTruthy();
    expect(window.location.pathname).toBe('/');
  });
  it('gives each rate its step tag (90.8): 1–3 soft, 4–5 solid, the number always in words', async () => {
    openAt('/stories/events/801');
    const rates = [1000, 1200, 1500, 2000, 2200, 2500, 3000, 5000, 1750, 800];
    stubFetch({
      '/api/v1/events/801': () =>
        Response.json({
          ...DETAIL,
          currencies: [
            {
              ...DETAIL.currencies[0],
              students: rates.map((bonusBp, index) => ({ studentId: 100 + index, bonusBp })),
            },
          ],
        }),
      '/api/v1/students': () => Response.json(STUDENTS),
    });
    render(<App />);
    await screen.findByRole('heading', { level: 1, name: '가짜 축제' });
    const tags = [
      ...screen.getByRole('region', { name: '재화 1' }).querySelectorAll('.ev-bonus'),
    ].map(
      (bonus) =>
        `${bonus.textContent} ${bonus.className.replace('ev-bonus ', '')} ${bonus.firstElementChild?.className}`,
    );
    expect(tags).toEqual([
      '+50% is-step-5 plate-tag is-regular is-solid is-s is-plain',
      '+30% is-step-5 plate-tag is-regular is-solid is-s is-plain',
      '+25% is-step-4 plate-tag is-regular is-solid is-s is-plain',
      '+22% is-step-3 plate-tag is-regular is-soft is-s is-plain',
      '+20% is-step-3 plate-tag is-regular is-soft is-s is-plain',
      // Another rate takes the nearest lower step, one under 10% step 1.
      '+17.5% is-step-2 plate-tag is-regular is-soft is-s is-plain',
      '+15% is-step-2 plate-tag is-regular is-soft is-s is-plain',
      '+12% is-step-1 plate-tag is-muted is-soft is-s is-plain',
      '+10% is-step-1 plate-tag is-muted is-soft is-s is-plain',
      '+8% is-step-1 plate-tag is-muted is-soft is-s is-plain',
    ]);
  });

  it('shows 픽업 학생 in the head: one panel per run when they differ, 예상 for a forecast (90.8)', async () => {
    openAt('/stories/events/801');
    stubFetch({
      '/api/v1/events/801': () =>
        Response.json({
          ...DETAIL,
          runs: [
            ...DETAIL.runs,
            { runType: 'permanent', global: null, jp: span('2027-01-01T02:00:00Z') },
          ],
          pickups: [
            {
              runType: 'first',
              state: 'confirmed',
              students: [{ id: 1, runType: 'first', isNew: true }],
            },
            {
              runType: 'rerun',
              state: 'confirmed',
              students: [
                { id: 2, runType: 'rerun', isNew: false },
                { id: 9, runType: 'rerun', isNew: false },
              ],
            },
            {
              runType: 'permanent',
              state: 'forecast',
              students: [{ id: 1, runType: 'first', isNew: true }],
            },
          ],
        }),
      '/api/v1/students': () => Response.json(STUDENTS),
    });
    render(<App />);
    const region = await screen.findByRole('region', { name: '픽업 학생' });
    // In the head, before 보너스 학생.
    expect(region.closest('.ev-head')).toBeTruthy();
    const runs = [...region.querySelectorAll('.ev-pickup-run')];
    expect(runs.map((run) => run.querySelector('.ev-pickup-line')?.textContent)).toEqual([
      '2024.03.05 ~ 03.19',
      '2026.12.03 ~ 12.17복각',
      '예상일본 서버 기준',
    ]);
    expect(runs.map((run) => run.querySelectorAll('.portrait-name').length)).toEqual([1, 2, 1]);
    // The band says the run: 신규 on the first, 복각 on the rerun; a student the list lacks is 학생 {ID}.
    expect(runs[0].textContent).toContain('신규');
    expect(runs[1].textContent).toContain('복각');
    expect(runs[1].textContent).toContain('학생 9');
    // Each portrait links to its student (68.4); not the one the list lacks.
    const links = (run: Element) =>
      [...run.querySelectorAll('.portrait')].map(
        (one) => one.querySelector('a')?.getAttribute('href') ?? null,
      );
    expect(runs.flatMap(links).filter((href) => href === null)).toHaveLength(1);
    expect(runs.flatMap(links).filter((href) => href?.startsWith('/students/'))).toHaveLength(3);
    expect(
      within(runs[1] as HTMLElement)
        .getByText('학생 9')
        .closest('.portrait')
        ?.querySelector('a'),
    ).toBeNull();
    // Without older runs of its own nothing folds, however many panels (90.8).
    expect(region.querySelector('details')).toBeNull();

    // Back from a student finds the page where it was (68.1, useScrollPlace).
    const to = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    Object.defineProperty(window, 'scrollY', { configurable: true, value: 700 });
    window.dispatchEvent(new Event('scroll'));
    fireEvent.click(region.querySelector('a.portrait-link') as HTMLElement);
    await waitFor(() => expect(window.location.pathname).toMatch(/^\/students\//));
    await act(async () => {
      window.history.back();
      await new Promise((done) => setTimeout(done, 20));
    });
    await screen.findByRole('region', { name: '픽업 학생' });
    await waitFor(() => expect(to).toHaveBeenCalledWith(0, 700));
    Object.defineProperty(window, 'scrollY', { configurable: true, value: 0 });
  });

  it('draws one panel without dates when every run has the same students, none without pickups', async () => {
    openAt('/stories/events/801');
    stubFetch({
      '/api/v1/events/801': () =>
        Response.json({
          ...DETAIL,
          pickups: [
            {
              runType: 'first',
              state: 'confirmed',
              students: [
                { id: 1, runType: 'first', isNew: true },
                { id: 2, runType: 'first', isNew: true },
              ],
            },
            {
              runType: 'rerun',
              state: 'confirmed',
              students: [
                { id: 2, runType: 'rerun', isNew: false },
                { id: 1, runType: 'rerun', isNew: false },
              ],
            },
          ],
        }),
      '/api/v1/students': () => Response.json(STUDENTS),
    });
    render(<App />);
    const region = await screen.findByRole('region', { name: '픽업 학생' });
    expect(region.querySelectorAll('.ev-pickup-run').length).toBe(1);
    expect(region.querySelector('.ev-pickup-line')).toBeNull();
  });

  // Made-up runs in the shape of event 701's older Korean runs (plan 9): oldest first, one with none.
  const OLDER = [
    {
      ...span('2022-06-21T02:00:00Z', '2022-07-05T02:00:00Z'),
      students: [{ id: 2, runType: 'first' as const, isNew: true }],
    },
    {
      ...span('2022-12-27T02:00:00Z', '2023-01-10T02:00:00Z'),
      students: [
        { id: 1, runType: 'first' as const, isNew: true },
        { id: 2, runType: 'rerun' as const, isNew: false },
      ],
    },
    { ...span('2023-05-16T02:00:00Z', '2023-05-30T02:00:00Z'), students: [] },
  ];

  it('folds the older runs under the newest: their dates in the head, 「이전 픽업 N번」, newest first (90.8, plan 9)', async () => {
    openAt('/stories/events/801');
    stubFetch({
      '/api/v1/events/801': () =>
        Response.json({
          ...DETAIL,
          runs: [DETAIL.runs[0]],
          pickups: [
            {
              runType: 'first',
              state: 'confirmed',
              students: [{ id: 1, runType: 'rerun', isNew: false }],
            },
          ],
          olderRuns: OLDER,
        }),
      '/api/v1/students': () => Response.json(STUDENTS),
    });
    render(<App />);
    const region = await screen.findByRole('region', { name: '픽업 학생' });
    // The head: one line per run, oldest first, the older ones with their dates only.
    expect(
      [...document.querySelectorAll('.ev-runs .ev-run')].map((run) => run.textContent),
    ).toEqual([
      '2022.06.21 ~ 07.05',
      '2022.12.27 ~ 2023.01.10',
      '2023.05.16 ~ 05.30',
      '2024.03.05 ~ 03.19',
    ]);
    const fold = region.querySelector('details') as HTMLDetailsElement;
    const line = (run: Element) => run.querySelector('.ev-pickup-line')?.textContent;
    // The newest run open, with its dates; the older ones in the fold, closed at first.
    const open = [...region.querySelectorAll('.ev-pickup-run')].filter(
      (run) => !fold.contains(run),
    );
    expect(open.map(line)).toEqual(['2024.03.05 ~ 03.19']);
    expect(fold.open).toBe(false);
    // Counts only the older runs with a pickup.
    expect(fold.querySelector('summary')?.textContent).toBe('이전 픽업 2번');
    const older = [...fold.querySelectorAll('.ev-pickup-run')];
    expect(older.map(line)).toEqual(['2022.12.27 ~ 2023.01.10', '2022.06.21 ~ 07.05']);
    expect(older.map((run) => run.querySelectorAll('.portrait-name').length)).toEqual([2, 1]);
  });

  it('counts the older runs in the same-students rule: one panel without dates, no fold', async () => {
    openAt('/stories/events/801');
    const one = [{ id: 1, runType: 'first' as const, isNew: true }];
    stubFetch({
      '/api/v1/events/801': () =>
        Response.json({
          ...DETAIL,
          runs: [DETAIL.runs[0]],
          pickups: [{ runType: 'first', state: 'confirmed', students: one }],
          olderRuns: [{ ...OLDER[0], students: one }, OLDER[2]],
        }),
      '/api/v1/students': () => Response.json(STUDENTS),
    });
    render(<App />);
    const region = await screen.findByRole('region', { name: '픽업 학생' });
    expect(region.querySelectorAll('.ev-pickup-run').length).toBe(1);
    expect(region.querySelector('.ev-pickup-line')).toBeNull();
    expect(region.querySelector('details')).toBeNull();
  });

  it('lists 퀘스트 rows and 챌린지 cards with their facts, the 도전과제 goal and the 챌린지 ★ (90.8)', async () => {
    openAt('/stories/events/801');
    const stage = (kind: string, number: number, name: string | null, more = {}) => ({
      stageId: (kind === 'quest' ? 100 : 200) + number,
      kind,
      mark: null,
      number,
      name,
      level: 23,
      terrain: 'outdoor',
      armorTypes: ['light'],
      seconds: 75,
      turns: null,
      starSeconds: null,
      ...more,
    });
    stubFetch({
      '/api/v1/events/801': () =>
        Response.json({
          ...DETAIL,
          stages: [
            stage('quest', 1, '가짜 퀘스트 하나'),
            stage('quest', 2, '가짜 퀘스트 둘', {
              armorTypes: ['heavy', 'light'],
              seconds: 360,
              turns: 3,
            }),
            stage('quest', 3, null),
            stage('challenge', 1, '가짜 챌린지', { seconds: null }),
            stage('challenge', 2, null, { starSeconds: 180 }),
          ],
        }),
      '/api/v1/students': () => Response.json(STUDENTS),
    });
    render(<App />);
    const region = await screen.findByRole('region', { name: '스테이지' });
    expect(
      within(region)
        .getAllByRole('heading', { level: 3 })
        .map((h) => h.textContent),
    ).toEqual(['퀘스트 3개', '챌린지 2개']);
    const rows = [...region.querySelectorAll('.ev-stage')];
    expect(rows.map((row) => row.querySelector('.ev-stage-name')?.textContent)).toEqual([
      '가짜 퀘스트 하나',
      '가짜 퀘스트 둘',
      // Taken down: the number name, muted, with no title.
      '퀘스트 3',
    ]);
    expect(rows[0].querySelector('.ev-stage-name')?.getAttribute('title')).toBe('가짜 퀘스트 하나');
    expect(rows[2].querySelector('.ev-stage-name')?.classList.contains('is-number')).toBe(true);
    expect(rows[2].querySelector('.ev-stage-name')?.hasAttribute('title')).toBe(false);
    // Read as "도전과제: 360초, 3턴", the shown 「도전과제」 hidden from the reader; no ★ on a 퀘스트.
    expect(rows[1].querySelector('.ev-facts')?.textContent).toBe(
      '레벨 Lv.23지형 야외적 방어 타입 중장적 방어 타입 경장도전과제: 도전과제\u00a0360초, 3턴',
    );
    expect(rows.some((row) => row.textContent?.includes('★'))).toBe(false);
    const cards = [...region.querySelectorAll('.ev-challenge')];
    expect(
      within(region)
        .getAllByRole('heading', { level: 4 })
        .map((h) => h.textContent),
    ).toEqual(['가짜 챌린지', '챌린지 2']);
    // A challenge without a goal shows none; without a guide no tag and no empty line (90.8).
    expect(cards[0].querySelector('.ev-goal')).toBeNull();
    expect(cards[0].textContent).not.toContain('공략');
    // The ★ time at the card head end, read as "별 조건: 180초"; none without starSeconds.
    expect(cards[0].querySelector('.ev-head-star')).toBeNull();
    const star = cards[1].querySelector('.ev-challenge-head > .ev-head-star');
    expect(star?.textContent).toBe('별 조건: ★\u00a0180초');
    expect(star?.querySelector('[aria-hidden="true"]')?.textContent).toBe('★\u00a0');
  });

  it('boxes 「Ex」 and 「필드」, names 일반 armour, and shows no armour for a stage with none (90.8)', async () => {
    openAt('/stories/events/801');
    const challenge = (stageId: number, more = {}) => ({
      stageId,
      kind: 'challenge',
      mark: null,
      number: 1,
      name: null,
      level: 23,
      terrain: 'outdoor',
      armorTypes: ['light'],
      seconds: null,
      turns: null,
      starSeconds: null,
      ...more,
    });
    stubFetch({
      '/api/v1/events/801': () =>
        Response.json({
          ...DETAIL,
          // In the order the server sends: numbers, Ex, then the field stages in file order.
          stages: [
            challenge(201, { armorTypes: ['normal', 'light'], seconds: 90 }),
            challenge(202, { number: 2, armorTypes: [] }),
            challenge(203, { mark: 'ex', number: 3, name: '가짜 엑스', starSeconds: 90 }),
            challenge(271, { mark: 'field', number: 1, name: '가짜 필드 하나' }),
            challenge(272, { mark: 'field', number: 2 }),
          ],
        }),
      '/api/v1/students': () => Response.json(STUDENTS),
    });
    render(<App />);
    const region = await screen.findByRole('region', { name: '스테이지' });
    const cards = [...region.querySelectorAll('.ev-challenge')];
    expect(cards.map((card) => card.querySelector('.ev-stage-no')?.textContent)).toEqual([
      '1',
      '2',
      'Ex',
      '필드',
      '필드',
    ]);
    expect(
      within(region)
        .getAllByRole('heading', { level: 4 })
        .map((h) => h.textContent),
    ).toEqual(['챌린지 1', '챌린지 2', '가짜 엑스', '가짜 필드 하나', '필드 2']);
    expect(cards[0].querySelector('.ev-facts')?.textContent).toBe(
      '레벨 Lv.23지형 야외적 방어 타입 일반적 방어 타입 경장도전과제: 도전과제\u00a090초',
    );
    expect(cards[1].querySelector('.ev-facts')?.textContent).not.toContain('방어 타입');
    for (const card of cards.slice(2)) expect(card.querySelector('.ev-goal')).toBeNull();
    // The Ex stage keeps its ★ time; the server sends none for a 필드 stage.
    expect(cards[2].querySelector('.ev-head-star')?.textContent).toBe('별 조건: ★\u00a090초');
    expect(cards[3].querySelector('.ev-head-star')).toBeNull();
  });

  it('says so when an event has no challenge', async () => {
    openAt('/stories/events/801');
    stubFetch({
      '/api/v1/events/801': () =>
        Response.json({
          ...DETAIL,
          stages: [
            {
              stageId: 101,
              kind: 'quest',
              mark: null,
              number: 1,
              name: '가짜 퀘스트',
              level: 1,
              terrain: 'street',
              armorTypes: ['light'],
              seconds: null,
              turns: null,
            },
          ],
        }),
      '/api/v1/students': () => Response.json(STUDENTS),
    });
    render(<App />);
    const region = await screen.findByRole('region', { name: '스테이지' });
    expect(region.textContent).toContain('챌린지 0개');
    expect(region.textContent).toContain('챌린지가 없는 이벤트예요.');
  });
});

describe('owned and not owned in the bonus lists (90.3, from 2026-12-24)', () => {
  const mine = (...ids: number[]) => ({
    students: ids.map((studentId) => ({
      studentId,
      spec: { star: 3 },
      updatedAt: '2026-12-01T00:00:00Z',
    })),
  });
  const rows = (region: HTMLElement) =>
    [...region.querySelectorAll('.portraits > li')].map(
      (li) =>
        `${li.getAttribute('aria-hidden') === 'true' ? '[hidden] ' : ''}${li.className.includes('is-missing') ? '(grey) ' : ''}${li.textContent}`,
    );

  it('shows a member the owned first in colour, then a 미보유 break and the rest in grey', async () => {
    openAt('/stories/events/801');
    stubFetch({
      '/api/v1/me': () => Response.json(member()),
      '/api/v1/me/students': () => Response.json(mine(1)),
      '/api/v1/events/801': () => Response.json(DETAIL),
      '/api/v1/students': () => Response.json(STUDENTS),
    });
    render(<App />);
    const first = await screen.findByRole('region', { name: '재화 1' });
    expect(rows(first)).toEqual(['하나+10%', '[hidden] 미보유', '(grey) 두리+20%, 미보유']);
    // The screen reader hears the grey one as not owned; the break row is silent.
    expect(
      within(first)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual(['하나+10%', '두리+20%, 미보유']);
    // A list with no owned student has no break.
    fireEvent.click(screen.getByRole('radio', { name: '가짜 재화' }));
    const named = screen.getByRole('region', { name: '가짜 재화' });
    expect(rows(named)).toEqual(['(grey) 학생 3+12.5%, 미보유']);
  });

  it('tags a student not out in Korea 「예정」 under the name, off the face, in colour in 미보유', async () => {
    openAt('/stories/events/801');
    stubFetch({
      '/api/v1/me': () => Response.json(member()),
      '/api/v1/me/students': () => Response.json(mine(1)),
      // No run started in Korea: the list keeps 두리, who is not out in Korea yet.
      '/api/v1/events/801': () =>
        Response.json({
          ...DETAIL,
          runs: [{ runType: 'first', global: null, jp: span('2026-10-01T02:00:00Z') }],
        }),
      '/api/v1/students': () =>
        Response.json({
          ...STUDENTS,
          students: [
            { id: 1, name: '하나', releasedGlobal: true },
            { id: 2, name: '두리', releasedGlobal: false },
          ],
        }),
    });
    render(<App />);
    const first = await screen.findByRole('region', { name: '재화 1' });
    expect(rows(first)).toEqual([
      '하나+10%',
      '[hidden] 미보유',
      '(grey) 두리출시 예정+20%, 미보유',
    ]);
    const tag = first.querySelector('.ev-soon .plate-tag');
    expect(tag?.className).toContain('is-soon is-solid is-s');
    expect(tag?.closest('.portrait-cast')).toBeNull();
    expect(tag?.previousElementSibling?.textContent).toBe('출시 ');
    expect(first.querySelectorAll('.ev-soon')).toHaveLength(1);
  });

  it('keeps a member with an empty 내 학생 in colour, by bonus only', async () => {
    openAt('/stories/events/801');
    stubFetch({
      '/api/v1/me': () => Response.json(member()),
      '/api/v1/me/students': () => Response.json(mine()),
      '/api/v1/events/801': () => Response.json(DETAIL),
      '/api/v1/students': () => Response.json(STUDENTS),
    });
    render(<App />);
    const first = await screen.findByRole('region', { name: '재화 1' });
    expect(rows(first)).toEqual(['두리+20%', '하나+10%']);
  });

  it('asks a guest for no 내 학생 and shows everyone in colour', async () => {
    openAt('/stories/events/801');
    const fetchMock = stubFetch({
      '/api/v1/events/801': () => Response.json(DETAIL),
      '/api/v1/students': () => Response.json(STUDENTS),
    });
    render(<App />);
    const first = await screen.findByRole('region', { name: '재화 1' });
    expect(rows(first)).toEqual(['두리+20%', '하나+10%']);
    expect(fetchMock.mock.calls.map(([url]) => String(url))).not.toContain('/api/v1/me/students');
  });
});

describe('the stage details (90.9)', () => {
  const stage = (kind: string, number: number, name: string | null, more = {}) => ({
    stageId: (kind === 'quest' ? 100 : 200) + number,
    kind,
    mark: null,
    number,
    name,
    level: 23,
    terrain: 'outdoor',
    armorTypes: ['light'],
    seconds: 75,
    turns: null,
    starSeconds: null,
    runs: ['first'],
    ...more,
  });
  const enemy = (enemyId: number, more = {}) => ({
    enemyId,
    formation: 0,
    level: 6,
    grade: 1,
    attackType: 'explosion',
    armorType: 'light',
    size: 'medium',
    hp: 42858,
    attack: 300,
    defense: 20,
    iconUrl: null,
    ...more,
  });
  const run = (runType: string, more = {}) => ({
    runType,
    level: 23,
    terrain: 'outdoor',
    armorTypes: ['light'],
    seconds: 75,
    turns: null,
    starSeconds: 120,
    entryCost: { kind: 'currency', itemId: 5, amount: 20 },
    rewards: [
      { kind: 'item', itemId: 1, amount: 1200, rewardType: 'default' },
      { kind: 'currency', itemId: 2, amount: 40, rewardType: 'first_clear' },
      { kind: 'equipment', itemId: 3, amount: 1, chanceBp: 3000, rewardType: 'default' },
      {
        kind: 'group',
        itemId: 500,
        amount: 2,
        chanceBp: 5000,
        rewardType: 'default',
        groupItems: [
          { kind: 'item', itemId: 7, amountMin: 1, amountMax: 3, chanceBp: 1250 },
          { kind: 'furniture', itemId: 8, amountMin: 1, amountMax: 1, chanceBp: null },
        ],
      },
      { kind: 'group', itemId: 501, amount: 1, rewardType: 'default', groupItems: null },
    ],
    // 14 enemies, one of them twice: 13 kinds.
    enemies: [
      ...Array.from({ length: 13 }, (_, index) => enemy(index + 1, { level: 6 + index })),
      enemy(1),
    ],
    ...more,
  });

  function serveStages(
    event = {},
    detail: Answer = () => Response.json({}),
    more: Record<string, Answer> = {},
  ) {
    openAt('/stories/events/801');
    return stubFetch({
      '/api/v1/events/801': () =>
        Response.json({
          ...DETAIL,
          stages: [stage('quest', 1, '가짜 퀘스트 하나'), stage('challenge', 1, null)],
          ...event,
        }),
      '/api/v1/students': () => Response.json(STUDENTS),
      '/api/v1/events/801/stages/101': detail,
      ...more,
    });
  }

  /** The details under the chosen row (both places are drawn; the stylesheet shows one). */
  const under = (region: HTMLElement) =>
    region.querySelector('.ev-detail-place.is-under') as HTMLElement;

  describe('a challenge’s written guide (90.8, from 2027-01-03)', () => {
    const video = (videoId: string, more: Partial<GuideSourceVideo> = {}): GuideSourceVideo => ({
      videoId,
      channel: '가짜 채널',
      language: 'ja',
      server: 'jp',
      title: '가짜 영상 제목',
      ...more,
    });
    const guide = (more: Partial<ChallengeGuide> = {}): ChallengeGuide => ({
      eventId: 801,
      number: 1,
      run: 'first',
      gimmick: ['가짜 기믹 한 줄', '가짜 기믹 두 줄'],
      parties: [],
      videos: [video('aaaaaaaaaaa')],
      checkedOn: '2027-01-03',
      ...more,
    });
    const people = {
      anyReleasedOn: false,
      students: [
        { id: 1, name: '하나', role: 'striker', releasedGlobal: true },
        { id: 2, name: '두리', role: 'striker', releasedGlobal: false },
        { id: 3, name: '세리', role: 'striker', releasedGlobal: true },
        { id: 11, name: '미나', role: 'special', releasedGlobal: true },
      ],
    };
    const entered = [...GUIDES];
    afterEach(() => {
      GUIDES.splice(0, Infinity, ...entered);
    });

    async function openChallenge(...guides: ChallengeGuide[]) {
      GUIDES.splice(0, Infinity, ...guides);
      serveStages(
        { stages: [stage('challenge', 1, '가짜 챌린지'), stage('challenge', 2, '가짜 둘째')] },
        undefined,
        {
          '/api/v1/students': () => Response.json(people),
          '/api/v1/events/801/stages/201': () =>
            Response.json({ stageId: 201, runs: [run('first')] }),
          '/api/v1/events/801/stages/202': () =>
            Response.json({ stageId: 202, runs: [run('first')] }),
        },
      );
      render(<App />);
      const region = await screen.findByRole('region', { name: '스테이지' });
      return region;
    }
    const heads = (root: Element) =>
      [...root.querySelectorAll('.ev-detail-part')].map((each) => each.textContent);
    const quiet = (root: Element) =>
      [...root.querySelectorAll('.ev-guide-quiet')].map((each) => each.textContent);

    it('tags the card of a challenge with a guide 「공략」, and only that one', async () => {
      const region = await openChallenge(guide());
      const [first, second] = [...region.querySelectorAll('.ev-challenge')];
      expect(
        within(first as HTMLElement)
          .getByText('공략')
          .closest('.ev-facts'),
      ).toBeTruthy();
      expect(second.textContent).not.toContain('공략');
      // The guide videos and the empty line left every card.
      expect(region.textContent).not.toContain('아직 고른 공략 영상이 없어요.');
      expect(region.querySelector('.ev-challenge .ev-guide-block')).toBeNull();
    });

    it('puts the guide in the panel after the facts, before ★ 조건, 보상 and 적 정보', async () => {
      const region = await openChallenge(
        guide({
          moments: ['가짜 순간 하나'],
          parties: [
            {
              slots: [
                { studentId: 1, role: '가짜 역할' },
                { studentId: 2 },
                null,
                null,
                null,
                null,
              ],
              videoId: 'aaaaaaaaaaa',
              note: '가짜 메모 한 줄',
            },
            {
              slots: [{ studentId: 3 }, null, null, null, { studentId: 11 }, null],
              videoId: 'bbbbbbbbbbb',
            },
          ],
          substitutes: [{ party: 0, slot: 0, studentIds: [3] }],
          videos: [
            video('aaaaaaaaaaa', { start: 30 }),
            video('bbbbbbbbbbb', {
              channel: '가짜 채널 2',
              language: 'ko',
              server: 'kr',
              title: '아주 길고 긴 가짜 영상 제목',
            }),
          ],
        }),
      );
      fireEvent.click(within(region).getByRole('button', { name: '가짜 챌린지' }));
      const details = under(region);
      await within(details).findByText('모든 적 격파');
      expect(heads(details)).toEqual([
        '기믹',
        '주요 순간',
        '추천 편성',
        '참고 영상',
        '★ 조건',
        '보상 5개',
        '적 정보 13종',
      ]);
      const block = details.querySelector('.ev-guide-block') as HTMLElement;
      expect(
        (details.querySelector('.ev-detail-facts') as HTMLElement).compareDocumentPosition(block) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      expect(
        [...block.querySelectorAll('.ev-guide-lines > li')].map((li) => li.textContent),
      ).toEqual(['가짜 기믹 한 줄', '가짜 기믹 두 줄', '가짜 순간 하나']);
      // Two boards, the second labelled 「편성 2」; nothing on the cards, each slot read by name.
      const boards = [...block.querySelectorAll('.ev-guide-party')] as HTMLElement[];
      expect(boards).toHaveLength(2);
      expect(boards[0].querySelector('.ev-guide-label')).toBeNull();
      expect(boards[1].querySelector('.ev-guide-label')?.textContent).toBe('편성 2');
      const strikers = within(boards[0]).getByRole('list', { name: '스트라이커' });
      expect(
        within(strikers)
          .getAllByRole('listitem')
          .map((li) => li.querySelector('.visually-hidden')?.textContent),
      ).toEqual(['하나', '두리', '빈 자리', '빈 자리']);
      expect(within(block).queryAllByRole('link')).toHaveLength(0);
      // Under the first board: 출시 예정, the note, the roles, the 대체 학생, its own credit.
      expect(boards[0].querySelector('.ev-guide-note')?.textContent).toBe('가짜 메모 한 줄');
      expect(boards[0].querySelector('.ev-guide-roles')?.textContent).toBe('하나: 가짜 역할');
      expect(boards[0].querySelector('.ev-guide-sub')?.textContent).toBe('하나 대신 세리');
      expect(quiet(boards[0])).toEqual([
        '한국 출시 예정: 두리',
        '이 편성은 가짜 채널 영상을 보고 적었어요.',
      ]);
      expect(quiet(boards[1])).toEqual(['이 편성은 가짜 채널 2 영상을 보고 적었어요.']);
      // Boards from two videos: the gimmick's source once, after the last board.
      expect(block.querySelector(':scope > .ev-guide-quiet')?.textContent).toBe(
        '기믹은 아래 영상을 보고 적었어요.',
      );
      // 참고 영상: the title a one-line text press, full in title; the channel line under it.
      const titles = within(block).getAllByRole('button', { name: /가짜 영상 제목/ });
      expect(titles.map((each) => each.getAttribute('title'))).toEqual([
        '가짜 영상 제목',
        '아주 길고 긴 가짜 영상 제목',
      ]);
      expect(
        [...block.querySelectorAll('.ev-guide-video > .ev-guide-quiet')].map((p) => p.textContent),
      ).toEqual(['가짜 채널 · 일본어 · 일본 서버', '가짜 채널 2 · 한국어']);
      // A press opens the player in the title's place, from the video's start second; closing the
      // panel closes it, and it does not come back playing.
      fireEvent.click(titles[0]);
      expect([...document.querySelectorAll('iframe')].map((frame) => frame.src)).toEqual([
        'https://www.youtube-nocookie.com/embed/aaaaaaaaaaa?autoplay=1&start=30',
      ]);
      const press = within(region).getByRole('button', { name: '가짜 챌린지' });
      fireEvent.click(press);
      expect(document.querySelectorAll('iframe')).toHaveLength(0);
      fireEvent.click(press);
      await within(under(region)).findByText('모든 적 격파');
      expect(document.querySelectorAll('iframe')).toHaveLength(0);
    });

    it('credits one video once; a guide with no party has no 추천 편성 and credits the gimmick', async () => {
      const region = await openChallenge(
        guide({
          parties: [
            { slots: [{ studentId: 1 }, null, null, null, null, null], videoId: 'aaaaaaaaaaa' },
          ],
        }),
        guide({ number: 2 }),
      );
      fireEvent.click(within(region).getByRole('button', { name: '가짜 챌린지' }));
      let block = (await within(under(region)).findByText('가짜 기믹 한 줄')).closest(
        '.ev-guide-block',
      ) as HTMLElement;
      expect(quiet(block)).toEqual([
        '편성과 기믹은 아래 영상을 보고 적었어요.',
        '가짜 채널 · 일본어 · 일본 서버',
      ]);
      fireEvent.click(within(region).getByRole('button', { name: '가짜 둘째' }));
      block = (await within(under(region)).findByText('가짜 기믹 한 줄')).closest(
        '.ev-guide-block',
      ) as HTMLElement;
      expect(heads(block)).toEqual(['기믹', '참고 영상']);
      expect(block.querySelector('.fboard')).toBeNull();
      expect(quiet(block)[0]).toBe('기믹은 아래 영상을 보고 적었어요.');
    });
  });

  it('opens a stage on its press: the facts, the ★ conditions, rewards and enemies', async () => {
    const fetchMock = serveStages({}, () => Response.json({ stageId: 101, runs: [run('first')] }));
    render(<App />);
    const region = await screen.findByRole('region', { name: '스테이지' });
    // Nothing is chosen at first; beside the list a line says what to do.
    expect(region.querySelector('.ev-detail')).toBeNull();
    expect(region.textContent).toContain('스테이지를 고르면 자세한 정보가 여기에 나와요.');
    const press = within(region).getByRole('button', { name: '가짜 퀘스트 하나' });
    expect(press.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(press);
    expect(press.getAttribute('aria-pressed')).toBe('true');
    expect(press.closest('li')?.classList.contains('is-chosen')).toBe(true);
    const details = under(region);
    expect(await within(details).findByText('모든 적 격파')).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledWith('/api/v1/events/801/stages/101', expect.anything());
    // Drawn in both places: beside the list and under the row.
    expect(region.querySelectorAll('.ev-detail').length).toBe(2);
    expect(within(details).getByRole('heading', { level: 4 }).textContent).toBe(
      '퀘스트 1 가짜 퀘스트 하나',
    );
    expect(
      [...details.querySelectorAll('.ev-detail-facts > div')].map((each) => each.textContent),
    ).toEqual(['추천 레벨Lv.23', '지형야외', '입장 비용AP 20']);
    expect([...details.querySelectorAll('.ev-stars > li')].map((li) => li.textContent)).toEqual([
      '모든 적 격파',
      '모든 학생 생존',
      '120초 안에 클리어',
    ]);
    expect(details.querySelector('.ev-detail-goal')?.textContent).toBe(
      '도전과제: 도전과제\u00a075초',
    );
    // Under the h4 the facts line keeps only the enemies' armour (docs 726); level, terrain and goal are below.
    expect(details.querySelector('.ev-facts')?.textContent).toBe('적 방어 타입 경장');
    expect(
      within(details)
        .getAllByRole('heading', { level: 5 })
        .map((h) => h.textContent),
    ).toEqual(['★ 조건', '보상 5개', '적 정보 13종']);
    const rewards = [...details.querySelectorAll('.ev-tiles:not(.is-enemies) > li')];
    expect(rewards.map((li) => li.textContent)).toEqual([
      '아이템1,200',
      '재화40초회',
      '장비130%',
      '?랜덤 보상',
      '?랜덤 보상',
    ]);
    // The first 12 enemies, then 「1종 더 보기」.
    const enemies = () => details.querySelectorAll('.is-enemies > li');
    expect(enemies().length).toBe(12);
    expect(enemies()[0].textContent).toBe('1Lv.6 적 1');
    fireEvent.click(within(details).getByRole('button', { name: '1종 더 보기' }));
    expect(enemies().length).toBe(13);
    // The press removes itself: the focus goes to the first enemy it brought.
    expect(document.activeElement).toBe(enemies()[12].querySelector('button'));
    expect(within(details).queryByRole('button', { name: '1종 더 보기' })).toBeNull();
  });

  it('names an enemy by its name, and by its place while it has none', async () => {
    serveStages({}, () =>
      Response.json({
        stageId: 101,
        runs: [run('first', { enemies: [enemy(1, { name: '가짜 슬라임 대장' }), enemy(2)] })],
      }),
    );
    render(<App />);
    const region = await screen.findByRole('region', { name: '스테이지' });
    fireEvent.click(within(region).getByRole('button', { name: '가짜 퀘스트 하나' }));
    const details = under(region);
    await within(details).findByText('모든 적 격파');
    const items = [...details.querySelectorAll('.is-enemies > li')];
    // No picture: the name's first letter in the tile; the full name in `title` (rules §6).
    expect(items.map((li) => li.textContent)).toEqual(['가Lv.6 가짜 슬라임 대장', '2Lv.6 적 2']);
    expect(items[0].querySelectorAll('.ev-enemy-line')[1].getAttribute('title')).toBe(
      '가짜 슬라임 대장',
    );
    fireEvent.click(within(details).getByRole('button', { name: 'Lv.6 가짜 슬라임 대장' }));
    expect(details.querySelector('.ev-pop-name')?.textContent).toBe('가짜 슬라임 대장');
  });

  it('sets a panel name of 17 letters or more one size smaller', async () => {
    const long = '가짜 블랙마켓 오토마타 (SS)'; // 17 letters
    serveStages({}, () =>
      Response.json({
        stageId: 101,
        runs: [
          run('first', { enemies: [enemy(1, { name: long }), enemy(2, { name: long.slice(1) })] }),
        ],
      }),
    );
    render(<App />);
    const region = await screen.findByRole('region', { name: '스테이지' });
    fireEvent.click(within(region).getByRole('button', { name: '가짜 퀘스트 하나' }));
    const details = under(region);
    await within(details).findByText('모든 적 격파');
    expect(Array.from(long).length).toBe(17);
    fireEvent.click(within(details).getByRole('button', { name: `Lv.6 ${long}` }));
    expect(details.querySelector('.ev-pop-name')?.classList.contains('is-long')).toBe(true);
    fireEvent.click(within(details).getByRole('button', { name: `Lv.6 ${long.slice(1)}` }));
    expect(details.querySelector('.ev-pop-name')?.classList.contains('is-long')).toBe(false);
  });

  it('opens one enemy or random reward at a time; a second press closes it', async () => {
    serveStages({}, () => Response.json({ stageId: 101, runs: [run('first')] }));
    render(<App />);
    const region = await screen.findByRole('region', { name: '스테이지' });
    fireEvent.click(within(region).getByRole('button', { name: '가짜 퀘스트 하나' }));
    const details = under(region);
    await within(details).findByText('모든 적 격파');
    const first = within(details).getByRole('button', { name: 'Lv.6 적 1' });
    fireEvent.click(first);
    expect(first.getAttribute('aria-expanded')).toBe('true');
    const pop = () => details.querySelector('.ev-pop') as HTMLElement;
    expect(pop().querySelector('.ev-pop-name')?.textContent).toBe('적 1');
    expect([...pop().querySelectorAll('.sd-badge')].map((each) => each.textContent)).toEqual([
      '공격 타입 폭발',
      '방어 타입 경장',
    ]);
    expect(pop().textContent).toContain('크기 중형');
    expect([...pop().querySelectorAll('.ev-stats > div')].map((each) => each.textContent)).toEqual([
      '체력42,858',
      '공격력300',
      '방어력20',
    ]);
    // A random reward closes the enemy and opens its items, with a chance only where one is known.
    const [random, unknown] = within(details).getAllByRole('button', { name: '랜덤 보상' });
    fireEvent.click(random);
    expect(first.getAttribute('aria-expanded')).toBe('false');
    expect(details.querySelectorAll('.ev-pop').length).toBe(1);
    // The reward's own amount (not 1) and chance head its panel.
    expect(pop().querySelector('.ev-pop-line')?.textContent).toBe('2개, 50%');
    expect([...pop().querySelectorAll('li')].map((li) => li.textContent)).toEqual([
      '아이템1~\u200b312.5%',
      '가구1',
    ]);
    fireEvent.click(unknown);
    // Amount 1 and no chance: no head line.
    expect(pop().textContent).toBe('어떤 보상이 나오는지 아직 정보가 없어요.');
    fireEvent.click(unknown);
    expect(details.querySelector('.ev-pop')).toBeNull();
    // A second press on the row closes the details.
    fireEvent.click(within(region).getByRole('button', { name: '가짜 퀘스트 하나' }));
    expect(region.querySelector('.ev-detail')).toBeNull();
  });

  it('draws an enemy picture in its tile, and its place number when there is none or it fails', async () => {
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
      serveStages({}, () =>
        Response.json({
          stageId: 101,
          runs: [
            run('first', {
              enemies: [
                enemy(1, { iconUrl: '/images/enemies/icon/fake_enemy_1-000000000000.png' }),
                enemy(2, { level: 7 }),
              ],
            }),
          ],
        }),
      );
      render(<App />);
      const region = await screen.findByRole('region', { name: '스테이지' });
      fireEvent.click(within(region).getByRole('button', { name: '가짜 퀘스트 하나' }));
      const details = under(region);
      await within(details).findByText('모든 적 격파');
      const tiles = () => [...details.querySelectorAll('.is-enemies .ev-tile')];
      expect(tiles().map((tile) => tile.classList.contains('has-picture'))).toEqual([true, false]);
      expect(tiles()[0].getAttribute('style')).toContain(
        '/images/enemies/icon/fake_enemy_1-000000000000.png',
      );
      // The picture stands for the number; the name line still names the enemy.
      expect(tiles().map((tile) => tile.textContent)).toEqual(['', '2']);
      expect(within(details).getByRole('button', { name: 'Lv.6 적 1' })).toBeTruthy();
      act(() => {
        for (const image of loaded) image.onerror?.();
      });
      expect(tiles().map((tile) => tile.textContent)).toEqual(['1', '2']);
      expect(tiles()[0].classList.contains('has-picture')).toBe(false);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('names a reward in its title and hidden text, with its picture, else its first letter, else its kind word', async () => {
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
      serveStages({}, () =>
        Response.json({
          stageId: 101,
          runs: [
            run('first', {
              entryCost: { kind: 'item', itemId: 80001, amount: 3, name: '가짜 입장권' },
              rewards: [
                {
                  kind: 'item',
                  itemId: 1,
                  amount: 1200,
                  rewardType: 'default',
                  name: '가짜 쿠키',
                  imageUrl: '/images/items/reward/item/1-000000000000.png',
                },
                {
                  kind: 'currency',
                  itemId: 2,
                  amount: 40,
                  rewardType: 'default',
                  name: '가짜 크레딧',
                },
                { kind: 'equipment', itemId: 3, amount: 1, rewardType: 'default', name: null },
                {
                  kind: 'currency',
                  itemId: 4,
                  amount: 5,
                  rewardType: 'default',
                  name: null,
                  imageUrl: '/images/items/reward/currency/4-000000000000.png',
                },
                {
                  kind: 'group',
                  itemId: 500,
                  amount: 1,
                  rewardType: 'default',
                  groupItems: [
                    {
                      kind: 'item',
                      itemId: 7,
                      amountMin: 1,
                      amountMax: 3,
                      chanceBp: 1250,
                      name: '가짜 아주 긴 이름의 기술 노트',
                    },
                    { kind: 'furniture', itemId: 8, amountMin: 1, amountMax: 1, chanceBp: null },
                  ],
                },
              ],
            }),
          ],
        }),
      );
      render(<App />);
      const region = await screen.findByRole('region', { name: '스테이지' });
      fireEvent.click(within(region).getByRole('button', { name: '가짜 퀘스트 하나' }));
      const details = under(region);
      await within(details).findByText('모든 적 격파');
      const cost = details.querySelectorAll('.ev-detail-facts > div')[2];
      expect(cost.textContent).toBe('입장 비용가짜 입장권 3개');
      // The name alone may end in "…", told in full by its title; 「3개」 stays outside it.
      const costName = cost.querySelector('.ev-cost-name') as HTMLElement;
      expect(costName.textContent).toBe('가짜 입장권');
      expect(costName.getAttribute('title')).toBe('가짜 입장권');
      const rewards = [...details.querySelectorAll('.ev-tiles:not(.is-enemies) > li')];
      const reward = (index: number) => rewards[index].querySelector('.ev-reward') as HTMLElement;
      const tile = (index: number) => reward(index).querySelector('.ev-tile') as HTMLElement;
      expect([0, 1, 2].map((index) => reward(index).getAttribute('title'))).toEqual([
        '가짜 쿠키',
        '가짜 크레딧',
        '장비',
      ]);
      // The picture, then the first letter, then the kind word; a name is read, not its letter.
      expect(tile(0).classList.contains('has-picture')).toBe(true);
      expect(tile(0).getAttribute('style')).toContain(
        '/images/items/reward/item/1-000000000000.png',
      );
      expect([0, 1, 2].map((index) => tile(index).textContent)).toEqual(['', '가', '장비']);
      expect([0, 1, 2].map((index) => tile(index).getAttribute('aria-hidden'))).toEqual([
        'true',
        'true',
        null,
      ]);
      expect(
        [0, 1].map((index) => reward(index).querySelector('.visually-hidden')?.textContent),
      ).toEqual(['가짜 쿠키', '가짜 크레딧']);
      // A picture without a name: the picture shows, its kind word is the title and is read.
      expect(tile(3).classList.contains('has-picture')).toBe(true);
      expect(tile(3).getAttribute('aria-hidden')).toBe('true');
      expect(reward(3).getAttribute('title')).toBe('재화');
      expect(reward(3).querySelector('.visually-hidden')?.textContent).toBe('재화');
      // A picture that fails falls back to the first letter, in the same box.
      act(() => {
        for (const image of loaded) image.onerror?.();
      });
      expect(tile(0).textContent).toBe('가');
      expect(tile(0).classList.contains('has-picture')).toBe(false);

      fireEvent.click(within(details).getByRole('button', { name: '랜덤 보상' }));
      const items = [...(details.querySelector('.ev-pop') as HTMLElement).querySelectorAll('li')];
      // In the panel the name shows, on one line with its full text in the title.
      const name = items[0].querySelector('.ev-reward-name') as HTMLElement;
      expect(name.textContent).toBe('가짜 아주 긴 이름의 기술 노트');
      expect(items[0].getAttribute('title')).toBe('가짜 아주 긴 이름의 기술 노트');
      // The amount, then the name, then the chance (90.9).
      expect(items.map((li) => li.textContent)).toEqual([
        '가1~\u200b3가짜 아주 긴 이름의 기술 노트12.5%',
        '가구1',
      ]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('shows a student reward by its face icon and name, else its kind word 학생', async () => {
    serveStages({}, () =>
      Response.json({
        stageId: 101,
        runs: [
          run('first', {
            rewards: [
              {
                kind: 'character',
                itemId: 99101,
                amount: 1,
                rewardType: 'first_clear',
                name: '가짜학생',
                imageUrl: '/images/students/icon/99101-000000000000.webp',
              },
              { kind: 'character', itemId: 99199, amount: 1, rewardType: 'default', name: null },
            ],
          }),
        ],
      }),
    );
    render(<App />);
    const region = await screen.findByRole('region', { name: '스테이지' });
    fireEvent.click(within(region).getByRole('button', { name: '가짜 퀘스트 하나' }));
    const details = under(region);
    await within(details).findByText('모든 적 격파');
    const rewards = [...details.querySelectorAll('.ev-tiles:not(.is-enemies) .ev-reward')];
    const tiles = rewards.map((reward) => reward.querySelector('.ev-tile') as HTMLElement);
    expect(rewards.map((reward) => reward.getAttribute('title'))).toEqual(['가짜학생', '학생']);
    expect(tiles[0].classList.contains('has-picture')).toBe(true);
    expect(tiles[0].getAttribute('style')).toContain(
      '/images/students/icon/99101-000000000000.webp',
    );
    expect(rewards[0].querySelector('.visually-hidden')?.textContent).toBe('가짜학생');
    expect(tiles[1].textContent).toBe('학생');
  });

  it('leaves out the ★ part of a map stage but keeps its 도전과제; unknown stats read 없음', async () => {
    serveStages({}, () =>
      Response.json({
        stageId: 101,
        runs: [
          run('first', {
            starSeconds: null,
            entryCost: null,
            rewards: [],
            enemies: [enemy(1, { hp: null, attackType: null, armorType: null, size: null })],
          }),
        ],
      }),
    );
    render(<App />);
    const region = await screen.findByRole('region', { name: '스테이지' });
    fireEvent.click(within(region).getByRole('button', { name: '가짜 퀘스트 하나' }));
    const details = under(region);
    await within(details).findByText('보상 정보가 없어요.');
    expect(
      within(details)
        .getAllByRole('heading', { level: 5 })
        .map((h) => h.textContent),
    ).toEqual(['보상 0개', '적 정보 1종']);
    expect(details.querySelector('.ev-detail-goal')?.textContent).toContain('75초');
    expect(details.querySelector('.ev-detail-facts > div:last-child')?.textContent).toBe(
      '입장 비용—없음',
    );
    fireEvent.click(within(details).getByRole('button', { name: 'Lv.6 적 1' }));
    const pop = details.querySelector('.ev-pop') as HTMLElement;
    expect(pop.querySelector('.ev-pop-types')).toBeNull();
    expect(pop.querySelector('.ev-stats > div')?.textContent).toBe('체력—없음');
  });

  it('switches 원본 | 복각 on an event whose rerun differs, opening on the latest Korean run', async () => {
    serveStages(
      {
        rerunDiffers: true,
        runs: [
          { runType: 'first', global: span('2024-03-05T02:00:00Z', '2024-03-19T02:00:00Z') },
          { runType: 'rerun', global: span('2025-08-01T02:00:00Z', '2025-08-15T02:00:00Z') },
        ],
        stages: [
          stage('quest', 1, '가짜 퀘스트 하나', {
            runs: ['first', 'rerun'],
            rerun: {
              level: 70,
              terrain: 'street',
              armorTypes: ['heavy'],
              seconds: 90,
              turns: 2,
              starSeconds: null,
            },
          }),
          stage('quest', 2, '가짜 원본 퀘스트'),
          stage('quest', 3, '가짜 복각 퀘스트', { runs: ['rerun'] }),
        ],
      },
      () =>
        Response.json({
          stageId: 101,
          runs: [run('first'), run('rerun', { level: 70, starSeconds: 90 })],
        }),
    );
    render(<App />);
    const region = await screen.findByRole('region', { name: '스테이지' });
    const plate = within(region).getByRole('group', { name: '회차' });
    expect(within(plate).getByRole('button', { name: '복각' }).getAttribute('aria-pressed')).toBe(
      'true',
    );
    const names = () =>
      [...region.querySelectorAll('.ev-stage-name')].map((each) => each.textContent);
    expect(names()).toEqual(['가짜 퀘스트 하나', '가짜 복각 퀘스트']);
    // On 복각 a row shows the rerun's own values (spec 7, docs 726).
    const firstFacts = () => region.querySelector('.ev-stage .ev-facts')?.textContent;
    expect(firstFacts()).toBe(
      '레벨 Lv.70지형 시가지적 방어 타입 중장도전과제: 도전과제\u00a090초, 2턴',
    );
    fireEvent.click(within(region).getByRole('button', { name: '가짜 퀘스트 하나' }));
    const details = under(region);
    expect(await within(details).findByText('90초 안에 클리어')).toBeTruthy();
    expect(details.querySelector('.ev-detail-facts dd')?.textContent).toBe('Lv.70');
    // Pressing the part already on keeps the details open.
    fireEvent.click(within(plate).getByRole('button', { name: '복각' }));
    expect(region.querySelector('.ev-detail')).not.toBeNull();
    // 원본: its own list, and nothing chosen.
    fireEvent.click(within(plate).getByRole('button', { name: '원본' }));
    expect(names()).toEqual(['가짜 퀘스트 하나', '가짜 원본 퀘스트']);
    expect(firstFacts()).toBe('레벨 Lv.23지형 야외적 방어 타입 경장도전과제: 도전과제\u00a075초');
    expect(region.querySelector('.ev-detail')).toBeNull();
  });

  it('shows no 원본 | 복각 when the rerun is the same', async () => {
    serveStages();
    render(<App />);
    const region = await screen.findByRole('region', { name: '스테이지' });
    expect(within(region).queryByRole('group', { name: '회차' })).toBeNull();
  });

  it('says so when the details cannot be read, and reads them again on 다시 불러오기', async () => {
    let calls = 0;
    serveStages({}, () => {
      calls += 1;
      return calls === 1
        ? problem(500, 'internal')
        : Response.json({ stageId: 101, runs: [run('first')] });
    });
    render(<App />);
    const region = await screen.findByRole('region', { name: '스테이지' });
    fireEvent.click(within(region).getByRole('button', { name: '가짜 퀘스트 하나' }));
    const details = under(region);
    expect((await within(details).findByRole('alert')).textContent).toBe(
      '스테이지 정보를 불러오지 못했습니다. 잠시 뒤 다시 시도해 주세요.',
    );
    fireEvent.click(within(details).getByRole('button', { name: '다시 불러오기' }));
    expect(await within(under(region)).findByText('모든 적 격파')).toBeTruthy();
    // The press removed itself: the focus waits on the details' h4.
    expect(document.activeElement).toBe(within(under(region)).getByRole('heading', { level: 4 }));
  });

  it('keeps the focus on the h4 through a retry that fails again, and never moves it on a later choice', async () => {
    serveStages({}, () => problem(500, 'internal'), {
      '/api/v1/events/801/stages/201': () => Response.json({ stageId: 201, runs: [run('first')] }),
    });
    render(<App />);
    const region = await screen.findByRole('region', { name: '스테이지' });
    fireEvent.click(within(region).getByRole('button', { name: '가짜 퀘스트 하나' }));
    await within(under(region)).findByRole('alert');
    fireEvent.click(within(under(region)).getByRole('button', { name: '다시 불러오기' }));
    const head = () => within(under(region)).getByRole('heading', { level: 4 });
    expect(document.activeElement).toBe(head());
    // It fails again: the focus stays on the h4, not the page.
    await within(under(region)).findByRole('alert');
    expect(document.activeElement).toBe(head());
    // Another stage chosen by keyboard keeps the focus on its press.
    const other = within(region).getByRole('button', { name: '챌린지 1' });
    other.focus();
    fireEvent.click(other);
    expect(await within(under(region)).findByText('모든 적 격파')).toBeTruthy();
    expect(document.activeElement).toBe(other);
  });

  describe('「이벤트 보너스 적용」 (spec 7; 90.9)', () => {
    // 가짜 재화 A: strikers 1 (30%) and 2 (15%), special 3 (20%); 가짜 재화 B: special 3 (10%).
    const currencies = [
      {
        itemId: 10,
        order: 1,
        name: '가짜 재화 A',
        region: 'global',
        list: 'rerun',
        students: [
          { studentId: 1, bonusBp: 3000 },
          { studentId: 2, bonusBp: 1500 },
          { studentId: 3, bonusBp: 2000 },
        ],
      },
      {
        itemId: 12,
        order: 2,
        name: '가짜 재화 B',
        region: 'global',
        list: 'rerun',
        students: [{ studentId: 3, bonusBp: 1000 }],
      },
    ];
    const students = {
      anyReleasedOn: false,
      students: [
        { id: 1, name: '하나', role: 'striker' },
        { id: 2, name: '두리', role: 'striker' },
        { id: 3, name: '세리', role: 'special' },
      ],
    };
    const rewards = [
      { kind: 'item', itemId: 10, amount: 20, rewardType: 'default' },
      { kind: 'item', itemId: 12, amount: 7, rewardType: 'default' },
      { kind: 'item', itemId: 10, amount: 40, rewardType: 'first_clear' },
      { kind: 'item', itemId: 10, amount: 5, rewardType: 'three_star' },
      { kind: 'item', itemId: 10, amount: 1, amountMin: 1, amountMax: 3, rewardType: 'default' },
      { kind: 'item', itemId: 1, amount: 1200, rewardType: 'default' },
    ];
    const mine = (...ids: number[]) => ({
      students: ids.map((studentId) => ({
        studentId,
        spec: {},
        updatedAt: '2026-12-01T00:00:00Z',
      })),
    });

    async function openStage(
      more: Record<string, Answer> = {},
      event: object = {},
      stageRewards: object[] = rewards,
    ) {
      serveStages(
        { currencies, ...event },
        () => Response.json({ stageId: 101, runs: [run('rerun', { rewards: stageRewards })] }),
        { '/api/v1/students': () => Response.json(students), ...more },
      );
      render(<App />);
      const region = await screen.findByRole('region', { name: '스테이지' });
      fireEvent.click(within(region).getByRole('button', { name: '가짜 퀘스트 하나' }));
      await within(under(region)).findByText('모든 적 격파');
      return under(region);
    }
    const check = (details: HTMLElement) =>
      within(details).getByRole('checkbox', { name: '이벤트 보너스 적용' }) as HTMLInputElement;
    const pluses = (details: HTMLElement) =>
      [...details.querySelectorAll('.ev-plus')].map((plus) => plus.textContent);
    const rateLine = (details: HTMLElement) => details.querySelector('.ev-rates')?.textContent;

    it('gives a guest the highest rates, rounded up, on default currency rewards only, and the login link', async () => {
      const details = await openStage();
      expect(check(details).checked).toBe(false);
      expect(pluses(details)).toEqual([]);
      fireEvent.click(check(details));
      expect(check(details).checked).toBe(true);
      // 20 × 65% = 13; 7 × 10% = 0.7, up to 1. First clear, ★3, a range and other items: none.
      expect(pluses(details)).toEqual(['보너스 +13', '보너스 +1']);
      expect(rateLine(details)).toBe('최대 배율 기준가짜 재화 A +65%가짜 재화 B +10%');
      // Two currencies raised here: each needs its own party.
      expect(details.querySelector('.ev-rates-note')?.textContent).toBe(
        '재화마다 파티가 달라 한 번에 모두 얻지 못할 수 있어요.',
      );
      fireEvent.click(
        within(details).getByRole('button', { name: '로그인하면 내 학생으로 계산해요' }),
      );
      expect(await screen.findByRole('dialog', { name: '로그인' })).toBeTruthy();
    });

    it('gives a 초회 currency reward as written, with no bonus (user, 2026-12-27)', async () => {
      const details = await openStage();
      fireEvent.click(check(details));
      const first = [...details.querySelectorAll('.ev-tiles:not(.is-enemies) > li')][2];
      expect(first.textContent).toBe('아이템40초회');
      expect(first.querySelector('.ev-plus')).toBeNull();
    });

    it('shows the base amounts again when the check is off', async () => {
      const details = await openStage();
      fireEvent.click(check(details));
      fireEvent.click(check(details));
      expect(pluses(details)).toEqual([]);
      expect(rateLine(details)).toBeUndefined();
    });

    it('gives a member each currency’s own best party, without the login link', async () => {
      const details = await openStage({
        '/api/v1/me': () => Response.json(member()),
        '/api/v1/me/students': () => Response.json(mine(2, 3)),
      });
      fireEvent.click(check(details));
      // A: 2 and 3, 15% + 20% = 35%; B: 3 alone, 10%. 20 × 35% = 7.
      expect(rateLine(details)).toBe('재화별 최고 파티 기준가짜 재화 A +35%가짜 재화 B +10%');
      expect(pluses(details)).toEqual(['보너스 +7', '보너스 +1']);
      expect(within(details).queryByRole('button', { name: /로그인하면/ })).toBeNull();
    });

    it('gives a member with none of the bonus students the highest rates, without the login link', async () => {
      const details = await openStage({
        '/api/v1/me': () => Response.json(member()),
        '/api/v1/me/students': () => Response.json(mine(42)),
      });
      fireEvent.click(check(details));
      expect(rateLine(details)).toBe('최대 배율 기준가짜 재화 A +65%가짜 재화 B +10%');
      expect(within(details).queryByRole('button', { name: /로그인하면/ })).toBeNull();
    });

    // `jp` on a list means only that the item has no Global list (90.3): no forecast by itself.
    const jpLists = currencies.map((each) => ({ ...each, region: 'jp' }));

    it('gives a jp list no 「예상」 once a Korean run has started', async () => {
      const details = await openStage({}, { currencies: jpLists });
      fireEvent.click(check(details));
      expect(rateLine(details)).toBe('최대 배율 기준가짜 재화 A +65%가짜 재화 B +10%');
    });

    it('marks 「예상」 while no run has started in Korea', async () => {
      const details = await openStage(
        {},
        {
          currencies: jpLists,
          runs: [{ runType: 'first', global: null, jp: span('2026-10-01T02:00:00Z') }],
        },
      );
      fireEvent.click(check(details));
      expect(rateLine(details)).toBe('예상최대 배율 기준가짜 재화 A +65%가짜 재화 B +10%');
    });

    it('has no check when the student list cannot be read', async () => {
      const details = await openStage({ '/api/v1/students': () => problem(500, 'internal') });
      expect(within(details).queryByRole('checkbox')).toBeNull();
    });

    it('treats a 401 from 내 학생 as a session that ended: the guest check works', async () => {
      const details = await openStage({
        '/api/v1/me': () => Response.json(member()),
        '/api/v1/me/students': () => problem(401, 'unauthenticated'),
      });
      await vi.waitFor(() => expect(check(details).getAttribute('aria-disabled')).toBeNull());
      fireEvent.click(check(details));
      expect(rateLine(details)).toBe('최대 배율 기준가짜 재화 A +65%가짜 재화 B +10%');
      expect(
        within(details).getByRole('button', { name: '로그인하면 내 학생으로 계산해요' }),
      ).toBeTruthy();
    });

    it('drops a late 내 학생 answer after a logout', async () => {
      let calls = 0;
      let answer: (response: Response) => void = () => {};
      let signedIn = true;
      setCsrfCookie('test-token');
      const details = await openStage({
        '/api/v1/me': () => (signedIn ? Response.json(member()) : problem(401, 'unauthenticated')),
        '/logout': () => {
          signedIn = false;
          return new Response(null, { status: 204 });
        },
        '/api/v1/me/students': () => {
          calls += 1;
          if (calls === 1) return problem(500, 'internal');
          return new Promise<Response>((resolve) => {
            answer = resolve;
          });
        },
      });
      fireEvent.click(check(details));
      fireEvent.click(within(details).getByRole('button', { name: '다시 불러오기' }));
      const sidebar = document.querySelector('.frame-side') as HTMLElement;
      await act(async () => {
        fireEvent.click(within(sidebar).getByRole('button', { name: '로그아웃' }));
      });
      const region = () => screen.getByRole('region', { name: '스테이지' });
      await vi.waitFor(() =>
        expect(check(under(region())).getAttribute('aria-disabled')).toBeNull(),
      );
      // The former member's answer comes late: the guest's page keeps no 내 학생.
      await act(async () => answer(Response.json(mine(2, 3))));
      fireEvent.click(check(under(region())));
      expect(rateLine(under(region()))).toBe('최대 배율 기준가짜 재화 A +65%가짜 재화 B +10%');
      clearCsrfCookie();
    });

    it('says nothing of several parties where the stage raises one currency', async () => {
      const details = await openStage({}, {}, rewards.slice(0, 1));
      fireEvent.click(check(details));
      expect(rateLine(details)).toBe('최대 배율 기준가짜 재화 A +65%가짜 재화 B +10%');
      expect(details.querySelector('.ev-rates-note')).toBeNull();
    });

    it('has no check on a stage where no reward can get a bonus', async () => {
      const details = await openStage({}, {}, rewards.slice(2));
      expect(within(details).queryByRole('checkbox')).toBeNull();
    });

    it('has no check on an event with no currency list', async () => {
      const details = await openStage({}, { currencies: [] });
      expect(within(details).queryByRole('checkbox')).toBeNull();
    });

    describe('내 최고 파티 (90.4)', () => {
      const asMember = (list: object): Record<string, Answer> => ({
        '/api/v1/me': () => Response.json(member()),
        '/api/v1/me/students': () => Response.json(list),
      });
      async function openBonus(more: Record<string, Answer> = {}, event: object = {}) {
        serveStages({ currencies, ...event }, undefined, {
          '/api/v1/students': () => Response.json(students),
          ...more,
        });
        render(<App />);
        await screen.findByRole('region', { name: '스테이지' });
        return screen.getByRole('region', { name: '재화 보너스 학생' });
      }
      const slots = (party: HTMLElement, name: string) =>
        within(within(party).getByRole('list', { name }))
          .getAllByRole('listitem')
          // A costume name is drawn on two lines and read once, whole, from hidden text.
          .map((li) => li.querySelector('.visually-hidden')?.textContent ?? li.textContent);
      const bestParty = /^내 최고 파티/;
      const total = (party: HTMLElement) => party.querySelector('.ev-best-total')?.textContent;

      it('shows a member each currency’s own party inside its tab, its total the check’s rate', async () => {
        const costumed = {
          ...students,
          students: students.students.map((each) =>
            each.id === 2 ? { ...each, name: '두리(수영복)' } : each,
          ),
        };
        const details = await openStage({
          ...asMember(mine(2, 3)),
          '/api/v1/students': () => Response.json(costumed),
        });
        const bonus = screen.getByRole('region', { name: '재화 보너스 학생' });
        // Tabs (90.10): the chosen currency's h3 alone, its party inside it, under the tabs.
        expect(
          within(bonus)
            .getAllByRole('heading', { level: 3 })
            .map((h) => h.textContent),
        ).toEqual(['가짜 재화 A']);
        const section = within(bonus).getByRole('region', { name: '가짜 재화 A' });
        const party = within(section).getByRole('region', { name: bestParty });
        expect(
          within(bonus).getByRole('radiogroup').compareDocumentPosition(party) &
            Node.DOCUMENT_POSITION_FOLLOWING,
        ).toBeTruthy();
        expect(within(party).getByRole('heading', { level: 4 }).textContent).toBe(
          '내 최고 파티 +35%',
        );
        expect(within(party).getByRole('button', { name: '내 최고 파티 도움말' })).toBeTruthy();
        // Nothing on the cards: each says its name and rate to a screen reader, and has the name as
        // its title; empty slots read 빈 자리.
        expect(slots(party, '스트라이커')).toEqual([
          '두리(수영복), +15%',
          '빈 자리',
          '빈 자리',
          '빈 자리',
        ]);
        expect(slots(party, '스페셜')).toEqual(['세리, +20%', '빈 자리']);
        expect(party.querySelector('li[title]')?.getAttribute('title')).toBe('두리(수영복)');
        expect(party.querySelectorAll('.fcard-empty-box')).toHaveLength(4);
        // Not links: the list below links each student.
        expect(within(party).queryAllByRole('link')).toHaveLength(0);
        expect(party.querySelector('.ev-best-note')?.textContent).toBe(
          '내 학생에 기록된 학생만 씁니다.',
        );
        // The same number as 「재화별 최고 파티 기준」 on the stage's check.
        fireEvent.click(check(details));
        expect(rateLine(details)).toContain('재화별 최고 파티 기준가짜 재화 A +35%');
        // Another tab, another party: B is raised by 세리 alone.
        fireEvent.click(within(bonus).getByRole('radio', { name: /가짜 재화 B/ }));
        const other = within(bonus).getByRole('region', { name: bestParty });
        expect(total(other)).toBe('+10%');
        expect(slots(other, '스트라이커')).toEqual(['빈 자리', '빈 자리', '빈 자리', '빈 자리']);
        expect(slots(other, '스페셜')).toEqual(['세리, +10%', '빈 자리']);
        expect(within(bonus).getAllByRole('region', { name: bestParty })).toHaveLength(1);
      });

      it('says so in place of the board on a currency none of the owned students raises', async () => {
        // 두리 has a rate on A only.
        const bonus = await openBonus(asMember(mine(2)));
        fireEvent.click(within(bonus).getByRole('radio', { name: /가짜 재화 B/ }));
        const party = within(bonus).getByRole('region', { name: bestParty });
        expect(within(party).getByRole('heading', { level: 4 }).textContent).toBe('내 최고 파티');
        expect(party.querySelector('.ev-best-none')?.textContent).toBe(
          '내 학생 중 이 재화 보너스 학생이 없습니다.',
        );
        expect(party.querySelector('.fboard')).toBeNull();
        // The list below stays.
        expect(within(bonus).getByRole('region', { name: '가짜 재화 B' }).textContent).toContain(
          '세리',
        );
      });

      it('puts the party under the h3 of an event with one currency', async () => {
        const bonus = await openBonus(asMember(mine(2, 3)), { currencies: [currencies[0]] });
        const h3 = within(bonus).getByRole('heading', { level: 3, name: '가짜 재화 A' });
        const party = within(bonus).getByRole('region', { name: bestParty });
        expect(h3.compareDocumentPosition(party) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        expect(total(party)).toBe('+35%');
      });

      it('marks a forecast list 「예상」 once, beside the h2, never on the party', async () => {
        // A jp list alone is no forecast; no run started in Korea is.
        const plain = await openBonus(asMember(mine(2, 3)), { currencies: jpLists });
        expect(plain.querySelector('.ev-block-head')?.textContent).toBe('재화 보너스 학생');
        cleanup();
        const bonus = await openBonus(asMember(mine(2, 3)), {
          currencies: jpLists,
          runs: [{ runType: 'first', global: null, jp: span('2026-10-01T02:00:00Z') }],
        });
        const party = within(bonus).getByRole('region', { name: bestParty });
        expect(total(party)).toBe('+35%');
        expect(party.textContent).not.toContain('예상');
        expect(bonus.querySelector('.ev-block-head')?.textContent).toBe('재화 보너스 학생예상');
        expect(within(bonus).getAllByText('예상')).toHaveLength(1);
      });

      it('gives a guest the login notice above the first currency, and no party', async () => {
        const bonus = await openBonus();
        const notice = within(bonus).getByRole('note');
        expect(notice.textContent).toBe(
          '로그인하면 내 학생으로 가장 높은 배율의 파티를 추천해 드려요. 로그인',
        );
        const first = within(bonus).getByRole('heading', { level: 3, name: '가짜 재화 A' });
        expect(
          notice.compareDocumentPosition(first) & Node.DOCUMENT_POSITION_FOLLOWING,
        ).toBeTruthy();
        expect(within(bonus).queryByRole('region', { name: /내 최고 파티/ })).toBeNull();
        fireEvent.click(within(notice).getByRole('button', { name: '로그인' }));
        expect(await screen.findByRole('dialog', { name: '로그인' })).toBeTruthy();
      });

      it('tells a member with no 내 학생 once, above the first currency', async () => {
        const bonus = await openBonus(asMember(mine()));
        const empty = bonus.querySelector('.list-empty') as HTMLElement;
        expect(empty.textContent).toBe('내 학생에 기록한 학생이 없습니다.내 학생 기록하기');
        expect(
          within(empty).getByRole('link', { name: '내 학생 기록하기' }).getAttribute('href'),
        ).toBe('/me/students');
        expect(bonus.querySelectorAll('.list-empty')).toHaveLength(1);
        expect(within(bonus).queryByRole('region', { name: /내 최고 파티/ })).toBeNull();
        expect(within(bonus).queryByRole('note')).toBeNull();
      });

      it('tells a member who owns none of the bonus students', async () => {
        const bonus = await openBonus(asMember(mine(42)));
        expect(bonus.querySelector('.list-empty')?.textContent).toBe(
          '이 이벤트의 보너스 학생이 내 학생에 없습니다.내 학생 기록하기',
        );
        expect(within(bonus).queryByRole('region', { name: /내 최고 파티/ })).toBeNull();
      });

      it('says so when 내 학생 failed, and draws the party once it is read again', async () => {
        let calls = 0;
        const bonus = await openBonus({
          '/api/v1/me': () => Response.json(member()),
          '/api/v1/me/students': () => {
            calls += 1;
            return calls === 1 ? problem(500, 'internal') : Response.json(mine(2, 3));
          },
        });
        expect(within(bonus).getByRole('alert').textContent).toBe(
          '내 학생을 불러오지 못했습니다. 잠시 뒤 다시 시도해 주세요.',
        );
        expect(within(bonus).queryByRole('region', { name: /내 최고 파티/ })).toBeNull();
        await act(async () => {
          fireEvent.click(within(bonus).getByRole('button', { name: '다시 불러오기' }));
        });
        // The pressed button goes away: the focus waits on the page's h1 (90.7).
        expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1 }));
        expect(await within(bonus).findByRole('region', { name: /내 최고 파티/ })).toBeTruthy();
        expect(within(bonus).queryByRole('alert')).toBeNull();
      });

      it('says 내 학생 loads while a retry runs, and fails again on a failed retry', async () => {
        let calls = 0;
        let answer: (response: Response) => void = () => {};
        const bonus = await openBonus({
          '/api/v1/me': () => Response.json(member()),
          '/api/v1/me/students': () => {
            calls += 1;
            if (calls === 1) return problem(500, 'internal');
            return new Promise<Response>((resolve) => {
              answer = resolve;
            });
          },
        });
        await act(async () => {
          fireEvent.click(within(bonus).getByRole('button', { name: '다시 불러오기' }));
        });
        expect(within(bonus).getByRole('status').textContent).toBe('내 학생을 불러오는 중입니다.');
        expect(within(bonus).queryByRole('alert')).toBeNull();
        await act(async () => answer(problem(500, 'internal')));
        expect(within(bonus).getByRole('alert').textContent).toBe(
          '내 학생을 불러오지 못했습니다. 잠시 뒤 다시 시도해 주세요.',
        );
        expect(within(bonus).queryByRole('status')).toBeNull();
      });

      it('treats a 401 on a retry as a guest at once, not a failed read', async () => {
        let mineCalls = 0;
        let studentCalls = 0;
        const bonus = await openBonus({
          '/api/v1/me': () =>
            mineCalls < 2 ? Response.json(member()) : problem(401, 'unauthenticated'),
          '/api/v1/me/students': () => {
            mineCalls += 1;
            return mineCalls === 1 ? problem(500, 'internal') : problem(401, 'unauthenticated');
          },
          // The page's own read after the session ended never comes back: it must not wait on it.
          '/api/v1/students': () => {
            studentCalls += 1;
            return studentCalls === 1 ? Response.json(students) : new Promise<Response>(() => {});
          },
        });
        await act(async () => {
          fireEvent.click(within(bonus).getByRole('button', { name: '다시 불러오기' }));
        });
        await vi.waitFor(() => expect(within(bonus).getByRole('note')).toBeTruthy());
        expect(within(bonus).queryByRole('alert')).toBeNull();
      });

      it('says the student list failed, for a guest and a member alike, and reads it again', async () => {
        for (const more of [{}, asMember(mine(2, 3))]) {
          let calls = 0;
          const bonus = await openBonus({
            ...more,
            '/api/v1/students': () => {
              calls += 1;
              return calls === 1 ? problem(500, 'internal') : Response.json(students);
            },
          });
          expect(within(bonus).getByRole('alert').textContent).toBe(
            '학생 목록을 불러오지 못했습니다. 잠시 뒤 다시 시도해 주세요.',
          );
          expect(within(bonus).queryByRole('note')).toBeNull();
          expect(within(bonus).queryByRole('region', { name: /내 최고 파티/ })).toBeNull();
          await act(async () => {
            fireEvent.click(within(bonus).getByRole('button', { name: '다시 불러오기' }));
          });
          const again = await screen.findByRole('region', { name: '재화 보너스 학생' });
          await vi.waitFor(() => expect(within(again).queryByRole('alert')).toBeNull());
          cleanup();
        }
      });

      it('draws neither the notice nor the party on an event with no currency list', async () => {
        const guest = await openBonus({}, { currencies: [] });
        expect(guest.textContent).toBe('재화 보너스 학생이 이벤트는 보너스 학생 정보가 없습니다.');
        cleanup();
        const mineBonus = await openBonus(asMember(mine(2, 3)), { currencies: [] });
        expect(mineBonus.textContent).toBe(
          '재화 보너스 학생이 이벤트는 보너스 학생 정보가 없습니다.',
        );
      });
    });

    it('keeps the check off while 내 학생 failed or is loading, and says why on a press', async () => {
      let calls = 0;
      let answer: (response: Response) => void = () => {};
      const details = await openStage({
        '/api/v1/me': () => Response.json(member()),
        '/api/v1/me/students': () => {
          calls += 1;
          if (calls === 1) return problem(500, 'internal');
          return new Promise<Response>((resolve) => {
            answer = resolve;
          });
        },
      });
      // Failed: off in the aria-disabled form, never `disabled`; a press keeps it off and says why.
      expect(check(details).getAttribute('aria-disabled')).toBe('true');
      expect(check(details).disabled).toBe(false);
      fireEvent.click(check(details));
      expect(check(details).checked).toBe(false);
      expect(pluses(details)).toEqual([]);
      expect(rateLine(details)).toBeUndefined();
      expect(within(details).getByRole('status').textContent).toBe('내 학생을 불러오지 못했어요');
      // The retry reads 내 학생 again: loading, still off, with its own reason.
      fireEvent.click(within(details).getByRole('button', { name: '다시 불러오기' }));
      // The press removed itself: the focus waits on the check box.
      expect(document.activeElement).toBe(check(details));
      expect(check(details).getAttribute('aria-disabled')).toBe('true');
      fireEvent.click(check(details));
      expect(check(details).checked).toBe(false);
      expect(pluses(details)).toEqual([]);
      expect(within(details).getByRole('status').textContent).toBe('내 학생을 불러오는 중이에요');
      // Read: the check works, with the member's parties.
      await act(async () => answer(Response.json(mine(2, 3))));
      expect(check(details).getAttribute('aria-disabled')).toBeNull();
      fireEvent.click(check(details));
      expect(check(details).checked).toBe(true);
      expect(pluses(details)).toEqual(['보너스 +7', '보너스 +1']);
    });
  });
});
