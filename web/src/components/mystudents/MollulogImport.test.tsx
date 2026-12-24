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

const faces = () =>
  within(within(dialog()).getByRole('list', { name: '새로 추가' }))
    .getAllByRole('listitem')
    .map((face) => face.textContent?.trim());
const box = (name: string) => within(dialog()).getByRole<HTMLInputElement>('checkbox', { name });
const go = () => within(dialog()).getByRole('button', { name: /가져오기$|가져올 학생 없음/ });

describe('몰루로그에서 가져오기 (direction.md 67.4, 93)', () => {
  it('shows what changes, every box ticked, and writes the ticked with one PUT', async () => {
    const server = await open({
      ...FOUND,
      'PUT /api/v1/me/students': () => Response.json({ students: AFTER }),
    });
    await read();
    expect(document.activeElement?.textContent).toBe('1 바뀌는 학생1 새로 추가1 건너뜀');
    expect(rows()).toEqual(['아루 가져오기레벨 80 → 90 ▲오름']);
    expect(faces()).toEqual(['히나 가져오기']);
    expect(
      within(dialog())
        .getAllByRole('checkbox')
        .every((each) => (each as HTMLInputElement).checked),
    ).toBe(true);
    // No lower value: no switch.
    expect(within(dialog()).queryByRole('checkbox', { name: /낮아지는 값/ })).toBeNull();
    // Their text is text, not markup.
    expect(dialog().textContent).toContain('<b>새 학생</b>');
    expect(server.requests().some((each) => each.startsWith('PUT'))).toBe(false);
    expect(go().textContent).toBe('2명 가져오기');

    fireEvent.click(box('히나 가져오기'));
    expect(go().textContent).toBe('1명 가져오기');
    await press('1명 가져오기');
    // One, with no recruitedOn: the server keeps ours.
    expect(puts(server)).toEqual([[{ studentId: 10, spec: { star: 5, level: 90 } }]]);
    // The page shows the list the write answered.
    expect(screen.getByRole('button', { name: '아루, 전무 ★2' })).toBeTruthy();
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
    await press('2명 가져오기');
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
    expect(rows()).toHaveLength(1);
  });

  it('says when nothing changes, with 닫기', async () => {
    const server = await open({ [MINE]: list([theirs('10', { level: 80 })]) });
    await read();
    expect(within(dialog()).getByText('바뀌는 학생이 없습니다.')).toBeTruthy();
    expect(within(dialog()).queryByRole('button', { name: /가져오기/ })).toBeNull();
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
    // On, ours stays where theirs does not fit: no row is left. Off, it is emptied.
    expect(within(dialog()).queryByRole('list', { name: '바뀌는 학생' })).toBeNull();
    fireEvent.click(box('낮아지는 값은 지금 값 유지'));
    // 「—」 for the eye, 「없음」 for the ear, and the 비움 tag.
    expect(rows()).toEqual(['아루 가져오기레벨 80 → —없음 비움']);
    const empties = '값 1개는 비워 두고 가져옵니다(위 목록의 「비움」).';
    expect(within(dialog()).getByText(empties)).toBeTruthy();
    const line = () => dialog().querySelector('.mys-import-unknown')?.textContent;
    const start = '우리 사이트에 아직 없는 학생 4명새 학생91, 새 학생92, 새 학생93';
    expect(line()).toBe(start);
    expect(document.activeElement?.textContent).toBe('1 바뀌는 학생0 새로 추가4 건너뜀');
    await press('더 보기');
    // Mollulog's own list had no name for it.
    expect(line()).toBe(`${start}, 번호 94`);
    await press('접기');
    expect(line()).toBe(start);
    // Not imported: nothing of that student is emptied.
    fireEvent.click(box('아루 가져오기'));
    expect(within(dialog()).queryByText(/비워 두고/)).toBeNull();
  });

  it('keeps and writes our equipment over Mollulog 0 in its first slot, the switch on', async () => {
    const mine = [{ ...OURS[0], spec: { star: 5, level: 80, equipmentTiers: [10, 10, 10] } }];
    const server = await open({
      'GET /api/v1/me/students': () => Response.json({ students: mine }),
      [MINE]: list([theirs('10', { level: 90, equip1: 0, equip2: 10, equip3: 10 })]),
      'PUT /api/v1/me/students': () => Response.json({ students: mine }),
    });
    await read();
    expect(within(dialog()).queryByText('비움')).toBeNull();
    expect(within(dialog()).queryByText(/비워 두고/)).toBeNull();
    await press('1명 가져오기');
    expect(puts(server)).toEqual([
      [{ studentId: 10, spec: { star: 5, level: 90, equipmentTiers: [10, 10, 10] } }],
    ]);
  });

  it('empties none of our equipment for a lower level and Mollulog 0, the switch on', async () => {
    const mine = [{ ...OURS[0], spec: { star: 5, level: 90, equipmentTiers: [10, 10, 10] } }];
    const server = await open({
      'GET /api/v1/me/students': () => Response.json({ students: mine }),
      [MINE]: list([theirs('10', { level: 85, equip1: 0, equip2: 10, equip3: 10 })]),
    });
    await read();
    expect(within(dialog()).queryByText('비움')).toBeNull();
    expect(within(dialog()).getByText('바뀌는 학생이 없습니다.')).toBeTruthy();
    expect(server.requests().some((each) => each.startsWith('PUT'))).toBe(false);
  });

  it('counts the values a new face leaves empty, while it is ticked', async () => {
    await open({ [MINE]: list([theirs('20', { level: 95 })]) });
    await read();
    const empties = '값 1개는 비워 두고 가져옵니다(위 목록의 「비움」).';
    expect(within(dialog()).getByText(empties)).toBeTruthy();
    fireEvent.click(box('히나 가져오기'));
    expect(within(dialog()).queryByText(/비워 두고/)).toBeNull();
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
      expect(within(dialog()).queryByRole('list', { name: '바뀌는 학생' })).toBeNull();
      expect(faces()).toEqual(['히나 가져오기']);
      expect(within(dialog()).getByText(unsavedLine)).toBeTruthy();
      await press('1명 가져오기');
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
      expect(faces()).toEqual(['히나 가져오기']);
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
      expect(isOff(go())).toBe(true);
      fireEvent.click(go());
      await act(() => settle());
      expect(puts(server)).toHaveLength(1);
      expect(within(dialog()).queryByText(/저장하지 못한 값/)).toBeNull();
      const saved = { ...OURS[0], spec: { star: 5, level: 70 }, recruitedOn: '2025-04-02' };
      await act(async () => {
        held.release(Response.json({ students: [saved, OURS[1]] }));
        await settle();
      });
      expect(isOff(go())).toBe(false);
      expect(rows()[0]).toBe('아루 가져오기레벨 70 → 90 ▲오름');
      expect(go().textContent).toBe('2명 가져오기');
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

  it('counts by the boxes and 「모두」, and writes nothing with none ticked (93.6, 93.7)', async () => {
    const server = await open({
      [MINE]: list([theirs('10', { level: 90 }), theirs('30', { level: 50 }), theirs('20')]),
    });
    await read();
    expect(go().textContent).toBe('3명 가져오기');
    const all = box('바뀌는 학생 모두');
    fireEvent.click(box('세리카 가져오기'));
    expect(go().textContent).toBe('2명 가져오기');
    // Some ticked: mixed, and a press ticks all.
    expect(all.indeterminate).toBe(true);
    expect(all.checked).toBe(false);
    fireEvent.click(all);
    expect([all.checked, all.indeterminate, box('세리카 가져오기').checked]).toEqual([
      true,
      false,
      true,
    ]);
    fireEvent.click(all);
    fireEvent.click(box('새로 추가 모두'));
    expect(go().textContent).toBe('가져올 학생 없음');
    expect(isOff(go())).toBe(true);
    fireEvent.click(go());
    await act(() => settle());
    expect(server.requests().some((each) => each.startsWith('PUT'))).toBe(false);
    fireEvent.click(box('히나 가져오기'));
    expect(go().textContent).toBe('1명 가져오기');
    expect(box('새로 추가 모두').checked).toBe(true);
  });

  describe('낮아지는 값은 지금 값 유지 (93.5)', () => {
    // 아루: 레벨 80 → 70 only; 세리카: up; 히나: new.
    const LOWER = {
      [MINE]: list([
        theirs('10', { level: 70 }),
        theirs('30', { tier: 3, level: 50 }),
        theirs('20'),
      ]),
    };
    const switchBox = () => box('낮아지는 값은 지금 값 유지');

    it('leaves out a lower-only student while on, and brings it back ticked when off', async () => {
      await open(LOWER);
      await read();
      expect(switchBox().checked).toBe(true);
      expect(switchBox().getAttribute('aria-describedby')).toBeTruthy();
      const note = () =>
        document.getElementById(switchBox().getAttribute('aria-describedby') ?? '')?.textContent;
      expect(note()).toBe(
        '1명의 값 1개가 몰루로그 쪽이 더 낮습니다. 낮아지는 값만 있는 1명은 그대로 둡니다.',
      );
      expect(rows()).toEqual(['세리카 가져오기레벨 —없음 → 50 ▲오름']);
      expect(go().textContent).toBe('2명 가져오기');

      fireEvent.click(box('세리카 가져오기'));
      switchBox().focus();
      fireEvent.click(switchBox());
      expect(note()).toBe('1명의 값 1개가 몰루로그 쪽이 더 낮습니다.');
      expect(rows()).toEqual([
        '세리카 가져오기레벨 —없음 → 50 ▲오름',
        '아루 가져오기레벨 80 → 70 ▼내림',
      ]);
      expect(document.activeElement).toBe(switchBox());
      // 아루 comes back ticked; 세리카's untick is remembered.
      expect([box('아루 가져오기').checked, box('세리카 가져오기').checked]).toEqual([true, false]);
      expect(go().textContent).toBe('2명 가져오기');
      expect(dialog().querySelector('.mys-import-tiles')?.textContent).toBe(
        '2 바뀌는 학생1 새로 추가0 건너뜀',
      );
    });

    it('writes ours for a kept value in a row that stays', async () => {
      const server = await open({
        [MINE]: list([theirs('10', { level: 70, skillEx: 5 })]),
        'PUT /api/v1/me/students': () => Response.json({ students: OURS }),
      });
      await read();
      expect(rows()).toEqual(['아루 가져오기레벨 80 → 70, 지금 값 유지EX —없음 → 5 ▲오름']);
      expect(dialog().querySelector('s')?.textContent).toBe('70');
      await press('1명 가져오기');
      expect(puts(server)).toEqual([
        [{ studentId: 10, spec: { star: 5, level: 80, skills: { ex: 5 } } }],
      ]);
    });
  });

  it('stays open while the write is out, and keeps the preview when it fails', async () => {
    const held = heldAnswer();
    await open({ ...FOUND, 'PUT /api/v1/me/students': held.answer });
    await read();
    await press('2명 가져오기');
    await press('취소');
    expect(isOff(within(dialog()).getByRole('button', { name: '가져오는 중…' }))).toBe(true);
    await act(async () => {
      held.release(problem(500));
      await settle();
    });
    expect(screen.getByRole('alert').textContent).toBe(
      '가져오지 못했습니다. 잠시 뒤 다시 시도해 주세요. (HTTP 500)',
    );
    expect(rows()).toHaveLength(1);
    await press('취소');
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
