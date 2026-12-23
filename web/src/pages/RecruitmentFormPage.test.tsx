import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App, routes } from '../App';
import type {
  MyStudent,
  RecruitmentList,
  RecruitmentPeriodRecords,
  RecruitmentRecordPage,
  RecruitmentRecordRequest,
  Student,
} from '../api';
import {
  clearCsrfCookie,
  fakeServer,
  member,
  problem,
  type Sent,
  setCsrfCookie,
  settle,
  signupStatus,
} from '../testing/fakeServer';
import { banner, record } from '../testing/recruitmentFixtures';
import { forgetPeriodsForTests } from './RecruitmentFormPage';

// 내 모집 기록's record form rebuilt (direction.md 72; old-rule plan 6, 6.1, 7.3): the in-page
// picker with grouped copies, the derived ★3 count and 학생은 적지 않기, New on the portraits, the
// add-to-내 학생 confirmation and its setting, and the inline help. Made-up students only.

afterEach(() => {
  cleanup();
  clearCsrfCookie();
  vi.unstubAllGlobals();
  forgetPeriodsForTests();
});

function student(id: number, name: string, releasedOn: string | null = null): Student {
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
    starGrade: 3,
    releasedOn,
  };
}

const STUDENTS = [
  student(101, '학생가(수영복)', '2026-01-01'),
  student(7, '코토네', '2026-03-01'),
  student(8, '미카', '2025-01-01'),
  { ...student(9, '별둘'), starGrade: 2 },
];

const FRESH = banner({ id: 3, recorded: false });
const OLD = banner({
  id: 5,
  periodId: 20,
  startsAt: '2026-10-01T02:00:00Z',
  endsAt: '2026-10-15T02:00:00Z',
});

function list(over: Partial<RecruitmentList> = {}): RecruitmentList {
  const row = { pulls: 0, star3: 0, pickups: 0, namedPulls: 0, exchanges: 0 };
  return {
    periods: [],
    pityAuto: true,
    addNewStudents: 'ask',
    stacks: { regular: null, special: null },
    stats: {
      records: 0,
      ceilings: 0,
      halfSuccesses: 0,
      halfFailures: 0,
      gemPulls: 0,
      ticketPulls: 0,
      freePulls: 0,
      gemsSpent: 0,
      mileageTickets: 0,
      general: row,
      fes: row,
    },
    ...over,
  };
}

const page = (over: Partial<RecruitmentRecordPage> = {}): RecruitmentRecordPage => ({
  banner: FRESH,
  record: null,
  prefill: { value: 0, fromBannerId: null },
  ...over,
});

const mine = (studentId: number, updatedAt = '2026-12-22T00:00:00Z'): MyStudent => ({
  studentId,
  spec: { star: 3 },
  recruitedOn: '2026-12-08',
  updatedAt,
});

type Answer = (request: Sent) => Response | Promise<Response>;

function serve(answers: Record<string, Answer> = {}) {
  setCsrfCookie('token');
  return fakeServer({
    'GET /api/v1/me': () => Response.json(member()),
    'GET /api/v1/signup': () => Response.json(signupStatus()),
    'GET /api/v1/students': () => Response.json({ students: STUDENTS, anyReleasedOn: true }),
    'GET /api/v1/me/students': () => Response.json({ students: [] }),
    'GET /api/v1/me/recruitment': () => Response.json(list()),
    'GET /api/v1/me/recruitment/records/3': () => Response.json(page()),
    'GET /api/v1/me/recruitment/banners?*': () => Response.json({ hasMore: false, periods: [] }),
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

const type = (name: string, value: string) =>
  fireEvent.change(screen.getByRole('textbox', { name }), { target: { value } });

const chosen = () => screen.getByRole('list', { name: '나온 학생' });
const tally = () => screen.getByText(/^★3/, { selector: 'output' });
const putOf = (server: { sent: Sent[] }) =>
  server.sent.find((request) => request.method === 'PUT' && request.url.includes('/records/'))
    ?.body as RecruitmentRecordRequest | undefined;

describe('나온 ★3: the picker and the chosen list (72.2, 72.3)', () => {
  it('adds a copy per press into one tile with ×n, counts it, and a press on the tile takes one away', async () => {
    const server = serve({
      'PUT /api/v1/me/recruitment/records/3': () => Response.json(page()),
    });
    await open('/me/recruitment/3');
    type('모집', '10');
    expect(screen.getByText('아래에서 학생을 누르면 여기에 들어와요.')).toBeTruthy();
    expect(tally().textContent).toBe('★3 0명');
    // No count field while the students are named.
    expect(screen.queryByRole('textbox', { name: /★3 수/ })).toBeNull();

    await click(screen.getByRole('button', { name: '코토네 추가' }));
    await click(screen.getByRole('button', { name: '코토네 추가' }));
    await click(screen.getByRole('button', { name: '미카 추가' }));
    expect(tally().textContent).toBe('★3 3명');
    const tiles = within(chosen()).getAllByRole('button', { name: /한 명 빼기$/ });
    expect(tiles).toEqual(
      ['코토네, 2명, 한 명 빼기', '미카, 한 명 빼기'].map((name) =>
        within(chosen()).getByRole('button', { name }),
      ),
    );
    // ×n is the shared tag, info soft small (user, 2026-12-22): on a chosen tile from 2 copies,
    // on a picker tile from 1.
    const tagOf = (button: HTMLElement) =>
      button.querySelector('.rr-count-badge .plate-tag')?.className;
    expect(tagOf(tiles[0])).toBe('plate-tag is-info is-soft is-s is-plain');
    expect(within(tiles[0]).getByText('×2')).toBeTruthy();
    // The tag is seen, not read: the name says "{n}명" (design 72.3, review item 9).
    expect(tiles[0].querySelector('.rr-count-badge')?.getAttribute('aria-hidden')).toBe('true');
    expect(tagOf(tiles[1])).toBeUndefined();
    const grid = screen.getByRole('list', { name: '★3 학생' });
    const pickerKoto = within(grid).getByRole('button', { name: '코토네 추가' });
    expect(tagOf(pickerKoto)).toBe('plate-tag is-info is-soft is-s is-plain');
    expect(tagOf(within(grid).getByRole('button', { name: '미카 추가' }))).toBe(
      'plate-tag is-info is-soft is-s is-plain',
    );
    expect(
      tagOf(within(grid).getByRole('button', { name: '학생가(수영복) 추가' })),
    ).toBeUndefined();

    await click(tiles[0]);
    expect(within(chosen()).getByRole('button', { name: '코토네, 한 명 빼기' })).toBeTruthy();
    expect(within(chosen()).queryByText('×2')).toBeNull();
    expect(tally().textContent).toBe('★3 2명');

    await click(screen.getByRole('button', { name: '저장' }));
    const put = putOf(server);
    expect(put && 'star3Count' in put).toBe(false);
    expect(put?.students.map((each) => each.studentId)).toEqual([7, 8]);
  });

  it('lists ★3 students once, this banner’s pickup first with its 픽업 tag, then the newest', async () => {
    serve();
    await open('/me/recruitment/3');
    type('모집', '10');
    const grid = screen.getByRole('list', { name: '★3 학생' });
    expect(within(grid).getAllByRole('button', { name: /추가$/ })).toEqual(
      ['학생가(수영복) 추가', '코토네 추가', '미카 추가'].map((name) =>
        within(grid).getByRole('button', { name }),
      ),
    );
    expect(within(grid).getAllByRole('listitem')[0].textContent).toContain('픽업');
    await click(screen.getByRole('button', { name: '이 배너 픽업' }));
    expect(within(grid).getAllByRole('button', { name: /추가$/ })).toHaveLength(1);
    expect(screen.getByRole('button', { name: '이 배너 픽업' }).getAttribute('aria-pressed')).toBe(
      'true',
    );
    await click(screen.getByRole('button', { name: '전체' }));
    fireEvent.change(screen.getByRole('textbox', { name: '학생 이름 찾기' }), {
      target: { value: '미카' },
    });
    expect(within(grid).getAllByRole('button', { name: /추가$/ })).toHaveLength(1);
  });

  it('asks for the pulls first: before any is typed every tile is off', async () => {
    serve();
    await open('/me/recruitment/3');
    expect(screen.getByText('모집 횟수를 먼저 적어 주세요.')).toBeTruthy();
    const tile = screen.getByRole('button', { name: '코토네 추가' });
    expect(tile.getAttribute('aria-disabled')).toBe('true');
    await click(tile);
    expect(tally().textContent).toBe('★3 0명');
    type('모집', '2');
    expect(screen.queryByText('모집 횟수를 먼저 적어 주세요.')).toBeNull();
    expect(
      screen.getByRole('button', { name: '코토네 추가' }).getAttribute('aria-disabled'),
    ).toBeNull();
  });

  it('refuses more picks than pulls at save, at the picks, and sends nothing (review FIX 2)', async () => {
    const server = serve();
    await open('/me/recruitment/3');
    type('모집', '10');
    await click(screen.getByRole('button', { name: '코토네 추가' }));
    await click(screen.getByRole('button', { name: '미카 추가' }));
    await click(screen.getByRole('button', { name: '학생가(수영복) 추가' }));
    type('모집', '2');
    await click(screen.getByRole('button', { name: '저장' }));
    const error = screen.getByText('고른 ★3 학생은 모집 수보다 많을 수 없어요.');
    expect(document.activeElement).toBe(error);
    expect(putOf(server)).toBeUndefined();
  });

  it('does not warn on reopening for a New student the record itself put in 내 학생 (review FIX 3)', async () => {
    const saved = record({
      banner: banner({ id: 3, recorded: true }),
      star3Count: 1,
      students: [{ studentId: 7, kind: 'other', pityTag: null, tagSource: 'auto', isNew: true }],
    });
    serve({
      'GET /api/v1/me/recruitment/records/3': () => Response.json(page({ record: saved })),
      'GET /api/v1/me/students': () => Response.json({ students: [mine(7)] }),
    });
    await open('/me/recruitment/3');
    expect(screen.queryByText(/이미 내 학생에 있어요/)).toBeNull();
    // Turned off and on again in this edit: now it is a choice to check.
    const corner = screen.getByRole('button', { name: '코토네 New 표시' });
    await click(corner);
    await click(corner);
    expect(screen.getByText(/이미 내 학생에 있어요/)).toBeTruthy();
  });

  it('warns about an owned student with the particle for a name that ends in a consonant', async () => {
    serve({ 'GET /api/v1/me/students': () => Response.json({ students: [mine(101)] }) });
    await open('/me/recruitment/3');
    type('모집', '10');
    await click(screen.getByRole('button', { name: '학생가(수영복) 추가' }));
    const corner = screen.getByRole('button', { name: '학생가(수영복) New 표시' });
    if (corner.getAttribute('aria-pressed') === 'true') await click(corner);
    await click(corner);
    expect(
      screen.getByText('학생가(수영복)은 이미 내 학생에 있어요. 그래도 New로 둘까요?'),
    ).toBeTruthy();
  });

  it('stops at the pulls with a quiet line', async () => {
    serve();
    await open('/me/recruitment/3');
    type('모집', '1');
    await click(screen.getByRole('button', { name: '코토네 추가' }));
    expect(screen.getByText('모집 횟수(1회)만큼 골랐어요.')).toBeTruthy();
    const tile = screen.getByRole('button', { name: '미카 추가' });
    expect(tile.getAttribute('aria-disabled')).toBe('true');
    await click(tile);
    expect(tally().textContent).toBe('★3 1명');
  });

  it('turns New on for a student not in 내 학생, toggles it on the corner and with N', async () => {
    const server = serve({
      'GET /api/v1/me/students': () => Response.json({ students: [mine(8)] }),
      'PUT /api/v1/me/recruitment/records/3': () =>
        Response.json({ ...page(), newStudents: { offered: [], added: [] } }),
    });
    await open('/me/recruitment/3');
    type('모집', '10');
    // 내 학생 marks the owned one in the picker.
    expect(
      within(screen.getByRole('button', { name: '미카 추가' })).getByText('내 학생'),
    ).toBeTruthy();
    await click(screen.getByRole('button', { name: '코토네 추가' }));
    await click(screen.getByRole('button', { name: '미카 추가' }));
    const koto = screen.getByRole('button', { name: '코토네 New 표시' });
    const mika = screen.getByRole('button', { name: '미카 New 표시' });
    expect(koto.getAttribute('aria-pressed')).toBe('true');
    expect(mika.getAttribute('aria-pressed')).toBe('false');
    await click(koto);
    expect(koto.getAttribute('aria-pressed')).toBe('false');
    fireEvent.keyDown(screen.getByRole('button', { name: '코토네, 한 명 빼기' }), { key: 'n' });
    await act(() => settle());
    expect(koto.getAttribute('aria-pressed')).toBe('true');

    // New on an owned student warns, never blocks.
    await click(mika);
    const notice = screen.getByText(/미카는 이미 내 학생에 있어요\. 그래도 New로 둘까요\?/);
    expect(notice).toBeTruthy();
    await click(screen.getByRole('button', { name: 'New 끄기' }));
    expect(mika.getAttribute('aria-pressed')).toBe('false');
    expect(screen.queryByText(/이미 내 학생에 있어요/)).toBeNull();
    await click(mika);
    await click(screen.getByRole('button', { name: '그대로 두기' }));
    expect(screen.queryByText(/이미 내 학생에 있어요/)).toBeNull();
    expect(mika.getAttribute('aria-pressed')).toBe('true');

    await click(screen.getByRole('button', { name: '저장' }));
    expect(putOf(server)?.students).toEqual([
      { studentId: 7, pityTag: null, isNew: true },
      { studentId: 8, pityTag: null, isNew: true },
    ]);
  });

  it('removes the last copy with its New: added again, the automatic rule decides', async () => {
    serve();
    await open('/me/recruitment/3');
    type('모집', '10');
    await click(screen.getByRole('button', { name: '코토네 추가' }));
    await click(screen.getByRole('button', { name: '코토네 New 표시' }));
    await click(screen.getByRole('button', { name: '코토네, 한 명 빼기' }));
    expect(screen.queryByRole('button', { name: '코토네 New 표시' })).toBeNull();
    await click(screen.getByRole('button', { name: '코토네 추가' }));
    expect(
      screen.getByRole('button', { name: '코토네 New 표시' }).getAttribute('aria-pressed'),
    ).toBe('true');
  });
});

describe('학생은 적지 않기 (72.2; old-rule plan 6.1)', () => {
  it('swaps the picker for a typed count prefilled with the picks, and back loses nothing', async () => {
    const server = serve({
      'PUT /api/v1/me/recruitment/records/3': () => Response.json(page()),
    });
    await open('/me/recruitment/3');
    type('모집', '10');
    await click(screen.getByRole('button', { name: '코토네 추가' }));
    await click(screen.getByRole('button', { name: '미카 추가' }));
    const toggle = screen.getByRole('switch', { name: '학생은 적지 않기' });
    await click(toggle);
    expect(toggle.getAttribute('aria-checked')).toBe('true');
    expect(screen.queryByRole('list', { name: '나온 학생' })).toBeNull();
    expect(screen.getByRole('textbox', { name: '★3 학생 수' })).toHaveProperty('value', '2');
    expect(
      screen.getByText(
        '통계에는 수만 들어가요. 누가 나왔는지, New, 내 학생 추가는 기록하지 않아요.',
      ),
    ).toBeTruthy();
    expect(screen.getByText('고른 학생 2명은 저장되지 않아요')).toBeTruthy();
    await click(screen.getByRole('button', { name: '★3 학생 수 늘리기' }));
    expect(screen.getByRole('textbox', { name: '★3 학생 수' })).toHaveProperty('value', '3');

    await click(toggle);
    expect(within(chosen()).getAllByRole('button', { name: /한 명 빼기$/ })).toHaveLength(2);
    expect(tally().textContent).toBe('★3 2명');
    await click(toggle);
    expect(screen.getByRole('textbox', { name: '★3 학생 수' })).toHaveProperty('value', '2');
    await click(screen.getByRole('button', { name: '저장' }));
    expect(putOf(server)).toMatchObject({ studentsUnnamed: true, star3Count: 2, students: [] });
  });

  it('shows a saved count that differs from the students as 저장된 수 until the students change', async () => {
    const saved = record({
      banner: banner({ id: 3, recorded: true }),
      star3Count: 3,
      students: [
        { studentId: 101, kind: 'pickup', pityTag: 'half', tagSource: 'auto', isNew: false },
      ],
    });
    serve({
      'GET /api/v1/me/recruitment/records/3': () => Response.json(page({ record: saved })),
    });
    await open('/me/recruitment/3');
    expect(tally().textContent).toBe('★3 3명');
    expect(screen.getByText('저장된 수')).toBeTruthy();
    // 저장할 내용 says the same count as the head (review minor 6).
    const summary = screen.getByRole('heading', { name: '저장할 내용' }).closest('section, aside');
    expect(summary?.textContent).toContain('3명');
    expect(summary?.textContent).not.toContain('1명');
    await click(screen.getByRole('button', { name: '코토네 추가' }));
    expect(tally().textContent).toBe('★3 2명');
    expect(screen.queryByText('저장된 수')).toBeNull();
  });
});

describe('설정 and the old rule (72.6)', () => {
  it('shows a banner before 2026-11-10 with no stack part and the old-rule row', async () => {
    serve({
      'GET /api/v1/me/recruitment/records/5': () =>
        Response.json(page({ banner: OLD, prefill: { value: null } })),
    });
    await open('/me/recruitment/5');
    expect(screen.queryByText('11월 10일 이전 배너라 스택을 적지 않아요.')).toBeNull();
    expect(screen.queryByRole('heading', { name: '스택' })).toBeNull();
    const settings = screen.getByRole('region', { name: '설정' });
    expect(within(settings).getByText('11월 10일 이전 규칙')).toBeTruthy();
    expect(within(settings).queryByText(/천장 교환:/)).toBeNull();
    expect(within(settings).queryByRole('group', { name: '천장 계산' })).toBeNull();
    const help = within(settings).getByRole('button', { name: '11월 10일 이전 규칙 도움말' });
    expect(help.className).toBe('help-button is-inline');
    await click(help);
    expect(help.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByRole('note').textContent).toContain('200점을 모으면');
    // The bubble ends with the guide (72.5), in a new tab so the typed record stays.
    const more = within(screen.getByRole('note')).getByRole('link', {
      name: '자세히 보기 (새 탭)',
    });
    expect(more.getAttribute('href')).toBe('/guides/recruitment');
    expect(more.getAttribute('target')).toBe('_blank');
  });

  it('links the guide while signed out too: the guide is public (72.8)', async () => {
    fakeServer({
      'GET /api/v1/me': () => problem(500),
      'GET /api/v1/signup': () => Response.json(signupStatus()),
    });
    await open('/me/recruitment/new');
    expect(screen.getByRole('heading', { level: 1, name: '모집 기록하기' })).toBeTruthy();
    const link = screen.getByRole('link', { name: '모집 규칙 안내 (새 탭)' });
    expect(link.getAttribute('href')).toBe('/guides/recruitment');
  });

  it('links the guide from the h1 row in a new tab (72.8)', async () => {
    serve();
    await open('/me/recruitment/new');
    const link = screen.getByRole('link', { name: '모집 규칙 안내 (새 탭)' });
    expect(link.getAttribute('href')).toBe('/guides/recruitment');
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.closest('.rr-head')?.querySelector('h1')).not.toBeNull();
  });

  it('shows the period’s exchange as its chip', async () => {
    serve({
      'GET /api/v1/me/recruitment': () =>
        Response.json(
          list({
            periods: [
              {
                id: 20,
                startsAt: OLD.startsAt,
                endsAt: OLD.endsAt,
                pulls: 200,
                mileageTickets: null,
                exchanges: {
                  points: 200,
                  students: [{ id: 101, name: '학생가(수영복)' }],
                  pointsLeft: 0,
                  canExchange: false,
                  warnings: [],
                  checkNeeded: false,
                  pickups: [{ id: 101, name: '학생가(수영복)' }],
                },
                records: [],
              },
            ],
          }),
        ),
      'GET /api/v1/me/recruitment/records/5': () =>
        Response.json(page({ banner: OLD, prefill: { value: null } })),
    });
    await open('/me/recruitment/5');
    expect(
      within(screen.getByRole('region', { name: '설정' })).getByText('천장 교환: 학생가(수영복)'),
    ).toBeTruthy();
  });

  it('saves New 학생을 내 학생에 and 천장 계산 from the form', async () => {
    const server = serve({
      'PUT /api/v1/me/recruitment/settings': (request) =>
        Response.json({ pityAuto: true, addNewStudents: 'ask', ...(request.body as object) }),
    });
    await open('/me/recruitment/3');
    const settings = screen.getByRole('region', { name: '설정' });
    const add = within(settings).getByRole('group', { name: 'New 학생을 내 학생에' });
    await click(within(add).getByRole('button', { name: '바로 추가' }));
    expect(
      server.sent.find((request) => request.url === '/api/v1/me/recruitment/settings')?.body,
    ).toEqual({ addNewStudents: 'auto' });
    expect(
      within(add).getByRole('button', { name: '바로 추가' }).getAttribute('aria-pressed'),
    ).toBe('true');
    const pity = within(settings).getByRole('group', { name: '천장 계산' });
    expect(within(pity).getByRole('button', { name: '자동' }).getAttribute('aria-pressed')).toBe(
      'true',
    );
    expect(within(settings).getByRole('button', { name: '천장 계산 도움말' })).toBeTruthy();
    // Help text 4 (72.5, approved): beside the setting, ending at its example.
    await click(within(settings).getByRole('button', { name: 'New 학생을 내 학생에 도움말' }));
    const note = within(settings).getByRole('note');
    expect(note.textContent).toContain('그림 왼쪽 위를 누르거나 N 키로 켜고 꺼요.');
    expect(note.textContent).toContain(
      '예: 처음 나온 학생 → New 켜짐 → 저장 → 내 학생에 ★3으로 추가',
    );
    expect(screen.getByRole('button', { name: '나온 ★3 도움말' })).toBeTruthy();
  });
});

describe('after the save: New students and 내 학생 (72.7; old-rule plan 7.3)', () => {
  const saving = (newStudents: RecruitmentRecordPage['newStudents']) => ({
    'PUT /api/v1/me/recruitment/records/3': () =>
      Response.json({
        ...page({ banner: banner({ id: 3, recorded: true }), record: record() }),
        newStudents,
      }),
  });

  it('asks in the save area, stays at the record’s address, and 추가 with the box adds and switches', async () => {
    const server = serve({
      ...saving({ offered: [7, 8], added: [] }),
      'POST /api/v1/me/students/add': () => Response.json({ students: [mine(7), mine(8)] }),
      'PUT /api/v1/me/recruitment/settings': () =>
        Response.json({ pityAuto: true, addNewStudents: 'auto' }),
    });
    const router = await open('/me/recruitment/3');
    type('모집', '10');
    await click(screen.getByRole('button', { name: '코토네 추가' }));
    await click(screen.getByRole('button', { name: '미카 추가' }));
    await click(screen.getByRole('button', { name: '저장' }));
    expect(router.state.location.pathname).toBe('/me/recruitment/3');
    const ask = screen.getByRole('group', {
      name: '저장했어요. New 학생 2명을 내 학생에도 추가할까요?',
    });
    expect(within(ask).getByText('코토네')).toBeTruthy();
    expect(within(ask).getByText('건너뛰면 이 기록에서는 다시 묻지 않아요.')).toBeTruthy();
    expect(within(ask).getByText('설정에서 다시 바꿀 수 있어요')).toBeTruthy();
    // Tab order: 추가, the box, 건너뛰기.
    const controls = [
      within(ask).getByRole('button', { name: '추가' }),
      within(ask).getByRole('checkbox', { name: '앞으로 모든 모집 기록에서 묻지 않고 바로 추가' }),
      within(ask).getByRole('button', { name: '건너뛰기' }),
    ];
    const inOrder = [...ask.querySelectorAll('button, input')];
    expect(controls.map((each) => inOrder.indexOf(each))).toEqual([0, 1, 2]);
    await click(
      within(ask).getByRole('checkbox', { name: '앞으로 모든 모집 기록에서 묻지 않고 바로 추가' }),
    );
    await click(within(ask).getByRole('button', { name: '추가' }));
    expect(server.sent.find((request) => request.url === '/api/v1/me/students/add')?.body).toEqual({
      studentIds: [7, 8],
      star: 3,
      recruitedOn: '2026-12-08',
    });
    expect(
      server.sent.find((request) => request.url === '/api/v1/me/recruitment/settings')?.body,
    ).toEqual({ addNewStudents: 'auto' });
    expect(router.state.location.pathname).toBe('/me/recruitment');
  });

  it('says the setting failed on its own when the add went through (review minor 5)', async () => {
    serve({
      ...saving({ offered: [7], added: [] }),
      'POST /api/v1/me/students/add': () => Response.json({ students: [mine(7)] }),
      'PUT /api/v1/me/recruitment/settings': () => new Response(null, { status: 500 }),
    });
    const router = await open('/me/recruitment/3');
    type('모집', '10');
    await click(screen.getByRole('button', { name: '코토네 추가' }));
    await click(screen.getByRole('button', { name: '저장' }));
    await click(
      screen.getByRole('checkbox', { name: '앞으로 모든 모집 기록에서 묻지 않고 바로 추가' }),
    );
    await click(screen.getByRole('button', { name: '추가' }));
    expect(screen.queryByText(/내 학생에 추가하지 못했습니다/)).toBeNull();
    expect(screen.getByText(/바로 추가로 바꾸지 못했습니다/)).toBeTruthy();
    expect(router.state.location.pathname).toBe('/me/recruitment');
  });

  it('건너뛰기 adds nothing, does not switch, and opens the list', async () => {
    const server = serve(saving({ offered: [7], added: [] }));
    const router = await open('/me/recruitment/3');
    type('모집', '10');
    await click(screen.getByRole('button', { name: '코토네 추가' }));
    await click(screen.getByRole('button', { name: '저장' }));
    // The question is read once: its state leaves the address at once (review minor 4).
    expect(router.state.location.state?.ask).toBeUndefined();
    await click(screen.getByRole('button', { name: '건너뛰기' }));
    expect(server.sent.some((request) => request.method === 'POST')).toBe(false);
    expect(server.sent.some((request) => request.url.endsWith('/settings'))).toBe(false);
    expect(router.state.location.pathname).toBe('/me/recruitment');
    // Back does not return to the question: the list replaced the record's entry.
    expect(router.state.historyAction).toBe('REPLACE');
  });

  it('puts the right particle after a name that ends in a consonant', async () => {
    serve(saving({ offered: [101], added: [mine(101, 'T1')] }));
    await open('/me/recruitment/3');
    type('모집', '10');
    await click(screen.getByRole('button', { name: '학생가(수영복) 추가' }));
    await click(screen.getByRole('button', { name: '저장' }));
    expect(screen.getByText('학생가(수영복)을 내 학생에 추가했어요.')).toBeTruthy();
  });

  it('with 바로 추가 opens the list with the notice, and 되돌리기 removes only the unchanged rows', async () => {
    const server = serve({
      ...saving({ offered: [7, 8], added: [mine(7, 'T1'), mine(8, 'T1')] }),
      'GET /api/v1/me/students': () => Response.json({ students: [mine(7, 'T1'), mine(8, 'T2')] }),
      'DELETE /api/v1/me/students/7': () => new Response(null, { status: 204 }),
    });
    const router = await open('/me/recruitment/3');
    type('모집', '10');
    await click(screen.getByRole('button', { name: '코토네 추가' }));
    await click(screen.getByRole('button', { name: '미카 추가' }));
    await click(screen.getByRole('button', { name: '저장' }));
    expect(router.state.location.pathname).toBe('/me/recruitment');
    const notice = screen
      .getByText('코토네, 미카를 내 학생에 추가했어요.')
      .closest('[role="status"]');
    expect(notice).toBeTruthy();
    const undo = within(notice as HTMLElement).getByRole('button', { name: '되돌리기' });
    expect(undo.className).toContain('is-compact');
    await click(undo);
    const deletes = server.sent.filter((request) => request.method === 'DELETE');
    // 미카 was edited since the add (T2): kept.
    expect(deletes.map((request) => request.url)).toEqual(['/api/v1/me/students/7']);
    expect(screen.queryByText(/내 학생에 추가했어요/)).toBeNull();
    // Read once: a reload does not bring the notice back (review minor 4).
    expect(router.state.location.state?.added).toBeUndefined();
  });

  it('with nothing to offer opens the list as before', async () => {
    serve(saving({ offered: [], added: [] }));
    const router = await open('/me/recruitment/3');
    type('모집', '10');
    await click(screen.getByRole('button', { name: '저장' }));
    expect(router.state.location.pathname).toBe('/me/recruitment');
    expect(screen.queryByText(/내 학생에 추가했어요/)).toBeNull();
  });
});

describe('the list’s New 학생을 내 학생에 setting (72.6; old-rule plan 7.3)', () => {
  it('sits beside the 천장 setting and goes back to 매번 묻기', async () => {
    const server = serve({
      'GET /api/v1/me/recruitment': () => Response.json(list({ addNewStudents: 'auto' })),
      'PUT /api/v1/me/recruitment/settings': () =>
        Response.json({ pityAuto: true, addNewStudents: 'ask' }),
    });
    await open('/me/recruitment');
    const group = screen.getByRole('group', { name: 'New 학생을 내 학생에' });
    expect(
      within(group).getByRole('button', { name: '바로 추가' }).getAttribute('aria-pressed'),
    ).toBe('true');
    await click(within(group).getByRole('button', { name: '매번 묻기' }));
    expect(
      server.sent.find((request) => request.url === '/api/v1/me/recruitment/settings')?.body,
    ).toEqual({ addNewStudents: 'ask' });
    expect(
      within(group).getByRole('button', { name: '매번 묻기' }).getAttribute('aria-pressed'),
    ).toBe('true');
  });
});

describe('모집 횟수 from 2026-11-10: one total and the period’s 청휘석 (72.1, 72.5; old-rule plan 5.2 to 5.7)', () => {
  const gems = (
    over: Partial<NonNullable<RecruitmentPeriodRecords['gems']>> = {},
  ): NonNullable<RecruitmentPeriodRecords['gems']> => ({
    carriedIn: 0,
    carriedOut: 0,
    freePulls: 0,
    gems: 0,
    leftTickets: 0,
    mileageEarned: 0,
    otherTicketPulls: 0,
    override: null,
    overrideMismatch: false,
    paidBelowZero: false,
    paidPulls: 0,
    ticketsUsed: 0,
    ...over,
  });
  /** Period 10 (FRESH's) with another banner's record of [pulls]. */
  const withOther = (pulls: number, over: Partial<RecruitmentPeriodRecords> = {}) =>
    Response.json(
      list({
        periods: [
          {
            id: 10,
            startsAt: FRESH.startsAt,
            endsAt: FRESH.endsAt,
            pulls,
            mileageTickets: 0,
            exchanges: null,
            gems: gems(),
            records: [
              record({
                banner: banner({ id: 7, recorded: true }),
                pulls,
                gemPulls: pulls,
                ticketPulls: 0,
                freePulls: 0,
              }),
            ],
            ...over,
          },
        ],
      }),
    );
  const pullsPart = () => screen.getByRole('region', { name: '모집 횟수' });
  const summary = () => screen.getByRole('region', { name: '저장할 내용' });

  it('asks one 모집 field, folds 다른 티켓 and 무료 with the hint, and has the 청휘석 help', async () => {
    serve();
    await open('/me/recruitment/3');
    expect(screen.getByRole('textbox', { name: '모집' })).toBeTruthy();
    for (const name of ['청휘석', '티켓', '다른 티켓', '무료']) {
      expect(screen.queryByRole('textbox', { name })).toBeNull();
    }
    const fold = screen.getByRole('button', { name: '티켓·무료 나눠 적기' });
    expect(fold.getAttribute('aria-expanded')).toBe('false');
    await click(fold);
    expect(fold.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByRole('textbox', { name: '다른 티켓' })).toBeTruthy();
    expect(screen.getByRole('textbox', { name: '무료' })).toBeTruthy();
    expect(
      screen.getByText(
        "이벤트로 받은 모집 티켓은 '다른 티켓'에 적어요. 어느 칸에 적어도 청휘석 계산은 같아요.",
      ),
    ).toBeTruthy();
    const help = within(pullsPart()).getByRole('button', { name: '청휘석 도움말' });
    await click(help);
    expect(screen.getByRole('note').textContent).toContain(
      '받은 티켓은 바로 다음 10회 모집에 쓴 것으로 계산해요.',
    );
    expect(screen.getByRole('note').textContent).toContain(
      '예: 140회 모집 → 티켓 2장(70, 130) → 청휘석은 120회분 14,400개',
    );
  });

  it('keeps the three fields for a banner before 2026-11-10', async () => {
    serve({
      'GET /api/v1/me/recruitment/records/5': () =>
        Response.json(page({ banner: OLD, prefill: { value: null } })),
    });
    await open('/me/recruitment/5');
    for (const name of ['청휘석', '티켓', '무료']) {
      expect(screen.getByRole('textbox', { name })).toBeTruthy();
    }
    expect(screen.queryByRole('textbox', { name: '모집' })).toBeNull();
    expect(within(summary()).getByText('쓴 청휘석')).toBeTruthy();
  });

  it('shows the period’s 청휘석 as the pulls are typed, with a ticket left on the last period', async () => {
    serve();
    await open('/me/recruitment/3');
    type('모집', '200');
    expect(pullsPart().textContent).toContain('이번 기간 쓴 청휘석 19,200개');
    expect(pullsPart().textContent).not.toContain('남은 티켓');
    type('모집', '175');
    expect(pullsPart().textContent).toContain('이번 기간 쓴 청휘석 17,400개 · 남은 티켓 1장');
    // 저장할 내용 says the period's value too (D3).
    expect(within(summary()).getByText('이번 기간 쓴 청휘석')).toBeTruthy();
    expect(summary().textContent).toContain('17,400개 · 남은 티켓 1장');
  });

  it('counts the period’s other banners: 120 there and 60 here is 16,800', async () => {
    serve({ 'GET /api/v1/me/recruitment': () => withOther(120) });
    await open('/me/recruitment/3');
    type('모집', '60');
    expect(pullsPart().textContent).toContain('이번 기간 쓴 청휘석 16,800개');
  });

  it('puts the typed values in place of this banner’s saved record, not beside it', async () => {
    serve({
      'GET /api/v1/me/recruitment': () =>
        Response.json(
          list({
            periods: [
              {
                id: 10,
                startsAt: FRESH.startsAt,
                endsAt: FRESH.endsAt,
                pulls: 120,
                mileageTickets: 1,
                exchanges: null,
                gems: gems(),
                records: [record({ banner: banner({ id: 3, recorded: true }), pulls: 120 })],
              },
            ],
          }),
        ),
    });
    await open('/me/recruitment/3');
    type('모집', '60');
    // 60 alone (no ticket), not 120 + 60.
    expect(pullsPart().textContent).toContain('이번 기간 쓴 청휘석 7,200개');
  });

  it('says so, and computes 0, when 다른 티켓 and 무료 are more than the pulls left to pay', async () => {
    const server = serve({
      'PUT /api/v1/me/recruitment/records/3': () => Response.json(page()),
    });
    await open('/me/recruitment/3');
    type('모집', '80');
    await click(screen.getByRole('button', { name: '티켓·무료 나눠 적기' }));
    type('다른 티켓', '75');
    expect(pullsPart().textContent).toContain('이번 기간 쓴 청휘석 0개');
    const warning = within(pullsPart()).getByText(
      '마일리지 티켓과 다른 티켓·무료를 더하면 이번 기간 모집 횟수보다 많아요.',
    );
    expect(warning.closest('li')?.className).toBe('rr-warning');
    expect(pullsPart().textContent).toContain(
      '이 기간 청휘석은 0개로 계산했어요. 다른 티켓과 무료 횟수를 확인해 주세요.',
    );
    // It never blocks the save.
    await click(screen.getByRole('button', { name: '저장' }));
    expect(putOf(server)).toMatchObject({ pulls: 80, gemPulls: 5, ticketPulls: 75, freePulls: 0 });
  });

  it('warns when the mileage ticket makes up the rest: 80 pulls, all 80 on other tickets', async () => {
    serve();
    await open('/me/recruitment/3');
    type('모집', '80');
    await click(screen.getByRole('button', { name: '티켓·무료 나눠 적기' }));
    type('다른 티켓', '80');
    expect(pullsPart().textContent).toContain('이번 기간 쓴 청휘석 0개');
    expect(
      within(pullsPart()).getByText(
        '마일리지 티켓과 다른 티켓·무료를 더하면 이번 기간 모집 횟수보다 많아요.',
      ),
    ).toBeTruthy();
    // The fold toggle stays as it is while nothing forces it open.
    expect(
      screen.getByRole('button', { name: '티켓·무료 나눠 적기' }).getAttribute('aria-disabled'),
    ).toBeNull();
  });

  it('keeps the fold open, its toggle off, while 다른 티켓 has an error', async () => {
    serve();
    await open('/me/recruitment/3');
    type('모집', '10');
    const fold = screen.getByRole('button', { name: '티켓·무료 나눠 적기' });
    await click(fold);
    type('다른 티켓', '20');
    await click(screen.getByRole('button', { name: '저장' }));
    expect(fold.getAttribute('aria-disabled')).toBe('true');
    await click(fold);
    expect(fold.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByRole('textbox', { name: '다른 티켓' })).toBeTruthy();
  });

  it('shows the member’s own split of an overridden period with 직접 입력한 값', async () => {
    serve({
      'GET /api/v1/me/recruitment': () =>
        withOther(120, {
          gems: gems({ override: { gemPulls: 100, ticketPulls: 20, freePulls: 0 } }),
        }),
    });
    await open('/me/recruitment/3');
    type('모집', '60');
    expect(pullsPart().textContent).toContain('이번 기간 쓴 청휘석 12,000개');
    expect(within(pullsPart()).getByText('직접 입력한 값')).toBeTruthy();
    expect(within(summary()).getByText('직접 입력한 값')).toBeTruthy();
  });

  it('sends the total with the rest as gemPulls, and opens a saved record with its total', async () => {
    const server = serve({
      'GET /api/v1/me/recruitment/records/3': () =>
        Response.json(page({ record: record({ banner: banner({ id: 3, recorded: true }) }) })),
      'PUT /api/v1/me/recruitment/records/3': () => Response.json(page()),
    });
    await open('/me/recruitment/3');
    // The fixture's 70 pulls: 50 rest, 10 other, 10 free; the fold opens with them.
    expect(screen.getByRole('textbox', { name: '모집' })).toHaveProperty('value', '70');
    expect(screen.getByRole('textbox', { name: '다른 티켓' })).toHaveProperty('value', '10');
    type('모집', '200');
    type('다른 티켓', '30');
    type('무료', '10');
    await click(screen.getByRole('button', { name: '저장' }));
    expect(putOf(server)).toMatchObject({
      pulls: 200,
      gemPulls: 160,
      ticketPulls: 30,
      freePulls: 10,
    });
  });

  it('carries the pulls to a banner before 2026-11-10 with no 청휘석 below 0', async () => {
    const server = serve({
      'GET /api/v1/me/recruitment/banners?*': () =>
        Response.json({
          hasMore: false,
          periods: [
            { id: 10, startsAt: FRESH.startsAt, endsAt: FRESH.endsAt, banners: [FRESH] },
            { id: 20, startsAt: OLD.startsAt, endsAt: OLD.endsAt, banners: [OLD] },
          ],
        }),
      'GET /api/v1/me/recruitment/records/5': () =>
        Response.json(page({ banner: OLD, prefill: { value: null } })),
      'PUT /api/v1/me/recruitment/records/5': () => Response.json(page({ banner: OLD })),
    });
    await open('/me/recruitment/new');
    await click(screen.getAllByRole('radio')[0]);
    type('모집', '10');
    await click(screen.getByRole('button', { name: '티켓·무료 나눠 적기' }));
    type('다른 티켓', '20');
    await click(screen.getByRole('button', { name: '바꾸기' }));
    // A pure state update: React warns in dev about an update scheduled inside another's updater.
    const errors = vi.spyOn(console, 'error');
    await click(screen.getAllByRole('radio')[1]);
    expect(errors.mock.calls.flat().join(' ')).not.toContain('inside an update function');
    errors.mockRestore();
    expect(screen.getByRole('textbox', { name: '청휘석' })).toHaveProperty('value', '0');
    expect(screen.getByRole('textbox', { name: '티켓' })).toHaveProperty('value', '20');
    await click(screen.getByRole('button', { name: '저장' }));
    expect(putOf(server)).toMatchObject({ gemPulls: 0, ticketPulls: 20, freePulls: 0 });
  });

  it.each([
    ['raising 모집', '모집', '30'],
    ['lowering 다른 티켓', '다른 티켓', '5'],
  ])('clears the 다른 티켓 error once the pulls fit again, by %s', async (_, name, value) => {
    serve();
    await open('/me/recruitment/3');
    type('모집', '10');
    const fold = screen.getByRole('button', { name: '티켓·무료 나눠 적기' });
    await click(fold);
    type('다른 티켓', '20');
    await click(screen.getByRole('button', { name: '저장' }));
    const error = '다른 티켓과 무료는 모집 횟수보다 많을 수 없어요.';
    expect(screen.getByText(error)).toBeTruthy();
    expect(fold.getAttribute('aria-disabled')).toBe('true');
    type(name, value);
    expect(screen.queryByText(error)).toBeNull();
    expect(fold.getAttribute('aria-disabled')).toBeNull();
  });

  it('refuses 다른 티켓 and 무료 above the banner’s own pulls at the field', async () => {
    const server = serve();
    await open('/me/recruitment/3');
    type('모집', '10');
    await click(screen.getByRole('button', { name: '티켓·무료 나눠 적기' }));
    type('다른 티켓', '20');
    await click(screen.getByRole('button', { name: '저장' }));
    expect(screen.getByText('다른 티켓과 무료는 모집 횟수보다 많을 수 없어요.')).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole('textbox', { name: '다른 티켓' }));
    expect(putOf(server)).toBeUndefined();
  });
});
