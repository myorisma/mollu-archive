import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App, routes } from '../App';
import type {
  RecruitmentBanner,
  RecruitmentList,
  RecruitmentPeriodRecords,
  RecruitmentRecord,
  RecruitmentRecordPage,
  Student,
} from '../api';
import {
  clearCsrfCookie,
  fakeServer,
  member,
  notLoggedIn,
  problem,
  type Sent,
  setCsrfCookie,
  settle,
  signupStatus,
} from '../testing/fakeServer';
import { banner, record } from '../testing/recruitmentFixtures';
import { doneToast } from '../testing/toasts';
import { forgetPeriodsForTests } from './RecruitmentFormPage';

afterEach(() => {
  cleanup();
  clearCsrfCookie();
  vi.unstubAllGlobals();
  forgetPeriodsForTests();
});

function student(id: number, name: string, starGrade = 3): Student {
  return {
    id,
    name,
    aliases: [],
    attackType: 'explosion',
    defenseType: 'light',
    exTags: [],
    hasUniqueItem: true,
    releasedGlobal: true,
    releasedJp: true,
    role: 'striker',
    tacticRole: 'dealer',
    starGrade,
  };
}

const STUDENTS = [student(101, '학생가(수영복)'), student(7, '코토네'), student(9, '별둘', 2)];

const SAVED = record({
  banner: banner({ id: 1, recorded: true, event: { id: 5, name: '시험 이벤트' } }),
  memo: '비밀',
});
const OTHER = record({
  banner: banner({ id: 2, recorded: true, pickups: [{ id: 7, name: '코토네' }] }),
  students: [],
  star3Count: 0,
  startStack: 7,
  endStack: 37,
});

type RecruitmentPeriodGems = NonNullable<RecruitmentPeriodRecords['gems']>;

/** A period result from 2026-11-10 (plan 5.3): 100 pulls, 20 other tickets, 20 free, 1 ticket. */
function gems(over: Partial<RecruitmentPeriodGems> = {}): RecruitmentPeriodGems {
  return {
    carriedIn: 0,
    carriedOut: 0,
    freePulls: 20,
    gems: 6000,
    leftTickets: 0,
    mileageEarned: 100,
    otherTicketPulls: 20,
    override: null,
    overrideMismatch: false,
    paidBelowZero: false,
    paidPulls: 50,
    ticketsUsed: 1,
    ...over,
  };
}

function list(over: Partial<RecruitmentList> = {}): RecruitmentList {
  return {
    periods: [
      {
        id: 10,
        startsAt: '2026-12-08T02:00:00Z',
        endsAt: '2026-12-22T01:59:00Z',
        pulls: 100,
        mileageTickets: 1,
        records: [SAVED, OTHER],
      },
    ],
    pityAuto: true,
    addNewStudents: 'ask',
    stacks: { regular: { bannerId: 1, endStack: 7 }, special: null },
    stats: {
      records: 2,
      ceilings: 0,
      halfSuccesses: 1,
      halfFailures: 0,
      gemPulls: 50,
      ticketPulls: 10,
      freePulls: 10,
      gemsSpent: 6000,
      mileageTickets: 1,
      general: { pulls: 100, star3: 1, pickups: 1, namedPulls: 100, exchanges: 0 },
      fes: { pulls: 0, star3: 0, pickups: 0, namedPulls: 0, exchanges: 0 },
    },
    ...over,
  };
}

type Answer = (request: Sent) => Response | Promise<Response>;

function serve(answers: Record<string, Answer> = {}) {
  setCsrfCookie('token');
  return fakeServer({
    'GET /api/v1/me': () => Response.json(member()),
    'GET /api/v1/signup': () => Response.json(signupStatus()),
    'GET /api/v1/students': () => Response.json({ students: STUDENTS, anyReleasedOn: false }),
    'GET /api/v1/me/recruitment': () => Response.json(list()),
    'GET /api/v1/me/students': () => Response.json({ students: [] }),
    ...answers,
  });
}

async function open(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<App router={router} />);
  await act(() => settle());
  return router;
}

const click = async (element: HTMLElement) => {
  await act(async () => {
    fireEvent.click(element);
  });
  await act(() => settle());
};

const search = () => screen.getByRole('combobox', { name: '이름으로 찾기' });
const optionNames = () => screen.queryAllByRole('option').map((row) => row.textContent);

/** Finds [name] in the form's 이름으로 찾기 and presses Enter: one copy (direction.md 94.1). */
async function add(name: string) {
  fireEvent.change(search(), { target: { value: name } });
  fireEvent.keyDown(search(), { key: 'Enter' });
  await act(() => settle());
}

describe('the list', () => {
  it('says a stack whose last record has no end stack is not known, not 0', async () => {
    serve({
      'GET /api/v1/me/recruitment': () =>
        Response.json(
          list({ stacks: { regular: { bannerId: 1, endStack: null }, special: null } }),
        ),
    });
    await open('/me/recruitment');
    expect(screen.queryByRole('img', { name: '통상 스택 0/200' })).toBeNull();
    expect(screen.getByRole('img', { name: '통상 스택 모름' })).toBeTruthy();
    expect(screen.queryByText('반천장까지 100')).toBeNull();
  });

  it('links the guide in the h1 row, before 기록하기, in the same tab (72.8)', async () => {
    serve();
    await open('/me/recruitment');
    const link = screen.getByRole('link', { name: '모집 규칙 안내' });
    expect(link.getAttribute('href')).toBe('/guides/recruitment');
    expect(link.getAttribute('target')).toBeNull();
    const group = link.parentElement as HTMLElement;
    expect(
      within(group)
        .getAllByRole('link')
        .map((each) => each.textContent),
    ).toEqual(['모집 규칙 안내', '기록하기']);
  });

  it('links the guide while signed out too: the guide is public (72.8)', async () => {
    fakeServer({
      'GET /api/v1/me': () => problem(500),
      'GET /api/v1/signup': () => Response.json(signupStatus()),
    });
    await open('/me/recruitment');
    expect(screen.getByRole('heading', { level: 1, name: '내 모집 기록' })).toBeTruthy();
    const link = screen.getByRole('link', { name: '모집 규칙 안내' });
    expect(link.getAttribute('href')).toBe('/guides/recruitment');
  });

  it('shows the stacks, the period with its mileage, and a card per record', async () => {
    // The period result from 2026-11-10 only here: the form tests keep the fields without it.
    serve({
      'GET /api/v1/me/recruitment': () =>
        Response.json(list({ periods: [{ ...list().periods[0], gems: gems() }] })),
    });
    await open('/me/recruitment');
    const main = screen.getByRole('main');
    expect(within(main).getByRole('heading', { level: 1, name: '내 모집 기록' })).toBeTruthy();
    expect(document.title).toBe('내 모집 기록 · 몰루 아카이브');
    expect(within(main).getByRole('link', { name: '기록하기' }).getAttribute('href')).toBe(
      '/me/recruitment/new',
    );

    const stacks = within(main).getByRole('region', { name: '모집 스택' });
    expect(within(stacks).getByRole('img', { name: '통상 스택 7/200' })).toBeTruthy();
    expect(within(stacks).getByRole('img', { name: '한정 스택 0/200' })).toBeTruthy();
    expect(stacks.textContent).toContain('반천장까지 93');
    expect(stacks.textContent).toContain('기록이 없어요');
    // The scopes' banners as solid small tags, not words (63.2, 2026-12-22).
    expect(
      [...stacks.querySelectorAll('.rr-gauge-foot .plate-tag.is-solid.is-s')].map(
        (tag) => tag.textContent,
      ),
    ).toEqual(['통상', '한정', '페스']);
    expect(stacks.querySelector('.rr-gauge-to')?.textContent).toBe('반천장까지 93');

    expect(main.textContent).toContain('2026.12.08 ~ 12.22');
    expect(main.querySelector('.rr-period-mileage')?.textContent).toBe(
      '기록한 모집 100회 · 청휘석 6,000개직접 고치기',
    );
    const card = within(main).getByRole('article', { name: '학생가(수영복)' });
    expect(
      within(card).getByRole('link', { name: '학생가(수영복) 기록 편집' }).getAttribute('href'),
    ).toBe('/me/recruitment/1');
    expect(main.querySelector('.rr-event-head')?.textContent).toBe('시험 이벤트');
    // The total only: the split stays on the record's own page (85.5).
    expect(card.querySelector('.rr-pulls')?.textContent).toBe('70회');
    expect(card.textContent).not.toContain('청휘석');
    expect(card.textContent).toContain('반천장 성공');
    expect(card.textContent).toContain('✎ 메모');
    // The memo itself stays in the form.
    expect(main.textContent).not.toContain('비밀');
    const other = within(main).getByRole('article', { name: '코토네' });
    expect(other.textContent).toContain('★3 없음');
    expect(other.textContent).toContain('픽업 못 얻음');
  });

  const onePeriod = (period: Partial<RecruitmentPeriodRecords>) =>
    serve({
      'GET /api/v1/me/recruitment': () =>
        Response.json(list({ periods: [{ ...list().periods[0], ...period }] })),
    });

  it('shows the total and the wide-only 청휘석 in the heading, no split and no 청휘석 on a card (78.2 C)', async () => {
    const all = record({ pulls: 200, gemPulls: 200, ticketPulls: 0, freePulls: 0 });
    onePeriod({
      pulls: 200,
      records: [all],
      gems: gems({
        freePulls: 0,
        otherTicketPulls: 0,
        gems: 19200,
        paidPulls: 160,
        ticketsUsed: 4,
      }),
    });
    await open('/me/recruitment');
    const main = screen.getByRole('main');
    const line = main.querySelector('.rr-period-mileage');
    expect(line?.textContent).toBe('기록한 모집 200회 · 청휘석 19,200개직접 고치기');
    // The 청휘석 part is its own span, hidden under a 40rem list by a container query.
    expect(line?.querySelector('.rr-period-gems')?.textContent).toBe(' · 청휘석 19,200개');
    // The split moved to the 직접 고치기 dialog; n = 0 hides 남은 티켓; no typed mark.
    expect(main.textContent).not.toContain('티켓 4장 사용');
    expect(main.textContent).not.toContain('남은 티켓');
    expect(line?.querySelector('.rr-quiet')).toBeNull();
    const card = within(main).getByRole('article', { name: '학생가(수영복)' });
    expect(card.querySelector('.rr-pulls')?.textContent).toBe('200회');
  });

  it('says the tickets left in Bold on a last period that carries one out (plan P3)', async () => {
    onePeriod({ gems: gems({ carriedOut: 1, leftTickets: 1 }) });
    await open('/me/recruitment');
    const line = screen.getByRole('main').querySelector('.rr-period-mileage');
    expect(line?.textContent).toBe('기록한 모집 100회 · 청휘석 6,000개 · 남은 티켓 1장직접 고치기');
    expect(line?.querySelector('.rr-period-left')?.textContent).toBe('남은 티켓 1장');
  });

  it('marks typed values apart, then the tickets left, in that order (78.2 C)', async () => {
    onePeriod({
      pulls: 110,
      gems: gems({
        gems: 7200,
        carriedIn: 1,
        mileageEarned: 2,
        // The server's n (plan 5.7 P2): 1 carried in + 2 earned − 2 typed.
        leftTickets: 1,
        override: { gemPulls: 60, ticketPulls: 20, freePulls: 30 },
      }),
    });
    await open('/me/recruitment');
    const main = screen.getByRole('main');
    expect(main.querySelector('.rr-period-mileage')?.textContent).toBe(
      '기록한 모집 110회 · 청휘석 7,200개 직접 입력한 값 · 남은 티켓 1장직접 고치기',
    );
    // The mark in 2xs --ink-muted (.rr-quiet), one space after, not one more "·" part.
    const mark = main.querySelector('.rr-period-mileage .rr-quiet');
    expect(mark?.textContent).toBe('직접 입력한 값');
    expect(main.textContent).not.toContain('· 직접 입력한 값');
    expect(main.textContent).not.toContain('티켓 모집');
  });

  it('shows a typed period with no ticket left without 남은 티켓 (78.2 C)', async () => {
    onePeriod({
      gems: gems({
        carriedIn: 0,
        mileageEarned: 1,
        override: { gemPulls: 50, ticketPulls: 10, freePulls: 40 },
      }),
    });
    await open('/me/recruitment');
    const line = screen.getByRole('main').querySelector('.rr-period-mileage');
    expect(line?.textContent).toBe('기록한 모집 100회 · 청휘석 6,000개 직접 입력한 값직접 고치기');
  });

  it('warns under the heading when tickets and free pulls pass the pulls (design D4)', async () => {
    onePeriod({ gems: gems({ gems: 0, paidPulls: 0, paidBelowZero: true }) });
    await open('/me/recruitment');
    const warning = screen.getByRole('main').querySelector('.rr-period .rr-warning');
    expect(warning?.textContent).toBe(
      '!마일리지 티켓과 다른 티켓·무료를 더하면 이번 기간 모집 횟수보다 많아요.',
    );
  });

  it('shows only the total on a card before 2026-11-10 too: no split, no 청휘석 (85.5)', async () => {
    const OCTOBER = { startsAt: '2026-10-27T02:00:00Z', endsAt: '2026-11-10T02:00:00Z' };
    onePeriod({
      ...OCTOBER,
      mileageTickets: null,
      gems: null,
      records: [record({ banner: banner({ recorded: true, ...OCTOBER }) })],
    });
    await open('/me/recruitment');
    const main = screen.getByRole('main');
    const card = within(main).getByRole('article', { name: '학생가(수영복)' });
    expect(card.querySelector('.rr-pulls')?.textContent).toBe('70회');
    expect(card.textContent).not.toContain('청휘석');
    expect(main.textContent).not.toContain('기록한 모집');
    expect(main.querySelector('.rr-period .rr-warning')).toBeNull();
  });

  it('finds records by student or event name', async () => {
    serve();
    await open('/me/recruitment');
    const search = screen.getByRole('textbox', { name: '학생·이벤트 이름 찾기' });
    fireEvent.change(search, { target: { value: '시험이벤트' } });
    expect(
      screen.getAllByRole('article').map((card) => card.querySelector('h4')?.textContent),
    ).toEqual(['학생가(수영복)']);
    fireEvent.change(search, { target: { value: '없는이름' } });
    expect(screen.queryAllByRole('article')).toEqual([]);
  });

  it('has one surface and 첫 기록하기 with no record, and the gauges at 0', async () => {
    serve({
      'GET /api/v1/me/recruitment': () =>
        Response.json(list({ periods: [], stacks: { regular: null, special: null } })),
    });
    await open('/me/recruitment');
    const main = screen.getByRole('main');
    expect(main.textContent).toContain('아직 모집 기록이 없어요.');
    expect(
      within(main)
        .getAllByRole('link', { name: /기록하기/ })
        .map((link) => link.textContent),
    ).toEqual(['첫 기록하기']);
    expect(within(main).getByRole('img', { name: '통상 스택 0/200' })).toBeTruthy();
  });

  it('says a load error with its status and loads again', async () => {
    let calls = 0;
    serve({
      'GET /api/v1/me/recruitment': () => {
        calls += 1;
        return calls === 1 ? problem(500) : Response.json(list());
      },
    });
    await open('/me/recruitment');
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toContain('모집 기록을 불러오지 못했습니다.');
    expect(alert.textContent).toContain('(HTTP 500)');
    expect(screen.getByRole('link', { name: '기록하기' })).toBeTruthy();
    await click(within(alert).getByRole('button', { name: '다시 불러오기' }));
    expect(screen.getAllByRole('article')).toHaveLength(2);
  });

  it('sends a guest home with the login notice', async () => {
    fakeServer({
      'GET /api/v1/me': notLoggedIn,
      'GET /api/v1/signup': () => Response.json(signupStatus()),
    });
    const router = await open('/me/recruitment');
    expect(router.state.location.pathname).toBe('/');
    expect(screen.getByText('로그인하면 볼 수 있는 페이지예요')).toBeTruthy();
  });
});

function recordPage(over: Partial<RecruitmentRecordPage> = {}): RecruitmentRecordPage {
  return { banner: SAVED.banner, record: SAVED, prefill: { value: 37, fromBannerId: 2 }, ...over };
}

describe('the record card (63.4, 2026-12-22 rework)', () => {
  const copy = (studentId: number, kind: 'pickup' | 'otherPickup' | 'other', isNew = false) => ({
    studentId,
    kind,
    pityTag: kind === 'pickup' ? ('half' as const) : null,
    tagSource: 'auto' as const,
    isNew,
  });
  const EVENT = { id: 5, name: '시험 이벤트' };
  const records = [
    record({
      banner: banner({ id: 1, recorded: true, event: EVENT, rerun: true }),
      students: [copy(7, 'other'), copy(101, 'pickup', true), copy(7, 'other')],
      star3Count: 3,
    }),
    record({
      banner: banner({
        id: 2,
        recorded: true,
        type: 'special_pickup',
        stackScope: 'special',
        pickups: [{ id: 7, name: '코토네' }],
      }),
      students: [],
      star3Count: 0,
      halfFailures: 1,
    }),
    record({
      banner: banner({
        id: 3,
        recorded: true,
        type: 'fes',
        stackScope: 'special',
        event: EVENT,
        pickups: [{ id: 7, name: '코토네' }],
      }),
      students: [{ ...copy(7, 'pickup'), pityTag: 'ceiling' }],
    }),
    record({
      banner: banner({
        id: 4,
        recorded: true,
        type: 'recollect',
        stackScope: 'none',
        pickups: [{ id: 7, name: '코토네' }],
      }),
      students: [{ ...copy(7, 'pickup'), pityTag: 'natural' }],
    }),
  ];
  const serveCards = () =>
    serve({
      'GET /api/v1/me/recruitment': () =>
        Response.json(list({ periods: [{ ...list().periods[0], records }] })),
    });
  const tags = (element: Element) =>
    [...element.querySelectorAll('.plate-tag')].map(
      (tag) =>
        `${tag.textContent} ${[...tag.classList].filter((c) => c !== 'plate-tag').join(' ')}`,
    );

  it('groups the records of a period under their event, the rest under 이벤트 없는 모집', async () => {
    serveCards();
    await open('/me/recruitment');
    const heads = [...document.querySelectorAll('.rr-event-head')];
    expect(heads.map((head) => head.textContent)).toEqual(['시험 이벤트', '이벤트 없는 모집']);
    expect(heads[0].getAttribute('title')).toBe('시험 이벤트');
    // The grouping is exposed as headings (WCAG 1.3.1): the event an h3, each card name an h4.
    // In the records only: 통계's group cards have their own h3s.
    const records = within(document.querySelector<HTMLElement>('.rr-records') as HTMLElement);
    expect(records.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual([
      '시험 이벤트',
      '이벤트 없는 모집',
    ]);
    expect(records.getAllByRole('heading', { level: 4 })).toHaveLength(4);
    const groups = [...document.querySelectorAll('.rr-event-group')];
    expect(
      groups.map((group) => [...group.querySelectorAll('article h4')].map((h) => h.textContent)),
    ).toEqual([
      ['학생가(수영복)', '코토네'],
      ['코토네', '코토네'],
    ]);
  });

  // The head shows the event's banner, never the key art; a card and the form show neither (63.0).
  const BANNER_ART = '/images/events/banner/5.webp';
  const KEY_ART = '/images/events/key-art/5.webp';
  const pictured = (art: { bannerUrl?: string; keyArtUrl?: string }) => ({
    ...SAVED.banner,
    event: { id: 5, name: '시험 이벤트', ...art },
  });
  const openPictured = (art: { bannerUrl?: string; keyArtUrl?: string }, path: string) => {
    const shown = record({ banner: pictured(art) });
    serve({
      'GET /api/v1/me/recruitment': () =>
        Response.json(list({ periods: [{ ...list().periods[0], records: [shown] }] })),
      'GET /api/v1/me/recruitment/records/1': () =>
        Response.json(recordPage({ banner: shown.banner, record: shown })),
    });
    return open(path);
  };
  const eventArt = () =>
    [...document.querySelectorAll('img')].filter((img) =>
      [BANNER_ART, KEY_ART].includes(img.getAttribute('src') ?? ''),
    );

  it('shows the event banner once in the group head, and none on a card', async () => {
    await openPictured({ bannerUrl: BANNER_ART, keyArtUrl: KEY_ART }, '/me/recruitment');
    expect(eventArt().map((img) => img.getAttribute('src'))).toEqual([BANNER_ART]);
    const head = document.querySelector('.rr-event-head') as HTMLElement;
    expect(head.contains(eventArt()[0])).toBe(true);
    expect(eventArt()[0].getAttribute('alt')).toBe('');
    expect(head.textContent).toBe('시험 이벤트');
    fireEvent.error(eventArt()[0]);
    expect(head.querySelector('img')).toBeNull();
  });

  it('leaves the head as text with no event banner, key art or not', async () => {
    await openPictured({ keyArtUrl: KEY_ART }, '/me/recruitment');
    expect(document.querySelector('.rr-event-head')?.textContent).toBe('시험 이벤트');
    expect(eventArt()).toEqual([]);
  });

  it('shows no event picture on the form, only the line', async () => {
    await openPictured({ bannerUrl: BANNER_ART, keyArtUrl: KEY_ART }, '/me/recruitment/1');
    expect(document.querySelector('.rr-event-line')?.textContent).toBe('시험 이벤트 픽업');
    expect(eventArt()).toEqual([]);
  });

  it('shows the pickup picture on a card whose head has no event banner, and drops it when it fails', async () => {
    const pick = (id: number) => `/images/recruitment/pickup/100000${id}-101-0123456789ab.png`;
    const card = (id: number, event: RecruitmentBanner['event']) =>
      record({ banner: banner({ id, recorded: true, event, pickupPictureUrl: pick(id) }) });
    serve({
      'GET /api/v1/me/recruitment': () =>
        Response.json(
          list({
            periods: [
              {
                ...list().periods[0],
                records: [
                  card(1, { id: 5, name: '배너 있는 이벤트', bannerUrl: BANNER_ART }),
                  card(2, { id: 6, name: '배너 없는 이벤트' }),
                  card(3, null),
                ],
              },
            ],
          }),
        ),
    });
    await open('/me/recruitment');
    const slot = (id: number) =>
      document.querySelector<HTMLImageElement>(`#record-${id} > img.rr-pickpic`);
    expect([1, 2, 3].map((id) => slot(id) !== null)).toEqual([false, true, true]);
    // Lazy: up to 171 pictures of about 1 MB each, so only the cards near the screen load theirs.
    expect(slot(2)?.getAttribute('src')).toBe(pick(2));
    expect(slot(2)?.getAttribute('loading')).toBe('lazy');
    expect(slot(2)?.getAttribute('alt')).toBe('');
    expect(document.getElementById('record-3')?.classList.contains('has-pickpic')).toBe(true);
    fireEvent.error(slot(3) as HTMLImageElement);
    expect(slot(3)).toBeNull();
    expect(document.getElementById('record-3')?.classList.contains('has-pickpic')).toBe(false);
    expect(slot(2)).not.toBeNull();
  });

  it('shows the kinds, the scopes and the results as shared tags with no glyph, and no 복각', async () => {
    serveCards();
    await open('/me/recruitment');
    // Grouped by event, so not in the order served: each by its banner.
    const [first, second, third, fourth] = [1, 2, 3, 4].map(
      (id) => document.getElementById(`record-${id}`) as HTMLElement,
    );
    expect(first.querySelector('.plate-tag-icon')).toBeNull();
    expect(tags(first)).toEqual([
      '통상 is-regular is-solid is-s is-plain',
      '통상 스택 is-info is-soft is-s is-plain',
      '반천장 성공 is-good is-soft is-s is-plain',
    ]);
    expect(first.textContent).not.toContain('복각');
    expect(tags(second)).toEqual([
      '한정 is-limited is-solid is-s is-plain',
      '한정 스택 is-limited is-soft is-s is-plain',
      '픽업 못 얻음 is-bad is-soft is-s is-plain',
      '반천장 실패 1 is-bad is-soft is-s is-plain',
      '★3 없음 is-muted is-soft is-s is-plain',
    ]);
    expect(tags(third).slice(0, 3)).toEqual([
      '페스 is-fes is-solid is-s is-plain',
      '한정 스택 is-limited is-soft is-s is-plain',
      '천장 is-info is-soft is-s is-plain',
    ]);
    expect(tags(fourth).slice(0, 3)).toEqual([
      '리콜렉트 is-archive is-solid is-s is-plain',
      '스택 없음 is-muted is-soft is-s is-plain',
      '그냥 나옴 is-muted is-soft is-s is-plain',
    ]);
  });

  describe('the 초회 mark (spec 11.1, direction.md 103)', () => {
    const firstCopyRecords = [
      record({
        banner: banner({ id: 1, recorded: true, event: EVENT }),
        students: [copy(101, 'pickup', true), copy(7, 'other'), copy(101, 'pickup')],
        star3Count: 3,
      }),
      record({
        banner: banner({
          id: 4,
          recorded: true,
          type: 'recollect',
          stackScope: 'none',
          pickups: [{ id: 7, name: '코토네' }],
        }),
        students: [copy(7, 'pickup'), copy(7, 'pickup')],
        star3Count: 2,
      }),
      record({
        banner: banner({
          id: 6,
          recorded: true,
          type: 'encore',
          stackScope: 'none',
          pickups: [{ id: 7, name: '코토네' }],
        }),
        students: [copy(101, 'other'), copy(7, 'pickup')],
        star3Count: 2,
      }),
    ];
    const serveFirst = (first: string | null) =>
      serve({
        'GET /api/v1/me/recruitment': () =>
          Response.json(list({ periods: [{ ...list().periods[0], records: firstCopyRecords }] })),
        'GET /api/v1/icons': () =>
          Response.json({
            terrain: {},
            type: {},
            class: {},
            role: {},
            tacticRole: {},
            card: {},
            common: {},
            block: {},
            button: {},
            spec: {},
            startSkill: {},
            comingSoon: {},
            gacha: { first },
          }),
      });
    const tilesOf = (id: number) => [
      ...(document.getElementById(`record-${id}`) as HTMLElement).querySelectorAll(
        '.rr-stars > li',
      ),
    ];
    // The tile's hidden words as a reader takes them: the name, New and 초회.
    const readOf = (tile: Element) =>
      [...tile.querySelectorAll('.visually-hidden')].map((each) => each.textContent).join(', ');

    it('marks the first copy of the pickup "{이름}, New, 초회", the later copy and others not', async () => {
      serveFirst('/images/ui/gacha/first-word-0123456789ab.png');
      await open('/me/recruitment');
      const [first, other, second] = tilesOf(1);
      expect(readOf(first)).toBe('학생가(수영복), New, 초회');
      const picture = first.querySelector('.first-mark img');
      expect(picture?.getAttribute('src')).toBe('/images/ui/gacha/first-word-0123456789ab.png');
      expect(picture?.getAttribute('alt')).toBe('');
      expect(picture?.getAttribute('aria-hidden')).toBe('true');
      // The 「초회!」 lettering (103, 2026-12-28): its box cuts the file's side margins.
      expect([picture?.getAttribute('width'), picture?.getAttribute('height')]).toEqual([
        '44',
        '17',
      ]);
      expect(first.querySelector('.first-mark')?.hasAttribute('title')).toBe(false);
      // After New's hidden word and before Pick Up!.
      const order = [...first.querySelectorAll('.visually-hidden, .first-mark, .rr-pu')];
      expect(order.map((each) => each.className)).toEqual([
        // The costume name's hidden whole name, then New's word.
        'visually-hidden',
        'visually-hidden',
        'first-mark',
        'visually-hidden',
        'rr-pu is-text pickup-word slant',
      ]);
      expect(other.querySelector('.first-mark')).toBeNull();
      expect(second.querySelector('.first-mark')).toBeNull();
      // 리콜렉트 and 앙코르 carry it too, on the pickup's first copy only.
      const marked = (id: number) =>
        tilesOf(id).map((tile) => tile.querySelector('.first-mark') !== null);
      expect(marked(4)).toEqual([true, false]);
      expect(marked(6)).toEqual([false, true]);
    });

    it('writes 「초회!」 when there is no picture or it fails to load', async () => {
      serveFirst(null);
      await open('/me/recruitment');
      const mark = tilesOf(1)[0].querySelector('.first-mark') as HTMLElement;
      expect(mark.querySelector('img')).toBeNull();
      const text = mark.querySelector('.first-mark-text');
      expect(text?.textContent).toBe('초회!');
      expect(text?.getAttribute('aria-hidden')).toBe('true');
      expect(mark.querySelector('svg')).toBeNull();
      expect(readOf(tilesOf(1)[0])).toBe('학생가(수영복), New, 초회');
      cleanup();

      serveFirst('/images/ui/gacha/first-word-0123456789ab.png');
      await open('/me/recruitment');
      const picture = tilesOf(1)[0].querySelector('.first-mark img') as HTMLElement;
      await act(async () => {
        fireEvent.error(picture);
      });
      const failed = tilesOf(1)[0].querySelector('.first-mark') as HTMLElement;
      expect(failed.querySelector('img')).toBeNull();
      expect(failed.querySelector('.first-mark-text')?.textContent).toBe('초회!');
    });
  });

  it('shows each ★3 copy as its own portrait in the saved order, with Pick Up! and no ×n (85.3)', async () => {
    serveCards();
    await open('/me/recruitment');
    const card = screen.getAllByRole('article')[0];
    const tiles = within(card).getByRole('list', { name: '★3 3명' });
    const items = within(tiles).getAllByRole('listitem');
    expect(
      items.map((item) => item.querySelector('.portrait-name')?.getAttribute('title')),
    ).toEqual(['코토네', '학생가(수영복)', '코토네']);
    expect(items[1].textContent).toContain('Pick Up!');
    expect(items[1].querySelector('.rr-pu.pickup-word')?.textContent).toBe('Pick Up!');
    expect(items[1].querySelector('.pickup-new')).not.toBeNull();
    expect(items[0].textContent).not.toContain('Pick Up!');
    expect(items[0].querySelector('.pickup-new')).toBeNull();
    // The sticker is aria-hidden, so a reader hears "New" from hidden words.
    expect([...items[1].querySelectorAll('.visually-hidden')].map((e) => e.textContent)).toContain(
      'New',
    );
    expect(items[0].textContent).not.toContain('New');
    expect(card.textContent).not.toMatch(/×\d/);
    expect(card.querySelector('.rr-count-badge')).toBeNull();
    // No 픽업 / 픽업 외 band any more.
    expect(card.querySelector('.portrait-badge')).toBeNull();
    // The left portrait and the pickup's tile wear the banner kind's rim; the other copies do not.
    expect(card.querySelector('.rr-left')?.classList).toContain('is-rim-regular');
    expect(items.map((item) => item.className.includes('is-rim-regular'))).toEqual([
      false,
      true,
      false,
    ]);
  });

  it('draws no 픽업 word in the scope colour on a record with no scope (QA: 3.55:1)', async () => {
    // With no scope --scope is --line-strong, too pale for words; the 픽업 chip word used it.
    serve({
      'GET /api/v1/me/recruitment': () =>
        Response.json(
          list({
            periods: [
              {
                ...list().periods[0],
                records: [
                  record({ banner: banner({ id: 1, recorded: true, stackScope: 'none' }) }),
                ],
              },
            ],
          }),
        ),
    });
    await open('/me/recruitment');
    const card = screen.getByRole('article');
    expect(card.classList).toContain('is-none');
    expect(card.textContent).not.toContain('픽업');
  });

  it('says 학생은 적지 않음 with the count as a muted tag', async () => {
    serve({
      'GET /api/v1/me/recruitment': () =>
        Response.json(
          list({
            periods: [
              {
                ...list().periods[0],
                records: [record({ studentsUnnamed: true, students: [], star3Count: 2 })],
              },
            ],
          }),
        ),
    });
    await open('/me/recruitment');
    expect(tags(screen.getByRole('article')).at(-1)).toBe(
      '학생은 적지 않음 · ★3 2명 is-muted is-soft is-s is-plain',
    );
  });
});

describe('the list after the 2026-12-23 review (direction.md 85)', () => {
  const OCTOBER = { startsAt: '2026-10-27T02:00:00Z', endsAt: '2026-11-10T02:00:00Z' };
  const oldBanner = (over: Parameters<typeof banner>[0] = {}) =>
    banner({ recorded: true, periodId: 20, stackScope: 'none', ...OCTOBER, ...over });
  const oldPeriod = (records: RecruitmentPeriodRecords['records']): RecruitmentPeriodRecords => ({
    id: 20,
    ...OCTOBER,
    pulls: 70,
    mileageTickets: null,
    gems: null,
    exchanges: {
      points: 70,
      students: [],
      pointsLeft: 70,
      canExchange: false,
      warnings: [],
      checkNeeded: false,
      pickups: [],
    },
    records,
  });
  const serveList = (periods: RecruitmentPeriodRecords[]) =>
    serve({ 'GET /api/v1/me/recruitment': () => Response.json(list({ periods })) });
  const RULE = '2026년 11월 10일 모집 규칙 변경';

  it('draws the rule between the last period before 2026-11-10 and the first from it (85.1)', async () => {
    const old = record({
      banner: oldBanner({ id: 3, pickups: [{ id: 7, name: '코토네' }] }),
      students: [],
      star3Count: 0,
    });
    serveList([list().periods[0], oldPeriod([old])]);
    await open('/me/recruitment');
    const rule = screen.getByRole('separator', { name: RULE });
    expect(rule.textContent).toBe(RULE);
    const periods = [...document.querySelectorAll('.rr-period')];
    expect(periods).toHaveLength(2);
    expect(periods[0].nextElementSibling).toBe(rule);
    expect(rule.nextElementSibling).toBe(periods[1]);
    // A search that leaves one side shows no rule.
    fireEvent.change(screen.getByRole('textbox', { name: '학생·이벤트 이름 찾기' }), {
      target: { value: '학생가' },
    });
    expect(screen.queryByRole('separator', { name: RULE })).toBeNull();
    expect(screen.getAllByRole('article')).toHaveLength(1);
  });

  it('draws no rule when the records are on one side only (85.1)', async () => {
    serve();
    await open('/me/recruitment');
    expect(screen.queryByRole('separator', { name: RULE })).toBeNull();
    cleanup();
    serveList([oldPeriod([record({ banner: oldBanner() })])]);
    await open('/me/recruitment');
    expect(screen.getAllByRole('article')).toHaveLength(1);
    expect(screen.queryByRole('separator', { name: RULE })).toBeNull();
  });

  it('drops 스택 없음, 그냥 나옴 and 11월 10일 이전 배너 on an old-rule card, keeps 픽업 못 얻음 (85.2)', async () => {
    const natural = {
      studentId: 101,
      kind: 'pickup' as const,
      pityTag: 'natural' as const,
      tagSource: 'auto' as const,
      isNew: false,
    };
    serveList([
      oldPeriod([
        record({
          banner: oldBanner({ id: 3 }),
          students: [natural],
          startStack: null,
          endStack: null,
        }),
        record({
          banner: oldBanner({ id: 4, pickups: [{ id: 7, name: '코토네' }] }),
          students: [],
          star3Count: 0,
          startStack: null,
          endStack: null,
        }),
      ]),
    ]);
    await open('/me/recruitment');
    const pulled = document.getElementById('record-3') as HTMLElement;
    const missed = document.getElementById('record-4') as HTMLElement;
    for (const card of [pulled, missed]) {
      expect(card.textContent).not.toContain('스택 없음');
      expect(card.textContent).not.toContain('그냥 나옴');
      expect(card.textContent).not.toContain('11월 10일 이전 배너');
    }
    // Nothing left in the result row: the row goes.
    expect(pulled.querySelector('.rr-result')).toBeNull();
    expect(missed.querySelector('.rr-result')?.textContent).toBe('픽업 못 얻음');
  });

  it('keeps every copy of a long list in the saved order, New on the first copy only (85.3)', async () => {
    const many = [
      student(101, '학생가(수영복)'),
      ...Array.from({ length: 19 }, (_, index) => student(200 + index, `학생${index + 1}`)),
    ];
    const order = [101, 200, 101, ...Array.from({ length: 16 }, (_, index) => 201 + index), 101];
    const students = order.map((id) => ({
      studentId: id,
      kind: id === 101 ? ('pickup' as const) : ('other' as const),
      pityTag: id === 101 ? ('natural' as const) : null,
      tagSource: 'auto' as const,
      // Every copy of a student carries its New, as the form saves it (72.3).
      isNew: id === 101 || id === 200,
    }));
    serve({
      'GET /api/v1/students': () => Response.json({ students: many, anyReleasedOn: false }),
      'GET /api/v1/me/recruitment': () =>
        Response.json(
          list({
            periods: [
              { ...list().periods[0], records: [record({ students, star3Count: order.length })] },
            ],
          }),
        ),
    });
    await open('/me/recruitment');
    const tiles = screen.getByRole('list', { name: '★3 20명' });
    const items = within(tiles).getAllByRole('listitem');
    expect(items).toHaveLength(20);
    expect(
      items.map((item) => item.querySelector('.portrait-name')?.getAttribute('title')),
    ).toEqual(order.map((id) => many.find((each) => each.id === id)?.name));
    const isNew = items.map((item) => item.querySelector('.pickup-new') !== null);
    expect(isNew.flatMap((on, index) => (on ? [index] : []))).toEqual([0, 1]);
    // Pick Up! on every copy of this banner's pickup.
    expect(items.flatMap((item, index) => (item.querySelector('.rr-pu') ? [index] : []))).toEqual([
      0, 2, 19,
    ]);
  });

  it('puts the 모집 스택 help in a light "?" bubble: two sentences, no 자세히 보기 (85.4)', async () => {
    serve();
    await open('/me/recruitment');
    const stacks = screen.getByRole('region', { name: '모집 스택' });
    expect(stacks.querySelector('.hint')).toBeNull();
    const help = within(stacks).getByRole('button', { name: '모집 스택 도움말' });
    // Right after the h2, with 마지막 기록 기준 still in the row.
    expect(help.closest('.rr-surface-head')?.textContent).toContain('마지막 기록 기준');
    await click(help);
    const note = within(stacks).getByRole('note');
    expect(note.textContent).toBe(
      '모집할 때마다 1씩 쌓이고, 이 배너의 픽업 학생이 나오면 0으로 돌아가요.' +
        '게임의 숫자와 다르면 다음 기록의 시작 스택에 게임 숫자를 적어 주세요.',
    );
    expect(within(note).queryByRole('link')).toBeNull();
    await act(async () => {
      fireEvent.keyDown(document, { key: 'Escape' });
    });
    expect(within(stacks).queryByRole('note')).toBeNull();
    expect(document.activeElement).toBe(help);
  });
});

describe('the list, 통계 and the setting (63.3, 63.7)', () => {
  const stats = {
    records: 3,
    ceilings: 1,
    halfSuccesses: 2,
    halfFailures: 1,
    gemPulls: 1600,
    ticketPulls: 30,
    freePulls: 20,
    gemsSpent: 192000,
    mileageTickets: 4,
    general: { pulls: 1450, star3: 53, pickups: 12, namedPulls: 1400, exchanges: 0 },
    fes: { pulls: 200, star3: 0, pickups: 0, namedPulls: 0, exchanges: 0 },
  };

  it('counts old-rule exchanges as obtained in 픽업 1명당 (old-rule plan 3.6)', async () => {
    const withExchanges = { ...stats, general: { ...stats.general, exchanges: 2 } };
    serve({ 'GET /api/v1/me/recruitment': () => Response.json(list({ stats: withExchanges })) });
    await open('/me/recruitment');
    const general = screen.getByRole('region', { name: '일반 확률' });
    // 1,400 named pulls over 12 pulled and 2 exchanged pickups: 100회, so 12,000 (95.2).
    expect(values(general)).toEqual(['100회', '12,000']);
    expect(general.querySelector('.rr-stat-basis')?.textContent).toBe('14명 기준');
  });

  /** 픽업 1명당's two figures: 횟수, 청휘석 환산. */
  const values = (card: HTMLElement) =>
    [...card.querySelectorAll('.rr-stat-pair strong')].map((value) => value.textContent);

  it('shows 픽업 1명당 as 횟수 and 청휘석 환산, no 픽업 ★3 (95.1, 95.2)', async () => {
    // 2,469 named pulls over 2 pickups: 1,234.5회 and 148,140; a ticket-only group still converts.
    const wide = {
      ...stats,
      gemPulls: 0,
      general: { pulls: 2500, star3: 70, pickups: 2, namedPulls: 2469, exchanges: 0 },
    };
    serve({ 'GET /api/v1/me/recruitment': () => Response.json(list({ stats: wide })) });
    await open('/me/recruitment');
    const surface = screen.getByRole('region', { name: '통계' });
    expect(surface.textContent).not.toContain('픽업 ★3');
    expect(surface.textContent).not.toContain('쓴 청휘석');
    const general = within(surface).getByRole('region', { name: '일반 확률' });
    expect(values(general)).toEqual(['1,234.5회', '148,140']);
    expect(general.querySelector('.rr-stat-basis')?.textContent).toBe('2명 기준');
    // The hidden "픽업 1명당 " makes each label whole for a screen reader.
    const labels = [...general.querySelectorAll('.rr-stat-pair dt')].map((dt) => dt.textContent);
    expect(labels).toEqual(['픽업 1명당 횟수', '픽업 1명당 청휘석 환산']);
    expect(general.querySelectorAll('.rr-stat-pair dt .visually-hidden')).toHaveLength(2);
    expect(
      general.querySelector('.rr-stat-pair div:last-child strong')?.getAttribute('title'),
    ).toBe('모집 1회 = 청휘석 120으로 환산');
  });

  it('converts from the unrounded average, not the 횟수 shown (95.1)', async () => {
    // 1,400 / 12 = 116.67회, shown 116.7회; 1,400 × 120 / 12 = 14,000, not 116.7 × 120 = 14,004.
    serve({ 'GET /api/v1/me/recruitment': () => Response.json(list({ stats })) });
    await open('/me/recruitment');
    expect(values(screen.getByRole('region', { name: '일반 확률' }))).toEqual([
      '116.7회',
      '14,000',
    ]);
  });

  it('shows "—" twice and no 기준 with no pickup, also for unnamed-only records (95.1)', async () => {
    // "학생은 적지 않기" records: pulls and ★3, but no named pulls and no pickup.
    const unnamed = {
      ...stats,
      fes: { pulls: 300, star3: 9, pickups: 0, namedPulls: 0, exchanges: 0 },
    };
    serve({ 'GET /api/v1/me/recruitment': () => Response.json(list({ stats: unnamed })) });
    await open('/me/recruitment');
    const fes = screen.getByRole('region', { name: '페스 확률' });
    expect(values(fes)).toEqual(['—', '—']);
    expect(fes.querySelector('.rr-stat-basis')).toBeNull();
    expect(fes.querySelector('.rr-stat-star strong')?.textContent).toBe('3.00%');
  });

  it('shows the summary, the two group cards and the three results (layout b)', async () => {
    serve({ 'GET /api/v1/me/recruitment': () => Response.json(list({ stats })) });
    await open('/me/recruitment');
    const surface = screen.getByRole('region', { name: '통계' });
    expect(within(surface).getByText('기록 3개')).toBeTruthy();
    // 총 모집 횟수 is 일반 and 페스 added on the client.
    const sum = [...surface.querySelectorAll('.rr-stat-sum > div')].map((d) => d.textContent);
    // 사용한 청휘석 with no 회 count beside it (95.3).
    expect(sum).toEqual(['총 모집 횟수1,650회', '사용한 청휘석192,000']);
    expect(surface.textContent).not.toContain('쓴 티켓');
    expect(surface.textContent).not.toContain('무료 모집');
    expect(surface.textContent).not.toContain('마일리지');
    expect(within(surface).queryByRole('table')).toBeNull();

    const cards = [...surface.querySelectorAll('section')];
    expect(cards.map((card) => card.querySelector('h3')?.textContent)).toEqual([
      '일반 확률',
      '페스 확률',
    ]);
    const general = within(surface).getByRole('region', { name: '일반 확률' });
    const tags = (card: HTMLElement) =>
      [...card.querySelectorAll('.plate-tag.is-solid.is-s')].map((tag) => tag.textContent);
    expect(tags(general)).toEqual(['통상', '한정']);
    expect(general.textContent).toContain('1,450회 모집');
    const figures = (card: HTMLElement) =>
      [...card.querySelectorAll('.rr-stat-figures > div')].map((d) => d.textContent);
    expect(figures(general)).toEqual([
      '★33.66%53명',
      '픽업 1명당 12명 기준픽업 1명당 횟수116.7회픽업 1명당 청휘석 환산14,000',
    ]);
    const fes = within(surface).getByRole('region', { name: '페스 확률' });
    expect(tags(fes)).toEqual(['페스']);
    expect(fes.textContent).toContain('200회 모집');
    expect(figures(fes)).toEqual([
      '★30.00%0명',
      '픽업 1명당픽업 1명당 횟수—픽업 1명당 청휘석 환산—',
    ]);

    // 반천장 성공, 반천장 실패, 천장 in that order, each a soft tag over "n회" (user 2026-12-22).
    const results = [...surface.querySelectorAll('.rr-stat-results > div')];
    expect(results.map((d) => d.textContent)).toEqual([
      '반천장 성공2회',
      '반천장 실패1회',
      '천장1회',
    ]);
    expect(results.map((d) => d.querySelector('.plate-tag')?.className)).toEqual([
      'plate-tag is-good is-soft is-s is-plain',
      'plate-tag is-bad is-soft is-s is-plain',
      'plate-tag is-info is-soft is-s is-plain',
    ]);
  });

  it('hides 통계 with no record', async () => {
    serve({
      'GET /api/v1/me/recruitment': () =>
        Response.json(list({ periods: [], stats: { ...stats, records: 0 } })),
    });
    await open('/me/recruitment');
    expect(screen.queryByRole('region', { name: '통계' })).toBeNull();
    expect(screen.getByRole('group', { name: '천장 결과 자동 계산' })).toBeTruthy();
  });

  it('saves the setting on change and loads the records again', async () => {
    let auto = true;
    const slow = held();
    const server = serve({
      'GET /api/v1/me/recruitment': () => Response.json(list({ pityAuto: auto })),
      'PUT /api/v1/me/recruitment/settings': async (request) => {
        await slow.gate;
        auto = (request.body as { pityAuto: boolean }).pityAuto;
        return Response.json({ pityAuto: auto });
      },
    });
    await open('/me/recruitment');
    const group = screen.getByRole('group', { name: '천장 결과 자동 계산' });
    expect(within(group).getByRole('button', { name: '켬' }).getAttribute('aria-pressed')).toBe(
      'true',
    );
    await click(within(group).getByRole('button', { name: '끔' }));
    expect(screen.getByText('바꾸는 중')).toBeTruthy();
    await slow.release();
    await act(() => settle());
    expect(server.sent.find((request) => request.method === 'PUT')?.body).toEqual({
      pityAuto: false,
    });
    expect(server.requests().filter((line) => line === 'GET /api/v1/me/recruitment')).toHaveLength(
      2,
    );
    expect(
      within(screen.getByRole('group', { name: '천장 결과 자동 계산' }))
        .getByRole('button', { name: '끔' })
        .getAttribute('aria-pressed'),
    ).toBe('true');
    expect(screen.queryByText('바꾸는 중')).toBeNull();
  });

  it('shows the saved setting even when the records do not come again', async () => {
    let calls = 0;
    serve({
      'GET /api/v1/me/recruitment': () => (++calls === 1 ? Response.json(list()) : problem(500)),
      'PUT /api/v1/me/recruitment/settings': () => Response.json({ pityAuto: false }),
    });
    await open('/me/recruitment');
    const group = screen.getByRole('group', { name: '천장 결과 자동 계산' });
    await click(within(group).getByRole('button', { name: '끔' }));
    expect(within(group).getByRole('button', { name: '끔' }).getAttribute('aria-pressed')).toBe(
      'true',
    );
    expect(screen.getByRole('alert').textContent).toContain(
      '모집 기록을 다시 불러오지 못했습니다. (HTTP 500)',
    );
  });

  it('keeps the setting and says so when the save fails', async () => {
    serve({
      'PUT /api/v1/me/recruitment/settings': () => problem(500, 'internal'),
    });
    await open('/me/recruitment');
    const group = screen.getByRole('group', { name: '천장 결과 자동 계산' });
    await click(within(group).getByRole('button', { name: '끔' }));
    expect(within(group).getByRole('button', { name: '켬' }).getAttribute('aria-pressed')).toBe(
      'true',
    );
    expect(screen.getByRole('alert').textContent).toContain('설정을 바꾸지 못했습니다. (HTTP 500)');
  });
});

describe('the form', () => {
  it('picks a banner: a recorded one opens its record, another opens with the stack prefilled', async () => {
    const fresh = banner({ id: 3, pickups: [{ id: 7, name: '코토네' }] });
    serve({
      'GET /api/v1/me/recruitment/banners?*': () =>
        Response.json({
          hasMore: false,
          periods: [
            {
              id: 10,
              startsAt: '2026-12-08T02:00:00Z',
              endsAt: '2026-12-22T01:59:00Z',
              banners: [SAVED.banner, fresh],
            },
          ],
        }),
      'GET /api/v1/me/recruitment/records/3': () =>
        Response.json(
          recordPage({ banner: fresh, record: null, prefill: { value: 7, fromBannerId: 1 } }),
        ),
      'GET /api/v1/me/recruitment/records/1': () => Response.json(recordPage()),
    });
    const router = await open('/me/recruitment/new');
    expect(screen.getByRole('heading', { level: 1, name: '모집 기록하기' })).toBeTruthy();
    expect(screen.getByText('배너를 먼저 골라 주세요')).toBeTruthy();
    const rows = screen.getAllByRole('radio');
    expect(rows).toHaveLength(2);
    expect(rows[0].closest('label')?.textContent).toContain('✓ 기록함');

    await click(rows[1]);
    expect(router.state.location.pathname).toBe('/me/recruitment/new');
    expect((screen.getByRole('textbox', { name: '시작 스택' }) as HTMLInputElement).value).toBe(
      '7',
    );
    expect(screen.getByText(/의 끝 스택에서 채웠어요/).textContent).toContain(
      '학생가(수영복) 픽업',
    );

    await click(screen.getByRole('button', { name: '바꾸기' }));
    await click(screen.getAllByRole('radio')[0]);
    expect(router.state.location.pathname).toBe('/me/recruitment/1');
    expect(await screen.findByRole('heading', { level: 1, name: '모집 기록 고치기' })).toBeTruthy();
  });

  it('asks for a banner first when 저장 is pressed with none', async () => {
    serve({
      'GET /api/v1/me/recruitment/banners?*': () => Response.json({ hasMore: false, periods: [] }),
    });
    await open('/me/recruitment/new');
    expect(screen.getByText('찾는 배너가 없어요. 이름을 줄여서 찾아보세요.')).toBeTruthy();
    await click(screen.getByRole('button', { name: '저장' }));
    expect(document.activeElement).toBe(screen.getByRole('radiogroup', { name: '배너' }));
    expect(screen.getByText('배너를 골라 주세요.')).toBeTruthy();
  });

  it('saves what was typed and opens the list with a toast', async () => {
    const server = serve({
      'GET /api/v1/me/recruitment/records/1': () => Response.json(recordPage()),
      'PUT /api/v1/me/recruitment/records/1': () => Response.json(recordPage()),
    });
    const router = await open('/me/recruitment/1');
    expect(screen.getByRole('textbox', { name: '청휘석' })).toHaveProperty('value', '50');
    fireEvent.change(screen.getByRole('textbox', { name: '무료' }), { target: { value: '-2a0' } });
    fireEvent.change(screen.getByRole('textbox', { name: '메모' }), {
      target: { value: '새 메모' },
    });
    expect(screen.getByText('4 / 500')).toBeTruthy();
    await click(screen.getByRole('button', { name: '저장' }));

    const put = server.sent.find((request) => request.method === 'PUT');
    expect(put?.body).toMatchObject({
      gemPulls: 50,
      ticketPulls: 10,
      freePulls: 20,
      students: [{ studentId: 101, pityTag: null }],
      startStack: 37,
      endStack: 7,
      memo: '새 메모',
      manualHalfFailures: null,
    });
    expect(router.state.location.pathname).toBe('/me/recruitment');
    expect(doneToast()).toBe('기록을 저장했습니다.');
  });

  it('moves the focus to the first field in error and does not save', async () => {
    const server = serve({
      'GET /api/v1/me/recruitment/records/1': () => Response.json(recordPage()),
    });
    await open('/me/recruitment/1');
    await click(screen.getByRole('switch', { name: '학생은 적지 않기' }));
    fireEvent.change(screen.getByRole('textbox', { name: '★3 학생 수' }), {
      target: { value: '999' },
    });
    fireEvent.change(screen.getByRole('textbox', { name: /^끝 스택/ }), {
      target: { value: '250' },
    });
    const save = screen.getByRole('button', { name: '저장' });
    await click(save);
    expect(save.getAttribute('aria-disabled')).toBeNull();
    const field = screen.getByRole('textbox', { name: '★3 학생 수' });
    expect(document.activeElement).toBe(field);
    expect(field.getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByText('★3 수는 모집 수보다 클 수 없어요.')).toBeTruthy();
    expect(screen.getByText('0에서 199 사이로 적어 주세요.')).toBeTruthy();
    expect(server.sent.some((request) => request.method === 'PUT')).toBe(false);
  });

  it('keeps what was typed and says a save error at the top', async () => {
    serve({
      'GET /api/v1/me/recruitment/records/1': () => Response.json(recordPage()),
      'PUT /api/v1/me/recruitment/records/1': () => problem(500),
    });
    await open('/me/recruitment/1');
    await click(screen.getByRole('button', { name: '저장' }));
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toContain('기록을 저장하지 못했습니다.');
    expect(alert.textContent).toContain('(HTTP 500)');
    expect(document.activeElement).toBe(alert);
  });

  it('offers ★3 students only in the picker', async () => {
    serve({
      'GET /api/v1/me/recruitment/records/1': () => Response.json(recordPage()),
    });
    await open('/me/recruitment/1');
    fireEvent.change(search(), { target: { value: '코토네' } });
    expect(optionNames()).toEqual(['코토네']);
    fireEvent.change(search(), { target: { value: '별둘' } });
    expect(optionNames()).toEqual([]);
  });

  it('offers a student with two 폼 once, as the 폼 a banner names, and saves that ID', async () => {
    // Made-up pair: 202 is the 폼 a started banner named (releasedOn), 201 the other one.
    const pair = [
      {
        ...student(201, '무장가'),
        linkedStudentId: 202,
        aliases: ['방패가'],
        tacticRole: 'tanker' as const,
      },
      {
        ...student(202, '무장가'),
        linkedStudentId: 201,
        aliases: ['총가'],
        releasedOn: '2026-01-01',
      },
    ];
    const server = serve({
      'GET /api/v1/students': () =>
        Response.json({ students: [...STUDENTS, ...pair], anyReleasedOn: true }),
      'GET /api/v1/me/recruitment/records/1': () => Response.json(recordPage()),
      'PUT /api/v1/me/recruitment/records/1': () => Response.json(recordPage()),
    });
    await open('/me/recruitment/1');
    fireEvent.change(search(), { target: { value: '무장가' } });
    expect(screen.getAllByRole('option')).toHaveLength(1);
    // The other 폼's alias still finds the student.
    fireEvent.change(search(), { target: { value: '방패가' } });
    const rows = screen.getAllByRole('option');
    expect(rows).toHaveLength(1);
    await click(rows[0]);
    expect(screen.getByRole('button', { name: '무장가 New, 한 명 빼기' })).toBeTruthy();
    await click(screen.getByRole('button', { name: '저장' }));
    const put = server.sent.find((request) => request.method === 'PUT');
    expect(put?.body).toMatchObject({ students: [{ studentId: 101 }, { studentId: 202 }] });
  });

  it('finds a student with two 폼 by the hidden 폼’s own name', async () => {
    // Made-up pair of two names: 302 is the 폼 a started banner named.
    const pair = [
      { ...student(301, '변신후'), linkedStudentId: 302 },
      { ...student(302, '변신전'), linkedStudentId: 301, releasedOn: '2026-01-01' },
    ];
    serve({
      'GET /api/v1/students': () =>
        Response.json({ students: [...STUDENTS, ...pair], anyReleasedOn: true }),
      'GET /api/v1/me/recruitment/records/1': () => Response.json(recordPage()),
    });
    await open('/me/recruitment/1');
    // The hidden 폼's name finds the kept one, and its row says how (별칭, 5.8).
    for (const [query, row] of [
      ['변신후', '변신전별칭 변신후'],
      ['변신전', '변신전'],
    ]) {
      fireEvent.change(search(), { target: { value: query } });
      expect(optionNames()).toEqual([row]);
    }
  });

  it('counts the kept 폼 as the pickup of a banner that names the other 폼, picked or added', async () => {
    // Made-up pair, both named by started banners, so the lower ID is kept; this banner names 402.
    const pair = [
      { ...student(401, '두폼가'), linkedStudentId: 402, releasedOn: '2026-01-01' },
      { ...student(402, '두폼가(변신)'), linkedStudentId: 401, releasedOn: '2026-02-01' },
    ];
    const named = banner({ id: 1, pickups: [{ id: 402, name: '두폼가(변신)' }] });
    const server = serve({
      'GET /api/v1/students': () =>
        Response.json({ students: [...STUDENTS, ...pair], anyReleasedOn: true }),
      'GET /api/v1/me/recruitment/records/1': () =>
        Response.json(
          recordPage({ banner: named, record: null, prefill: { value: 0, fromBannerId: null } }),
        ),
      'PUT /api/v1/me/recruitment/records/1': () => Response.json(recordPage()),
    });
    await open('/me/recruitment/1');
    fireEvent.change(screen.getByRole('textbox', { name: '청휘석' }), { target: { value: '100' } });
    // The picker offers the kept 폼 once before a name is typed, marked as this banner's pickup.
    expect(optionNames()).toEqual(['두폼가이 배너 픽업']);
    await click(screen.getByRole('option'));
    await add('두폼가');
    const chosen = screen.getAllByRole('button', { name: /^두폼가( New 초회)?, 한 명 빼기$/ });
    expect(chosen.map((tile) => tile.closest('li')?.className)).toEqual([
      'rr-pick rr-spick-pickup',
      'rr-pick rr-spick-pickup',
    ]);
    await click(screen.getByRole('button', { name: '저장' }));
    const put = server.sent.find((request) => request.method === 'PUT');
    expect(put?.body).toMatchObject({ students: [{ studentId: 401 }, { studentId: 401 }] });
  });

  it('shows the warnings and the manual tags as the server gave them, and sends the tags', async () => {
    const two = banner({
      ...SAVED.banner,
      pickups: [
        { id: 101, name: '학생가(수영복)' },
        { id: 7, name: '코토네' },
      ],
    });
    const manual = record({
      banner: two,
      startStackTyped: true,
      pityMode: 'manual',
      manualReason: 'twoPickups',
      halfFailures: 1,
      students: [
        { studentId: 101, kind: 'pickup', pityTag: 'natural', tagSource: 'manual', isNew: false },
      ],
      warnings: [{ code: 'startStackDiffers', bannerId: 2, value: 30 }],
    });
    const server = serve({
      'GET /api/v1/me/recruitment/records/1': () =>
        Response.json(
          recordPage({ banner: two, record: manual, prefill: { value: 30, fromBannerId: 2 } }),
        ),
      'PUT /api/v1/me/recruitment/records/1': () =>
        Response.json(recordPage({ banner: two, record: manual })),
    });
    await open('/me/recruitment/1');
    expect(screen.getByText('픽업 학생이 둘인 배너예요.')).toBeTruthy();
    expect(
      screen.getByText(/시작 스택 37이 지난 기록 코토네 픽업의 끝 스택 30과 달라요./),
    ).toBeTruthy();
    await click(screen.getByRole('button', { name: '경고 1개' }));
    expect(document.activeElement?.id).toBe('rr-warning-0');
    await click(
      within(screen.getByRole('group', { name: '학생가(수영복)' })).getByRole('button', {
        name: '천장',
      }),
    );
    // 반천장 실패 is counted from the tags, not typed (94.3): one 천장 from 37.
    expect(screen.queryByRole('button', { name: '반천장 실패 늘리기' })).toBeNull();
    const counted = document.querySelector('.rr-counted');
    expect(counted?.textContent).toBe('반천장 실패1번천장 1번에서 셈 · 직접 적지 않아요');
    expect(counted?.getAttribute('aria-live')).toBe('polite');
    await click(screen.getByRole('button', { name: '저장' }));
    expect(server.sent.find((request) => request.method === 'PUT')?.body).toMatchObject({
      students: [{ studentId: 101, pityTag: 'ceiling' }],
      manualHalfFailures: null,
    });
  });

  it('deletes after one question, from the page end, not the save row (94.4)', async () => {
    const server = serve({
      'GET /api/v1/me/recruitment/records/1': () => Response.json(recordPage()),
      'DELETE /api/v1/me/recruitment/records/1': () => new Response(null, { status: 204 }),
    });
    const router = await open('/me/recruitment/1');
    const actions = document.querySelector('.rr-summary .rr-actions');
    expect([...(actions?.children ?? [])].map((each) => each.textContent)).toEqual([
      '취소',
      '저장',
    ]);
    const opener = screen.getByRole('button', { name: '이 기록 삭제' });
    // The last thing in the form, after 저장할 내용.
    const form = opener.closest('form');
    expect(form?.lastElementChild).toBe(opener.closest('.rr-delete'));
    expect(opener.closest('.rr-delete')?.textContent).toContain(
      '기록과 메모가 지워지고 되돌릴 수 없어요.',
    );
    await click(opener);
    const dialog = screen.getByRole('dialog', { name: '기록 삭제' });
    expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: '취소' }));
    expect(dialog.textContent).toContain(
      '학생가(수영복) 픽업 기록을 삭제합니다. 되돌릴 수 없습니다.',
    );
    await click(within(dialog).getByRole('button', { name: '삭제' }));
    expect(server.requests()).toContain('DELETE /api/v1/me/recruitment/records/1');
    expect(router.state.location.pathname).toBe('/me/recruitment');
    expect(doneToast()).toBe('기록을 삭제했습니다.');
  });

  it('sends an address that is no banner ID home', async () => {
    serve();
    const router = await open('/me/recruitment/abc');
    expect(router.state.location.pathname).toBe('/');
  });
});

const FRESH = banner({ id: 3, pickups: [{ id: 7, name: '코토네' }] });
const FRESH_TWO = banner({ id: 4, pickups: [{ id: 101, name: '학생가(수영복)' }] });

/** The picker's one page: the saved banner, then two without a record. */
const PICKER = {
  'GET /api/v1/me/recruitment/banners?*': () =>
    Response.json({
      hasMore: false,
      periods: [
        {
          id: 10,
          startsAt: '2026-12-08T02:00:00Z',
          endsAt: '2026-12-22T01:59:00Z',
          banners: [SAVED.banner, FRESH, FRESH_TWO],
        },
      ],
    }),
};

const freshPage = (b: typeof FRESH) =>
  Response.json(recordPage({ banner: b, record: null, prefill: { value: 7, fromBannerId: 1 } }));

/** An answer that waits for [release]. */
function held() {
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { gate, release: () => act(async () => release()) };
}

describe('the form, a saved record on another banner (plan 4.4)', () => {
  // Pinned with the rule's 반천장 on 학생가(수영복), its start stack typed.
  const PINNED = record({
    ...SAVED,
    ownChoice: true,
    manualReason: 'ownChoice',
    pityMode: 'manual',
    startStack: 40,
    startStackTyped: true,
  });
  const RECORDED = banner({ id: 2, recorded: true, pickups: [{ id: 7, name: '코토네' }] });
  const picker = {
    'GET /api/v1/me/recruitment/banners?*': () =>
      Response.json({
        hasMore: false,
        periods: [
          {
            id: 10,
            startsAt: '2026-12-08T02:00:00Z',
            endsAt: '2026-12-22T01:59:00Z',
            banners: [SAVED.banner, RECORDED, FRESH],
          },
        ],
      }),
  };
  const putOf = (server: { sent: Sent[] }) =>
    server.sent.find((request) => request.method === 'PUT');

  it('moves on 저장: other recorded banners are off with a line, the pin goes, the PUT names the saved banner', async () => {
    const server = serve({
      ...picker,
      'GET /api/v1/me/recruitment/records/1': () => Response.json(recordPage({ record: PINNED })),
      'GET /api/v1/me/recruitment/records/3?movedFrom=1': () => freshPage(FRESH),
      'PUT /api/v1/me/recruitment/records/3?movedFrom=1': () =>
        Response.json(recordPage({ banner: FRESH, record: record({ banner: FRESH }) })),
    });
    const router = await open('/me/recruitment/1');
    await click(screen.getByRole('button', { name: '바꾸기' }));
    const [own, recorded] = screen.getAllByRole('radio');
    expect((own as HTMLInputElement).checked).toBe(true);
    expect(own.getAttribute('aria-disabled')).toBeNull();
    expect(recorded.getAttribute('aria-disabled')).toBe('true');
    expect(recorded.closest('label')?.className).toContain('is-off');

    // A press leaves the pick and says why, the row pointing at the line.
    await click(recorded);
    const line = screen.getByText('이미 기록한 배너예요. 그 기록에서 고쳐 주세요.');
    expect(recorded.getAttribute('aria-describedby')).toBe(line.id);
    expect(server.requests()).not.toContain('GET /api/v1/me/recruitment/records/2');
    expect(router.state.location.pathname).toBe('/me/recruitment/1');

    await click(screen.getAllByRole('radio')[2]);
    expect(server.requests()).toContain('GET /api/v1/me/recruitment/records/3?movedFrom=1');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('모집 기록 고치기');
    expect(screen.getByRole('button', { name: '이 기록 삭제' })).toBeTruthy();
    await click(screen.getByRole('button', { name: '저장' }));
    expect(putOf(server)?.url).toBe('/api/v1/me/recruitment/records/3?movedFrom=1');
    expect(putOf(server)?.body).toMatchObject({
      ownChoice: false,
      startStack: 7,
      students: [{ studentId: 101, pityTag: null }],
      memo: '비밀',
    });
    expect(router.state.location.pathname).toBe('/me/recruitment');
    expect(router.state.location.state).toMatchObject({ savedBanner: 3 });
  });

  it('says why in a status there before the press, so it is read out (design, round 3)', async () => {
    serve({
      ...picker,
      'GET /api/v1/me/recruitment/records/1': () => Response.json(recordPage({ record: PINNED })),
    });
    await open('/me/recruitment/1');
    await click(screen.getByRole('button', { name: '바꾸기' }));
    const line = document.querySelector('.rr-refused');
    expect(line?.getAttribute('role')).toBe('status');
    expect(line?.textContent).toBe('');
    const recorded = screen.getAllByRole('radio')[1];
    expect(recorded.getAttribute('aria-describedby')).toBeNull();
    await click(recorded);
    expect(document.querySelector('.rr-refused')).toBe(line);
    expect(line?.textContent).toBe('이미 기록한 배너예요. 그 기록에서 고쳐 주세요.');
    expect(recorded.getAttribute('aria-describedby')).toBe(line?.id);
  });

  it('back on the saved banner has its pin and start stack again, and saves in place', async () => {
    const server = serve({
      ...picker,
      'GET /api/v1/me/recruitment/records/1': () => Response.json(recordPage({ record: PINNED })),
      'GET /api/v1/me/recruitment/records/3?movedFrom=1': () => freshPage(FRESH),
      'PUT /api/v1/me/recruitment/records/1': () => Response.json(recordPage({ record: PINNED })),
    });
    await open('/me/recruitment/1');
    await click(screen.getByRole('button', { name: '바꾸기' }));
    await click(screen.getAllByRole('radio')[2]);
    await click(screen.getByRole('button', { name: '바꾸기' }));
    await click(screen.getAllByRole('radio')[0]);
    expect(
      server.requests().filter((each) => each === 'GET /api/v1/me/recruitment/records/1'),
    ).toHaveLength(1);
    await click(screen.getByRole('button', { name: '저장' }));
    expect(putOf(server)?.url).toBe('/api/v1/me/recruitment/records/1');
    expect(putOf(server)?.body).toMatchObject({
      ownChoice: true,
      startStack: 40,
      students: [{ studentId: 101, pityTag: 'half' }],
    });
  });

  describe('the period’s 청휘석: the moved record counts in its new period only (review fix 1)', () => {
    const at = (id: number, startsAt: string, endsAt: string) => ({ id, startsAt, endsAt });
    const P19 = at(19, '2026-11-11T02:00:00Z', '2026-11-18T01:59:00Z');
    const P20 = at(20, '2026-11-18T02:00:00Z', '2026-12-02T01:59:00Z');
    const P21 = at(21, '2026-12-02T02:00:00Z', '2026-12-16T01:59:00Z');
    const onPeriod = (period: typeof P19, over: Partial<RecruitmentBanner> = {}) =>
      banner({ periodId: period.id, startsAt: period.startsAt, endsAt: period.endsAt, ...over });
    const seventy = (b: RecruitmentBanner) =>
      record({ banner: b, pulls: 70, gemPulls: 70, ticketPulls: 0, freePulls: 0 });
    const listed = (
      period: typeof P19,
      records: RecruitmentRecord[],
      over: Partial<RecruitmentPeriodGems> = {},
    ): RecruitmentPeriodRecords => ({
      ...period,
      pulls: 70,
      mileageTickets: 1,
      exchanges: null,
      gems: gems(over),
      records,
    });
    const pullsPart = () => screen.getByRole('region', { name: '모집 횟수' });

    async function move(
      from: RecruitmentBanner,
      to: RecruitmentBanner,
      periods: RecruitmentPeriodRecords[],
    ) {
      serve({
        'GET /api/v1/me/recruitment': () => Response.json(list({ periods })),
        'GET /api/v1/me/recruitment/banners?*': () =>
          Response.json({ hasMore: false, periods: [{ ...P19, banners: [from, to] }] }),
        'GET /api/v1/me/recruitment/records/1': () =>
          Response.json(recordPage({ banner: from, record: seventy(from) })),
        'GET /api/v1/me/recruitment/records/3?movedFrom=1': () =>
          Response.json(
            recordPage({ banner: to, record: null, prefill: { value: 7, fromBannerId: null } }),
          ),
      });
      await open('/me/recruitment/1');
      await click(screen.getByRole('button', { name: '바꾸기' }));
      await click(screen.getAllByRole('radio')[1]);
    }

    it('(a) the only record, from the 11-18 period to the 11-11 one, keeps its 남은 티켓', async () => {
      const from = onPeriod(P20, { id: 1, recorded: true });
      await move(from, onPeriod(P19, { id: 3 }), [listed(P20, [seventy(from)])]);
      expect(pullsPart().textContent).toContain('이번 기간 쓴 청휘석 8,400개 · 남은 티켓 1장');
    });

    it('(b) its old period’s split no longer ends the run: 7,200, not 8,400', async () => {
      const from = onPeriod(P20, { id: 1, recorded: true });
      await move(from, onPeriod(P21, { id: 3 }), [
        listed(P19, [seventy(onPeriod(P19, { id: 2, recorded: true }))]),
        listed(P20, [seventy(from)], { override: { gemPulls: 70, ticketPulls: 0, freePulls: 0 } }),
      ]);
      expect(pullsPart().textContent).toContain('이번 기간 쓴 청휘석 7,200개');
    });
  });

  it('drops a pick still loading on 취소: the form stays on the saved banner (review fix 2)', async () => {
    const slow = held();
    const server = serve({
      ...picker,
      'GET /api/v1/me/recruitment/records/1': () => Response.json(recordPage({ record: PINNED })),
      'GET /api/v1/me/recruitment/records/3?movedFrom=1': async () => {
        await slow.gate;
        return freshPage(FRESH);
      },
      'PUT /api/v1/me/recruitment/records/1': () => Response.json(recordPage({ record: PINNED })),
    });
    await open('/me/recruitment/1');
    await click(screen.getByRole('button', { name: '바꾸기' }));
    await click(screen.getAllByRole('radio')[2]);
    await click(screen.getByRole('button', { name: '취소' }));
    await slow.release();
    await act(() => settle());
    expect(screen.getByRole('button', { name: '바꾸기' })).toBeTruthy();
    await click(screen.getByRole('button', { name: '저장' }));
    expect(putOf(server)?.url).toBe('/api/v1/me/recruitment/records/1');
    expect(putOf(server)?.body).toMatchObject({
      ownChoice: true,
      startStack: 40,
      students: [{ studentId: 101, pityTag: 'half' }],
    });
  });

  it('drops a 저장 pressed while a pick loads: nothing is sent, the form then shows the pick (review fix 2)', async () => {
    const slow = held();
    const server = serve({
      ...picker,
      'GET /api/v1/me/recruitment/records/1': () => Response.json(recordPage({ record: PINNED })),
      'GET /api/v1/me/recruitment/records/3?movedFrom=1': async () => {
        await slow.gate;
        return freshPage(FRESH);
      },
    });
    await open('/me/recruitment/1');
    await click(screen.getByRole('button', { name: '바꾸기' }));
    await click(screen.getAllByRole('radio')[2]);
    const save = screen.getByRole('button', { name: '저장' });
    await click(save);
    expect(putOf(server)).toBeUndefined();
    expect(doneToast()).toBe('');
    // Never off (rules §2): it says the pick is loading and keeps the focus (design, round 3).
    expect(save.textContent).toBe('불러오는 중');
    expect(save.getAttribute('aria-disabled')).toBeNull();
    expect(document.activeElement).toBe(save);
    await slow.release();
    await act(() => settle());
    expect(putOf(server)).toBeUndefined();
    expect(field('시작 스택').value).toBe('7');
    expect(save.textContent).toBe('저장');
    expect(document.activeElement).toBe(save);
  });

  it('shows the save-failure line when the pick a 저장 waits on fails (design, round 3)', async () => {
    const slow = held();
    const server = serve({
      ...picker,
      'GET /api/v1/me/recruitment/records/1': () => Response.json(recordPage({ record: PINNED })),
      'GET /api/v1/me/recruitment/records/3?movedFrom=1': async () => {
        await slow.gate;
        return new Response(null, { status: 500 });
      },
    });
    await open('/me/recruitment/1');
    await click(screen.getByRole('button', { name: '바꾸기' }));
    await click(screen.getAllByRole('radio')[2]);
    await click(screen.getByRole('button', { name: '저장' }));
    await slow.release();
    await act(() => settle());
    expect(screen.getByRole('alert').textContent).toContain('기록을 저장하지 못했습니다.');
    expect(screen.getByRole('button', { name: '저장' })).toBeTruthy();
    expect(putOf(server)).toBeUndefined();
  });

  it('sends the list the saved banner after 매번 묻기, though the picker moved on (review minor 3)', async () => {
    serve({
      ...picker,
      'GET /api/v1/me/recruitment/records/1': () => Response.json(recordPage({ record: PINNED })),
      'GET /api/v1/me/recruitment/records/3?movedFrom=1': () => freshPage(FRESH),
      'PUT /api/v1/me/recruitment/records/1': () =>
        Response.json({
          ...recordPage({ record: PINNED }),
          newStudents: { offered: [101], added: [] },
        }),
    });
    const router = await open('/me/recruitment/1');
    await click(screen.getByRole('button', { name: '저장' }));
    await click(screen.getByRole('button', { name: '바꾸기' }));
    await click(screen.getAllByRole('radio')[2]);
    await click(screen.getByRole('button', { name: '건너뛰기' }));
    expect(router.state.location.pathname).toBe('/me/recruitment');
    expect(router.state.location.state).toMatchObject({ savedBanner: 1 });
  });

  it('closes the picker on the own, checked row and keeps what was typed (review minor 4)', async () => {
    const server = serve({
      ...picker,
      'GET /api/v1/me/recruitment/records/1': () => Response.json(recordPage({ record: PINNED })),
    });
    await open('/me/recruitment/1');
    await type('시작 스택', '45');
    await click(screen.getByRole('button', { name: '바꾸기' }));
    await click(screen.getAllByRole('radio')[0]);
    expect(screen.getByRole('button', { name: '바꾸기' })).toBeTruthy();
    expect(field('시작 스택').value).toBe('45');
    expect(server.requests().filter((each) => each.includes('/records/'))).toHaveLength(1);
  });

  it('keeps no owned notice for a student saved New after a move and 학생은 적지 않기 (review minor 5)', async () => {
    const isNew = record({
      ...SAVED,
      students: [
        { studentId: 101, kind: 'pickup', pityTag: 'half', tagSource: 'auto', isNew: true },
      ],
    });
    serve({
      ...picker,
      'GET /api/v1/me/students': () =>
        Response.json({
          students: [
            {
              studentId: 101,
              spec: { star: 3 },
              recruitedOn: '2026-12-08',
              updatedAt: '2026-12-22T00:00:00Z',
            },
          ],
        }),
      'GET /api/v1/me/recruitment/records/1': () => Response.json(recordPage({ record: isNew })),
      'GET /api/v1/me/recruitment/records/3?movedFrom=1': () => freshPage(FRESH),
    });
    await open('/me/recruitment/1');
    await click(screen.getByRole('button', { name: '바꾸기' }));
    await click(screen.getAllByRole('radio')[2]);
    const unnamed = screen.getByRole('switch', { name: '학생은 적지 않기' });
    await click(unnamed);
    await click(unnamed);
    expect(screen.queryByText(/이미 내 학생에 있어요/)).toBeNull();
  });
});

describe('the form, a move refused on 저장 (plan 4.4)', () => {
  async function moveAndSave(answer: () => Response) {
    serve({
      ...PICKER,
      'GET /api/v1/me/recruitment/records/1': () => Response.json(recordPage()),
      'GET /api/v1/me/recruitment/records/3?movedFrom=1': () => freshPage(FRESH),
      'PUT /api/v1/me/recruitment/records/3?movedFrom=1': answer,
    });
    await open('/me/recruitment/1');
    await click(screen.getByRole('button', { name: '바꾸기' }));
    await click(screen.getAllByRole('radio')[1]);
    await click(screen.getByRole('button', { name: '저장' }));
    return screen.getByRole('alert');
  }

  it('says the new banner is recorded already on a 409 bannerRecorded', async () => {
    const line = await moveAndSave(() => problem(409, 'bannerRecorded'));
    expect(line.querySelector('strong')?.textContent).toBe('기록을 옮기지 못했습니다.');
    expect(line.textContent).toBe(
      '기록을 옮기지 못했습니다. 이 배너는 이미 기록했어요. 그 기록에서 고쳐 주세요.',
    );
  });

  it('says the saved record is gone on a 404 recordNotFound', async () => {
    const line = await moveAndSave(() => problem(404, 'recordNotFound'));
    expect(line.textContent).toBe(
      '기록을 옮기지 못했습니다. 원래 기록이 지워졌어요. 새로 기록해 주세요.',
    );
  });

  it('keeps the general line for other errors', async () => {
    const line = await moveAndSave(() => problem(500));
    expect(line.textContent).toContain('기록을 저장하지 못했습니다.');
  });

  it('clears the save-failure line when the next pick lands (review minor, PR 607)', async () => {
    const slow = held();
    let calls = 0;
    serve({
      ...PICKER,
      'GET /api/v1/me/recruitment/records/1': () => Response.json(recordPage()),
      'GET /api/v1/me/recruitment/records/3?movedFrom=1': async () => {
        if (++calls === 1) {
          await slow.gate;
          return problem(500);
        }
        return freshPage(FRESH);
      },
    });
    await open('/me/recruitment/1');
    await click(screen.getByRole('button', { name: '바꾸기' }));
    await click(screen.getAllByRole('radio')[1]);
    await click(screen.getByRole('button', { name: '저장' }));
    await slow.release();
    await act(() => settle());
    expect(screen.getByRole('alert').textContent).toContain('기록을 저장하지 못했습니다.');
    await click(screen.getAllByRole('radio')[1]);
    expect(screen.queryByText('기록을 저장하지 못했습니다.')).toBeNull();
  });
});

describe('the period heading’s run word (78.1, 63.5)', () => {
  const run = (type: RecruitmentBanner['type']) =>
    record({ banner: banner({ id: 8, recorded: true, type }) });

  it('ends a 리콜렉트 or 앙코르 period with its run word in the list, others with the dates', async () => {
    for (const [type, word] of [
      ['recollect', ' · 리콜렉트'],
      ['encore', ' · 앙코르'],
      ['pickup', ''],
    ] as const) {
      serve({
        'GET /api/v1/me/recruitment': () =>
          Response.json(list({ periods: [{ ...list().periods[0], records: [run(type)] }] })),
      });
      await open('/me/recruitment');
      expect(document.querySelector('.rr-period-days')?.textContent).toBe(
        `2026.12.08 ~ 12.22${word}`,
      );
      cleanup();
    }
  });

  it('ends the picker’s period heading with it too', async () => {
    serve({
      'GET /api/v1/me/recruitment/banners?*': () =>
        Response.json({
          hasMore: false,
          periods: [
            {
              id: 10,
              startsAt: '2026-12-08T02:00:00Z',
              endsAt: '2026-12-22T01:59:00Z',
              banners: [banner({ id: 3, type: 'encore' })],
            },
            {
              id: 9,
              startsAt: '2026-11-24T02:00:00Z',
              endsAt: '2026-12-08T01:59:00Z',
              banners: [banner({ id: 2, periodId: 9 })],
            },
          ],
        }),
    });
    await open('/me/recruitment/new');
    expect(
      [...document.querySelectorAll('.rr-picker .rr-period-days')].map((each) => each.textContent),
    ).toEqual(['2026.12.08 ~ 12.22 · 앙코르', '2026.11.24 ~ 12.08']);
  });
});

describe('the form, after review', () => {
  it('works the chips out again when the banner changes', async () => {
    serve({
      ...PICKER,
      'GET /api/v1/me/recruitment/records/3': () => freshPage(FRESH),
      'GET /api/v1/me/recruitment/records/4': () => freshPage(FRESH_TWO),
    });
    await open('/me/recruitment/new');
    await click(screen.getAllByRole('radio')[1]);
    await type('청휘석', '1');
    await add('코토네');
    const chosen = () =>
      screen.getByRole('button', { name: /^코토네( New)?( 초회)?, 한 명 빼기$/ }).closest('li')
        ?.className;
    expect(chosen()).toContain('rr-spick-pickup');
    await click(screen.getByRole('button', { name: '바꾸기' }));
    await click(screen.getAllByRole('radio')[2]);
    expect(chosen()).not.toContain('rr-spick-pickup');
    fireEvent.change(search(), { target: { value: '' } });
    expect(optionNames()).toEqual(['학생가(수영복)이 배너 픽업']);
  });

  it('picks on a click or Enter, not on an arrow key, and 취소 keeps the banner', async () => {
    const server = serve({
      ...PICKER,
      'GET /api/v1/me/recruitment/records/3': () => freshPage(FRESH),
      'GET /api/v1/me/recruitment/records/4': () => freshPage(FRESH_TWO),
    });
    const router = await open('/me/recruitment/new');
    const rows = screen.getAllByRole('radio');
    // A browser moves the check with the arrow keys and clicks the next radio: no pick.
    await act(async () => {
      fireEvent.keyDown(rows[1], { key: 'ArrowUp' });
      fireEvent.click(rows[0]);
    });
    await act(() => settle());
    expect(router.state.location.pathname).toBe('/me/recruitment/new');
    expect(screen.getAllByRole('radio')).toHaveLength(3);
    await act(async () => {
      fireEvent.keyDown(screen.getAllByRole('radio')[1], { key: 'Enter' });
    });
    await act(() => settle());
    expect(screen.queryByRole('radio')).toBeNull();
    expect(server.requests()).toContain('GET /api/v1/me/recruitment/records/3');
    await click(screen.getByRole('button', { name: '바꾸기' }));
    await click(screen.getByRole('button', { name: '취소' }));
    expect(screen.queryByRole('radio')).toBeNull();
    expect(
      within(screen.getByRole('region', { name: '배너' })).getByText('코토네', {
        selector: '.rr-pick-name',
      }),
    ).toBeTruthy();
  });

  it('keeps the last pick when an older answer comes back later', async () => {
    const slow = held();
    serve({
      ...PICKER,
      'GET /api/v1/me/recruitment/records/3': async () => {
        await slow.gate;
        return freshPage(FRESH);
      },
      'GET /api/v1/me/recruitment/records/4': () => freshPage(FRESH_TWO),
    });
    await open('/me/recruitment/new');
    await click(screen.getAllByRole('radio')[1]);
    await click(screen.getAllByRole('radio')[2]);
    await slow.release();
    await act(() => settle());
    expect(
      within(screen.getByRole('region', { name: '배너' })).getByText('학생가(수영복)', {
        selector: '.rr-pick-name',
      }),
    ).toBeTruthy();
  });

  it('keeps 저장 enabled while the save is on its way', async () => {
    const slow = held();
    serve({
      'GET /api/v1/me/recruitment/records/1': () => Response.json(recordPage()),
      'PUT /api/v1/me/recruitment/records/1': async () => {
        await slow.gate;
        return Response.json(recordPage());
      },
    });
    await open('/me/recruitment/1');
    await click(screen.getByRole('button', { name: '저장' }));
    expect(
      screen.getByRole('button', { name: '저장하는 중' }).getAttribute('aria-disabled'),
    ).toBeNull();
    await slow.release();
  });

  it('names a banner the warning points at even when it has no record', async () => {
    const warned = record({
      banner: SAVED.banner,
      warnings: [{ code: 'missingRecord', bannerId: 8 }],
    });
    serve({
      'GET /api/v1/me/recruitment/records/1': () => Response.json(recordPage({ record: warned })),
      'GET /api/v1/me/recruitment/records/8': () =>
        Response.json(
          recordPage({
            banner: banner({ id: 8, pickups: [{ id: 7, name: '코토네' }] }),
            record: null,
          }),
        ),
    });
    await open('/me/recruitment/1');
    await act(() => settle());
    expect(screen.getByText('코토네 픽업 기록이 빠져 있어요.')).toBeTruthy();
  });

  it('asks for each warned banner once, however the answers come back', async () => {
    const slow = held();
    const warned = record({
      banner: SAVED.banner,
      warnings: [
        { code: 'missingRecord', bannerId: 8 },
        { code: 'missingRecord', bannerId: 9 },
      ],
    });
    const named = (id: number, name: string) =>
      Response.json(
        recordPage({ banner: banner({ id, pickups: [{ id: 7, name }] }), record: null }),
      );
    const server = serve({
      'GET /api/v1/me/recruitment/records/1': () => Response.json(recordPage({ record: warned })),
      'GET /api/v1/me/recruitment/records/8': () => named(8, '코토네'),
      'GET /api/v1/me/recruitment/records/9': async () => {
        await slow.gate;
        return named(9, '별둘');
      },
    });
    await open('/me/recruitment/1');
    await slow.release();
    await act(() => settle());
    expect(screen.getByText('코토네 픽업 기록이 빠져 있어요.')).toBeTruthy();
    expect(screen.getByText('별둘 픽업 기록이 빠져 있어요.')).toBeTruthy();
    const asked = server.requests().filter((line) => /records\/(8|9)$/.test(line));
    expect(asked.sort()).toEqual([
      'GET /api/v1/me/recruitment/records/8',
      'GET /api/v1/me/recruitment/records/9',
    ]);
  });

  it('ends the typed start stack line as the number is read', async () => {
    const typed = record({ banner: SAVED.banner, startStackTyped: true, startStack: 50 });
    serve({
      'GET /api/v1/me/recruitment/records/1': () =>
        Response.json(recordPage({ record: typed, prefill: { value: 45, fromBannerId: 2 } })),
    });
    await open('/me/recruitment/1');
    expect(screen.getByText(/직접 고친 값이에요/).textContent).toContain('의 끝 스택은 45예요.');
  });

  it('claims no fill when the last record of the scope has no end stack', async () => {
    const fresh = banner({ id: 3, pickups: [{ id: 7, name: '코토네' }] });
    serve({
      'GET /api/v1/me/recruitment/records/3': () =>
        Response.json(
          recordPage({ banner: fresh, record: null, prefill: { value: null, fromBannerId: 2 } }),
        ),
    });
    await open('/me/recruitment/3');
    const start = screen.getByRole('textbox', { name: '시작 스택' }) as HTMLInputElement;
    expect(start.value).toBe('');
    fireEvent.change(start, { target: { value: '40' } });
    const main = screen.getByRole('main').textContent ?? '';
    expect(main).not.toContain('null');
    expect(main).not.toContain('채웠어요');
    expect(screen.getByText('게임의 파란 숫자를 적어 주세요.')).toBeTruthy();
  });

  it('says nothing of a previous end stack it does not know on a typed record', async () => {
    const typed = record({ banner: SAVED.banner, startStackTyped: true, startStack: 50 });
    serve({
      'GET /api/v1/me/recruitment/records/1': () =>
        Response.json(recordPage({ record: typed, prefill: { value: null, fromBannerId: 2 } })),
    });
    await open('/me/recruitment/1');
    const main = screen.getByRole('main').textContent ?? '';
    expect(main).not.toContain('null');
    expect(main).not.toContain('직접 고친 값이에요');
  });

  it('sends one DELETE however often 삭제 is pressed', async () => {
    const slow = held();
    const server = serve({
      'GET /api/v1/me/recruitment/records/1': () => Response.json(recordPage()),
      'DELETE /api/v1/me/recruitment/records/1': async () => {
        await slow.gate;
        return new Response(null, { status: 204 });
      },
    });
    await open('/me/recruitment/1');
    await click(screen.getByRole('button', { name: '이 기록 삭제' }));
    const confirm = within(screen.getByRole('dialog', { name: '기록 삭제' })).getByRole('button', {
      name: '삭제',
    });
    await act(async () => {
      fireEvent.click(confirm);
      fireEvent.click(confirm);
    });
    await act(async () => {
      fireEvent.click(screen.getAllByRole('button', { name: /삭제/ })[0]);
    });
    await slow.release();
    await act(() => settle());
    expect(server.requests().filter((line) => line.startsWith('DELETE'))).toHaveLength(1);
  });
});

/** The picker's period 10 with [banners], for the 픽업 외 of the same period. */
const periodOf = (...banners: ReturnType<typeof banner>[]) => ({
  'GET /api/v1/me/recruitment/banners': () =>
    Response.json({
      hasMore: false,
      periods: [
        { id: 10, startsAt: '2026-12-08T02:00:00Z', endsAt: '2026-12-22T01:59:00Z', banners },
      ],
    }),
});

const field = (name: string) =>
  screen.getByRole('textbox', { name: new RegExp(`^${name}`) }) as HTMLInputElement;
const type = async (name: string, value: string) => {
  await act(async () => {
    fireEvent.change(field(name), { target: { value } });
  });
};

describe('the form, live (63.6)', () => {
  it('works the result, its sentence and the warnings out as the fields change', async () => {
    serve({ 'GET /api/v1/me/recruitment/records/1': () => Response.json(recordPage()) });
    await open('/me/recruitment/1');
    const box = () =>
      screen.getByRole('region', { name: '스택' }).querySelector('.rr-result-box') as HTMLElement;
    expect(box().textContent).toContain('반천장 성공');
    expect(box().textContent).toContain(
      '스택 37에서 63번째 모집이 100번째였고, 그때 학생가(수영복)이 나왔어요.',
    );
    expect(box().getAttribute('aria-live')).toBe('polite');

    await type('시작 스택', '45');
    expect(box().textContent).toContain('그냥 나옴');
    expect(box().textContent).toContain('반천장 실패 1');
    expect(box().textContent).toContain('학생가(수영복)은 63번째(스택 108)에 나왔어요.');
    expect(
      screen.getByText(/시작 스택 45가 지난 기록 코토네 픽업의 끝 스택 37과 달라요./),
    ).toBeTruthy();
    expect(
      screen.getByText('반천장 실패가 있으려면 픽업이 아닌 ★3이 하나 이상 있어야 해요.'),
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: '경고 2개' })).toBeTruthy();
  });

  it('shows the manual tags when the setting is off, with the rule’s tags to start from', async () => {
    serve({
      'GET /api/v1/me/recruitment': () => Response.json(list({ pityAuto: false })),
      'GET /api/v1/me/recruitment/records/1': () => Response.json(recordPage()),
    });
    await open('/me/recruitment/1');
    expect(screen.getByText('천장 결과 자동 계산이 꺼져 있어요.')).toBeTruthy();
    const group = screen.getByRole('group', { name: '학생가(수영복)' });
    expect(within(group).getByRole('button', { name: '반천장' }).getAttribute('aria-pressed')).toBe(
      'true',
    );
  });

  it('takes a saved manual record back to auto once the rule can read it, and sends no tags', async () => {
    const noEnd = record({
      banner: SAVED.banner,
      endStack: null,
      pityMode: 'manual',
      manualReason: 'noEndStack',
      students: [
        { studentId: 101, kind: 'pickup', pityTag: 'half', tagSource: 'auto', isNew: false },
      ],
    });
    const server = serve({
      'GET /api/v1/me/recruitment/records/1': () => Response.json(recordPage({ record: noEnd })),
      'PUT /api/v1/me/recruitment/records/1': () => Response.json(recordPage()),
    });
    await open('/me/recruitment/1');
    expect(screen.getByText('끝 스택을 적지 않아 계산할 수 없어요.')).toBeTruthy();
    await type('끝 스택', '7');
    expect(screen.queryByText('끝 스택을 적지 않아 계산할 수 없어요.')).toBeNull();
    expect(screen.queryByRole('group', { name: '학생가(수영복)' })).toBeNull();
    await click(screen.getByRole('button', { name: '저장' }));
    expect(server.sent.find((request) => request.method === 'PUT')?.body).toMatchObject({
      students: [{ studentId: 101, pityTag: null }],
      manualHalfFailures: null,
    });
  });

  it('asks for the tags when two pickups leave the rule unsure', async () => {
    serve({ 'GET /api/v1/me/recruitment/records/1': () => Response.json(recordPage()) });
    await open('/me/recruitment/1');
    await add('학생가(수영복)');
    await type('시작 스택', '90');
    expect(
      screen.getByText('이 배너에서 픽업이 2번 나와 어느 쪽이 100번째였는지 알 수 없어요.'),
    ).toBeTruthy();
    expect(screen.getByRole('group', { name: '학생가(수영복) · 첫째' })).toBeTruthy();
    expect(screen.getByRole('group', { name: '학생가(수영복) · 둘째' })).toBeTruthy();
  });

  it('asks for a period’s banners once, however often its records open', async () => {
    // Another period than the other tests', so none of them has asked for it yet.
    const first = banner({ ...SAVED.banner, periodId: 77 });
    const second = banner({ ...OTHER.banner, periodId: 77 });
    const server = serve({
      'GET /api/v1/me/recruitment/records/1': () =>
        Response.json(recordPage({ banner: first, record: { ...SAVED, banner: first } })),
      'GET /api/v1/me/recruitment/records/2': () =>
        Response.json(recordPage({ banner: second, record: { ...OTHER, banner: second } })),
      'GET /api/v1/me/recruitment/banners': () =>
        Response.json({
          hasMore: false,
          periods: [
            {
              id: 77,
              startsAt: '2026-12-08T02:00:00Z',
              endsAt: '2026-12-22T01:59:00Z',
              banners: [first, second],
            },
          ],
        }),
    });
    const router = await open('/me/recruitment/1');
    for (const path of ['/me/recruitment/2', '/me/recruitment/1']) {
      await act(() => router.navigate(path));
      await act(() => settle());
    }
    expect(
      server.requests().filter((line) => line.startsWith('GET /api/v1/me/recruitment/banners')),
    ).toHaveLength(1);
  });

  it('counts another banner’s pickup of the same period as 픽업 외 in the live result', async () => {
    serve({
      'GET /api/v1/me/recruitment/records/1': () => Response.json(recordPage()),
      ...periodOf(SAVED.banner, OTHER.banner),
    });
    await open('/me/recruitment/1');
    // Only 코토네, another banner's pickup: this banner's pickup was not obtained (k = 0).
    await click(
      screen.getByRole('button', { name: /^학생가\(수영복\)( New)?( 초회)?, 한 명 빼기$/ }),
    );
    await add('코토네');
    const result = document.querySelector('.rr-result-box');
    expect(result?.textContent).toContain('픽업 못 얻음');
    // The chosen pickup tile keeps the outline and carries Pick Up!; another student's tile has none (72.3).
    await add('학생가(수영복)');
    const chosen = screen.getByRole('list', { name: '나온 학생' });
    const [koto, pickup] = within(chosen).getAllByRole('listitem');
    expect(pickup.className).toContain('rr-spick-pickup');
    expect(pickup.querySelector('.rr-pu')).not.toBeNull();
    expect(koto.className).not.toContain('rr-spick-pickup');
    expect(koto.querySelector('.rr-pu')).toBeNull();
  });
});

describe('the old-rule period block (direction.md 78.1, plan 12.1)', () => {
  type Block = NonNullable<RecruitmentList['periods'][number]['exchanges']>;
  const KOTONE = { id: 7, name: '코토네', isNew: false, bannerType: 'pickup' as const };
  const LONG = { id: 101, name: '학생가(수영복)', isNew: false, bannerType: 'pickup' as const };

  function block(over: Partial<Block> = {}): Block {
    return {
      points: 450,
      students: [KOTONE],
      pointsLeft: 250,
      canExchange: true,
      warnings: [],
      checkNeeded: false,
      pickups: [KOTONE, LONG],
      ...over,
    };
  }

  function oldList(
    exchanges: Block,
    records: RecruitmentPeriodRecords['records'] = [],
  ): RecruitmentList {
    const now = list();
    return {
      ...now,
      periods: [
        ...now.periods,
        {
          id: 20,
          startsAt: '2026-10-27T02:00:00Z',
          endsAt: '2026-11-10T02:00:00Z',
          pulls: exchanges.points,
          mileageTickets: null,
          exchanges,
          records,
        },
      ],
    };
  }

  /** An old-rule record of the period, [students] its ★3. */
  const oldRecord = (students: RecruitmentRecord['students'] = []) =>
    record({
      banner: banner({
        id: 30,
        periodId: 20,
        recorded: true,
        pickups: [{ id: 101, name: '학생가(수영복)' }],
      }),
      students,
      star3Count: students.length,
      startStack: null,
      endStack: null,
    });

  const oldPeriod = () => document.querySelectorAll<HTMLElement>('.rr-period')[1];
  const row = () => within(oldPeriod()).getByRole('group', { name: /천장 교환/ });
  const addButton = () => within(oldPeriod()).getByRole('button', { name: '천장 교환' });
  const marks = (item: HTMLElement) => ({
    first: item.querySelector('.first-mark') !== null,
    isNew: item.querySelector('.rr-new-corner')?.getAttribute('aria-pressed') ?? null,
  });

  it('shows the exchanged students as portraits under the label, then the add button', async () => {
    serve({ 'GET /api/v1/me/recruitment': () => Response.json(oldList(block())) });
    await open('/me/recruitment');
    // Points do not carry over: the heading gives only the recorded pulls (user, 2026-12-27).
    expect(oldPeriod().querySelector('.rr-period-head')?.textContent).toContain(
      '기록한 모집 450회',
    );
    expect(oldPeriod().querySelector('.rr-period-head')?.textContent).not.toContain('모집 포인트');
    expect(row().querySelector('.rr-exchange-label')?.textContent).toBe('천장 교환 1명');
    const items = within(row()).getAllByRole('listitem');
    expect(items.map((item) => item.querySelector('.portrait-name')?.textContent)).toEqual([
      '코토네',
    ]);
    expect(addButton().getAttribute('aria-disabled')).toBeNull();
    expect(oldPeriod().textContent).not.toContain('모집 200회마다 1명');
  });

  it('rims each portrait in its banner kind and draws the × as the site’s delete (2026-12-28)', async () => {
    serve({
      'GET /api/v1/me/recruitment': () =>
        Response.json(
          oldList(block({ students: [{ ...KOTONE, bannerType: 'special_pickup' }, LONG] })),
        ),
    });
    await open('/me/recruitment');
    const [limited, regular] = within(row()).getAllByRole('listitem');
    expect(limited.className).toContain('is-rim-limited');
    expect(regular.className).toContain('is-rim-regular');
    const remove = within(limited).getByRole('button', { name: '코토네 교환 지우기' });
    expect(remove.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    expect(remove.textContent).toBe('');
  });

  it('marks 초회 once per student, on the pulled copy when there is one, and New once', async () => {
    serve({
      'GET /api/v1/me/recruitment': () =>
        Response.json(
          oldList(
            block({
              points: 600,
              students: [{ ...KOTONE, isNew: true }, LONG, KOTONE],
              canExchange: false,
            }),
            [
              oldRecord([
                {
                  studentId: 101,
                  kind: 'pickup',
                  pityTag: 'natural',
                  tagSource: 'auto',
                  isNew: false,
                },
              ]),
            ],
          ),
        ),
    });
    await open('/me/recruitment');
    const items = within(row()).getAllByRole('listitem');
    expect(items).toHaveLength(3);
    // 학생가 was pulled in the period: that copy keeps 초회, not the exchange.
    expect(items.map(marks)).toEqual([
      { first: true, isNew: 'true' },
      { first: false, isNew: 'false' },
      { first: false, isNew: null },
    ]);
    expect(oldPeriod().querySelectorAll('.rr-card .first-mark')).toHaveLength(1);
  });

  it('adds an exchange, sends the whole list, and turns the button off at the cap', async () => {
    let now = block();
    const { sent } = serve({
      'GET /api/v1/me/recruitment': () => Response.json(oldList(now)),
      'PUT /api/v1/me/recruitment/periods/20/exchanges': () => {
        now = block({
          students: [KOTONE, { ...LONG, isNew: true }],
          pointsLeft: 50,
          canExchange: false,
        });
        return Response.json({ ...now, newStudents: { offered: [], added: [] } });
      },
    });
    await open('/me/recruitment');
    await click(addButton());
    const dialog = screen.getByRole('dialog', { name: /천장 교환$/ });
    expect(within(dialog).getByText('이 기간 픽업 학생 중 한 명을 고릅니다.')).toBeTruthy();
    const input = within(dialog).getByRole('combobox');
    await act(async () => {
      fireEvent.change(input, { target: { value: '별둘' } });
    });
    // Only the period's pickups can be found.
    expect(within(dialog).queryByRole('option', { name: /별둘/ })).toBeNull();
    await act(async () => {
      fireEvent.change(input, { target: { value: '학생가' } });
    });
    await click(within(dialog).getByRole('option', { name: /학생가\(수영복\)/ }));
    expect(sent.find((each) => each.method === 'PUT')?.body).toEqual({
      students: [{ studentId: 7 }, { studentId: 101 }],
    });
    expect(doneToast()).toBe('천장 교환을 저장했습니다.');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(row().querySelector('.rr-exchange-label')?.textContent).toBe('천장 교환 2명');
    // floor(450 / 200) = 2: under 200 points left the button goes, with no reason (2026-12-28).
    expect(within(oldPeriod()).queryByRole('button', { name: '천장 교환' })).toBeNull();
    expect(oldPeriod().textContent).not.toContain('모집 200회마다 1명');
    expect(document.activeElement).toBe(
      within(row()).getByRole('button', { name: '학생가(수영복) 교환 지우기' }),
    );
  });

  it('with 199 pulls and no exchange draws no row', async () => {
    serve({
      'GET /api/v1/me/recruitment': () =>
        Response.json(
          oldList(block({ points: 199, students: [], pointsLeft: 199, canExchange: false }), [
            oldRecord(),
          ]),
        ),
    });
    await open('/me/recruitment');
    expect(within(oldPeriod()).queryByRole('group', { name: /천장 교환/ })).toBeNull();
    expect(within(oldPeriod()).queryByRole('button', { name: '천장 교환' })).toBeNull();
    expect(oldPeriod().textContent).not.toContain('모집 200회마다 1명');
  });

  it('turns New off on the portrait and sends it for that student only', async () => {
    let now = block({ students: [{ ...KOTONE, isNew: true }, LONG] });
    const { sent } = serve({
      'GET /api/v1/me/recruitment': () => Response.json(oldList(now)),
      'PUT /api/v1/me/recruitment/periods/20/exchanges': () => {
        now = block({ students: [KOTONE, LONG] });
        return Response.json(now);
      },
    });
    await open('/me/recruitment');
    await click(within(row()).getByRole('button', { name: '코토네 New 표시' }));
    expect(sent.find((each) => each.method === 'PUT')?.body).toEqual({
      students: [{ studentId: 7, isNew: false }, { studentId: 101 }],
    });
    expect(
      within(row()).getByRole('button', { name: '코토네 New 표시' }).getAttribute('aria-pressed'),
    ).toBe('false');
  });

  it('asks to add a New student offered by the save to 내 학생', async () => {
    let now = block({ students: [] });
    const { sent } = serve({
      'GET /api/v1/me/recruitment': () => Response.json(oldList(now, [oldRecord()])),
      'PUT /api/v1/me/recruitment/periods/20/exchanges': () => {
        now = block({ students: [{ ...LONG, isNew: true }] });
        return Response.json({ ...now, newStudents: { offered: [101], added: [] } });
      },
      'POST /api/v1/me/students/add': () => Response.json({ students: [] }),
    });
    await open('/me/recruitment');
    await click(addButton());
    const dialog = screen.getByRole('dialog', { name: /천장 교환$/ });
    await act(async () => {
      fireEvent.change(within(dialog).getByRole('combobox'), { target: { value: '학생가' } });
    });
    await click(within(dialog).getByRole('option', { name: /학생가\(수영복\)/ }));
    const ask = within(oldPeriod()).getByRole('group', { name: /New 학생 1명을 내 학생에도/ });
    await click(within(ask).getByRole('button', { name: '추가' }));
    expect(sent.find((each) => each.url.endsWith('/api/v1/me/students/add'))?.body).toEqual({
      studentIds: [101],
      star: 3,
      recruitedOn: '2026-10-27',
    });
    expect(within(oldPeriod()).queryByRole('group', { name: /New 학생/ })).toBeNull();
  });

  /** Picks [name] in the exchange picker. */
  async function pick(name: string) {
    await click(addButton());
    const dialog = screen.getByRole('dialog', { name: /천장 교환$/ });
    await act(async () => {
      fireEvent.change(within(dialog).getByRole('combobox'), { target: { value: name } });
    });
    await click(within(dialog).getByRole('option', { name: new RegExp(name) }));
  }
  const ask = () =>
    within(oldPeriod()).queryByRole('group', { name: /New 학생 \d명을 내 학생에도/ });

  it('keeps an unanswered question and adds the next save’s students to it', async () => {
    const saves = [
      { students: [{ ...KOTONE, isNew: true }], offered: [7] },
      {
        students: [
          { ...KOTONE, isNew: true },
          { ...LONG, isNew: true },
        ],
        offered: [101],
      },
    ];
    let now = block({ points: 400, students: [] });
    serve({
      'GET /api/v1/me/recruitment': () => Response.json(oldList(now, [oldRecord()])),
      'PUT /api/v1/me/recruitment/periods/20/exchanges': () => {
        const next = saves.shift();
        now = block({ points: 400, students: next?.students ?? [] });
        return Response.json({ ...now, newStudents: { offered: next?.offered ?? [], added: [] } });
      },
    });
    await open('/me/recruitment');
    await pick('코토네');
    await pick('학생가');
    const group = ask();
    expect(group?.querySelector('.rr-ask-question')?.textContent).toContain('New 학생 2명');
    expect(group?.textContent).toContain('코토네');
    expect(group?.textContent).toContain('학생가(수영복)');
    // The list's question is about the period (design, 2026-12-26).
    expect(group?.textContent).toContain('건너뛰면 이 기간에서는 다시 묻지 않아요.');
  });

  it('keeps a student saved while 추가 is sending asked, with 추가 working again', async () => {
    const saves = [
      { students: [{ ...KOTONE, isNew: true }], offered: [7] },
      {
        students: [
          { ...KOTONE, isNew: true },
          { ...LONG, isNew: true },
        ],
        offered: [101],
      },
    ];
    let now = block({ points: 400, students: [] });
    let finish: () => void = () => {};
    const { sent } = serve({
      'GET /api/v1/me/recruitment': () => Response.json(oldList(now, [oldRecord()])),
      'PUT /api/v1/me/recruitment/periods/20/exchanges': () => {
        const next = saves.shift();
        now = block({ points: 400, students: next?.students ?? [] });
        return Response.json({ ...now, newStudents: { offered: next?.offered ?? [], added: [] } });
      },
      'POST /api/v1/me/students/add': () =>
        sent.filter((each) => each.url.endsWith('/students/add')).length > 1
          ? Response.json({ students: [] })
          : new Promise<Response>((resolve) => {
              finish = () => resolve(Response.json({ students: [] }));
            }),
    });
    await open('/me/recruitment');
    await pick('코토네');
    await click(within(ask() as HTMLElement).getByRole('button', { name: '추가' }));
    await pick('학생가');
    await act(async () => finish());
    await act(() => settle());
    // 코토네 is answered; 학생가, saved meanwhile, is still asked, and 추가 works.
    const left = ask() as HTMLElement;
    expect(left.querySelector('.rr-ask-question')?.textContent).toContain('New 학생 1명');
    expect(left.textContent).toContain('학생가(수영복)');
    const again = within(left).getByRole('button', { name: '추가' });
    expect(again.getAttribute('aria-disabled')).toBeNull();
    await click(again);
    expect(
      sent.filter((each) => each.url.endsWith('/students/add')).map((each) => each.body),
    ).toEqual([
      { studentIds: [7], star: 3, recruitedOn: '2026-10-27' },
      { studentIds: [101], star: 3, recruitedOn: '2026-10-27' },
    ]);
  });

  it('drops a student from the open question once its New is turned off', async () => {
    let now = block({ students: [] });
    serve({
      'GET /api/v1/me/recruitment': () => Response.json(oldList(now, [oldRecord()])),
      'PUT /api/v1/me/recruitment/periods/20/exchanges': (request) => {
        const off =
          (request.body as { students: { isNew?: boolean }[] }).students[0]?.isNew === false;
        now = block({ students: [{ ...LONG, isNew: !off }] });
        return Response.json({ ...now, newStudents: { offered: off ? [] : [101], added: [] } });
      },
    });
    await open('/me/recruitment');
    await pick('학생가');
    expect(ask()).not.toBeNull();
    await click(within(row()).getByRole('button', { name: '학생가(수영복) New 표시' }));
    expect(ask()).toBeNull();
  });

  it('after 건너뛰기 moves the focus to the add button and fetches nothing', async () => {
    let now = block({ students: [] });
    const { sent } = serve({
      'GET /api/v1/me/recruitment': () => Response.json(oldList(now, [oldRecord()])),
      'PUT /api/v1/me/recruitment/periods/20/exchanges': () => {
        now = block({ students: [{ ...LONG, isNew: true }] });
        return Response.json({ ...now, newStudents: { offered: [101], added: [] } });
      },
    });
    await open('/me/recruitment');
    await pick('학생가');
    const lists = () => sent.filter((each) => each.url === '/api/v1/me/recruitment').length;
    const before = lists();
    await click(within(ask() as HTMLElement).getByRole('button', { name: '건너뛰기' }));
    expect(ask()).toBeNull();
    expect(document.activeElement).toBe(addButton());
    expect(lists()).toBe(before);
  });

  it('shows the added notice again for the next automatic add after a 되돌리기', async () => {
    const adds = [
      { students: [{ ...LONG, isNew: true }], added: 101 },
      {
        students: [
          { ...LONG, isNew: true },
          { ...KOTONE, isNew: true },
        ],
        added: 7,
      },
    ];
    let now = block({ points: 400, students: [] });
    serve({
      'GET /api/v1/me/recruitment': () =>
        Response.json({ ...oldList(now, [oldRecord()]), addNewStudents: 'auto' }),
      'PUT /api/v1/me/recruitment/periods/20/exchanges': () => {
        const next = adds.shift();
        now = block({ points: 400, students: next?.students ?? [] });
        return Response.json({
          ...now,
          newStudents: {
            // As the server answers with 바로 추가: offered, and added at once.
            offered: [next?.added ?? 0],
            added: [{ studentId: next?.added ?? 0, updatedAt: '2026-12-26T00:00:00Z' }],
          },
        });
      },
    });
    await open('/me/recruitment');
    const notice = () => oldPeriod().querySelector('.rr-added');
    await pick('학생가');
    expect(notice()?.textContent).toContain('학생가(수영복)');
    // Already added: not asked as well.
    expect(ask()).toBeNull();
    await click(within(notice() as HTMLElement).getByRole('button', { name: '되돌리기' }));
    expect(notice()).toBeNull();
    await pick('코토네');
    expect(notice()?.textContent).toContain('코토네');
    expect(ask()).toBeNull();
  });

  it('opens no picker while a save is still running', async () => {
    let finish: () => void = () => {};
    serve({
      'GET /api/v1/me/recruitment': () =>
        Response.json(oldList(block({ students: [KOTONE, LONG], points: 600 }))),
      'PUT /api/v1/me/recruitment/periods/20/exchanges': () =>
        new Promise<Response>((resolve) => {
          finish = () => resolve(Response.json(block({ students: [LONG], points: 600 })));
        }),
    });
    await open('/me/recruitment');
    await click(within(oldPeriod()).getByRole('button', { name: '코토네 교환 지우기' }));
    await click(addButton());
    expect(screen.queryByRole('dialog')).toBeNull();
    await act(async () => finish());
    await act(() => settle());
    await click(addButton());
    expect(screen.getByRole('dialog', { name: /천장 교환$/ })).toBeTruthy();
  });

  it('removes one exchange with its ×, keeping the others in order', async () => {
    let now = block({ students: [KOTONE, LONG], canExchange: false });
    const { sent } = serve({
      'GET /api/v1/me/recruitment': () => Response.json(oldList(now)),
      'PUT /api/v1/me/recruitment/periods/20/exchanges': () => {
        now = block({ students: [LONG] });
        return Response.json(now);
      },
    });
    await open('/me/recruitment');
    await click(within(oldPeriod()).getByRole('button', { name: '코토네 교환 지우기' }));
    expect(sent.find((each) => each.method === 'PUT')?.body).toEqual({
      students: [{ studentId: 101 }],
    });
    expect(within(row()).getAllByRole('listitem')).toHaveLength(1);
    expect(within(row()).getByRole('button', { name: '학생가(수영복) 교환 지우기' })).toBeTruthy();
  });

  it('keeps the portraits and shows the error line when the save fails', async () => {
    serve({
      'GET /api/v1/me/recruitment': () => Response.json(oldList(block())),
      'PUT /api/v1/me/recruitment/periods/20/exchanges': () => problem(500, 'internal'),
    });
    await open('/me/recruitment');
    await click(within(oldPeriod()).getByRole('button', { name: '코토네 교환 지우기' }));
    expect(within(row()).getAllByRole('listitem')).toHaveLength(1);
    expect(within(oldPeriod()).getByRole('alert').textContent).toContain(
      '천장 교환을 저장하지 못했습니다.',
    );
  });

  it('keeps exchanges over the cap removable, with no button and no warning row', async () => {
    serve({
      'GET /api/v1/me/recruitment': () =>
        Response.json(
          oldList(
            block({
              students: [KOTONE, LONG],
              pointsLeft: 0,
              canExchange: false,
              warnings: [{ code: 'exchangesBeyondPoints', value: 1 }],
              points: 250,
            }),
          ),
        ),
    });
    await open('/me/recruitment');
    expect(within(row()).getAllByRole('button', { name: /교환 지우기/ })).toHaveLength(2);
    expect(within(oldPeriod()).queryByRole('button', { name: '천장 교환' })).toBeNull();
    expect(oldPeriod().querySelector('.rr-warning')).toBeNull();
  });

  it('draws no row with no record and no exchange', async () => {
    serve({
      'GET /api/v1/me/recruitment': () =>
        Response.json(
          oldList(block({ points: 0, students: [], pointsLeft: 0, canExchange: false })),
        ),
    });
    await open('/me/recruitment');
    expect(oldPeriod().querySelector('.rr-exchanges')).toBeNull();
  });

  it.each([
    ['the next ×', [KOTONE, LONG], 0, {}, '학생가(수영복) 교환 지우기'],
    ['the × before', [KOTONE, LONG], 1, {}, '코토네 교환 지우기'],
    ['천장 교환 with a record of the period', [KOTONE], 0, { points: 450 }, '천장 교환'],
    ['the heading with nothing left', [KOTONE], 0, { points: 150 }, null],
    [
      'the heading with a record but no button',
      [KOTONE],
      0,
      { points: 150, canExchange: false },
      null,
    ],
  ] as const)('after a ×, moves the focus to %s', async (_, shown, at, over, name) => {
    let now = block({ ...over, students: [...shown], canExchange: false });
    serve({
      // The period keeps a row after its last exchange only with a record.
      'GET /api/v1/me/recruitment': () =>
        Response.json(oldList(now, _.includes('a record') ? [oldRecord()] : [])),
      'PUT /api/v1/me/recruitment/periods/20/exchanges': () => {
        now = block({ ...over, students: shown.filter((__, index) => index !== at) });
        return Response.json(now);
      },
    });
    await open('/me/recruitment');
    await click(
      within(oldPeriod()).getByRole('button', { name: `${shown[at]?.name} 교환 지우기` }),
    );
    expect(document.activeElement).toBe(
      name === null
        ? oldPeriod().querySelector('.rr-period-head')
        : within(oldPeriod()).getByRole('button', { name }),
    );
  });

  it('asks to check the exchanges under the heading, and a save clears it', async () => {
    let now = block({ checkNeeded: true });
    serve({
      'GET /api/v1/me/recruitment': () => Response.json(oldList(now)),
      'PUT /api/v1/me/recruitment/periods/20/exchanges': () => {
        now = block({ students: [], checkNeeded: false });
        return Response.json(now);
      },
    });
    await open('/me/recruitment');
    const rows = () => [...oldPeriod().querySelectorAll('.rr-warning')].map((li) => li.textContent);
    expect(rows()).toEqual(['!이 기간의 교환 학생을 확인해 주세요.']);
    await click(within(oldPeriod()).getByRole('button', { name: '코토네 교환 지우기' }));
    expect(oldPeriod().textContent).not.toContain('이 기간의 교환 학생을 확인해 주세요.');
  });

  it('offers no add button for a period with no pickup student', async () => {
    serve({
      'GET /api/v1/me/recruitment': () =>
        Response.json(oldList(block({ students: [], pickups: [] }), [oldRecord()])),
    });
    await open('/me/recruitment');
    expect(within(oldPeriod()).queryByRole('button', { name: '천장 교환' })).toBeNull();
  });
});

describe('직접 고치기 (78.2)', () => {
  const NAME = '2026.12.08 ~ 12.22 청휘석 고치기';
  const typed = (over: Partial<RecruitmentPeriodGems> = {}) =>
    list({
      periods: [
        {
          ...list().periods[0],
          gems: gems({
            gems: 7200,
            leftTickets: 1,
            override: { gemPulls: 60, ticketPulls: 20, freePulls: 30 },
            ...over,
          }),
        },
      ],
    });
  // A period from 2026-11-10 with the computed split: 50 paid, 1 ticket and 20 other, 20 free.
  const computed = () => list({ periods: [{ ...list().periods[0], gems: gems() }] });
  const serveFix = (answers: Record<string, Answer> = {}) =>
    serve({ 'GET /api/v1/me/recruitment': () => Response.json(computed()), ...answers });
  const fix = () => screen.getByRole('button', { name: '직접 고치기' });
  const field = (name: string) =>
    within(screen.getByRole('dialog', { name: NAME })).getByLabelText(name) as HTMLInputElement;
  const type = async (name: string, value: string) => {
    await act(async () => {
      fireEvent.change(field(name), { target: { value } });
    });
  };

  it('ends the heading with the text action, glued to the part before it, in the shared look', async () => {
    serveFix();
    await open('/me/recruitment');
    const line = screen.getByRole('main').querySelector('.rr-period-mileage');
    // Last, in one unit with the part before it (design, 2026-12-24).
    const unit = line?.lastElementChild;
    expect(unit?.lastElementChild).toBe(fix());
    expect(unit?.className).toBe('rr-nowrap');
    expect(fix().className).toBe('text-action rr-period-fix');
  });

  it('glues the action to the last part shown: the tickets left, else the typed mark', async () => {
    serveFix({ 'GET /api/v1/me/recruitment': () => Response.json(typed()) });
    await open('/me/recruitment');
    expect(fix().parentElement?.textContent).toBe('· 남은 티켓 1장직접 고치기');
    cleanup();
    serveFix({ 'GET /api/v1/me/recruitment': () => Response.json(typed({ leftTickets: 0 })) });
    await open('/me/recruitment');
    expect(fix().parentElement?.textContent).toBe('직접 입력한 값직접 고치기');
  });

  it('opens with the computed split, says the hint, and has no 되돌리기 without typed values', async () => {
    serveFix();
    await open('/me/recruitment');
    await click(fix());
    const dialog = screen.getByRole('dialog', { name: NAME });
    expect(dialog.textContent).toContain(
      '자동 계산과 다를 때만 적어요. 비우면 계산값으로 돌아가요.',
    );
    // 50 paid; 1 mileage ticket (10) + 20 other tickets; 20 free: 100, the period's pulls.
    expect(
      [field('청휘석 모집'), field('티켓 모집'), field('무료 모집')].map((f) => f.value),
    ).toEqual(['50', '30', '20']);
    expect(document.activeElement).toBe(field('청휘석 모집'));
    expect(dialog.querySelector('.rr-warning')).toBeNull();
    expect(within(dialog).queryByRole('button', { name: '계산값으로 되돌리기' })).toBeNull();
    expect(dialog.querySelectorAll('.rr-unit').length).toBe(3);
  });

  it('warns on a sum that is not the pulls, saves it anyway, and shows the new heading', async () => {
    const server = serveFix({
      'PUT /api/v1/me/recruitment/periods/10/split': () => Response.json(typed()),
    });
    await open('/me/recruitment');
    await click(fix());
    await type('청휘석 모집', '60');
    // Digits only: a letter typed in is dropped.
    await type('티켓 모집', '3x0');
    const warning = screen.getByRole('dialog', { name: NAME }).querySelector('.rr-warning');
    expect(warning?.textContent).toBe('!세 값을 더하면 110회예요. 기록한 모집은 100회예요.');
    await click(screen.getByRole('button', { name: '저장' }));
    expect(server.sent.find((each) => each.method === 'PUT')?.body).toEqual({
      gemPulls: 60,
      ticketPulls: 30,
      freePulls: 20,
    });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('main').querySelector('.rr-period-mileage')?.textContent).toBe(
      '기록한 모집 100회 · 청휘석 7,200개 직접 입력한 값 · 남은 티켓 1장직접 고치기',
    );
    expect(document.activeElement).toBe(fix());
    expect(doneToast()).toContain('청휘석을 저장했습니다.');
  });

  it('shows the warning only on a mismatch', async () => {
    serveFix();
    await open('/me/recruitment');
    await click(fix());
    const dialog = screen.getByRole('dialog', { name: NAME });
    await type('무료 모집', '25');
    expect(dialog.querySelector('.rr-warning')?.textContent).toBe(
      '!세 값을 더하면 105회예요. 기록한 모집은 100회예요.',
    );
    await type('무료 모집', '20');
    expect(dialog.querySelector('.rr-warning')).toBeNull();
  });

  it('fills the typed values, and 계산값으로 되돌리기 clears them at once, focus back', async () => {
    const server = serveFix({
      'GET /api/v1/me/recruitment': () => Response.json(typed()),
      'DELETE /api/v1/me/recruitment/periods/10/split': () => Response.json(computed()),
    });
    await open('/me/recruitment');
    await click(fix());
    expect(
      [field('청휘석 모집'), field('티켓 모집'), field('무료 모집')].map((f) => f.value),
    ).toEqual(['60', '20', '30']);
    // Tab order is the visual order: the fields, 되돌리기, 취소, 저장.
    const dialog = screen.getByRole('dialog', { name: NAME });
    expect(
      [...dialog.querySelectorAll('input, button')].map(
        (each) => (each as HTMLElement).getAttribute('aria-label') ?? each.textContent,
      ),
    ).toEqual(['', '', '', '계산값으로 되돌리기', '취소', '저장']);
    await click(within(dialog).getByRole('button', { name: '계산값으로 되돌리기' }));
    expect(server.sent.some((each) => each.method === 'DELETE')).toBe(true);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('main').querySelector('.rr-period-mileage')?.textContent).toBe(
      '기록한 모집 100회 · 청휘석 6,000개직접 고치기',
    );
    expect(document.activeElement).toBe(fix());
  });

  it('clears when all three are emptied and saved', async () => {
    const server = serveFix({
      'GET /api/v1/me/recruitment': () => Response.json(typed()),
      'DELETE /api/v1/me/recruitment/periods/10/split': () => Response.json(computed()),
    });
    await open('/me/recruitment');
    await click(fix());
    for (const name of ['청휘석 모집', '티켓 모집', '무료 모집']) await type(name, '');
    await click(screen.getByRole('button', { name: '저장' }));
    expect(server.sent.some((each) => each.method === 'DELETE')).toBe(true);
    expect(server.sent.some((each) => each.method === 'PUT')).toBe(false);
  });

  it('keeps the dialog and the values when the save fails', async () => {
    serveFix({
      'PUT /api/v1/me/recruitment/periods/10/split': () => problem(500, 'internal'),
    });
    await open('/me/recruitment');
    await click(fix());
    await type('청휘석 모집', '70');
    await click(screen.getByRole('button', { name: '저장' }));
    const dialog = screen.getByRole('dialog', { name: NAME });
    expect(within(dialog).getByRole('alert').textContent).toContain('저장하지 못했습니다.');
    expect(field('청휘석 모집').value).toBe('70');
  });

  it('closes on Escape and on 취소 without saving', async () => {
    const server = serveFix();
    await open('/me/recruitment');
    await click(fix());
    await type('청휘석 모집', '70');
    await act(async () => {
      fireEvent(screen.getByRole('dialog', { name: NAME }), new Event('cancel'));
    });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(fix());
    await click(fix());
    expect(field('청휘석 모집').value).toBe('50');
    await click(screen.getByRole('button', { name: '취소' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(server.sent.some((each) => each.method === 'PUT' || each.method === 'DELETE')).toBe(
      false,
    );
  });

  it('closes with no request when the computed split is saved unchanged, by 저장 or Enter', async () => {
    // A save would make the period typed, and it would pass no ticket on (plan 5.7 P2).
    const server = serveFix({
      'PUT /api/v1/me/recruitment/periods/10/split': () => Response.json(typed()),
    });
    await open('/me/recruitment');
    await click(fix());
    await click(screen.getByRole('button', { name: '저장' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(fix());
    await click(fix());
    // Changed and changed back is unchanged too; Enter in a field submits the form.
    await type('청휘석 모집', '51');
    await type('청휘석 모집', '50');
    await act(async () => {
      fireEvent.submit(field('청휘석 모집').form as HTMLFormElement);
    });
    await act(() => settle());
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(server.sent.some((each) => each.method === 'PUT')).toBe(false);
  });

  it('sends nothing when the numbers are the computed ones: a 0 cleared, a 05 typed (review)', async () => {
    // 50 paid, 30 tickets and 0 free: a cleared 0 and 050 are still 50/30/0.
    const zero = list({
      periods: [{ ...list().periods[0], pulls: 80, gems: gems({ freePulls: 0 }) }],
    });
    const server = serve({
      'GET /api/v1/me/recruitment': () => Response.json(zero),
      'PUT /api/v1/me/recruitment/periods/10/split': () => Response.json(typed()),
    });
    await open('/me/recruitment');
    await click(fix());
    expect(field('무료 모집').value).toBe('0');
    await type('무료 모집', '');
    await type('청휘석 모집', '050');
    await click(screen.getByRole('button', { name: '저장' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(server.sent.some((each) => each.method === 'PUT')).toBe(false);
  });

  it('just closes when all are emptied on a period with no typed values (review)', async () => {
    const server = serveFix({
      'DELETE /api/v1/me/recruitment/periods/10/split': () => Response.json(computed()),
    });
    await open('/me/recruitment');
    await click(fix());
    for (const name of ['청휘석 모집', '티켓 모집', '무료 모집']) await type(name, '');
    await click(screen.getByRole('button', { name: '저장' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(server.sent.some((each) => each.method === 'DELETE')).toBe(false);
    expect(doneToast()).not.toContain('계산값으로 되돌렸습니다.');
  });

  it('names the sum warning in the fields while it shows (review)', async () => {
    serveFix();
    await open('/me/recruitment');
    await click(fix());
    const dialog = screen.getByRole('dialog', { name: NAME });
    expect(field('무료 모집').getAttribute('aria-describedby')?.split(' ')).toHaveLength(1);
    await type('무료 모집', '25');
    const warning = dialog.querySelector('.rr-warnings') as HTMLElement;
    for (const name of ['청휘석 모집', '티켓 모집', '무료 모집']) {
      expect(field(name).getAttribute('aria-describedby')?.split(' ')).toContain(warning.id);
    }
    expect(warning.id).not.toBe('');
  });

  it('marks the footer off while a save is out', async () => {
    let release = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    serveFix({
      'PUT /api/v1/me/recruitment/periods/10/split': async () => {
        await gate;
        return Response.json(typed());
      },
    });
    await open('/me/recruitment');
    await click(fix());
    await type('청휘석 모집', '70');
    await click(screen.getByRole('button', { name: '저장' }));
    const dialog = screen.getByRole('dialog', { name: NAME });
    for (const name of ['저장하는 중', '취소']) {
      expect(within(dialog).getByRole('button', { name }).getAttribute('aria-disabled')).toBe(
        'true',
      );
    }
    release();
    await act(() => settle());
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('the 스택 help picture (spec 11.1, 94.2)', () => {
  const STACK_HELP = {
    normal: '/images/ui/stack-help/normal.png',
    limited: '/images/ui/stack-help/limited.png',
    normalNarrow: '/images/ui/stack-help/normal-narrow.png',
    limitedNarrow: '/images/ui/stack-help/limited-narrow.png',
  };
  const icons = (stackHelp: Partial<typeof STACK_HELP>) => ({
    terrain: {},
    type: {},
    role: {},
    spec: {},
    startSkill: {},
    tacticRole: {},
    card: {},
    common: {},
    block: {},
    button: {},
    comingSoon: {},
    gacha: {},
    school: {},
    giftGrade: {},
    terrainAptitude: {},
    stackHelp,
  });
  const NAME = '게임 모집 화면의 스택 막대: 말풍선 숫자가 스택';

  async function openHelp(scope: 'regular' | 'special', stackHelp: Partial<typeof STACK_HELP>) {
    const page = recordPage({
      banner: banner({ id: 1, recorded: true, stackScope: scope }),
    });
    serve({
      'GET /api/v1/icons': () => Response.json(icons(stackHelp)),
      'GET /api/v1/me/recruitment/records/1': () => Response.json(page),
    });
    await open('/me/recruitment/1');
    await click(screen.getByRole('button', { name: '스택 도움말' }));
    return screen.getByRole('note');
  }

  it('gives 통상 its wide and narrow pictures, lazy, at their natural sizes', async () => {
    const bubble = await openHelp('regular', STACK_HELP);
    const pictures = [...bubble.querySelectorAll('img')];
    expect(pictures.map((each) => each.getAttribute('src'))).toEqual([
      STACK_HELP.normal,
      STACK_HELP.normalNarrow,
    ]);
    expect(pictures.map((each) => each.className)).toEqual([
      'rr-stack-help-wide',
      'rr-stack-help-narrow',
    ]);
    expect(
      pictures.map((each) => [each.getAttribute('width'), each.getAttribute('height')]),
    ).toEqual([
      ['425', '111'],
      ['315', '80'],
    ]);
    for (const each of pictures) {
      expect(each.getAttribute('loading')).toBe('lazy');
      expect(each.getAttribute('alt')).toBe(NAME);
    }
    // The drawn gauge is only the fallback.
    expect(bubble.querySelector('.rr-stack-picture')).toBeNull();
  });

  it('gives 한정 its own pair', async () => {
    const bubble = await openHelp('special', STACK_HELP);
    expect([...bubble.querySelectorAll('img')].map((each) => each.getAttribute('src'))).toEqual([
      STACK_HELP.limited,
      STACK_HELP.limitedNarrow,
    ]);
  });

  it('draws the gauge when a picture fails to load', async () => {
    const bubble = await openHelp('regular', STACK_HELP);
    await act(async () => {
      fireEvent.error(bubble.querySelector('.rr-stack-help-narrow') as HTMLElement);
    });
    expect(bubble.querySelector('img')).toBeNull();
    expect(within(bubble).getByRole('img', { name: NAME }).className).toBe(
      'rr-stack-picture is-regular',
    );
  });

  it('draws the gauge while the pictures have no address (taken down)', async () => {
    const bubble = await openHelp('special', {});
    expect(bubble.querySelector('img')).toBeNull();
    expect(within(bubble).getByRole('img', { name: NAME }).className).toBe(
      'rr-stack-picture is-special',
    );
  });
});
