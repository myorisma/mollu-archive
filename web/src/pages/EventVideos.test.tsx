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

function openEvent() {
  openAt('/stories/events/801');
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const answers: Record<string, () => Response> = {
      '/api/v1/me': notLoggedIn,
      '/api/v1/events/801': () => Response.json(DETAIL),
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
