import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import type { EventDetail, EventItem } from '../api';
import { member, notLoggedIn, openAt, problem } from '../testing/fakeServer';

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

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-10T03:00:00Z'));
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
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
  stages: [],
  rerunDiffers: false,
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
    fireEvent.error(picture());
    expect(picture().getAttribute('src')).toBe(RUNNING.bannerUrl);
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
    expect(runs).toEqual(['2024년 3월 5일 ~ 3월 19일', '복각2026년 12월 3일 ~ 12월 17일']);

    // One h2 per block (90.8): no pickups, so no 픽업 학생; 스테이지 keeps its h2 with one line.
    expect(
      within(main)
        .getAllByRole('heading', { level: 2 })
        .map((h) => h.textContent),
    ).toEqual(['보너스 학생', '스테이지']);
    expect(main.textContent).toContain('이 이벤트의 스테이지 정보가 아직 없어요.');
    // The empty currency is not drawn; the others keep their "재화 n" by order, each an h3.
    expect(
      within(main)
        .getAllByRole('heading', { level: 3 })
        .map((h) => h.textContent),
    ).toEqual(['재화 1', '가짜 재화']);
    // Cut with "…" on a narrow page: the whole heading, the fallback too, is in its title.
    expect(
      within(main)
        .getAllByRole('heading', { level: 3 })
        .map((h) => h.getAttribute('title')),
    ).toEqual(['재화 1', '가짜 재화']);
    const first = screen.getByRole('region', { name: '재화 1' });
    expect(
      within(first)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual(['두리+20%', '하나+10%']);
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
            { runType: 'first', state: 'confirmed', studentIds: [1] },
            { runType: 'rerun', state: 'confirmed', studentIds: [2, 9] },
            { runType: 'permanent', state: 'forecast', studentIds: [1] },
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
      '2024년 3월 5일 ~ 3월 19일',
      '복각2026년 12월 3일 ~ 12월 17일',
      '예상일본 서버 기준',
    ]);
    expect(runs.map((run) => run.querySelectorAll('.portrait-name').length)).toEqual([1, 2, 1]);
    // The band says the run: 신규 on the first, 복각 on the rerun; a student the list lacks is 학생 {ID}.
    expect(runs[0].textContent).toContain('신규');
    expect(runs[1].textContent).toContain('복각');
    expect(runs[1].textContent).toContain('학생 9');
  });

  it('draws one panel without dates when every run has the same students, none without pickups', async () => {
    openAt('/stories/events/801');
    stubFetch({
      '/api/v1/events/801': () =>
        Response.json({
          ...DETAIL,
          pickups: [
            { runType: 'first', state: 'confirmed', studentIds: [1, 2] },
            { runType: 'rerun', state: 'confirmed', studentIds: [2, 1] },
          ],
        }),
      '/api/v1/students': () => Response.json(STUDENTS),
    });
    render(<App />);
    const region = await screen.findByRole('region', { name: '픽업 학생' });
    expect(region.querySelectorAll('.ev-pickup-run').length).toBe(1);
    expect(region.querySelector('.ev-pickup-line')).toBeNull();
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
    // A challenge without a goal shows none; no guide picked yet.
    expect(cards[0].querySelector('.ev-goal')).toBeNull();
    expect(cards[0].textContent).toContain('아직 고른 공략 영상이 없어요.');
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
    const named = screen.getByRole('region', { name: '가짜 재화' });
    expect(rows(named)).toEqual(['(grey) 학생 3+12.5%, 미보유']);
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
