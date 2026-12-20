import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App, routes } from '../../App';
import type { MyStudent, MyStudentInput, Student } from '../../api';
import {
  clearCsrfCookie,
  fakeServer,
  heldAnswer,
  isOff,
  member,
  problem,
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

/** The page open on the import dialog, with Mollulog answering as [answers] say. */
async function open(answers: Record<string, Answer>) {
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

const FOUND = {
  [MINE]: list([theirs('10', { level: 90 }), theirs('20'), theirs('99', { level: 999 })]),
  [NAMES]: list([{ studentUid: '99', name: '<b>새 학생</b>' }]),
};

describe('몰루로그에서 가져오기 (direction.md 67.4)', () => {
  it('shows what changes, keeps what 유지 says, and writes the rest with one PUT', async () => {
    const server = await open({
      ...FOUND,
      'PUT /api/v1/me/students': () => Response.json({ students: OURS }),
    });
    await read();
    expect(document.activeElement?.textContent).toBe('바뀌는 학생 2명');
    expect(rows()).toEqual(['아루레벨 80 → 90 유지 아루', '히나새로 추가 유지 히나']);
    // Their text is text, not markup.
    expect(dialog().textContent).toContain('우리 사이트에 아직 없는 학생 1명: <b>새 학생</b>');
    expect(server.requests().some((each) => each.startsWith('PUT'))).toBe(false);

    fireEvent.click(screen.getByRole('checkbox', { name: '유지 히나' }));
    await press('가져오기');
    const puts = server.sent.filter(({ method }) => method === 'PUT');
    expect(puts).toHaveLength(1);
    // No recruitedOn: the server keeps ours.
    expect((puts[0].body as { students: MyStudentInput[] }).students).toEqual([
      { studentId: 10, spec: { star: 5, level: 90 } },
    ]);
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
    expect(within(dialog()).getByText('범위를 벗어나 비운 값 2개')).toBeTruthy();
    const line = () => dialog().querySelector('.mys-import-unknown')?.textContent;
    const start = '우리 사이트에 아직 없는 학생 4명: 새 학생91, 새 학생92, 새 학생93';
    expect(line()).toBe(start);
    await press('더 보기');
    // Mollulog's own list had no name for it.
    expect(line()).toBe(`${start}, 번호 94`);
    await press('접기');
    expect(line()).toBe(start);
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
