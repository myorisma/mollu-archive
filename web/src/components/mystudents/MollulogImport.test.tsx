import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App, routes } from '../../App';
import type { MyStudent, MyStudentInput, Student } from '../../api';
import { VIEW_STORAGE_KEY } from '../../pages/MyStudentsPage';
import {
  clearCsrfCookie,
  fakeServer,
  heldAnswer,
  isOff,
  member,
  problem,
  type Sent,
  setCsrfCookie,
  settle,
  signupStatus,
} from '../../testing/fakeServer';

afterEach(() => {
  cleanup();
  clearCsrfCookie();
  localStorage.clear();
  vi.unstubAllGlobals();
});

const KEY = 'made-up';
const MINE = 'GET https://api.mollulog.net/v1/me/students?*';
const NAMES = 'GET https://api.mollulog.net/v1/students?*';

const student = (id: number, name: string): Student => ({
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
});
const STUDENTS = [student(10, '아루'), student(20, '히나'), student(30, '세리카')];
const OURS: MyStudent[] = [
  {
    studentId: 10,
    spec: { star: 5, level: 80 },
    recruitedOn: '2025-03-01',
    updatedAt: '2026-12-20T00:00:00Z',
  },
  { studentId: 30, spec: { star: 3 }, updatedAt: '2026-12-20T00:00:00Z' },
];
const theirs = (studentUid: string, changes = {}) => ({
  studentUid,
  tier: 5,
  weaponTier: 0,
  ...changes,
});
const list = (students: unknown[]) => () => Response.json({ students, nextCursor: null });

type Answer = () => Response | Promise<Response>;

/** The page open on 내 학생, with the servers answering as [answers] say. */
async function openPage(answers: Record<string, Answer>) {
  setCsrfCookie('token');
  const server = fakeServer({
    'GET /api/v1/me': () => Response.json(member()),
    'GET /api/v1/signup': () => Response.json(signupStatus()),
    'GET /api/v1/students': () => Response.json({ students: STUDENTS, anyReleasedOn: false }),
    'GET /api/v1/me/students': () => Response.json({ students: OURS }),
    ...answers,
  });
  const router = createMemoryRouter(routes, { initialEntries: ['/me/students'] });
  render(<App router={router} />);
  await act(() => settle());
  return server;
}

/** The same, open on the import dialog. */
async function open(answers: Record<string, Answer>) {
  const server = await openPage(answers);
  await press('몰루로그에서 가져오기');
  return server;
}

const press = (name: string) =>
  act(async () => {
    fireEvent.click(screen.getByRole('button', { name }));
    await settle();
  });
const dialog = () => screen.getByRole('dialog', { name: '몰루로그에서 가져오기' });
const keyField = () =>
  within(dialog()).getByRole<HTMLInputElement>('textbox', { name: '몰루로그 API 키' });
async function read(key = KEY) {
  fireEvent.change(keyField(), { target: { value: key } });
  await press('불러오기');
}
const rows = () =>
  within(within(dialog()).getByRole('list', { name: '바뀌는 학생' }))
    .getAllByRole('listitem')
    .map((row) => row.textContent?.trim());

/** The list after a write: 아루 with a 전용무기, 히나 new. */
const AFTER: MyStudent[] = [
  { ...OURS[0], spec: { star: 5, weaponStar: 2, level: 90 } },
  OURS[1],
  { studentId: 20, spec: { star: 4 }, updatedAt: '2026-12-20T00:00:00Z' },
];
const puts = (server: { sent: Sent[] }) =>
  server.sent
    .filter(({ method }) => method === 'PUT')
    .map(({ body }) => (body as { students: MyStudentInput[] }).students);

const FOUND = {
  [MINE]: list([theirs('10', { level: 90 }), theirs('20'), theirs('99', { level: 999 })]),
  [NAMES]: list([{ studentUid: '99', name: '<b>새 학생</b>' }]),
};

describe('몰루로그에서 가져오기 (direction.md 67.4)', () => {
  it('shows what changes, keeps what 유지 says, and writes the rest with one PUT', async () => {
    const server = await open({
      ...FOUND,
      'PUT /api/v1/me/students': () => Response.json({ students: AFTER }),
    });
    await read();
    expect(document.activeElement?.textContent).toBe('바뀌는 학생 2명');
    expect(rows()).toEqual(['아루레벨 80 → 90 유지 아루', '히나새로 추가 유지 히나']);
    expect(dialog().querySelector('.is-cleared')).toBeNull();
    // Their text is text, not markup.
    expect(dialog().textContent).toContain('우리 사이트에 아직 없는 학생 1명: <b>새 학생</b>');
    expect(server.requests().some((each) => each.startsWith('PUT'))).toBe(false);

    fireEvent.click(screen.getByRole('checkbox', { name: '유지 히나' }));
    await press('가져오기');
    // One, with no recruitedOn: the server keeps ours.
    expect(puts(server)).toEqual([[{ studentId: 10, spec: { star: 5, level: 90 } }]]);
    // The page shows the list the write answered.
    expect(screen.getByRole('button', { name: '아루, 전용무기 ★2' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '히나, ★4' })).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.querySelector('.toast-text')?.textContent).toBe('1명을 가져왔습니다.');
    expect(document.activeElement?.textContent).toBe('몰루로그에서 가져오기');
  });

  it('sends the key to Mollulog alone, and keeps it nowhere', async () => {
    const stored = vi.spyOn(Storage.prototype, 'setItem');
    const logged = (['log', 'info', 'warn', 'error', 'debug'] as const).map((each) =>
      vi.spyOn(console, each).mockImplementation(() => {}),
    );
    const server = await open({
      ...FOUND,
      'PUT /api/v1/me/students': () => Response.json({ students: OURS }),
    });
    const field = keyField();
    expect(field.type).toBe('text');
    expect(field.autocomplete).toBe('off');
    expect(field.name).toBe('');
    expect(field.form?.getAttribute('autocomplete')).toBe('off');
    await read();
    expect(field.value).toBe('');
    expect(document.documentElement.outerHTML).not.toContain(KEY);
    await press('가져오기');
    for (const { url, headers, body } of server.sent) {
      const theirsToo = url.startsWith('https://api.mollulog.net/');
      expect(JSON.stringify([...headers]).includes(KEY)).toBe(theirsToo);
      expect(url + JSON.stringify(body)).not.toContain(KEY);
    }
    expect(JSON.stringify(stored.mock.calls)).not.toContain(KEY);
    expect(JSON.stringify(logged.map((each) => each.mock.calls))).not.toContain(KEY);
    expect(window.location.href).not.toContain(KEY);
    expect(document.cookie).not.toContain(KEY);
    vi.restoreAllMocks();
  });

  it('stops the read and drops the key when the dialog closes', async () => {
    const held = heldAnswer();
    await open({ [MINE]: held.answer });
    const field = keyField();
    await read();
    const button = within(dialog()).getByRole('button', { name: '불러오는 중…' });
    expect(isOff(button)).toBe(true);
    const signal = vi.mocked(fetch).mock.lastCall?.[1]?.signal;
    await press('취소');
    expect(signal?.aborted).toBe(true);
    expect(field.value).toBe('');
    await act(async () => {
      held.release(list([theirs('10')])());
      await settle();
    });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('says a wrong key at its field, and reads again with another', async () => {
    let status = 401;
    await open({
      [MINE]: () => (status === 200 ? FOUND[MINE]() : problem(status)),
      [NAMES]: FOUND[NAMES],
    });
    await read();
    expect(screen.getByRole('alert').textContent).toBe('키를 확인해 주세요. (HTTP 401)');
    expect(keyField().getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(keyField());
    status = 429;
    await press('불러오기');
    expect(screen.getByRole('alert').textContent).toBe(
      '몰루로그 요청이 많습니다. 1분 뒤 다시 시도해 주세요.',
    );
    expect(keyField().getAttribute('aria-invalid')).toBeNull();
    status = 200;
    await press('불러오기');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(rows()).toHaveLength(2);
  });

  it('says when nothing changes, with 닫기', async () => {
    const server = await open({ [MINE]: list([theirs('10', { level: 80 })]) });
    await read();
    expect(within(dialog()).getByText('바뀌는 학생이 없습니다.')).toBeTruthy();
    expect(within(dialog()).queryByRole('button', { name: '가져오기' })).toBeNull();
    await press('닫기');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(server.requests().some((each) => each.startsWith('PUT'))).toBe(false);
  });

  it('counts the values left empty, and folds the unknown names after three', async () => {
    await open({
      [MINE]: list([
        theirs('10', { level: 99, bond: 101 }),
        ...['91', '92', '93', '94'].map((uid) => theirs(uid)),
      ]),
      [NAMES]: list(['91', '92', '93'].map((uid) => ({ studentUid: uid, name: `새 학생${uid}` }))),
    });
    await read();
    expect(rows()).toEqual(['아루레벨 80 → 없음 유지 아루']);
    expect(dialog().querySelector('.is-cleared')?.textContent?.trim()).toBe('레벨 80 → 없음');
    expect(within(dialog()).getByText('범위를 벗어나 비운 값 2개')).toBeTruthy();
    const line = () => dialog().querySelector('.mys-import-unknown')?.textContent;
    const start = '우리 사이트에 아직 없는 학생 4명: 새 학생91, 새 학생92, 새 학생93';
    expect(line()).toBe(start);
    await press('더 보기');
    // Mollulog's own list had no name for it.
    expect(line()).toBe(`${start}, 번호 94`);
    await press('접기');
    expect(line()).toBe(start);
    // Kept: nothing of that student is emptied.
    fireEvent.click(screen.getByRole('checkbox', { name: '유지 아루' }));
    expect(within(dialog()).queryByText(/비운 값/)).toBeNull();
  });

  describe('with values typed into the table', () => {
    const type = (name: string, value: string) =>
      fireEvent.change(screen.getByRole('textbox', { name }), { target: { value } });
    const unsavedLine = '표에 저장하지 못한 값이 남은 학생 1명은 가져오지 않습니다.';

    it('leaves out a student whose row holds a wrong value, and keeps what was typed', async () => {
      localStorage.setItem(VIEW_STORAGE_KEY, 'table');
      const server = await openPage({
        ...FOUND,
        'PUT /api/v1/me/students': () => Response.json({ students: AFTER }),
      });
      type('아루 레벨', '99');
      type('아루 모집한 날 YYYY-MM-DD', '2025-04-02');
      await press('몰루로그에서 가져오기');
      await read();
      expect(rows()).toEqual(['히나새로 추가 유지 히나']);
      expect(within(dialog()).getByText(unsavedLine)).toBeTruthy();
      await press('가져오기');
      expect(puts(server).map((each) => each.map((row) => row.studentId))).toEqual([[20]]);
      const value = (name: string) => screen.getByRole<HTMLInputElement>('textbox', { name }).value;
      expect(value('아루 레벨')).toBe('99');
      expect(value('아루 모집한 날 YYYY-MM-DD')).toBe('2025-04-02');
    });

    it('leaves out a student whose row could not be saved', async () => {
      localStorage.setItem(VIEW_STORAGE_KEY, 'table');
      const server = await openPage({ ...FOUND, 'PUT /api/v1/me/students': () => problem(500) });
      type('아루 레벨', '70');
      await press('몰루로그에서 가져오기');
      expect(puts(server)).toHaveLength(1);
      await read();
      expect(rows()).toEqual(['히나새로 추가 유지 히나']);
      expect(within(dialog()).getByText(unsavedLine)).toBeTruthy();
    });

    it('holds 가져오기 while the table save is out, then compares with what it saved', async () => {
      localStorage.setItem(VIEW_STORAGE_KEY, 'table');
      const held = heldAnswer();
      const server = await openPage({ ...FOUND, 'PUT /api/v1/me/students': held.answer });
      type('아루 모집한 날 YYYY-MM-DD', '2025-04-02');
      type('아루 레벨', '70');
      await press('몰루로그에서 가져오기');
      await read();
      const go = () => within(dialog()).getByRole('button', { name: '가져오기' });
      expect(isOff(go())).toBe(true);
      await press('가져오기');
      expect(puts(server)).toHaveLength(1);
      expect(within(dialog()).queryByText(/저장하지 못한 값/)).toBeNull();
      const saved = { ...OURS[0], spec: { star: 5, level: 70 }, recruitedOn: '2025-04-02' };
      await act(async () => {
        held.release(Response.json({ students: [saved, OURS[1]] }));
        await settle();
      });
      expect(isOff(go())).toBe(false);
      expect(rows()[0]).toBe('아루레벨 70 → 90 유지 아루');
    });
  });

  it('keeps the filter open while a card is being added, and opens once it is done', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query === '(width < 40rem)',
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    const held = heldAnswer();
    await openPage({ 'POST /api/v1/me/students/add': held.answer });
    await press('히나, 미보유, 눌러서 보유로 추가');
    await press('필터 및 정렬');
    await press('몰루로그에서 가져오기');
    expect(screen.getByRole('dialog', { name: '필터 및 정렬' })).toBeTruthy();
    await act(async () => {
      held.release(problem(500));
      await settle();
    });
    await press('몰루로그에서 가져오기');
    expect(dialog()).toBeTruthy();
    expect(screen.queryByRole('dialog', { name: '필터 및 정렬' })).toBeNull();
  });

  it('names the import in the line of an empty list (67.1)', async () => {
    await openPage({ 'GET /api/v1/me/students': () => Response.json({ students: [] }) });
    expect(
      screen.getByText(
        '아직 보유한 학생이 없습니다. 흑백 학생을 눌러 추가하거나 몰루로그에서 가져올 수 있습니다.',
      ),
    ).toBeTruthy();
  });

  it('writes nothing when every student is kept, and says so', async () => {
    const server = await open(FOUND);
    await read();
    for (const box of screen.getAllByRole('checkbox')) fireEvent.click(box);
    await press('가져오기');
    expect(screen.getByRole('alert').textContent).toBe(
      '모든 학생을 유지로 두어 가져올 학생이 없습니다.',
    );
    expect(server.requests().some((each) => each.startsWith('PUT'))).toBe(false);
  });

  it('stays open while the write is out, and keeps the preview when it fails', async () => {
    const held = heldAnswer();
    await open({ ...FOUND, 'PUT /api/v1/me/students': held.answer });
    await read();
    await press('가져오기');
    await press('취소');
    expect(isOff(within(dialog()).getByRole('button', { name: '가져오는 중…' }))).toBe(true);
    await act(async () => {
      held.release(problem(500));
      await settle();
    });
    expect(screen.getByRole('alert').textContent).toBe(
      '가져오지 못했습니다. 잠시 뒤 다시 시도해 주세요. (HTTP 500)',
    );
    expect(rows()).toHaveLength(2);
    await press('취소');
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
