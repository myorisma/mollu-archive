import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App, routes } from '../App';
import type { MyStudent, Student } from '../api';
import { ROW_SAVE_DELAY_MS } from '../components/mystudents/StudentsTable';
import {
  clearCsrfCookie,
  fakeServer,
  member,
  notLoggedIn,
  type Sent,
  setCsrfCookie,
  settle,
  signupStatus,
} from '../testing/fakeServer';
import { VIEW_STORAGE_KEY } from './MyStudentsPage';

afterEach(() => {
  cleanup();
  clearCsrfCookie();
  localStorage.clear();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function student(id: number, name: string, changes: Partial<Student> = {}): Student {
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
    ...changes,
  };
}

const STUDENTS = [
  student(10, '아루'),
  student(20, '히나', { role: 'special' }),
  student(30, '세리카'),
];

const owned = (studentId: number, changes: Partial<MyStudent> = {}): MyStudent => ({
  studentId,
  spec: {},
  updatedAt: '2026-12-20T00:00:00Z',
  ...changes,
});

type Answer = (request: Sent) => Response | Promise<Response>;

function serve(mine: MyStudent[], answers: Record<string, Answer> = {}) {
  setCsrfCookie('token');
  return fakeServer({
    'GET /api/v1/me': () => Response.json(member()),
    'GET /api/v1/signup': () => Response.json(signupStatus()),
    'GET /api/v1/students': () => Response.json({ students: STUDENTS, anyReleasedOn: false }),
    'GET /api/v1/me/students': () => Response.json({ students: mine }),
    ...answers,
  });
}

async function open() {
  const router = createMemoryRouter(routes, { initialEntries: ['/me/students'] });
  render(<App router={router} />);
  await screen.findByRole('heading', { level: 1, name: '내 학생' });
  await act(() => settle());
  return router;
}

const click = async (element: HTMLElement) => {
  await act(async () => {
    fireEvent.click(element);
    await settle();
  });
};

/** A server answer that waits until the test lets it go. */
function deferred() {
  let resolve: (response: Response) => void = () => {};
  const promise = new Promise<Response>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

/** Timers and promises move on together under fake timers. */
const tick = (ms = 0) => act(() => vi.advanceTimersByTimeAsync(ms));

/** The PUT bodies' rows sent so far. */
const puts = (server: { sent: Sent[] }) =>
  server.sent
    .filter((request) => request.method === 'PUT')
    .map((request) => (request.body as { students: MyStudent[] }).students);

const grid = () => screen.getByRole('list', { name: '학생 목록' });
const cardNames = () =>
  within(grid())
    .getAllByRole('button')
    .map((button) => button.textContent);

describe('내 학생 (direction.md 67)', () => {
  it('sends a guest home with the login notice', async () => {
    fakeServer({
      'GET /api/v1/me': notLoggedIn,
      'GET /api/v1/signup': () => Response.json(signupStatus()),
    });
    const router = createMemoryRouter(routes, { initialEntries: ['/me/students'] });
    render(<App router={router} />);
    await act(() => settle());
    expect(router.state.location.pathname).toBe('/');
  });

  it('lists every student, owned first, the rest grey, by name while no 출시일 exists', async () => {
    serve([owned(30, { spec: { star: 4 } })]);
    await open();
    expect(cardNames()).toEqual([
      '세리카, ★4',
      '아루, 미보유, 눌러서 보유로 추가',
      '히나, 미보유, 눌러서 보유로 추가',
    ]);
    expect(screen.getByText('3명').parentElement?.textContent).toBe(
      '3명 보유 1 · 미보유 2 · 이름순',
    );
    expect(screen.getByRole('button', { name: '이름순' }).getAttribute('aria-pressed')).toBe(
      'true',
    );
    expect(screen.getByRole('link', { name: '내 학생' }).getAttribute('aria-current')).toBe('page');
  });

  it('filters live and says when nothing matches, with 필터 초기화', async () => {
    serve([owned(30)]);
    await open();
    await click(screen.getByRole('button', { name: 'SPECIAL 스페셜' }));
    expect(cardNames()).toEqual(['히나, 미보유, 눌러서 보유로 추가']);
    await click(screen.getByRole('button', { name: '보유' }));
    expect(screen.getByText('조건에 맞는 학생이 없습니다.')).toBeTruthy();
    await click(screen.getByRole('button', { name: '필터 초기화' }));
    expect(cardNames()).toHaveLength(3);
  });

  it('adds a grey card at its initial grade and opens its edit; 추가 취소 takes it out', async () => {
    const server = serve([], {
      'POST /api/v1/me/students/add': () =>
        Response.json({ students: [owned(10, { spec: { star: 2 }, recruitedOn: '2026-12-20' })] }),
      'DELETE /api/v1/me/students/10': () => new Response(null, { status: 204 }),
    });
    await open();
    expect(
      screen.getByText('아직 보유한 학생이 없습니다. 흑백 학생을 눌러 추가할 수 있습니다.'),
    ).toBeTruthy();
    await click(screen.getByRole('button', { name: '아루, 미보유, 눌러서 보유로 추가' }));
    const add = server.sent.find((request) => request.method === 'POST');
    // No star: the server takes each student's initial grade, and today for 모집한 날.
    expect(add?.body).toEqual({ studentIds: [10] });
    const dialog = screen.getByRole('dialog', { name: '아루' });
    expect(within(dialog).getByRole('textbox', { name: '모집한 날' })).toHaveProperty(
      'value',
      '2026-12-20',
    );
    expect(screen.getAllByRole('button', { name: '아루, ★2' })).toHaveLength(1);
    await click(within(dialog).getByRole('button', { name: '추가 취소' }));
    expect(server.requests()).toContain('DELETE /api/v1/me/students/10');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('button', { name: '아루, 미보유, 눌러서 보유로 추가' })).toBeTruthy();
  });

  it('saves the edit dialog with one PUT, and checks 모집한 날 first', async () => {
    const server = serve([owned(10, { spec: { star: 5, level: 80 } })], {
      'PUT /api/v1/me/students': (request) => {
        const [sent] = (request.body as { students: MyStudent[] }).students;
        return Response.json({ students: [owned(10, sent)] });
      },
    });
    await open();
    await click(screen.getByRole('button', { name: '아루, ★5' }));
    const dialog = screen.getByRole('dialog', { name: '아루' });
    expect(within(dialog).getByRole('button', { name: '내 학생에서 빼기' })).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: '저장' }).className).toContain('ig-final');
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Lv 레벨' }), {
      target: { value: '90' },
    });
    const date = within(dialog).getByRole('textbox', { name: '모집한 날' });
    fireEvent.change(date, { target: { value: '2025-13-01' } });
    await click(within(dialog).getByRole('button', { name: '저장' }));
    expect(within(dialog).getByText('날짜를 YYYY-MM-DD로 입력해 주세요.')).toBeTruthy();
    expect(server.requests()).not.toContain('PUT /api/v1/me/students');

    fireEvent.change(date, { target: { value: '2025-03-01' } });
    await click(within(dialog).getByRole('button', { name: '저장' }));
    const put = server.sent.find((request) => request.method === 'PUT');
    expect(put?.body).toEqual({
      students: [{ studentId: 10, spec: { star: 5, level: 90 }, recruitedOn: '2025-03-01' }],
    });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('saves the changed table rows together in one PUT after focus leaves a row', async () => {
    localStorage.setItem(VIEW_STORAGE_KEY, 'table');
    const server = serve([owned(10, { spec: { star: 5 } }), owned(30, { spec: { star: 3 } })], {
      'PUT /api/v1/me/students': (request) =>
        Response.json({ students: (request.body as { students: MyStudent[] }).students }),
    });
    await open();
    expect(screen.getByRole('button', { name: '자세히' }).getAttribute('aria-pressed')).toBe(
      'true',
    );
    // The 표 view has no 보유 group, and only owned rows.
    expect(screen.queryByRole('group', { name: '보유' })).toBeNull();
    expect(screen.getByText('2명').parentElement?.textContent).toBe('2명 보유 학생 · 이름순');

    vi.useFakeTimers();
    const aruLevel = screen.getByRole('textbox', { name: '아루 레벨' });
    const serikaLevel = screen.getByRole('textbox', { name: '세리카 레벨' });
    fireEvent.change(aruLevel, { target: { value: '90' } });
    fireEvent.focusOut(aruLevel, { relatedTarget: serikaLevel });
    fireEvent.change(serikaLevel, { target: { value: '70' } });
    fireEvent.focusOut(serikaLevel, { relatedTarget: document.body });
    expect(server.requests()).not.toContain('PUT /api/v1/me/students');
    await act(async () => {
      vi.advanceTimersByTime(ROW_SAVE_DELAY_MS);
    });
    vi.useRealTimers();
    await act(() => settle());
    const puts = server.sent.filter((request) => request.method === 'PUT');
    expect(puts).toHaveLength(1);
    expect(puts[0].body).toEqual({
      students: [
        { studentId: 10, spec: { star: 5, level: 90 }, recruitedOn: null },
        { studentId: 30, spec: { star: 3, level: 70 }, recruitedOn: null },
      ],
    });
    expect(screen.getAllByText('저장했습니다.').length).toBeGreaterThan(0);
  });

  it('opens no other card while a grey card is being added', async () => {
    const add = deferred();
    serve([owned(30, { spec: { star: 3 } })], {
      'POST /api/v1/me/students/add': () => add.promise,
    });
    await open();
    await click(screen.getByRole('button', { name: '아루, 미보유, 눌러서 보유로 추가' }));
    await click(screen.getByRole('button', { name: '세리카, ★3' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    await act(async () => {
      add.resolve(
        Response.json({
          students: [owned(30, { spec: { star: 3 } }), owned(10, { spec: { star: 2 } })],
        }),
      );
      await settle();
    });
    const dialog = screen.getByRole('dialog', { name: '아루' });
    expect(within(dialog).getByRole('button', { name: '추가 취소' })).toBeTruthy();
  });

  it('saves a table row typed into again while its first save is out', async () => {
    localStorage.setItem(VIEW_STORAGE_KEY, 'table');
    const first = deferred();
    let calls = 0;
    const server = serve([owned(10, { spec: { star: 5 } })], {
      'PUT /api/v1/me/students': (request) => {
        calls += 1;
        const body = Response.json({
          students: (request.body as { students: MyStudent[] }).students,
        });
        if (calls > 1) return body;
        return first.promise;
      },
    });
    await open();
    vi.useFakeTimers();
    const level = screen.getByRole('textbox', { name: '아루 레벨' });
    fireEvent.change(level, { target: { value: '90' } });
    fireEvent.focusOut(level, { relatedTarget: document.body });
    await tick(ROW_SAVE_DELAY_MS);
    fireEvent.change(level, { target: { value: '85' } });
    fireEvent.focusOut(level, { relatedTarget: document.body });
    await tick(ROW_SAVE_DELAY_MS);
    first.resolve(Response.json({ students: [owned(10, { spec: { star: 5, level: 90 } })] }));
    await tick();
    await tick(ROW_SAVE_DELAY_MS);
    expect(puts(server).map((rows) => rows[0].spec.level)).toEqual([90, 85]);
  });

  it('sends a row typed into again at once when the view changes while its first save is out', async () => {
    localStorage.setItem(VIEW_STORAGE_KEY, 'table');
    const first = deferred();
    let calls = 0;
    const server = serve([owned(10, { spec: { star: 5 } })], {
      'PUT /api/v1/me/students': (request) => {
        calls += 1;
        return calls === 1
          ? first.promise
          : Response.json({ students: (request.body as { students: MyStudent[] }).students });
      },
    });
    await open();
    vi.useFakeTimers();
    const level = screen.getByRole('textbox', { name: '아루 레벨' });
    fireEvent.change(level, { target: { value: '90' } });
    fireEvent.focusOut(level, { relatedTarget: document.body });
    await tick(ROW_SAVE_DELAY_MS);
    fireEvent.change(level, { target: { value: '85' } });
    fireEvent.click(screen.getByRole('button', { name: '간략히' }));
    first.resolve(Response.json({ students: [owned(10, { spec: { star: 5, level: 90 } })] }));
    await tick();
    expect(puts(server).map((rows) => rows[0].spec.level)).toEqual([90, 85]);
  });

  it('says a table row with a wrong value was not saved when the view changes', async () => {
    localStorage.setItem(VIEW_STORAGE_KEY, 'table');
    const server = serve([owned(10, { spec: { star: 5 } })]);
    await open();
    fireEvent.change(screen.getByRole('textbox', { name: '아루 레벨' }), {
      target: { value: '999' },
    });
    await click(screen.getByRole('button', { name: '간략히' }));
    expect(server.requests()).not.toContain('PUT /api/v1/me/students');
    expect(screen.getAllByText('값을 고칠 학생 1명은 저장하지 못했습니다.').length).toBeGreaterThan(
      0,
    );
  });

  it('holds card presses until the table saves on leaving', async () => {
    localStorage.setItem(VIEW_STORAGE_KEY, 'table');
    const put = deferred();
    serve([owned(10, { spec: { star: 5 } })], {
      'PUT /api/v1/me/students': () => put.promise,
    });
    await open();
    fireEvent.change(screen.getByRole('textbox', { name: '아루 레벨' }), {
      target: { value: '90' },
    });
    await click(screen.getByRole('button', { name: '간략히' }));
    await click(screen.getByRole('button', { name: '아루, ★5' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    await act(async () => {
      put.resolve(Response.json({ students: [owned(10, { spec: { star: 5, level: 90 } })] }));
      await settle();
    });
    await click(screen.getByRole('button', { name: '아루, ★5' }));
    const dialog = screen.getByRole('dialog', { name: '아루' });
    expect(within(dialog).getByRole('textbox', { name: 'Lv 레벨' })).toHaveProperty('value', '90');
  });
});
