import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App, routes } from '../App';
import type {
  MyStudent,
  RecruitmentList,
  RecruitmentPeriodRecords,
  RecruitmentRecord,
  RecruitmentRecordPage,
  RecruitmentRecordRequest,
  Student,
} from '../api';
import { PICKUP_STATUS } from '../components/recruitment/StarPicks';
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

/** Finds [name] in 이름으로 찾기 and presses Enter [times] times: one copy each (94.1). */
async function add(name: string, times = 1) {
  const box = search();
  fireEvent.change(box, { target: { value: name } });
  for (let i = 0; i < times; i++) fireEvent.keyDown(box, { key: 'Enter' });
  await act(() => settle());
}

const search = () => screen.getByRole('combobox', { name: '이름으로 찾기' });
const found = () => screen.getByRole('listbox', { name: '찾은 학생' });
const tiles = () => within(chosen()).queryAllByRole('button', { name: /한 명 빼기$/ });
const status = () => document.querySelector('.rr-picks-status')?.textContent;
const key = async (element: Element, key: string, init: Partial<KeyboardEventInit> = {}) => {
  fireEvent.keyDown(element, { key, ...init });
  await act(() => settle());
};

describe('모집 학생 목록: the search and the chosen list (94.0, 94.1)', () => {
  it('titles the part 모집 학생 목록, one tile per copy in entered order, no ×n; a press takes that copy out', async () => {
    const server = serve({
      'PUT /api/v1/me/recruitment/records/3': () => Response.json(page()),
    });
    await open('/me/recruitment/3');
    expect(screen.getByRole('heading', { name: '모집 학생 목록' })).toBeTruthy();
    type('모집', '10');
    expect(screen.getByText('아래에서 이름을 찾아 Enter로 넣어요.')).toBeTruthy();
    expect(tally().textContent).toBe('★3 0명');
    expect(screen.queryByRole('textbox', { name: /★3 수/ })).toBeNull();

    await add('코토네');
    await add('미카');
    await add('코토네');
    expect(tally().textContent).toBe('★3 3명');
    expect(tiles().map((tile) => tile.querySelector('.visually-hidden')?.textContent)).toEqual([
      '코토네 New, 한 명 빼기',
      '미카 New, 한 명 빼기',
      '코토네, 한 명 빼기',
    ]);
    // New is the front copy's (94.1, 2026-12-28): the later 코토네 has no corner.
    expect(tiles().length).toBe(3);
    expect(chosen().querySelectorAll('.rr-new-corner')).toHaveLength(2);
    // No ×n tag and no grid of portraits any more.
    expect(document.querySelector('.rr-count-badge')).toBeNull();
    expect(screen.queryByRole('list', { name: '★3 학생' })).toBeNull();
    expect(screen.queryByRole('group', { name: '학생 보기' })).toBeNull();

    // A press takes that copy out: the middle 미카.
    await click(tiles()[1]);
    expect(tiles()).toHaveLength(2);
    expect(status()).toBe('미카를 뺐어요 · 2명');

    await click(screen.getByRole('button', { name: '저장' }));
    expect(putOf(server)?.students.map((each) => each.studentId)).toEqual([7, 7]);
  });

  it('marks the pickup’s first copy 초회 and every pickup copy Pick Up!; the button says 초회 (spec 11.1, 103, 72.3)', async () => {
    serve();
    await open('/me/recruitment/3');
    type('모집', '10');
    await add('학생가');
    await add('코토네');
    await add('학생가');
    expect(tiles().map((tile) => tile.querySelector('.visually-hidden')?.textContent)).toEqual([
      '학생가(수영복) New 초회, 한 명 빼기',
      '코토네 New, 한 명 빼기',
      '학생가(수영복), 한 명 빼기',
    ]);
    const picks = [...chosen().querySelectorAll('.rr-pick')];
    const mark = picks[0].querySelector('.first-mark') as HTMLElement;
    // Outside the button, and silent: the button carries the word.
    expect(mark.closest('button')).toBeNull();
    // No 픽업 word: Pick Up! on both pickup copies, silent, its words without the picture.
    expect(chosen().querySelector('.rr-spick-tag')).toBeNull();
    const marks = picks.map((pick) => pick.querySelector('.rr-pu'));
    expect(marks.map((each) => each?.textContent ?? null)).toEqual(['Pick Up!', null, 'Pick Up!']);
    expect(marks[0]?.getAttribute('aria-hidden')).toBe('true');
    expect(mark.querySelector('.visually-hidden')).toBeNull();
    expect(mark.querySelector('.first-mark-text')?.textContent).toBe('초회!');
    expect(picks[1].querySelector('.first-mark')).toBeNull();
    expect(picks[2].querySelector('.first-mark')).toBeNull();
  });

  it('marks 초회 on a 리콜렉트 banner’s pickup too (spec 11.1)', async () => {
    serve({
      'GET /api/v1/me/recruitment/records/3': () =>
        Response.json(page({ banner: banner({ id: 3, type: 'recollect', stackScope: 'none' }) })),
    });
    await open('/me/recruitment/3');
    type('모집', '10');
    await add('학생가');
    expect(chosen().querySelectorAll('.first-mark')).toHaveLength(1);
    expect(tiles()[0].querySelector('.visually-hidden')?.textContent).toBe(
      '학생가(수영복) New 초회, 한 명 빼기',
    );
  });

  it('shows this banner’s pickups before a name is typed, finds the others by name, ★3 only, no 내 학생 tag', async () => {
    serve({ 'GET /api/v1/me/students': () => Response.json({ students: [mine(8)] }) });
    await open('/me/recruitment/3');
    type('모집', '10');
    const rows = within(found()).getAllByRole('option');
    expect(rows.map((row) => row.textContent)).toEqual(['학생가(수영복)이 배너 픽업']);
    expect(screen.getByText(PICKUP_STATUS)).toBeTruthy();
    fireEvent.change(search(), { target: { value: '미카' } });
    expect(
      within(found())
        .getAllByRole('option')
        .map((row) => row.textContent),
    ).toEqual(['미카']);
    fireEvent.change(search(), { target: { value: '별둘' } });
    expect(screen.queryByRole('option')).toBeNull();
    // 미카 is in 내 학생, and no tag says so (user, 94.1).
    const part = screen.getByRole('region', { name: '모집 학생 목록' });
    expect(within(part).queryByText('내 학생')).toBeNull();
  });

  it('asks for the pulls first, then stops at them: Enter adds nothing', async () => {
    serve();
    await open('/me/recruitment/3');
    expect(screen.getByText('모집 횟수를 먼저 적어 주세요.')).toBeTruthy();
    await add('코토네');
    expect(tally().textContent).toBe('★3 0명');
    type('모집', '1');
    expect(screen.queryByText('모집 횟수를 먼저 적어 주세요.')).toBeNull();
    await add('코토네');
    expect(screen.getByText('모집 횟수(1회)만큼 골랐어요.')).toBeTruthy();
    await add('미카');
    expect(tally().textContent).toBe('★3 1명');
  });

  it('works from the keys alone: Enter, Enter, a typed name, Esc, Shift+Tab into the tiles, ←→, N, Delete', async () => {
    serve();
    await open('/me/recruitment/3');
    type('모집', '10');
    const box = search();
    box.focus();
    // The pickup row is active before a name is typed: Enter, Enter is two copies.
    await key(box, 'Enter');
    await key(box, 'Enter');
    expect(tiles()).toHaveLength(2);
    expect(status()).toBe('학생가(수영복)을 넣었어요 · 2명');
    fireEvent.change(box, { target: { value: '미카' } });
    await key(box, 'Enter');
    // The query is selected, so typing replaces it.
    const input = box as HTMLInputElement;
    expect([input.selectionStart, input.selectionEnd]).toEqual([0, 2]);
    await key(box, 'Escape');
    expect(input.value).toBe('');
    expect(document.activeElement).toBe(box);

    // One roving tile in the tab order: the first; the New corners are the pointer's only.
    const tabbable = tiles().filter((tile) => tile.tabIndex === 0);
    expect(tabbable).toEqual([tiles()[0]]);
    expect(
      within(chosen())
        .getAllByRole('button', { name: /New 표시$/ })
        .every((corner) => corner.tabIndex === -1),
    ).toBe(true);
    tiles()[0].focus();
    await key(tiles()[0], 'ArrowRight');
    await key(tiles()[1], 'ArrowRight');
    expect(document.activeElement).toBe(tiles()[2]);
    // Enter on a tile takes no one out.
    await key(tiles()[2], 'Enter');
    expect(tiles()).toHaveLength(3);
    await key(tiles()[2], 'n');
    expect(status()).toBe('미카 New를 껐어요 · 3명');
    await key(tiles()[2], 'Delete');
    expect(tiles()).toHaveLength(2);
    expect(status()).toBe('미카를 뺐어요 · 2명');
    // The focus stays in the list, on the tile now at the end.
    expect(document.activeElement).toBe(tiles()[1]);
  });

  it('refuses more picks than pulls at save, at the picks, and sends nothing (review FIX 2)', async () => {
    const server = serve();
    await open('/me/recruitment/3');
    type('모집', '10');
    await add('코토네');
    await add('미카');
    await add('학생가(수영복)');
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
    await add('학생가(수영복)');
    const corner = screen.getByRole('button', { name: '학생가(수영복) New 표시' });
    if (corner.getAttribute('aria-pressed') === 'true') await click(corner);
    await click(corner);
    expect(
      screen.getByText('학생가(수영복)은 이미 내 학생에 있어요. 그래도 New로 둘까요?'),
    ).toBeTruthy();
  });

  it('turns New on for a student not in 내 학생, toggles it on the corner and with N', async () => {
    const server = serve({
      'GET /api/v1/me/students': () => Response.json({ students: [mine(8)] }),
      'PUT /api/v1/me/recruitment/records/3': () =>
        Response.json({ ...page(), newStudents: { offered: [], added: [] } }),
    });
    await open('/me/recruitment/3');
    type('모집', '10');
    await add('코토네');
    await add('미카');
    const koto = () => screen.getByRole('button', { name: '코토네 New 표시' });
    const mika = () => screen.getByRole('button', { name: '미카 New 표시' });
    expect(koto().getAttribute('aria-pressed')).toBe('true');
    expect(mika().getAttribute('aria-pressed')).toBe('false');
    await click(koto());
    expect(koto().getAttribute('aria-pressed')).toBe('false');
    await key(screen.getByRole('button', { name: '코토네, 한 명 빼기' }), 'n');
    expect(koto().getAttribute('aria-pressed')).toBe('true');

    // New on an owned student warns, never blocks.
    await click(mika());
    expect(screen.getByText(/미카는 이미 내 학생에 있어요\. 그래도 New로 둘까요\?/)).toBeTruthy();
    await click(screen.getByRole('button', { name: 'New 끄기' }));
    expect(mika().getAttribute('aria-pressed')).toBe('false');
    expect(status()).toBe('미카 New를 껐어요 (이미 있던 학생) · 2명');
    expect(screen.queryByText(/이미 내 학생에 있어요/)).toBeNull();
    await click(mika());
    await click(screen.getByRole('button', { name: '그대로 두기' }));
    expect(screen.queryByText(/이미 내 학생에 있어요/)).toBeNull();
    expect(mika().getAttribute('aria-pressed')).toBe('true');

    await click(screen.getByRole('button', { name: '저장' }));
    expect(putOf(server)?.students).toEqual([
      { studentId: 7, pityTag: null, isNew: true },
      { studentId: 8, pityTag: null, isNew: true },
    ]);
  });

  it('keeps the focus after a copy goes: the next tile, then the search box once none is left', async () => {
    serve();
    await open('/me/recruitment/3');
    type('모집', '10');
    await add('코토네');
    await add('미카');
    tiles()[0].focus();
    await key(tiles()[0], 'Delete');
    expect(tiles()).toHaveLength(1);
    expect(document.activeElement).toBe(tiles()[0]);
    await key(tiles()[0], 'Delete');
    expect(tiles()).toHaveLength(0);
    expect(document.activeElement).toBe(search());
    // A pointer press on the last tile does the same.
    await add('코토네');
    await click(tiles()[0]);
    expect(tiles()).toHaveLength(0);
    expect(document.activeElement).toBe(search());
  });

  it('keeps one Tab stop in the tiles after the last copy goes and one is added (review R4-F1)', async () => {
    serve();
    await open('/me/recruitment/3');
    type('모집', '10');
    await add('코토네');
    tiles()[0].focus();
    await key(tiles()[0], 'Delete');
    expect(tiles()).toHaveLength(0);
    await add('미카');
    expect(tiles().map((tile) => tile.tabIndex)).toEqual([0]);
  });

  it('removes the last copy with its New: added again, the automatic rule decides', async () => {
    serve();
    await open('/me/recruitment/3');
    type('모집', '10');
    await add('코토네');
    await click(screen.getByRole('button', { name: '코토네 New 표시' }));
    await click(screen.getByRole('button', { name: '코토네, 한 명 빼기' }));
    expect(screen.queryByRole('button', { name: '코토네 New 표시' })).toBeNull();
    await add('코토네');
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
    await add('코토네');
    await add('미카');
    const toggle = screen.getByRole('switch', { name: '학생은 적지 않기' });
    // 천장 계산 and 반천장 실패 are the last line of 스택 (72.6, 2026-12-28).
    const settings = screen.getByRole('region', { name: '스택' });
    const pityHelp = () => within(settings).queryByRole('button', { name: '천장 계산 도움말' });
    expect(pityHelp()).toBeTruthy();
    const listHelp = () => screen.queryByRole('button', { name: '모집 학생 목록 도움말' });
    expect(listHelp()).toBeTruthy();
    await click(toggle);
    expect(toggle.getAttribute('aria-checked')).toBe('true');
    // The 반천장 실패 row has no "?": the bubble speaks of 천장 계산 only (PR 610 review).
    expect(within(settings).getByText('반천장 실패')).toBeTruthy();
    expect(pityHelp()).toBeNull();
    // The list it explains is gone too (design standard 72.5).
    expect(listHelp()).toBeNull();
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
    expect(listHelp()).toBeTruthy();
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
    // The shared soft muted tag (72; design audit E4), not a label of its own.
    expect(screen.getByText('저장된 수').closest('.plate-tag')?.className).toBe(
      'plate-tag is-muted is-soft is-s is-plain',
    );
    // 저장할 내용 says the same count as the head (review minor 6).
    const summary = screen.getByRole('heading', { name: '저장할 내용' }).closest('section, aside');
    expect(summary?.textContent).toContain('3명');
    expect(summary?.textContent).not.toContain('1명');
    await add('코토네');
    expect(tally().textContent).toBe('★3 2명');
    expect(screen.queryByText('저장된 수')).toBeNull();
  });
});

/** Opens "{label} 도움말", reads its lines and shuts it; the bubble holds nothing else (72.5). */
async function bubbleLines(label: string) {
  const help = screen.getByRole('button', { name: `${label} 도움말` });
  await click(help);
  const note = document.getElementById(help.getAttribute('aria-controls') ?? '') as HTMLElement;
  const lines = [...note.querySelectorAll('.inline-help-line')].map((line) => line.textContent);
  expect(note.textContent).toBe(lines.join(''));
  await click(help);
  return lines;
}

describe('the settings lines and the old rule (72.6, 94.1)', () => {
  it('shows a banner before 2026-11-10 with no stack part, no 설정 part, and says why in the ?', async () => {
    serve({
      'GET /api/v1/me/recruitment/records/5': () =>
        Response.json(page({ banner: OLD, prefill: { value: null } })),
    });
    await open('/me/recruitment/5');
    expect(screen.queryByText('11월 10일 이전 배너라 스택을 적지 않아요.')).toBeNull();
    expect(screen.queryByRole('heading', { name: '스택' })).toBeNull();
    expect(screen.queryByRole('region', { name: '설정' })).toBeNull();
    expect(screen.queryByRole('group', { name: '천장 계산' })).toBeNull();
    // Under 200 pulls there is no 천장 교환 part.
    expect(screen.queryByRole('region', { name: '천장 교환' })).toBeNull();
    expect(await bubbleLines('모집 학생 목록')).toEqual([
      '11월 10일 전 배너는 스택이 없었어요.',
      '이 모집에서 나온 ★3 학생을 넣어요.',
      '스택이 있는 배너면 픽업 학생에 그냥 나옴·반천장·천장이 알아서 붙어요.',
    ]);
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

  it('shows the period’s exchanges in 천장 교환 with 초회, New on the first, the rim and the cap', async () => {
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
                  points: 400,
                  students: [
                    { id: 101, name: '학생가(수영복)', isNew: true, bannerType: 'special_pickup' },
                    { id: 101, name: '학생가(수영복)', isNew: false, bannerType: 'special_pickup' },
                  ],
                  pointsLeft: 0,
                  canExchange: false,
                  warnings: [],
                  checkNeeded: false,
                  pickups: [{ id: 101, name: '학생가(수영복)', bannerType: 'pickup' }],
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
    const part = screen.getByRole('region', { name: '천장 교환' });
    expect(part.id).toBe('exchange');
    expect(within(part).getByText('/ 2명', { exact: false }).textContent).toBe('2 / 2명');
    const items = within(within(part).getByRole('list', { name: '교환한 학생' })).getAllByRole(
      'listitem',
    );
    expect(
      items.map((item) => [
        item.querySelector('.first-mark') !== null,
        item.querySelector('.rr-new-corner')?.getAttribute('aria-pressed') ?? null,
      ]),
    ).toEqual([
      [true, 'true'],
      [false, null],
    ]);
    // The kind rim of 78.1 (2026-12-28).
    expect(
      items.every((item) => item.querySelector('.rr-tile')?.className.includes('is-rim-limited')),
    ).toBe(true);
    // At the cap the search is hidden.
    expect(within(part).queryByRole('combobox')).toBeNull();
    expect(await bubbleLines('천장 교환')).toEqual([
      '모집 200회마다 픽업 학생 1명을 교환할 수 있었어요(11월 10일 이전 규칙).',
      '이 기간(2026.10.01 ~ 10.15)의 배너가 함께 쓰는 교환이라, 어느 배너에서 적어도 같아요.',
      '아래에서 이 기간 픽업 학생을 고르면 들어와요. 학생을 누르면 빠져요.',
    ]);
  });

  it('hands an exchange’s New to the pulled copy, and sends the list that moves it (94.1, review fix 4)', async () => {
    const server = serve({
      'GET /api/v1/me/recruitment': () =>
        Response.json(
          list({
            periods: [
              {
                id: 20,
                startsAt: OLD.startsAt,
                endsAt: OLD.endsAt,
                pulls: 0,
                mileageTickets: null,
                exchanges: {
                  points: 200,
                  students: [
                    { id: 101, name: '학생가(수영복)', isNew: true, bannerType: 'pickup' },
                  ],
                  pointsLeft: 0,
                  canExchange: false,
                  warnings: [],
                  checkNeeded: false,
                  pickups: [{ id: 101, name: '학생가(수영복)', bannerType: 'pickup' }],
                },
                records: [],
              },
            ],
          }),
        ),
      'GET /api/v1/me/recruitment/records/5': () =>
        Response.json(page({ banner: OLD, prefill: { value: null } })),
      'PUT /api/v1/me/recruitment/records/5': () =>
        Response.json(page({ banner: { ...OLD, recorded: true }, record: record() })),
    });
    await open('/me/recruitment/5');
    type('청휘석', '10');
    await add('학생가');
    expect(
      screen.getByRole('button', { name: '학생가(수영복) New 표시' }).getAttribute('aria-pressed'),
    ).toBe('true');
    await click(screen.getByRole('button', { name: '저장' }));
    expect(putOf(server)?.students).toEqual([{ studentId: 101, pityTag: null, isNew: true }]);
    // The stored New moved: the exchange goes without it.
    expect(putOf(server)?.exchanges).toEqual([{ studentId: 101, isNew: false }]);
  });

  /** Period 20 with [points] saved on its other banners and no exchange yet. */
  const pointsList = (points: number) =>
    list({
      periods: [
        {
          id: 20,
          startsAt: OLD.startsAt,
          endsAt: OLD.endsAt,
          pulls: points,
          mileageTickets: null,
          exchanges: {
            points,
            students: [],
            pointsLeft: points,
            canExchange: points >= 200,
            warnings: [],
            checkNeeded: false,
            pickups: [{ id: 101, name: '학생가(수영복)', bannerType: 'pickup' }],
          },
          records: [],
        },
      ],
    });

  it('shows 천장 교환 once the period passes 200 while typing, and saves a pick with the record', async () => {
    const server = serve({
      'GET /api/v1/me/recruitment': () => Response.json(pointsList(150)),
      'GET /api/v1/me/recruitment/records/5': () =>
        Response.json(page({ banner: OLD, prefill: { value: null } })),
      'PUT /api/v1/me/recruitment/records/5': () =>
        Response.json(page({ banner: { ...OLD, recorded: true }, record: record() })),
    });
    await open('/me/recruitment/5');
    type('청휘석', '40');
    expect(screen.queryByRole('region', { name: '천장 교환' })).toBeNull();
    type('청휘석', '60');
    const part = screen.getByRole('region', { name: '천장 교환' });
    const box = within(part).getByRole('combobox', { name: '천장 교환 학생 이름으로 찾기' });
    fireEvent.change(box, { target: { value: '학생가' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    await act(() => settle());
    expect(within(part).getByText('/ 1명', { exact: false }).textContent).toBe('1 / 1명');
    expect(within(part).queryByRole('combobox')).toBeNull();
    await click(screen.getByRole('button', { name: '저장' }));
    expect(putOf(server)?.exchanges).toEqual([{ studentId: 101, isNew: true }]);
  });

  it('holds 저장 while the picks pass the cap after the pulls go down', async () => {
    const server = serve({
      'GET /api/v1/me/recruitment': () => Response.json(pointsList(150)),
      'GET /api/v1/me/recruitment/records/5': () =>
        Response.json(page({ banner: OLD, prefill: { value: null } })),
    });
    await open('/me/recruitment/5');
    type('청휘석', '60');
    const part = screen.getByRole('region', { name: '천장 교환' });
    const box = within(part).getByRole('combobox', { name: '천장 교환 학생 이름으로 찾기' });
    fireEvent.change(box, { target: { value: '학생가' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    await act(() => settle());
    type('청휘석', '10');
    // A 63.6 warning line (review minor 1).
    const warning = within(part)
      .getByText('기록한 모집이 200회가 안 돼서 아직 교환할 수 없어요.')
      .closest('.rr-warning');
    await click(screen.getByRole('button', { name: '저장' }));
    expect(putOf(server)).toBeUndefined();
    expect(document.activeElement).toBe(warning);
  });

  /** Finds [name] in 천장 교환's own search and presses Enter (94.1). */
  async function exchange(name: string) {
    const part = screen.getByRole('region', { name: '천장 교환' });
    const box = within(part).getByRole('combobox', { name: '천장 교환 학생 이름으로 찾기' });
    fireEvent.change(box, { target: { value: name } });
    fireEvent.keyDown(box, { key: 'Enter' });
    await act(() => settle());
  }
  const exchangeTally = () =>
    screen.getByRole('region', { name: '천장 교환' }).querySelector('.rr-tally')?.textContent;
  const oldPage = () => Response.json(page({ banner: OLD, prefill: { value: null } }));
  /** Period 20's record on banner [bannerId] with [pulls] and [students], in the list. */
  const periodRecord = (
    bannerId: number,
    pulls: number,
    students: RecruitmentRecord['students'] = [],
  ) =>
    record({
      banner: { ...OLD, id: bannerId, recorded: true },
      pulls,
      gemPulls: pulls,
      ticketPulls: 0,
      freePulls: 0,
      students,
      star3Count: students.length,
      startStack: null,
      endStack: null,
    });

  it('keeps the cap after a save that asks about New: the list comes again (review fix 1)', async () => {
    let saves = 0;
    const saved = periodRecord(5, 210);
    serve({
      'GET /api/v1/me/recruitment': () =>
        Response.json(
          list({
            periods: [
              {
                id: 20,
                startsAt: OLD.startsAt,
                endsAt: OLD.endsAt,
                pulls: saves > 0 ? 210 : 60,
                mileageTickets: null,
                exchanges: {
                  points: saves > 0 ? 210 : 60,
                  students:
                    saves > 0
                      ? [{ id: 101, name: '학생가(수영복)', isNew: true, bannerType: 'pickup' }]
                      : [],
                  pointsLeft: 10,
                  canExchange: false,
                  warnings: [],
                  checkNeeded: false,
                  pickups: [{ id: 101, name: '학생가(수영복)', bannerType: 'pickup' }],
                },
                records: [saves > 0 ? saved : periodRecord(5, 60)],
              },
            ],
          }),
        ),
      'GET /api/v1/me/recruitment/records/5': () =>
        Response.json(page({ banner: { ...OLD, recorded: true }, record: periodRecord(5, 60) })),
      'PUT /api/v1/me/recruitment/records/5': () => {
        saves++;
        return Response.json({
          ...page({ banner: { ...OLD, recorded: true }, record: saved }),
          newStudents: { offered: [101], added: [] },
        });
      },
    });
    await open('/me/recruitment/5');
    type('청휘석', '210');
    await exchange('학생가');
    expect(exchangeTally()).toBe('1 / 1명');
    await click(screen.getByRole('button', { name: '저장' }));
    expect(screen.getByRole('group', { name: /New 학생 1명을/ })).toBeTruthy();
    expect(exchangeTally()).toBe('1 / 1명');
    expect(document.querySelector('#rr-exchange-warning')).toBeNull();
  });

  it('searches the period’s other banners on its first record, with their rim (review fix 2)', async () => {
    const OTHER = banner({
      id: 6,
      periodId: 20,
      type: 'fes',
      pickups: [{ id: 7, name: '코토네' }],
    });
    const server = serve({
      'GET /api/v1/me/recruitment/records/5': oldPage,
      'GET /api/v1/me/recruitment/banners?*': () =>
        Response.json({
          hasMore: false,
          periods: [{ id: 20, startsAt: OLD.startsAt, endsAt: OLD.endsAt, banners: [OLD, OTHER] }],
        }),
      'PUT /api/v1/me/recruitment/records/5': () =>
        Response.json(page({ banner: { ...OLD, recorded: true }, record: record() })),
    });
    await open('/me/recruitment/5');
    type('청휘석', '200');
    await exchange('코토네');
    const part = screen.getByRole('region', { name: '천장 교환' });
    expect(exchangeTally()).toBe('1 / 1명');
    expect(part.querySelector('.rr-tile')?.className).toContain('is-rim-fes');
    await click(screen.getByRole('button', { name: '저장' }));
    expect(putOf(server)?.exchanges).toEqual([{ studentId: 7, isNew: true }]);
  });

  it('starts an exchange New-off when another record of the period marks it New (review fix 3)', async () => {
    const server = serve({
      'GET /api/v1/me/recruitment': () =>
        Response.json(
          list({
            periods: [
              {
                ...pointsList(200).periods[0],
                records: [
                  periodRecord(6, 200, [
                    {
                      studentId: 101,
                      kind: 'pickup',
                      pityTag: null,
                      tagSource: 'auto',
                      isNew: true,
                    },
                  ]),
                ],
              },
            ],
          }),
        ),
      'GET /api/v1/me/recruitment/records/5': oldPage,
      'PUT /api/v1/me/recruitment/records/5': () =>
        Response.json(page({ banner: { ...OLD, recorded: true }, record: record() })),
    });
    await open('/me/recruitment/5');
    type('청휘석', '10');
    await exchange('학생가');
    await click(screen.getByRole('button', { name: '저장' }));
    expect(putOf(server)?.exchanges).toEqual([{ studentId: 101, isNew: false }]);
  });

  it('starts a pulled student New when the exchange taken out here was New (review fix 4)', async () => {
    const server = serve({
      'GET /api/v1/me/recruitment': () =>
        Response.json(
          list({
            periods: [
              {
                ...pointsList(200).periods[0],
                exchanges: {
                  ...(pointsList(200).periods[0].exchanges as NonNullable<
                    RecruitmentList['periods'][number]['exchanges']
                  >),
                  students: [
                    { id: 101, name: '학생가(수영복)', isNew: false, bannerType: 'pickup' },
                  ],
                },
              },
            ],
          }),
        ),
      'GET /api/v1/me/recruitment/records/5': oldPage,
      'PUT /api/v1/me/recruitment/records/5': () =>
        Response.json(page({ banner: { ...OLD, recorded: true }, record: record() })),
    });
    await open('/me/recruitment/5');
    type('청휘석', '10');
    // The saved exchange (New off) taken out here: the pulled copy goes by 내 학생 alone.
    const part = screen.getByRole('region', { name: '천장 교환' });
    await click(within(part).getByRole('button', { name: /교환 빼기$/ }));
    await add('학생가');
    expect(
      screen.getByRole('button', { name: '학생가(수영복) New 표시' }).getAttribute('aria-pressed'),
    ).toBe('true');
    await click(screen.getByRole('button', { name: '저장' }));
    expect(putOf(server)?.exchanges).toEqual([]);
  });

  /** Period 20 with [points], [students] exchanged and [records]. */
  const exchangedList = (
    points: number,
    students: { id: number; isNew: boolean }[],
    records: RecruitmentRecord[] = [],
    pickups = [{ id: 101, name: '학생가(수영복)', bannerType: 'pickup' as const }],
  ) =>
    list({
      periods: [
        {
          id: 20,
          startsAt: OLD.startsAt,
          endsAt: OLD.endsAt,
          pulls: points,
          mileageTickets: null,
          exchanges: {
            points,
            students: students.map((each) => ({
              ...each,
              name: '학생가(수영복)',
              bannerType: 'pickup' as const,
            })),
            pointsLeft: 0,
            canExchange: false,
            warnings: [],
            checkNeeded: false,
            pickups,
          },
          records,
        },
      ],
    });
  const pulled101 = (isNew: boolean) => ({
    studentId: 101,
    kind: 'pickup' as const,
    pityTag: null,
    tagSource: 'auto' as const,
    isNew,
  });
  const savedPage = (saved: RecruitmentRecord) => () =>
    Response.json(page({ banner: { ...OLD, recorded: true }, record: saved }));

  it('keeps a stored New where it is through an untouched save (review r2 blocking 2, r5)', async () => {
    const saved = periodRecord(5, 200, [pulled101(false)]);
    const server = serve({
      'GET /api/v1/me/recruitment': () =>
        Response.json(exchangedList(200, [{ id: 101, isNew: true }], [saved])),
      'GET /api/v1/me/recruitment/records/5': savedPage(saved),
      'PUT /api/v1/me/recruitment/records/5': savedPage(saved),
    });
    await open('/me/recruitment/5');
    expect(
      screen.getByRole('button', { name: '학생가(수영복) New 표시' }).getAttribute('aria-pressed'),
    ).toBe('true');
    fireEvent.change(screen.getByRole('textbox', { name: '메모' }), { target: { value: '메모' } });
    await click(screen.getByRole('button', { name: '저장' }));
    // Untouched, the New stays on the exchange: nothing of the period goes with the save.
    expect(putOf(server)?.students).toEqual([{ studentId: 101, pityTag: null, isNew: false }]);
    expect(putOf(server)).not.toHaveProperty('exchanges');
  });

  it('hands New back to the exchange when the last pulled copy goes, or the students go unnamed (review r2 fix 3)', async () => {
    const server = serve({
      'GET /api/v1/me/recruitment': () => Response.json(pointsList(200)),
      'GET /api/v1/me/recruitment/records/5': oldPage,
      'PUT /api/v1/me/recruitment/records/5': savedPage(record()),
    });
    await open('/me/recruitment/5');
    type('청휘석', '10');
    await add('학생가');
    await exchange('학생가');
    const part = screen.getByRole('region', { name: '천장 교환' });
    expect(within(part).queryByRole('button', { name: /New 표시$/ })).toBeNull();
    // The pulled copy out: the exchange takes its New.
    await click(within(chosen()).getByRole('button', { name: /한 명 빼기$/ }));
    expect(
      within(part)
        .getByRole('button', { name: /New 표시$/ })
        .getAttribute('aria-pressed'),
    ).toBe('true');
    // Pulled again it hands New over; 학생은 적지 않기 hands it back.
    await add('학생가');
    expect(within(part).queryByRole('button', { name: /New 표시$/ })).toBeNull();
    await click(screen.getByRole('switch', { name: '학생은 적지 않기' }));
    expect(
      within(part)
        .getByRole('button', { name: /New 표시$/ })
        .getAttribute('aria-pressed'),
    ).toBe('true');
    await click(screen.getByRole('button', { name: '저장' }));
    expect(putOf(server)?.exchanges).toEqual([{ studentId: 101, isNew: true }]);
  });

  it('takes out the pressed tile of two, and the focus goes to the one left (review r2 fix 4)', async () => {
    serve({
      'GET /api/v1/me/recruitment': () =>
        Response.json(
          exchangedList(
            400,
            [],
            [],
            [
              { id: 101, name: '학생가(수영복)', bannerType: 'pickup' },
              { id: 7, name: '코토네', bannerType: 'pickup' },
            ],
          ),
        ),
      'GET /api/v1/me/recruitment/records/5': oldPage,
    });
    await open('/me/recruitment/5');
    type('청휘석', '10');
    await exchange('학생가');
    await exchange('코토네');
    const part = screen.getByRole('region', { name: '천장 교환' });
    const first = within(part).getByRole('button', { name: /^학생가\(수영복\).*교환 빼기$/ });
    first.focus();
    await key(first, 'Delete');
    const left = within(part).getAllByRole('button', { name: /교환 빼기$/ });
    expect(left).toHaveLength(1);
    expect(left[0].textContent).toContain('코토네');
    expect(document.activeElement).toBe(left[0]);
  });

  it('keeps an exchange edit made while the list comes again after the save (review r2 fix 5)', async () => {
    let saves = 0;
    let release: () => void = () => {};
    const saved = periodRecord(5, 210);
    serve({
      'GET /api/v1/me/recruitment': async () => {
        if (saves > 0)
          await new Promise<void>((done) => {
            release = done;
          });
        return Response.json(
          exchangedList(saves > 0 ? 210 : 60, saves > 0 ? [{ id: 101, isNew: true }] : [], [
            saves > 0 ? saved : periodRecord(5, 60),
          ]),
        );
      },
      'GET /api/v1/me/recruitment/records/5': savedPage(periodRecord(5, 60)),
      'PUT /api/v1/me/recruitment/records/5': () => {
        saves++;
        return Response.json({
          ...page({ banner: { ...OLD, recorded: true }, record: saved }),
          newStudents: { offered: [101], added: [] },
        });
      },
    });
    await open('/me/recruitment/5');
    type('청휘석', '210');
    await exchange('학생가');
    await click(screen.getByRole('button', { name: '저장' }));
    const part = screen.getByRole('region', { name: '천장 교환' });
    await click(within(part).getByRole('button', { name: /교환 빼기$/ }));
    await act(async () => release());
    await act(() => settle());
    expect(exchangeTally()).toBe('0 / 1명');
  });

  it('keeps 천장 교환 while edited here, so the last tile taken out under 200 keeps the focus (review r2 minor 3)', async () => {
    serve({
      'GET /api/v1/me/recruitment': () => Response.json(pointsList(150)),
      'GET /api/v1/me/recruitment/records/5': oldPage,
    });
    await open('/me/recruitment/5');
    type('청휘석', '60');
    await exchange('학생가');
    type('청휘석', '10');
    const part = screen.getByRole('region', { name: '천장 교환' });
    const tile = within(part).getByRole('button', { name: /교환 빼기$/ });
    tile.focus();
    await key(tile, 'Delete');
    expect(screen.getByRole('region', { name: '천장 교환' })).toBe(part);
    expect(document.activeElement).toBe(within(part).getByRole('heading', { name: '천장 교환' }));
  });

  it('takes a searched exchange as the kept 폼, so a pulled copy of the other 폼 is the same student (review r2 minor 1)', async () => {
    const forms = [
      { ...student(301, '폼학생(방패)', '2026-01-01'), linkedStudentId: 302 },
      { ...student(302, '폼학생(총)', '2026-01-01'), linkedStudentId: 301 },
    ];
    serve({
      'GET /api/v1/students': () =>
        Response.json({ students: [...STUDENTS, ...forms], anyReleasedOn: true }),
      'GET /api/v1/me/recruitment': () =>
        Response.json(
          exchangedList(200, [], [], [{ id: 302, name: '폼학생(총)', bannerType: 'pickup' }]),
        ),
      'GET /api/v1/me/recruitment/records/5': oldPage,
    });
    await open('/me/recruitment/5');
    type('청휘석', '10');
    await add('폼학생');
    await exchange('폼학생');
    const part = screen.getByRole('region', { name: '천장 교환' });
    // One student: New stays on the pulled copy, and the exchange shows none.
    expect(within(part).queryByRole('button', { name: /New 표시$/ })).toBeNull();
  });

  it('moves the focus to the heading when the pick at the cap or the last tile takes the focus away (review fix 5)', async () => {
    serve({
      'GET /api/v1/me/recruitment': () => Response.json(pointsList(150)),
      'GET /api/v1/me/recruitment/records/5': oldPage,
    });
    await open('/me/recruitment/5');
    type('청휘석', '60');
    const part = screen.getByRole('region', { name: '천장 교환' });
    within(part).getByRole('combobox').focus();
    await exchange('학생가');
    const heading = within(part).getByRole('heading', { name: '천장 교환' });
    expect(document.activeElement).toBe(heading);
    const tile = within(part).getByRole('button', { name: /교환 빼기$/ });
    tile.focus();
    await key(tile, 'Delete');
    expect(document.activeElement).toBe(heading);
  });

  it('sends the unchanged list while the period asks to check its exchanges (78.1)', async () => {
    const server = serve({
      'GET /api/v1/me/recruitment': () =>
        Response.json(
          list({
            periods: [
              {
                ...pointsList(200).periods[0],
                exchanges: {
                  ...(pointsList(200).periods[0].exchanges as NonNullable<
                    RecruitmentList['periods'][number]['exchanges']
                  >),
                  students: [
                    { id: 101, name: '학생가(수영복)', isNew: true, bannerType: 'pickup' },
                  ],
                  checkNeeded: true,
                },
              },
            ],
          }),
        ),
      'GET /api/v1/me/recruitment/records/5': oldPage,
      'PUT /api/v1/me/recruitment/records/5': () =>
        Response.json(page({ banner: { ...OLD, recorded: true }, record: record() })),
    });
    await open('/me/recruitment/5');
    type('청휘석', '10');
    await click(screen.getByRole('button', { name: '저장' }));
    expect(putOf(server)?.exchanges).toEqual([{ studentId: 101, isNew: true }]);
  });

  const OLD2 = banner({
    id: 6,
    periodId: 21,
    startsAt: '2026-10-15T02:00:00Z',
    endsAt: '2026-10-29T02:00:00Z',
  });
  /** Banners FRESH, OLD and OLD2 to pick from, each its own period. */
  const threePeriods = () =>
    Response.json({
      hasMore: false,
      periods: [
        { id: 10, startsAt: FRESH.startsAt, endsAt: FRESH.endsAt, banners: [FRESH] },
        { id: 21, startsAt: OLD2.startsAt, endsAt: OLD2.endsAt, banners: [OLD2] },
        { id: 20, startsAt: OLD.startsAt, endsAt: OLD.endsAt, banners: [OLD] },
      ],
    });
  const PERIOD_LINE = '기간이 바뀌어 고른 교환을 비웠어요.';
  // A done toast (65.5), not a line under the banner.
  const toastTexts = () =>
    [...document.querySelectorAll('.toast-text')].map((each) => each.textContent);
  /** Picks the banner at [index] of the picker (FRESH, OLD2, OLD) after 바꾸기. */
  async function repick(index: number) {
    await click(screen.getByRole('button', { name: '바꾸기' }));
    await click(screen.getAllByRole('radio')[index]);
  }

  it('says the emptied picks in a toast when the new period has no 천장 교환 (design, PR 640 r2; 65.5)', async () => {
    const server = serve({
      'GET /api/v1/me/recruitment': () => Response.json(pointsList(150)),
      'GET /api/v1/me/recruitment/banners?*': threePeriods,
      'GET /api/v1/me/recruitment/records/5': oldPage,
      'PUT /api/v1/me/recruitment/records/3': () => Response.json(page()),
    });
    await open('/me/recruitment/new');
    await click(screen.getAllByRole('radio')[2]);
    type('청휘석', '60');
    await exchange('학생가');
    // The status line stands before the change, so only its words change (review r2 minor 2).
    await repick(0);
    expect(toastTexts()).toContain(PERIOD_LINE);
    expect(
      within(screen.getByRole('region', { name: '배너' })).queryByText(PERIOD_LINE),
    ).toBeNull();
    expect(screen.queryByRole('region', { name: '천장 교환' })).toBeNull();
    await click(screen.getByRole('button', { name: '저장' }));
    expect(putOf(server)).not.toHaveProperty('exchanges');
  });

  it('says it in a toast too when the new period shows 천장 교환, never in the part', async () => {
    serve({
      'GET /api/v1/me/recruitment': () => Response.json(pointsList(150)),
      'GET /api/v1/me/recruitment/banners?*': threePeriods,
      'GET /api/v1/me/recruitment/records/5': oldPage,
      'GET /api/v1/me/recruitment/records/6': () =>
        Response.json(page({ banner: OLD2, prefill: { value: null } })),
    });
    await open('/me/recruitment/new');
    await click(screen.getAllByRole('radio')[2]);
    type('청휘석', '200');
    await exchange('학생가');
    await repick(1);
    expect(toastTexts()).toContain(PERIOD_LINE);
    const part = screen.getByRole('region', { name: '천장 교환' });
    expect(within(part).queryByText(PERIOD_LINE)).toBeNull();
    expect(within(part).queryAllByRole('listitem')).toHaveLength(0);
  });

  const newCorner = (scope: HTMLElement = document.body) =>
    within(scope)
      .getByRole('button', { name: /New 표시$/ })
      .getAttribute('aria-pressed');

  it('keeps the student’s New when the first of its two exchange tiles goes (review r3 fix 1)', async () => {
    const server = serve({
      'GET /api/v1/me/recruitment': () =>
        Response.json(
          exchangedList(400, [
            { id: 101, isNew: true },
            { id: 101, isNew: false },
          ]),
        ),
      'GET /api/v1/me/recruitment/records/5': oldPage,
      'PUT /api/v1/me/recruitment/records/5': savedPage(record()),
    });
    await open('/me/recruitment/5');
    type('청휘석', '10');
    const part = screen.getByRole('region', { name: '천장 교환' });
    await click(within(part).getAllByRole('button', { name: /교환 빼기$/ })[0]);
    expect(newCorner(part)).toBe('true');
    await click(screen.getByRole('button', { name: '저장' }));
    expect(putOf(server)?.exchanges).toEqual([{ studentId: 101, isNew: true }]);
  });

  it('keeps New off on the pulled copy through a pick of another banner of the period (review r3 fix 2)', async () => {
    const OLD_B = banner({ id: 8, periodId: 20, startsAt: OLD.startsAt, endsAt: OLD.endsAt });
    const server = serve({
      'GET /api/v1/me/recruitment': () =>
        Response.json(exchangedList(200, [{ id: 101, isNew: true }])),
      'GET /api/v1/me/recruitment/banners?*': () =>
        Response.json({
          hasMore: false,
          periods: [{ id: 20, startsAt: OLD.startsAt, endsAt: OLD.endsAt, banners: [OLD_B, OLD] }],
        }),
      'GET /api/v1/me/recruitment/records/5': oldPage,
      'GET /api/v1/me/recruitment/records/8': () =>
        Response.json(page({ banner: OLD_B, prefill: { value: null } })),
      'PUT /api/v1/me/recruitment/records/8': savedPage(record()),
    });
    await open('/me/recruitment/5');
    type('청휘석', '10');
    await add('학생가');
    expect(newCorner(chosen())).toBe('true');
    await click(within(chosen()).getByRole('button', { name: /New 표시$/ }));
    await repick(0);
    expect(newCorner(chosen())).toBe('false');
    await click(screen.getByRole('button', { name: '저장' }));
    expect(putOf(server)?.students).toEqual([{ studentId: 101, pityTag: null, isNew: false }]);
    expect(putOf(server)?.exchanges).toEqual([{ studentId: 101, isNew: false }]);
  });

  it('asks nothing on opening a record whose pulled copy holds the exchange’s New (review r3 fix 3)', async () => {
    const saved = periodRecord(5, 200, [pulled101(false)]);
    serve({
      'GET /api/v1/me/recruitment': () =>
        Response.json(exchangedList(200, [{ id: 101, isNew: true }], [saved])),
      'GET /api/v1/me/recruitment/records/5': savedPage(saved),
      'GET /api/v1/me/students': () => Response.json({ students: [mine(101)] }),
    });
    await open('/me/recruitment/5');
    expect(newCorner(chosen())).toBe('true');
    expect(screen.queryByText(/이미 내 학생에 있어요/)).toBeNull();
  });

  it('keeps a New changed on the exchange while the students are unnamed (review r3 minor 2)', async () => {
    const server = serve({
      'GET /api/v1/me/recruitment': () => Response.json(pointsList(200)),
      'GET /api/v1/me/recruitment/records/5': oldPage,
      'PUT /api/v1/me/recruitment/records/5': savedPage(record()),
    });
    await open('/me/recruitment/5');
    type('청휘석', '10');
    await add('학생가');
    await exchange('학생가');
    await click(screen.getByRole('switch', { name: '학생은 적지 않기' }));
    const part = screen.getByRole('region', { name: '천장 교환' });
    expect(newCorner(part)).toBe('true');
    await click(within(part).getByRole('button', { name: /New 표시$/ }));
    await click(screen.getByRole('switch', { name: '학생은 적지 않기' }));
    expect(newCorner(chosen())).toBe('false');
    await click(screen.getByRole('button', { name: '저장' }));
    expect(putOf(server)?.students).toEqual([{ studentId: 101, pityTag: null, isNew: false }]);
    expect(putOf(server)?.exchanges).toEqual([{ studentId: 101, isNew: false }]);
  });

  it('drops another period’s New from the pulled copy when the first period’s banner is picked again (review r3 minor 3)', async () => {
    const server = serve({
      'GET /api/v1/me/recruitment': () =>
        Response.json(
          list({
            periods: [
              pointsList(0).periods[0],
              {
                ...exchangedList(200, [{ id: 101, isNew: true }]).periods[0],
                id: 21,
                startsAt: OLD2.startsAt,
                endsAt: OLD2.endsAt,
              },
            ],
          }),
        ),
      'GET /api/v1/me/recruitment/banners?*': threePeriods,
      'GET /api/v1/me/recruitment/records/5': oldPage,
      'GET /api/v1/me/recruitment/records/6': () =>
        Response.json(page({ banner: OLD2, prefill: { value: null } })),
      'GET /api/v1/me/students': () => Response.json({ students: [mine(101)] }),
      'PUT /api/v1/me/recruitment/records/5': savedPage(record()),
    });
    await open('/me/recruitment/5');
    type('청휘석', '10');
    await add('학생가');
    expect(newCorner(chosen())).toBe('false');
    await repick(1);
    await repick(2);
    expect(newCorner(chosen())).toBe('false');
    await click(screen.getByRole('button', { name: '저장' }));
    expect(putOf(server)?.students).toEqual([{ studentId: 101, pityTag: null, isNew: false }]);
  });

  /** Period 20 as the server keeps it: the record's pulled copies and the exchanges each save sends. */
  function storedPeriod(
    pulled: RecruitmentRecord['students'],
    exchanges: { id: number; isNew: boolean }[],
  ) {
    let students = pulled;
    let tiles = exchanges;
    return {
      now: () => ({ students, tiles }),
      list: () => Response.json(exchangedList(200, tiles, [periodRecord(5, 200, students)])),
      put: (sent: Sent) => {
        const body = sent.body as RecruitmentRecordRequest;
        students = body.students.map((each) => ({
          ...pulled101(each.isNew ?? false),
          studentId: each.studentId,
          kind: each.studentId === 101 ? ('pickup' as const) : ('other' as const),
        }));
        if (body.exchanges) {
          tiles = body.exchanges.map((each) => ({
            id: each.studentId,
            isNew: each.isNew ?? false,
          }));
        }
        return Response.json({
          ...page({ banner: { ...OLD, recorded: true }, record: periodRecord(5, 200, students) }),
          newStudents: { offered: [7], added: [] },
        });
      },
    };
  }

  it('keeps a stored exchange New through two saves that stay on the form (review r4 fix 2)', async () => {
    const stored = storedPeriod([pulled101(false)], [{ id: 101, isNew: true }]);
    serve({
      'GET /api/v1/me/recruitment': stored.list,
      'GET /api/v1/me/recruitment/records/5': savedPage(periodRecord(5, 200, [pulled101(false)])),
      'PUT /api/v1/me/recruitment/records/5': stored.put,
    });
    await open('/me/recruitment/5');
    await add('코토네');
    await click(screen.getByRole('button', { name: '저장' }));
    await act(() => settle());
    await click(screen.getByRole('button', { name: '저장' }));
    await act(() => settle());
    const { students, tiles } = stored.now();
    expect(
      students.some((each) => each.studentId === 101 && each.isNew) ||
        tiles.some((each) => each.id === 101 && each.isNew),
    ).toBe(true);
  });

  it('keeps the New on the pulled copy when its exchange that held it goes (review r4 fix 3)', async () => {
    const saved = periodRecord(5, 200, [pulled101(false)]);
    const server = serve({
      'GET /api/v1/me/recruitment': () =>
        Response.json(exchangedList(200, [{ id: 101, isNew: true }], [saved])),
      'GET /api/v1/me/recruitment/records/5': savedPage(saved),
      'PUT /api/v1/me/recruitment/records/5': savedPage(saved),
    });
    await open('/me/recruitment/5');
    const part = screen.getByRole('region', { name: '천장 교환' });
    await click(within(part).getByRole('button', { name: /교환 빼기$/ }));
    expect(newCorner(chosen())).toBe('true');
    await click(screen.getByRole('button', { name: '저장' }));
    expect(putOf(server)?.students).toEqual([{ studentId: 101, pityTag: null, isNew: true }]);
    expect(putOf(server)?.exchanges).toEqual([]);
  });

  /** Period 20 ([first]) and period 21 of OLD2 ([second]), each with its exchanges. */
  const twoPeriods = (
    first: { id: number; isNew: boolean }[],
    second: { id: number; isNew: boolean }[],
  ) =>
    list({
      periods: [
        exchangedList(200, first).periods[0],
        {
          ...exchangedList(200, second).periods[0],
          id: 21,
          startsAt: OLD2.startsAt,
          endsAt: OLD2.endsAt,
        },
      ],
    });

  it('shows another period’s stored exchange New after a New turned off and taken out here (review r4 fix 4)', async () => {
    const server = serve({
      'GET /api/v1/me/recruitment': () => Response.json(twoPeriods([], [{ id: 101, isNew: true }])),
      'GET /api/v1/me/recruitment/banners?*': threePeriods,
      'GET /api/v1/me/recruitment/records/5': oldPage,
      'GET /api/v1/me/recruitment/records/6': () =>
        Response.json(page({ banner: OLD2, prefill: { value: null } })),
      'PUT /api/v1/me/recruitment/records/6': savedPage(record()),
    });
    await open('/me/recruitment/5');
    type('청휘석', '10');
    await add('학생가');
    await click(within(chosen()).getByRole('button', { name: /New 표시$/ }));
    await click(within(chosen()).getByRole('button', { name: /한 명 빼기$/ }));
    await repick(1);
    expect(newCorner(screen.getByRole('region', { name: '천장 교환' }))).toBe('true');
    await click(screen.getByRole('button', { name: '저장' }));
    expect(putOf(server)?.exchanges ?? [{ studentId: 101, isNew: true }]).toEqual([
      { studentId: 101, isNew: true },
    ]);
  });

  it('asks about an owned New again in a period that does not hold it (review r4 minor 5)', async () => {
    serve({
      'GET /api/v1/me/recruitment': () => Response.json(twoPeriods([{ id: 101, isNew: true }], [])),
      'GET /api/v1/me/recruitment/banners?*': threePeriods,
      'GET /api/v1/me/recruitment/records/5': oldPage,
      'GET /api/v1/me/recruitment/records/6': () =>
        Response.json(page({ banner: OLD2, prefill: { value: null } })),
      'GET /api/v1/me/students': () => Response.json({ students: [mine(101)] }),
    });
    await open('/me/recruitment/5');
    type('청휘석', '10');
    await add('학생가');
    expect(newCorner(chosen())).toBe('true');
    expect(screen.queryByText(/이미 내 학생에 있어요/)).toBeNull();
    await repick(1);
    expect(screen.getByText(/이미 내 학생에 있어요/)).toBeTruthy();
  });

  it('keeps a pulled New turned off when an exchange of the student comes in while unnamed (review r4 minor 6)', async () => {
    serve({
      'GET /api/v1/me/recruitment': () => Response.json(pointsList(200)),
      'GET /api/v1/me/recruitment/records/5': oldPage,
    });
    await open('/me/recruitment/5');
    type('청휘석', '10');
    await add('학생가');
    await click(within(chosen()).getByRole('button', { name: /New 표시$/ }));
    await click(screen.getByRole('switch', { name: '학생은 적지 않기' }));
    await exchange('학생가');
    await click(screen.getByRole('switch', { name: '학생은 적지 않기' }));
    expect(newCorner(chosen())).toBe('false');
  });

  it('does not bring back a stored exchange New taken out, when the student is pulled and exchanged again (review r4 minor 7)', async () => {
    serve({
      'GET /api/v1/me/recruitment': () =>
        Response.json(exchangedList(200, [{ id: 101, isNew: true }])),
      'GET /api/v1/me/recruitment/records/5': oldPage,
      'GET /api/v1/me/students': () => Response.json({ students: [mine(101)] }),
    });
    await open('/me/recruitment/5');
    type('청휘석', '10');
    const part = screen.getByRole('region', { name: '천장 교환' });
    await click(within(part).getByRole('button', { name: /교환 빼기$/ }));
    await add('학생가');
    await exchange('학생가');
    expect(newCorner(chosen())).toBe('false');
  });

  it('shows a stored exchange New on a new record of the period and sends the list unchanged (review r5 blocking)', async () => {
    const server = serve({
      'GET /api/v1/me/recruitment': () =>
        Response.json(exchangedList(200, [{ id: 101, isNew: true }], [periodRecord(8, 200)])),
      'GET /api/v1/me/recruitment/banners?*': () =>
        Response.json({
          hasMore: false,
          periods: [{ id: 20, startsAt: OLD.startsAt, endsAt: OLD.endsAt, banners: [OLD] }],
        }),
      'GET /api/v1/me/recruitment/records/5': oldPage,
      'PUT /api/v1/me/recruitment/records/5': savedPage(record()),
    });
    await open('/me/recruitment/new');
    await click(screen.getAllByRole('radio')[0]);
    expect(newCorner(screen.getByRole('region', { name: '천장 교환' }))).toBe('true');
    type('청휘석', '10');
    await click(screen.getByRole('button', { name: '저장' }));
    expect(putOf(server)).toBeDefined();
    expect(putOf(server)).not.toHaveProperty('exchanges');
  });

  /** Period 20 with a stored exchange 학생가 New, and period 21 to pick in between. */
  const backAndForth = (owned: boolean) =>
    serve({
      'GET /api/v1/me/recruitment': () => Response.json(twoPeriods([{ id: 101, isNew: true }], [])),
      'GET /api/v1/me/recruitment/banners?*': threePeriods,
      'GET /api/v1/me/recruitment/records/5': oldPage,
      'GET /api/v1/me/recruitment/records/6': () =>
        Response.json(page({ banner: OLD2, prefill: { value: null } })),
      'PUT /api/v1/me/recruitment/records/5': savedPage(record()),
      ...(owned
        ? { 'GET /api/v1/me/students': () => Response.json({ students: [mine(101)] }) }
        : {}),
    });

  it('drops the New of exchange edits a pick into another period emptied (review r6 fix 1)', async () => {
    const server = backAndForth(true);
    await open('/me/recruitment/5');
    type('청휘석', '10');
    const part = () => screen.getByRole('region', { name: '천장 교환' });
    await click(within(part()).getByRole('button', { name: /교환 빼기$/ }));
    await exchange('학생가');
    expect(newCorner(part())).toBe('false');
    await repick(1);
    await repick(2);
    expect(newCorner(part())).toBe('true');
    await click(screen.getByRole('button', { name: '저장' }));
    expect(putOf(server)).toBeDefined();
    expect(putOf(server)).not.toHaveProperty('exchanges');
  });

  it('gives the stored exchange its New back when the pulled copy that held it goes in another period (review r6 fix 1)', async () => {
    const server = backAndForth(false);
    await open('/me/recruitment/5');
    type('청휘석', '10');
    await add('학생가');
    await click(within(chosen()).getByRole('button', { name: /New 표시$/ }));
    await click(within(chosen()).getByRole('button', { name: /New 표시$/ }));
    await repick(1);
    await click(within(chosen()).getByRole('button', { name: /한 명 빼기$/ }));
    await repick(2);
    expect(newCorner(screen.getByRole('region', { name: '천장 교환' }))).toBe('true');
    await click(screen.getByRole('button', { name: '저장' }));
    expect(putOf(server)).not.toHaveProperty('exchanges');
  });

  it('takes an exchange New saved elsewhere when the list comes again after a save that stays (review r6 minor 2)', async () => {
    let tiles = [{ id: 101, isNew: false }];
    let saves = 0;
    const saved = periodRecord(5, 200, [pulled101(false)]);
    const server = serve({
      'GET /api/v1/me/recruitment': () => Response.json(exchangedList(200, tiles, [saved])),
      'GET /api/v1/me/recruitment/records/5': savedPage(saved),
      'PUT /api/v1/me/recruitment/records/5': () => {
        saves++;
        // Another tab turns the exchange's New on while this save is on its way.
        tiles = [{ id: 101, isNew: true }];
        return Response.json({
          ...page({ banner: { ...OLD, recorded: true }, record: saved }),
          newStudents: { offered: [7], added: [] },
        });
      },
    });
    await open('/me/recruitment/5');
    await click(screen.getByRole('button', { name: '저장' }));
    await act(() => settle());
    // Pulled here, the student shows the one New on its pulled copy (94.1).
    expect(newCorner(chosen())).toBe('true');
    await click(screen.getByRole('button', { name: '저장' }));
    await act(() => settle());
    expect(saves).toBe(2);
    const last = server.sent.filter((each) => each.method === 'PUT').at(-1);
    expect(last?.body).not.toHaveProperty('exchanges');
  });

  it('saves New 학생을 내 학생에 and 천장 계산 from the form', async () => {
    const server = serve({
      'PUT /api/v1/me/recruitment/settings': (request) =>
        Response.json({ pityAuto: true, addNewStudents: 'ask', ...(request.body as object) }),
    });
    await open('/me/recruitment/3');
    // New is the last line of 모집 학생 목록, 천장 계산 of 스택 (72.6, 2026-12-28).
    const add = within(screen.getByRole('region', { name: '모집 학생 목록' })).getByRole('group', {
      name: 'New 학생을 내 학생에',
    });
    const settings = screen.getByRole('region', { name: '스택' });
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
    // The short texts of 72.5 (user, 2026-12-28).
    expect(await bubbleLines('New 학생을 내 학생에')).toEqual([
      'New는 이 모집에서 처음 얻은 학생이에요. 그림 왼쪽 위나 N 키로 켜고 꺼요.',
      '매번 묻기는 저장한 뒤 물어보고, 바로 추가는 저장할 때 내 학생에 넣어요.',
    ]);
    expect(await bubbleLines('천장 계산')).toEqual([
      '자동이면 스택 숫자로 그냥 나옴·반천장·천장을 정해요.',
      '직접 고름이면 기록마다 직접 골라요.',
    ]);
    expect(await bubbleLines('모집 학생 목록')).toEqual([
      '이 모집에서 나온 ★3 학생을 넣어요.',
      '스택이 있는 배너면 픽업 학생에 그냥 나옴·반천장·천장이 알아서 붙어요.',
    ]);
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
    await add('코토네');
    await add('미카');
    await click(screen.getByRole('button', { name: '저장' }));
    expect(router.state.location.pathname).toBe('/me/recruitment/3');
    const ask = screen.getByRole('group', {
      name: '저장했어요. New 학생 2명을 내 학생에도 추가할까요?',
    });
    expect(within(ask).getByText('코토네')).toBeTruthy();
    expect(within(ask).getByText('건너뛰면 이 기록에서는 다시 묻지 않아요.')).toBeTruthy();
    expect(within(ask).getByText('모집 학생 목록 아래에서 다시 바꿀 수 있어요')).toBeTruthy();
    // Tab order: 건너뛰기, then 추가 on the right (user, 2027-01-01), then the box on its own row.
    const controls = [
      within(ask).getByRole('button', { name: '건너뛰기' }),
      within(ask).getByRole('button', { name: '추가' }),
      within(ask).getByRole('checkbox', { name: '앞으로 모든 모집 기록에서 묻지 않고 바로 추가' }),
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
    await add('코토네');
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
    await add('코토네');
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
    await add('학생가(수영복)');
    await click(screen.getByRole('button', { name: '저장' }));
    expect(
      screen.getByText('학생가(수영복)을 내 학생에 추가했어요.', { selector: '.toast-text' }),
    ).toBeTruthy();
  });

  it('with 바로 추가 opens the list with the notice, and 되돌리기 removes only the unchanged rows', async () => {
    const server = serve({
      ...saving({ offered: [7, 8], added: [mine(7, 'T1'), mine(8, 'T1')] }),
      'GET /api/v1/me/students': () => Response.json({ students: [mine(7, 'T1'), mine(8, 'T2')] }),
      'DELETE /api/v1/me/students/7': () => new Response(null, { status: 204 }),
    });
    const router = await open('/me/recruitment/3');
    type('모집', '10');
    await add('코토네');
    await add('미카');
    await click(screen.getByRole('button', { name: '저장' }));
    expect(router.state.location.pathname).toBe('/me/recruitment');
    // An action toast with 되돌리기 (65.5).
    const notice = screen
      .getByText('코토네, 미카를 내 학생에 추가했어요.', { selector: '.toast-text' })
      .closest('.toast');
    expect(notice).toBeTruthy();
    const undo = within(notice as HTMLElement).getByRole('button', { name: '되돌리기' });
    await click(undo);
    const deletes = server.sent.filter((request) => request.method === 'DELETE');
    // 미카 was edited since the add (T2): kept.
    expect(deletes.map((request) => request.url)).toEqual(['/api/v1/me/students/7']);
    const showing = [...document.querySelectorAll('.toast:not(.is-leaving) .toast-text')];
    expect(showing.map((each) => each.textContent)).not.toContain(
      '코토네, 미카를 내 학생에 추가했어요.',
    );
    // Read once: a reload does not bring the notice back (review minor 4).
    expect(router.state.location.state?.added).toBeUndefined();
  });

  it('takes a failed 되돌리기 away when the raised 되돌리기 then works', async () => {
    let deletes = 0;
    serve({
      ...saving({ offered: [7], added: [mine(7, 'T1')] }),
      'GET /api/v1/me/students': () => Response.json({ students: [mine(7, 'T1')] }),
      'DELETE /api/v1/me/students/7': () =>
        new Response(null, { status: deletes++ === 0 ? 500 : 204 }),
    });
    await open('/me/recruitment/3');
    type('모집', '10');
    await add('코토네');
    await click(screen.getByRole('button', { name: '저장' }));
    const undo = () =>
      within(
        screen
          .getByText('코토네를 내 학생에 추가했어요.', { selector: '.toast-text' })
          .closest('.toast') as HTMLElement,
      ).getByRole('button', { name: '되돌리기' });
    await click(undo());
    const failed = () =>
      [...document.querySelectorAll('.toast.is-error:not(.is-leaving) .toast-text')].map(
        (each) => each.textContent,
      );
    expect(failed()).toEqual([expect.stringMatching(/^되돌리지 못했습니다\./)]);

    await click(undo());
    expect(
      screen.getByText('내 학생에서 다시 뺐습니다.', { selector: '.toast-text' }),
    ).toBeTruthy();
    await waitFor(() => expect(document.querySelector('.toast.is-error')).toBeNull());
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
    expect(await bubbleLines('청휘석')).toEqual([
      '마일리지로 받은 10회 모집 티켓은 바로 다음 10회에 쓴 것으로 보고, 나머지 모집만 청휘석으로 계산해요.',
      '이 기간 합계로 계산해서 배너 순서는 상관없고, 값은 직접 고칠 수 있어요.',
    ]);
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
    // Each banner row draws its own radio mark, hidden from the reader (design audit E11).
    for (const radio of screen.getAllByRole('radio')) {
      expect(radio.nextElementSibling?.className).toBe('rr-pick-dot');
      expect(radio.nextElementSibling?.getAttribute('aria-hidden')).toBe('true');
    }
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

describe('the banner picker', () => {
  it('focuses the first new period when a later page is read again, with no 더 보기 beside the failure', async () => {
    let reads = 0;
    const period = (id: number, of: typeof FRESH) => ({
      id,
      startsAt: of.startsAt,
      endsAt: of.endsAt,
      banners: [of],
    });
    serve({
      'GET /api/v1/me/recruitment/banners?*': (request) => {
        if (!request.url.includes('page=1'))
          return Response.json({ hasMore: true, periods: [period(10, FRESH)] });
        return reads++ === 0
          ? problem(500)
          : Response.json({ hasMore: false, periods: [period(20, OLD)] });
      },
    });
    await open('/me/recruitment/new');
    await click(screen.getByRole('button', { name: '이전 기간 더 보기' }));
    expect(screen.queryByRole('button', { name: '이전 기간 더 보기' })).toBeNull();

    await click(screen.getByRole('button', { name: '다시 불러오기' }));
    await act(() => new Promise((done) => setTimeout(done)));

    const radios = within(screen.getByRole('radiogroup', { name: '배너' })).getAllByRole('radio');
    expect(radios).toHaveLength(2);
    expect(document.activeElement).toBe(radios[1]);
  });

  it('reads the banners again from 다시 불러오기, and focuses the list', async () => {
    let reads = 0;
    serve({
      'GET /api/v1/me/recruitment/banners?*': () =>
        reads++ === 0
          ? problem(500)
          : Response.json({
              hasMore: false,
              periods: [
                { id: 10, startsAt: FRESH.startsAt, endsAt: FRESH.endsAt, banners: [FRESH] },
              ],
            }),
    });
    await open('/me/recruitment/new');
    const retry = screen.getByRole('button', { name: '다시 불러오기' });
    await click(retry);
    await act(() => new Promise((done) => setTimeout(done)));

    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getAllByRole('radio', { name: /./ }).length).toBeGreaterThan(0);
    expect(document.activeElement).toBe(screen.getByRole('radiogroup', { name: '배너' }));
  });
});
