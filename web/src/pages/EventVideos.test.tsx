import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import type { EventDetail } from '../api';
import { GUIDE_VIDEOS, OFFICIAL_VIDEOS } from '../eventVideos';
import { notLoggedIn, openAt } from '../testing/fakeServer';

// 영상 and the 챌린지 guides on the event page (direction.md 90.8, 90.9; rework plan 7.4), with
// made-up events and made-up video IDs put into the lists for each test.

const span = (startsAt: string, endsAt: string | null = null) => ({ startsAt, endsAt });

const stage = (kind: 'quest' | 'challenge', number: number, mark: 'ex' | null = null) => ({
  stageId: (kind === 'quest' ? 100 : 200) + number + (mark ? 50 : 0),
  kind,
  mark,
  number,
  name: `가짜 ${kind === 'quest' ? '퀘스트' : '챌린지'} ${mark ?? number}`,
  level: 30,
  terrain: 'street',
  armorTypes: ['light'],
  seconds: null,
  turns: null,
  starSeconds: null,
  runs: ['first'],
});

const DETAIL = {
  eventId: 801,
  name: '가짜 축제',
  runs: [{ runType: 'first', global: span('2024-03-05T02:00:00Z', '2024-03-19T02:00:00Z') }],
  bannerUrl: '/images/events/banner/801.webp',
  currencies: [
    {
      itemId: 10,
      order: 1,
      name: '가짜 재화',
      region: 'global',
      list: 'first',
      students: [{ studentId: 1, bonusBp: 1000 }],
    },
  ],
  pickups: [],
  stages: [
    stage('quest', 1),
    stage('challenge', 1),
    stage('challenge', 2),
    stage('challenge', 1, 'ex'),
  ],
  rerunDiffers: false,
} as unknown as EventDetail;

function openEvent(detail: EventDetail = DETAIL) {
  openAt('/stories/events/801');
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const answers: Record<string, () => Response> = {
      '/api/v1/me': notLoggedIn,
      '/api/v1/events/801': () => Response.json(detail),
      '/api/v1/students': () =>
        Response.json({ anyReleasedOn: false, students: [{ id: 1, name: '하나' }] }),
    };
    const answer = answers[String(input)];
    if (!answer) throw new TypeError(`Unexpected fetch: ${String(input)}`);
    return answer();
  });
  vi.stubGlobal('fetch', fetchMock);
  render(<App />);
  return screen.findByRole('heading', { level: 1, name: '가짜 축제' });
}

const h2s = () =>
  within(screen.getByRole('main'))
    .getAllByRole('heading', { level: 2 })
    .map((h) => h.textContent);
const frames = () => [...document.querySelectorAll('iframe')];

// The lists as entered, kept aside: each test puts in its own made-up videos.
const entered = { official: [...OFFICIAL_VIDEOS], guides: [...GUIDE_VIDEOS] };

beforeEach(() => {
  OFFICIAL_VIDEOS.length = 0;
  GUIDE_VIDEOS.length = 0;
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-10T03:00:00Z'));
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  // Set by a test where jsdom has none.
  delete (document as { elementsFromPoint?: unknown }).elementsFromPoint;
  vi.useRealTimers();
  vi.unstubAllGlobals();
  OFFICIAL_VIDEOS.splice(0, Infinity, ...entered.official);
  GUIDE_VIDEOS.splice(0, Infinity, ...entered.guides);
  openAt('/');
});

describe('영상 (90.8)', () => {
  it('is absent for an event with no video, and every challenge says it has no guide', async () => {
    OFFICIAL_VIDEOS.push({ eventIds: [802], region: 'kr', kind: 'pv', videoId: 'aaaaaaaaaaa' });
    await openEvent();
    expect(h2s()).toEqual(['보너스 학생', '스테이지']);
    expect(screen.getAllByText('아직 고른 공략 영상이 없어요.')).toHaveLength(3);
    expect(frames()).toHaveLength(0);
  });

  it('comes after the head, before 보너스 학생, with one line for an empty half', async () => {
    OFFICIAL_VIDEOS.push(
      { eventIds: [801], region: 'kr', kind: 'pv', videoId: 'aaaaaaaaaaa' },
      { eventIds: [801], region: 'kr', kind: 'pv', videoId: 'bbbbbbbbbbb' },
      { eventIds: [800, 801], region: 'kr', kind: 'music', videoId: 'ccccccccccc' },
    );
    await openEvent();
    expect(h2s()).toEqual(['영상', '보너스 학생', '스테이지']);
    const videos = screen.getByRole('region', { name: '영상' });
    expect(
      within(videos)
        .getAllByRole('heading', { level: 3 })
        .map((h) => h.textContent),
    ).toEqual(['한국', '일본']);
    const plates = within(videos).getAllByRole('button');
    expect(plates).toHaveLength(3);
    ['참고 영상 재생: 한국 PV 1', '참고 영상 재생: 한국 PV 2', '참고 영상 재생: 한국 음악'].forEach(
      (name, index) => {
        expect(within(videos).getByRole('button', { name })).toBe(plates[index]);
      },
    );
    expect([...videos.querySelectorAll('.ev-video-label')].map((p) => p.textContent)).toEqual([
      'PV 1',
      'PV 2',
      '음악',
    ]);
    expect(videos.textContent).toContain('아직 넣은 일본 공식 영상이 없어요.');
    // The plate is the event's own picture, never YouTube's thumbnail.
    expect(videos.querySelector('.ev-video-plate img')?.getAttribute('src')).toBe(DETAIL.bannerUrl);
  });

  it('loads the player only on a press, one at a time, and gives the focus back on close', async () => {
    OFFICIAL_VIDEOS.push(
      { eventIds: [801], region: 'kr', kind: 'pv', videoId: 'aaaaaaaaaaa' },
      { eventIds: [801], region: 'jp', kind: 'pv', videoId: 'bbbbbbbbbbb' },
    );
    await openEvent();
    expect(frames()).toHaveLength(0);
    expect(document.body.innerHTML).not.toContain('youtube');

    fireEvent.click(screen.getByRole('button', { name: '참고 영상 재생: 한국 PV' }));
    expect(frames().map((frame) => frame.src)).toEqual([
      'https://www.youtube-nocookie.com/embed/aaaaaaaaaaa?autoplay=1',
    ]);
    expect(document.activeElement).toBe(frames()[0]);
    expect(screen.getByRole('link', { name: /YouTube에서 보기/ }).getAttribute('href')).toBe(
      'https://www.youtube.com/watch?v=aaaaaaaaaaa',
    );
    expect(screen.queryByRole('button', { name: '참고 영상 재생: 한국 PV' })).toBeNull();

    // Another press closes the first: its plate comes back, the new player takes the focus.
    fireEvent.click(screen.getByRole('button', { name: '참고 영상 재생: 일본 PV' }));
    expect(frames().map((frame) => frame.src)).toEqual([
      'https://www.youtube-nocookie.com/embed/bbbbbbbbbbb?autoplay=1',
    ]);
    expect(document.activeElement).toBe(frames()[0]);
    screen.getByRole('button', { name: '참고 영상 재생: 한국 PV' });

    fireEvent.click(screen.getByRole('button', { name: '영상 닫기' }));
    expect(frames()).toHaveLength(0);
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: '참고 영상 재생: 일본 PV' }),
    );
  });

  it('holds the place with a quiet panel while the player is small', async () => {
    let seen: ((entries: Partial<IntersectionObserverEntry>[]) => void) | null = null;
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(callback: typeof seen) {
          seen = callback;
        }
        observe() {}
        disconnect() {}
      },
    );
    OFFICIAL_VIDEOS.push({ eventIds: [801], region: 'kr', kind: 'pv', videoId: 'aaaaaaaaaaa' });
    await openEvent();
    fireEvent.click(screen.getByRole('button', { name: '참고 영상 재생: 한국 PV' }));
    act(() =>
      seen?.([{ isIntersecting: false, boundingClientRect: { bottom: -20 } as DOMRectReadOnly }]),
    );
    expect(document.querySelector('.read-player')?.className).toBe('read-player is-mini is-dock');
    expect(document.querySelector('.video-mini-note')?.textContent).toBe(
      '▶ 작은 플레이어에서 재생 중',
    );
    act(() =>
      seen?.([{ isIntersecting: true, boundingClientRect: { bottom: 300 } as DOMRectReadOnly }]),
    );
    expect(document.querySelector('.video-mini-note')).toBeNull();
  });
});

describe('챌린지 guides (90.8)', () => {
  it('shows a challenge its own guides with the channel, the Ex one by its mark', async () => {
    GUIDE_VIDEOS.push(
      { eventId: 801, number: 2, videoId: 'ggggggggggg', channel: '가짜 채널' },
      { eventId: 801, number: 'ex', videoId: 'hhhhhhhhhhh', channel: '다른 가짜 채널' },
      { eventId: 802, number: 1, videoId: 'iiiiiiiiiii', channel: '남의 채널' },
    );
    await openEvent();
    const card = (name: string) =>
      screen.getByRole('heading', { level: 4, name }).closest('li') as HTMLElement;
    expect(card('가짜 챌린지 1').textContent).toContain('아직 고른 공략 영상이 없어요.');
    const second = card('가짜 챌린지 2');
    expect(second.querySelector('.ev-guide-credit')?.textContent).toBe('공략 영상가짜 채널');
    expect(card('가짜 챌린지 ex').querySelector('.ev-guide-credit')?.textContent).toBe(
      '공략 영상다른 가짜 채널',
    );
    expect(frames()).toHaveLength(0);

    fireEvent.click(
      within(second).getByRole('button', { name: '참고 영상 재생: 공략 영상 가짜 채널' }),
    );
    expect(frames().map((frame) => frame.src)).toEqual([
      'https://www.youtube-nocookie.com/embed/ggggggggggg?autoplay=1',
    ]);
    // The guide's press is not the stage's: the card is not chosen.
    expect(second.className).toBe('ev-challenge');
  });
});

/**
 * Made-up boxes for jsdom, which lays nothing out: each element of [boxes] gives its first box on
 * the first read and its second on every later one (before and after a change of the page).
 */
function fakeBoxes(boxes: [Element, Partial<DOMRect>, Partial<DOMRect>][]) {
  const reads = new Map<Element, number>();
  const real = Element.prototype.getBoundingClientRect;
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const box = boxes.find(([element]) => element === this);
    if (!box) return real.call(this);
    const count = reads.get(this) ?? 0;
    reads.set(this, count + 1);
    return {
      top: 0,
      bottom: 0,
      left: 0,
      right: 390,
      ...(count === 0 ? box[1] : box[2]),
    } as DOMRect;
  });
}

describe('the page stays put (review of code PR 603)', () => {
  it('keeps the stage row on the screen where it was when the small player closes', async () => {
    OFFICIAL_VIDEOS.push(
      { eventIds: [801], region: 'kr', kind: 'pv', videoId: 'aaaaaaaaaaa' },
      { eventIds: [801], region: 'kr', kind: 'pv', videoId: 'bbbbbbbbbbb' },
    );
    await openEvent();
    fireEvent.click(screen.getByRole('button', { name: '참고 영상 재생: 한국 PV 1' }));
    const slot = document.querySelector('.read-player-slot') as Element;
    const label = document.querySelector('.ev-video-label') as Element;
    const row = document.querySelector('.ev-stage') as Element;
    // The player's place is above the view. Closing it, PV 2 comes back beside PV 1: the label
    // moves up by less than the content below it, which moves a row more.
    fakeBoxes([
      [slot, { top: -900, bottom: -500 }, { top: -900, bottom: -500 }],
      [label, { top: -480 }, { top: -615 }],
      [row, { top: 300 }, { top: 30 }],
    ]);
    vi.stubGlobal('innerHeight', 800);
    document.elementsFromPoint = vi.fn(() => [row, document.body, document.documentElement]);
    const scrollBy = vi.fn();
    vi.stubGlobal('scrollBy', scrollBy);
    fireEvent.click(screen.getByRole('button', { name: '영상 닫기' }));
    expect(scrollBy).toHaveBeenCalledWith({ top: -270, behavior: 'instant' });
  });

  it('keeps the pressed plate where it was when the player moves to it', async () => {
    OFFICIAL_VIDEOS.push(
      { eventIds: [801], region: 'kr', kind: 'pv', videoId: 'aaaaaaaaaaa' },
      { eventIds: [801], region: 'kr', kind: 'pv', videoId: 'bbbbbbbbbbb' },
    );
    await openEvent();
    fireEvent.click(screen.getByRole('button', { name: '참고 영상 재생: 한국 PV 1' }));
    const second = screen.getByRole('button', { name: '참고 영상 재생: 한국 PV 2' });
    const place = second.closest('li') as Element;
    // PV 1's player closes above it: without a fix the pressed place jumps up by 200.
    fakeBoxes([[place, { top: 400 }, { top: 200 }]]);
    const scrollBy = vi.fn();
    vi.stubGlobal('scrollBy', scrollBy);
    fireEvent.click(second);
    expect(scrollBy).toHaveBeenCalledWith({ top: -200, behavior: 'instant' });
  });
});

describe('a guide on a run switch (review of code PR 603)', () => {
  it('closes with its card and does not come back playing', async () => {
    const only = (runs: string[], more: object) => ({ ...stage('challenge', 1), runs, ...more });
    const detail = {
      ...DETAIL,
      runs: [
        { runType: 'first', global: span('2024-03-05T02:00:00Z', '2024-03-19T02:00:00Z') },
        { runType: 'rerun', global: span('2026-12-03T02:00:00Z', '2026-12-17T02:00:00Z') },
      ],
      stages: [
        only(['rerun'], { stageId: 201 }),
        only(['first', 'rerun'], { stageId: 202, number: 2, name: '가짜 챌린지 2' }),
      ],
      rerunDiffers: true,
    } as unknown as EventDetail;
    GUIDE_VIDEOS.push({ eventId: 801, number: 1, videoId: 'ggggggggggg', channel: '가짜 채널' });
    await openEvent(detail);
    fireEvent.click(screen.getByRole('button', { name: '참고 영상 재생: 공략 영상 가짜 채널' }));
    expect(frames()).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: '원본' }));
    expect(frames()).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: '복각' }));
    expect(frames()).toHaveLength(0);
    screen.getByRole('button', { name: '참고 영상 재생: 공략 영상 가짜 채널' });
  });
});

describe('small points (review of code PR 603; design, 2026-12-27)', () => {
  it('opens one player for one of two Ex challenges with the same guide', async () => {
    const detail = {
      ...DETAIL,
      stages: [
        { ...stage('challenge', 1, 'ex'), stageId: 251 },
        { ...stage('challenge', 2, 'ex'), stageId: 252, name: '다른 가짜 Ex' },
      ],
    } as unknown as EventDetail;
    GUIDE_VIDEOS.push({ eventId: 801, number: 'ex', videoId: 'ggggggggggg', channel: '가짜 채널' });
    await openEvent(detail);
    const plates = screen.getAllByRole('button', { name: '참고 영상 재생: 공략 영상 가짜 채널' });
    expect(plates).toHaveLength(2);
    fireEvent.click(plates[0]);
    expect(frames()).toHaveLength(1);
  });

  it('shows a whole label in parts, one span each, with no title', async () => {
    OFFICIAL_VIDEOS.push({
      eventIds: [801],
      region: 'kr',
      kind: 'character_song',
      videoId: 'aaaaaaaaaaa',
      title: '캐릭터 송 · 아주 긴 가짜 학생 이름',
    });
    await openEvent();
    const label = document.querySelector('.ev-video-label');
    expect(label?.textContent).toBe('캐릭터 송 · 아주 긴 가짜 학생 이름');
    expect([...(label?.querySelectorAll('span') ?? [])].map((part) => part.textContent)).toEqual([
      '캐릭터 송 ·',
      '아주 긴 가짜 학생 이름',
    ]);
    expect(label?.hasAttribute('title')).toBe(false);
  });

  it('shows the plain plate, not the name card, for an event with no picture', async () => {
    OFFICIAL_VIDEOS.push({ eventIds: [801], region: 'kr', kind: 'pv', videoId: 'aaaaaaaaaaa' });
    await openEvent({ ...DETAIL, bannerUrl: null, keyArtUrl: null });
    const plate = screen.getByRole('button', { name: '참고 영상 재생: 한국 PV' });
    expect(plate.querySelector('.ev-fallback')).toBeNull();
    expect(plate.querySelector('img')).toBeNull();
    expect(plate.querySelector('.ev-art.is-plain')).not.toBeNull();
    // The head keeps its name card.
    expect(document.querySelector('.ev-head .ev-fallback')).not.toBeNull();
  });
});
