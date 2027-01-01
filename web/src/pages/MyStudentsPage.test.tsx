import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App, routes } from '../App';
import type { MyStudent, Student } from '../api';
import { ROW_SAVE_DELAY_MS } from '../components/mystudents/tableEdits';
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
import { forgetEntryState } from '../useScrollPlace';
import { VIEW_STORAGE_KEY } from './MyStudentsPage';

afterEach(() => {
  cleanup();
  forgetEntryState();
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

/** Opens the popup's 「더 보기」 rows (84.5), when they are shut. */
async function more(dialog: HTMLElement) {
  const toggle = within(dialog).getByRole('button', { name: /더 보기|접기/ });
  if (toggle.getAttribute('aria-expanded') === 'false') await click(toggle);
}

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

  it("has no lead, and 학생부's groups after 보유 with the four dropdowns (direction.md 84)", async () => {
    serve([owned(30)]);
    await open();
    expect(document.querySelector('.mys-lead')).toBeNull();
    expect(document.querySelector('h1 + .mys-body .mys-count')).not.toBeNull();
    const panel = screen.getByRole('region', { name: '필터 및 정렬' });
    expect([...panel.querySelectorAll('legend')].map((legend) => legend.textContent)).toEqual([
      '보기 방식',
      '정렬',
      '보유',
      '모집 유형',
      '클래스',
      '공격 타입',
      '방어 타입',
      '지형 적성',
    ]);
    for (const name of ['학교', '포지션', '역할', '무기 종류'])
      expect(within(panel).getByRole('combobox', { name })).toBeTruthy();
    for (const name of ['최신순', '이름순', '★순 성급순', '모집순'])
      expect(within(panel).getByRole('button', { name })).toBeTruthy();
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

  it('comes back from a student where it was: its filter, its order and its scroll place (68.4)', async () => {
    serve([owned(30)]);
    const router = await open();
    await click(screen.getByRole('button', { name: 'SPECIAL 스페셜' }));
    await click(screen.getByRole('button', { name: '이름순' }));
    const to = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    Object.defineProperty(window, 'scrollY', { configurable: true, value: 900 });
    window.dispatchEvent(new Event('scroll'));
    await act(() => router.navigate('/students/20'));
    await act(() => router.navigate(-1));
    await screen.findByRole('heading', { level: 1, name: '내 학생' });
    await act(() => settle());
    expect(cardNames()).toEqual(['히나, 미보유, 눌러서 보유로 추가']);
    expect(screen.getByRole('button', { name: '이름순' }).getAttribute('aria-pressed')).toBe(
      'true',
    );
    expect(to).toHaveBeenCalledWith(0, 900);
    Object.defineProperty(window, 'scrollY', { configurable: true, value: 0 });
  });

  it('adds a grey card at its initial grade and opens its popup; 빼기 there undoes it at once', async () => {
    const server = serve([], {
      'POST /api/v1/me/students/add': () =>
        Response.json({ students: [owned(10, { spec: { star: 2 }, recruitedOn: '2026-12-20' })] }),
      'POST /api/v1/me/students/remove': () => Response.json({ students: [] }),
    });
    await open();
    expect(
      screen.getByText(
        '아직 보유한 학생이 없습니다. 흑백 학생을 눌러 추가하거나 몰루로그에서 가져올 수 있습니다.',
      ),
    ).toBeTruthy();
    await click(screen.getByRole('button', { name: '아루, 미보유, 눌러서 보유로 추가' }));
    const add = server.sent.find((request) => request.method === 'POST');
    // No star: the server takes each student's initial grade, and today for 모집한 날.
    expect(add?.body).toEqual({ studentIds: [10] });
    const dialog = screen.getByRole('dialog', { name: '아루' });
    expect(within(dialog).getByText('보유로 추가했습니다')).toBeTruthy();
    // The base grade on the stars.
    expect(
      within(within(dialog).getByRole('radiogroup', { name: '성급' })).getByRole('radio', {
        checked: true,
      }),
    ).toHaveProperty('ariaLabel', '2성');
    await more(dialog);
    expect(within(dialog).getByRole('textbox', { name: '모집한 날' })).toHaveProperty(
      'value',
      '2026-12-20',
    );
    expect(screen.getAllByRole('button', { name: '아루, ★2' })).toHaveLength(1);
    await click(within(dialog).getByRole('button', { name: '내 학생에서 빼기' }));
    // Nothing was written yet: no confirm.
    expect(server.sent.find((request) => request.url.endsWith('/remove'))?.body).toEqual({
      studentIds: [10],
    });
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
    // The head name has its title at every length, so a cut one stays readable.
    expect(dialog.querySelector('.mys-pop-name')?.getAttribute('title')).toBe('아루');
    expect(within(dialog).getByRole('button', { name: '저장' }).className).toContain('ig-final');
    await more(dialog);
    fireEvent.change(within(dialog).getByRole('textbox', { name: '레벨' }), {
      target: { value: '90' },
    });
    const date = within(dialog).getByRole('textbox', { name: '모집한 날' });
    fireEvent.change(date, { target: { value: '2025-13-01' } });
    // Folded again: the wrong row opens it (84.5).
    await click(within(dialog).getByRole('button', { name: '접기' }));
    await click(within(dialog).getByRole('button', { name: '저장' }));
    expect(within(dialog).getByText('날짜를 YYYY-MM-DD로 입력해 주세요.')).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: '접기' }).getAttribute('aria-expanded')).toBe(
      'true',
    );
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
    expect(within(dialog).getByRole('button', { name: '내 학생에서 빼기' })).toBeTruthy();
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
    await more(dialog);
    expect(within(dialog).getByRole('textbox', { name: '레벨' })).toHaveProperty('value', '90');
  });

  it('keeps the typed values when the table comes back while its leaving save is out', async () => {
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
    fireEvent.change(screen.getByRole('textbox', { name: '아루 레벨' }), {
      target: { value: '90' },
    });
    await click(screen.getByRole('button', { name: '간략히' }));
    await click(screen.getByRole('button', { name: '자세히' }));
    fireEvent.change(screen.getByRole('textbox', { name: '아루 인연 랭크' }), {
      target: { value: '20' },
    });
    await act(async () => {
      first.resolve(Response.json({ students: [owned(10, { spec: { star: 5, level: 90 } })] }));
      await settle();
    });
    await click(screen.getByRole('button', { name: '간략히' }));
    expect(puts(server).at(-1)?.[0].spec).toEqual({ star: 5, level: 90, bondRank: 20 });
  });

  it('holds a reload while a typed value waits, and lets it go once saved', async () => {
    localStorage.setItem(VIEW_STORAGE_KEY, 'table');
    serve([owned(10, { spec: { star: 5 } })], {
      'PUT /api/v1/me/students': (request) =>
        Response.json({ students: (request.body as { students: MyStudent[] }).students }),
    });
    await open();
    const held = () => !window.dispatchEvent(new Event('beforeunload', { cancelable: true }));
    expect(held()).toBe(false);
    fireEvent.change(screen.getByRole('textbox', { name: '아루 레벨' }), {
      target: { value: '90' },
    });
    expect(held()).toBe(true);
    // Asked, it saves at once.
    await act(() => settle());
    expect(held()).toBe(false);
  });

  it('saves what waits before a logout, and on a move to another screen', async () => {
    localStorage.setItem(VIEW_STORAGE_KEY, 'table');
    const answers = {
      'PUT /api/v1/me/students': (request: Sent) =>
        Response.json({ students: (request.body as { students: MyStudent[] }).students }),
    };
    const server = serve([owned(10, { spec: { star: 5 } })], {
      ...answers,
      'POST /logout': () => new Response(null, { status: 204 }),
    });
    const router = await open();
    fireEvent.change(screen.getByRole('textbox', { name: '아루 레벨' }), {
      target: { value: '90' },
    });
    await click(screen.getAllByRole('button', { name: '로그아웃' })[0]);
    const order = server.requests().filter((each) => /^(PUT|POST)/.test(each));
    expect(order).toEqual(['PUT /api/v1/me/students', 'POST /logout']);
    cleanup();

    const moved = serve([owned(10, { spec: { star: 5 } })], answers);
    const next = await open();
    fireEvent.change(screen.getByRole('textbox', { name: '아루 레벨' }), {
      target: { value: '80' },
    });
    await act(async () => {
      await next.navigate('/me');
      await settle();
    });
    expect(puts(moved).map((rows) => rows[0].spec.level)).toEqual([80]);
    expect(router).not.toBe(next);
  });

  it('keeps a stored 전무 레벨 without 전무 ★ when only another value changes (84.5)', async () => {
    const server = serve([owned(10, { spec: { star: 5, weaponLevel: 30, bondRank: 10 } })], {
      'PUT /api/v1/me/students': (request) =>
        Response.json({ students: (request.body as { students: MyStudent[] }).students }),
    });
    await open();
    await click(screen.getByRole('button', { name: '아루, ★5' }));
    const dialog = screen.getByRole('dialog', { name: '아루' });
    await more(dialog);
    fireEvent.change(within(dialog).getByRole('textbox', { name: '인연 인연 랭크' }), {
      target: { value: '11' },
    });
    await click(within(dialog).getByRole('button', { name: '저장' }));
    expect(puts(server).map((rows) => rows[0].spec)).toEqual([
      { star: 5, weaponLevel: 30, bondRank: 11 },
    ]);
  });

  it('fills 성급 to ★5 at a 전무 star press, and clears 전무 when 성급 is lowered', async () => {
    const server = serve([owned(10, { spec: { star: 3 } })], {
      'PUT /api/v1/me/students': (request) =>
        Response.json({ students: (request.body as { students: MyStudent[] }).students }),
    });
    await open();
    await click(screen.getByRole('button', { name: '아루, ★3' }));
    const dialog = screen.getByRole('dialog', { name: '아루' });
    const row = (name: string) => within(dialog).getByRole('radiogroup', { name });
    const pressed = (name: string) =>
      within(row(name)).queryByRole('radio', { checked: true })?.getAttribute('aria-label');
    expect(row('전무').getAttribute('aria-disabled')).toBeNull();
    await click(within(row('전무')).getByRole('radio', { name: '전무 2' }));
    expect([pressed('성급'), pressed('전무')]).toEqual(['5성', '전무 2']);
    await click(within(row('성급')).getByRole('radio', { name: '4성' }));
    expect([pressed('성급'), pressed('전무')]).toEqual(['4성', undefined]);
    await click(within(row('전무')).getByRole('radio', { name: '전무 1' }));
    await click(within(dialog).getByRole('button', { name: '저장' }));
    expect(puts(server).map((rows) => rows[0].spec)).toEqual([{ star: 5, weaponStar: 1 }]);
  });

  it('has no 전무 레벨 box in the popup, which still sends it until 전무 goes to none', async () => {
    const server = serve([owned(10, { spec: { star: 5, weaponStar: 1, weaponLevel: 30 } })], {
      'PUT /api/v1/me/students': (request) =>
        Response.json({ students: (request.body as { students: MyStudent[] }).students }),
    });
    await open();
    const card = () => screen.getByRole('button', { name: /^아루, / });
    const dialog = () => screen.getByRole('dialog', { name: '아루' });
    const save = () => click(within(dialog()).getByRole('button', { name: '저장' }));
    await click(card());
    await more(dialog());
    expect(within(dialog()).queryByRole('textbox', { name: /전무 레벨/ })).toBeNull();
    // The student's own 레벨 stays behind 「더 보기」.
    expect(within(dialog()).getByRole('textbox', { name: '레벨' })).toBeTruthy();
    await save();
    await click(card());
    await click(within(dialog()).getByRole('radio', { name: '전무 1' }));
    await save();
    expect(puts(server).map((rows) => rows[0].spec)).toEqual([
      { star: 5, weaponStar: 1, weaponLevel: 30 },
      { star: 5 },
    ]);
    await click(screen.getByRole('button', { name: '자세히' }));
    expect(screen.getByRole('textbox', { name: '아루 전무 레벨' })).toBeTruthy();
  });

  it('saves a star picked by a press that takes no focus (WebKit)', async () => {
    localStorage.setItem(VIEW_STORAGE_KEY, 'table');
    const server = serve([owned(10, { spec: { star: 3 } })], {
      'PUT /api/v1/me/students': (request) =>
        Response.json({ students: (request.body as { students: MyStudent[] }).students }),
    });
    await open();
    vi.useFakeTimers();
    const stars = screen.getByRole('radiogroup', { name: '아루 성급' });
    // jsdom's click does not move the focus either.
    fireEvent.click(within(stars).getByRole('radio', { name: '4성' }));
    expect(stars.contains(document.activeElement)).toBe(false);
    await tick(ROW_SAVE_DELAY_MS);
    expect(puts(server).map((rows) => rows[0].spec)).toEqual([{ star: 4 }]);
  });

  it('puts the first focus of the dialog on the star as it is', async () => {
    serve([owned(10, { spec: { star: 4 } })]);
    await open();
    await click(screen.getByRole('button', { name: '아루, ★4' }));
    expect(document.activeElement?.getAttribute('aria-label')).toBe('4성');
  });

  it('empties the equipment slots behind an emptied one, in the dialog and the table', async () => {
    const server = serve([owned(10, { spec: { star: 5, equipmentTiers: [8, 7, 6] } })], {
      'PUT /api/v1/me/students': (request) =>
        Response.json({ students: (request.body as { students: MyStudent[] }).students }),
    });
    await open();
    const tiers = (place: HTMLElement) =>
      [1, 2, 3].map((at) =>
        within(place).getByRole<HTMLInputElement>('textbox', {
          name: new RegExp(`장비 ${at}칸 티어$`),
        }),
      );
    const empties = (place: HTMLElement) => {
      const [first] = tiers(place);
      fireEvent.change(first, { target: { value: '' } });
      expect(tiers(place).map((input) => input.value)).toEqual(['', '', '']);
      // A number typed over the old one before the cell is left keeps the rest, as in the editor.
      fireEvent.change(first, { target: { value: '9' } });
      expect(tiers(place).map((input) => input.value)).toEqual(['9', '7', '6']);
      fireEvent.change(first, { target: { value: '' } });
      fireEvent.blur(first);
      fireEvent.change(first, { target: { value: '5' } });
      expect(tiers(place).map((input) => input.value)).toEqual(['5', '', '']);
    };
    await click(screen.getByRole('button', { name: '아루, ★5' }));
    const dialog = screen.getByRole('dialog', { name: '아루' });
    await more(dialog);
    empties(dialog);
    await click(within(dialog).getByRole('button', { name: '취소' }));
    await click(screen.getByRole('button', { name: '자세히' }));
    empties(screen.getByRole('table'));
    await click(screen.getByRole('button', { name: '간략히' }));
    expect(puts(server)[0][0].spec).toEqual({ star: 5, equipmentTiers: [5] });
  });

  it('says a failed add in an error toast', async () => {
    serve([], { 'POST /api/v1/me/students/add': () => new Response(null, { status: 500 }) });
    await open();
    await click(screen.getByRole('button', { name: '아루, 미보유, 눌러서 보유로 추가' }));
    expect(screen.getByRole('alert').closest('.toast')).toBeTruthy();
  });

  it('keeps the dialog when the browser closes it while a save is out', async () => {
    const put = deferred();
    serve([owned(10, { spec: { star: 5 } })], { 'PUT /api/v1/me/students': () => put.promise });
    const showModal = vi.fn(function (this: HTMLDialogElement) {
      this.setAttribute('open', '');
    });
    Object.assign(HTMLDialogElement.prototype, { showModal });
    try {
      await open();
      await click(screen.getByRole('button', { name: '아루, ★5' }));
      const dialog = screen.getByRole('dialog', { name: '아루' });
      // The second Esc in a row closes it without asking (Chromium, WebKit).
      const closeNatively = () =>
        act(async () => {
          dialog.removeAttribute('open');
          dialog.dispatchEvent(new Event('close'));
          await settle();
        });
      await click(within(dialog).getByRole('button', { name: '저장' }));
      await closeNatively();
      expect(dialog.hasAttribute('open')).toBe(true);
      await act(async () => {
        put.resolve(new Response(null, { status: 500 }));
        await settle();
      });
      await closeNatively();
      expect(screen.queryByRole('dialog')).toBeNull();
    } finally {
      Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal');
    }
  });

  it('stays on the cards while a student is being added', async () => {
    const add = deferred();
    serve([owned(30, { spec: { star: 3 } })], {
      'POST /api/v1/me/students/add': () => add.promise,
    });
    await open();
    await click(screen.getByRole('button', { name: '아루, 미보유, 눌러서 보유로 추가' }));
    await click(screen.getByRole('button', { name: '자세히' }));
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('asks before taking an owned student out, and says 빼는 중 while it is out (84.5)', async () => {
    const remove = deferred();
    const server = serve([owned(10, { spec: { star: 5 } })], {
      'POST /api/v1/me/students/remove': () => remove.promise,
    });
    await open();
    await click(screen.getByRole('button', { name: '아루, ★5' }));
    const dialog = screen.getByRole('dialog', { name: '아루' });
    await click(within(dialog).getByRole('button', { name: '내 학생에서 빼기' }));
    const confirm = screen.getByRole('alertdialog', { name: '아루를 내 학생에서 뺄까요?' });
    expect(confirm.textContent).toContain(
      '아루의 레벨·스킬·장비 같은 성장 값도 함께 지워집니다. 되돌릴 수 없습니다.',
    );
    expect(document.activeElement?.textContent).toBe('취소');
    expect(server.requests()).not.toContain('POST /api/v1/me/students/remove');
    await click(within(confirm).getByRole('button', { name: '빼기' }));
    expect(
      within(confirm).getByRole('button', { name: '빼는 중' }).getAttribute('aria-disabled'),
    ).toBe('true');
    await act(async () => {
      remove.resolve(Response.json({ students: [] }));
      await settle();
    });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('button', { name: '아루, 미보유, 눌러서 보유로 추가' })).toBeTruthy();
  });

  it('keeps the confirm with its error when the remove fails', async () => {
    serve([owned(10, { spec: { star: 5 } })], {
      'POST /api/v1/me/students/remove': () => new Response(null, { status: 500 }),
    });
    await open();
    await click(screen.getByRole('button', { name: '아루, ★5' }));
    await click(screen.getByRole('button', { name: '내 학생에서 빼기' }));
    const confirm = screen.getByRole('alertdialog', { name: '아루를 내 학생에서 뺄까요?' });
    await click(within(confirm).getByRole('button', { name: '빼기' }));
    expect(within(confirm).getByRole('alert').textContent).toContain('빼지 못했습니다');
    await click(within(confirm).getByRole('button', { name: '취소' }));
    expect(screen.getByRole('dialog', { name: '아루' })).toBeTruthy();
  });

  it('keeps the focus on the page when the pressed control goes', async () => {
    serve([owned(10, { spec: { star: 5 } }), owned(30)], {
      'POST /api/v1/me/students/remove': () => Response.json({ students: [owned(30)] }),
    });
    await open();
    await click(screen.getByRole('button', { name: '보유' }));
    await click(screen.getByRole('button', { name: '아루, ★5' }));
    await click(screen.getByRole('button', { name: '내 학생에서 빼기' }));
    await click(screen.getByRole('button', { name: '빼기' }));
    expect(document.activeElement?.textContent).toContain('1명');
    const reset = screen.getByRole('button', { name: '초기화' });
    reset.focus();
    await click(reset);
    expect(document.activeElement?.textContent).toBe('간략히');
  });

  describe('with a main column that holds the panel beside the cards, not the table (67.1)', () => {
    beforeEach(() => {
      vi.stubGlobal(
        'ResizeObserver',
        class {
          constructor(private readonly callback: () => void) {}
          observe() {
            this.callback();
          }
          disconnect() {}
        },
      );
      vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1121);
    });
    afterEach(() => {
      vi.restoreAllMocks();
      vi.unstubAllGlobals();
    });

    const panel = () => screen.queryByRole('region', { name: '필터 및 정렬' });
    const opener = () => screen.getByRole('button', { name: /^필터 및 정렬/ });

    it('moves the filter with the view, the focus on the pressed part, and keeps what is set', async () => {
      serve([owned(10, { spec: { star: 5 } }), owned(30)]);
      await open();
      expect(panel()).not.toBeNull();
      fireEvent.change(screen.getByRole('textbox', { name: '이름 검색' }), {
        target: { value: '아루' },
      });
      await click(screen.getByRole('button', { name: 'STRIKER 스트라이커' }));
      await click(screen.getByRole('button', { name: '모집순' }));

      await click(screen.getByRole('button', { name: '자세히' }));
      expect(panel()).toBeNull();
      expect(document.activeElement).toBe(screen.getByRole('button', { name: '자세히' }));
      expect(opener().textContent).toContain('필터 2');

      await click(screen.getByRole('button', { name: '간략히' }));
      expect(panel()).not.toBeNull();
      expect(document.activeElement).toBe(screen.getByRole('button', { name: '간략히' }));
      expect(screen.getByRole('textbox', { name: '이름 검색' })).toHaveProperty('value', '아루');
      for (const name of ['STRIKER 스트라이커', '모집순'])
        expect(screen.getByRole('button', { name }).getAttribute('aria-pressed')).toBe('true');
    });

    it('closes the dropdown when the focus leaves it, which stays where it went', async () => {
      localStorage.setItem(VIEW_STORAGE_KEY, 'table');
      serve([owned(10, { spec: { star: 5 } })]);
      await open();
      const isOpen = () => opener().getAttribute('aria-expanded') === 'true';
      const focus = (element: HTMLElement) => act(() => element.focus());
      focus(opener());
      await click(opener());
      // Inside the box, or to no new place (a press in WebKit), it stays open.
      focus(screen.getByRole('textbox', { name: '이름 검색' }));
      expect(isOpen()).toBe(true);
      act(() => (document.activeElement as HTMLElement).blur());
      expect(isOpen()).toBe(true);

      focus(opener());
      const view = screen.getByRole('button', { name: '자세히' });
      focus(view);
      expect(isOpen()).toBe(false);
      expect(document.activeElement).toBe(view);
    });

    it('has 초기화 after the button while a filter is set, the dropdown open or not', async () => {
      localStorage.setItem(VIEW_STORAGE_KEY, 'table');
      serve([owned(10, { spec: { star: 5 } })]);
      await open();
      const reset = () => screen.queryByRole('button', { name: '초기화' });
      const dropdown = () => document.getElementById(opener().getAttribute('aria-controls') ?? '');
      expect(reset()).toBeNull();
      await click(opener());
      // No empty row: the groups and the import link are all the dropdown has.
      expect([...(dropdown()?.children ?? [])].map((each) => each.classList[0])).toEqual([
        'mys-groups',
        'text-action',
      ]);

      await click(screen.getByRole('button', { name: 'STRIKER 스트라이커' }));
      expect(opener().nextElementSibling).toBe(reset());
      fireEvent.pointerDown(reset() as HTMLElement);
      await click(reset() as HTMLElement);
      expect(reset()).toBeNull();
      expect(document.activeElement).toBe(opener());
      expect(opener().getAttribute('aria-expanded')).toBe('true');

      await click(screen.getByRole('button', { name: 'STRIKER 스트라이커' }));
      fireEvent.keyDown(document, { key: 'Escape' });
      expect(opener().getAttribute('aria-expanded')).toBe('false');
      await click(reset() as HTMLElement);
      expect(document.activeElement).toBe(opener());
      expect(opener().getAttribute('aria-expanded')).toBe('false');
    });
  });

  it('clears a wrong cell once it is corrected or turned off', async () => {
    localStorage.setItem(VIEW_STORAGE_KEY, 'table');
    serve([owned(10, { spec: { star: 5 } })]);
    await open();
    const cell = (name: string) => screen.getByRole('textbox', { name: `아루 ${name}` });
    const wrong = (name: string) => cell(name).getAttribute('aria-invalid') === 'true';
    fireEvent.change(cell('레벨'), { target: { value: '999' } });
    fireEvent.change(cell('전무 레벨'), { target: { value: '999' } });
    vi.useFakeTimers();
    fireEvent.focusOut(cell('레벨'), { relatedTarget: document.body });
    await tick(ROW_SAVE_DELAY_MS);
    expect([wrong('레벨'), wrong('전무 레벨')]).toEqual([true, true]);
    fireEvent.change(cell('레벨'), { target: { value: '90' } });
    expect([wrong('레벨'), wrong('전무 레벨')]).toEqual([false, true]);
    fireEvent.click(screen.getByRole('radio', { name: '3성' }));
    expect(wrong('전무 레벨')).toBe(false);
  });

  it('says each wrong cell under the table in table order, and drops a sentence once fixed (98.2)', async () => {
    localStorage.setItem(VIEW_STORAGE_KEY, 'table');
    serve([owned(10, { spec: { star: 5 } })]);
    await open();
    const cell = (name: string) => screen.getByRole('textbox', { name: `아루 ${name}` });
    const said = (name: string) =>
      document.getElementById(cell(name).getAttribute('aria-describedby') ?? '')?.textContent;
    const alert = () => screen.getByRole('alert');
    fireEvent.change(cell('전무 레벨'), { target: { value: 'x' } });
    fireEvent.change(cell('레벨'), { target: { value: '999' } });
    vi.useFakeTimers();
    fireEvent.focusOut(cell('레벨'), { relatedTarget: document.body });
    await tick(ROW_SAVE_DELAY_MS);
    const sentences = ['아루 Lv: 레벨은 90까지입니다.', '아루 전무 레벨: 숫자만 입력해 주세요.'];
    expect([...alert().children].map((line) => line.textContent)).toEqual(sentences);
    expect([said('레벨'), said('전무 레벨')]).toEqual(sentences);
    expect([cell('레벨'), cell('전무 레벨')].map((e) => e.getAttribute('aria-invalid'))).toEqual([
      'true',
      'true',
    ]);
    // Not in the cell any more: the sentence is under the table only.
    expect(document.querySelector('.mys-table .growth-error')).toBeNull();
    expect(alert().closest('table')).toBeNull();
    fireEvent.change(cell('레벨'), { target: { value: '90' } });
    expect([...alert().children].map((line) => line.textContent)).toEqual([sentences[1]]);
    expect(cell('레벨').hasAttribute('aria-describedby')).toBe(false);
    expect(cell('레벨').hasAttribute('aria-invalid')).toBe(false);
  });

  it('writes a wrong value under its field, and on a phone under its row with its name (67.3)', async () => {
    const wrong = { spec: { star: 5 as const } };
    const fill = (dialog: HTMLElement, name: string) =>
      fireEvent.change(within(dialog).getByRole('textbox', { name }), { target: { value: 'x' } });
    /** Opens 아루's dialog with two wrong skills and a wrong 랭크, and tries to save. */
    const tried = async () => {
      serve([owned(10, wrong)]);
      await open();
      await click(screen.getByRole('button', { name: '아루, ★5' }));
      const dialog = screen.getByRole('dialog', { name: '아루' });
      await more(dialog);
      for (const name of ['강화 강화 스킬', '기본 기본 스킬', '인연 인연 랭크']) fill(dialog, name);
      await click(within(dialog).getByRole('button', { name: '저장' }));
      return dialog;
    };
    /** What a field is described by, as a screen reader says it. */
    const said = (dialog: HTMLElement, name: string) =>
      (within(dialog).getByRole('textbox', { name }).getAttribute('aria-describedby') ?? '')
        .split(' ')
        .map((id) => document.getElementById(id)?.textContent);

    const wide = await tried();
    expect(said(wide, '기본 기본 스킬')).toEqual(['숫자만 입력해 주세요.']);
    expect(
      within(wide)
        .getByRole('textbox', { name: '기본 기본 스킬' })
        .closest('.mys-dialog-field')
        ?.querySelector('.field-error'),
    ).not.toBeNull();
    cleanup();

    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query === '(width < 40rem)',
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    const phone = await tried();
    expect(said(phone, '기본 기본 스킬')).toEqual(['스킬 기본: 숫자만 입력해 주세요.']);
    expect(said(phone, '인연 인연 랭크')).toEqual(['기본 인연: 숫자만 입력해 주세요.']);
    const rows = [...phone.querySelectorAll('fieldset.mys-pop-row')].map((row) => ({
      groups: [...row.querySelectorAll('legend')].map((legend) => legend.textContent),
      errors: [...row.querySelectorAll('.field-error')].map((error) => error.textContent),
    }));
    expect(rows).toEqual([
      { groups: ['기본'], errors: ['기본 인연: 숫자만 입력해 주세요.'] },
      {
        groups: ['스킬'],
        errors: ['스킬 기본: 숫자만 입력해 주세요.', '스킬 강화: 숫자만 입력해 주세요.'],
      },
      { groups: ['장비'], errors: [] },
      { groups: ['능력 개방'], errors: [] },
    ]);
    expect(phone.querySelector('.mys-dialog-field .field-error')).toBeNull();
    // A value out of its range: its sentence names it already.
    for (const [name, value] of [
      ['레벨', '91'],
      ['기본 기본 스킬', '11'],
    ])
      fireEvent.change(within(phone).getByRole('textbox', { name }), { target: { value } });
    await click(within(phone).getByRole('button', { name: '저장' }));
    expect(said(phone, '레벨')).toEqual(['레벨은 90까지입니다.']);
    expect(said(phone, '기본 기본 스킬')).toEqual(['기본 스킬은 10까지입니다.']);
    expect(said(phone, '강화 강화 스킬')).toEqual(['스킬 강화: 숫자만 입력해 주세요.']);
    expect(
      [...phone.querySelectorAll('.mys-dialog-actions button')].map((button) => button.textContent),
    ).toEqual(['내 학생에서 빼기', '취소', '저장']);
  });

  describe('the selection mode (direction.md 84.4)', () => {
    const entry = () => screen.getByRole('button', { name: /여러 명 선택|선택 끝내기/ });
    const bar = () => screen.getByRole('region', { name: '선택한 학생' });

    it('marks the Esc that leaves the mode as used, so it does not close an error toast too (65.4)', async () => {
      serve([owned(30, { spec: { star: 3 } })]);
      await open();
      await click(entry());
      await click(screen.getByRole('button', { name: '아루, 미보유' }));
      let free = true;
      await act(async () => {
        free = fireEvent.keyDown(document, { key: 'Escape' });
        await settle();
      });
      expect(free).toBe(false);
      expect(entry().textContent).toBe('여러 명 선택');
    });

    it('turns the cards into toggles, and Esc, 취소 or 자세히 leave with the picks dropped', async () => {
      serve([owned(30, { spec: { star: 3 } })]);
      await open();
      await click(entry());
      expect(entry().textContent).toBe('선택 끝내기');
      expect(cardNames()).toEqual(['세리카, ★3', '아루, 미보유', '히나, 미보유']);
      const aru = screen.getByRole('button', { name: '아루, 미보유' });
      expect(aru.getAttribute('aria-pressed')).toBe('false');
      await click(aru);
      // A press only picks: no add, no popup.
      expect(aru.getAttribute('aria-pressed')).toBe('true');
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(within(bar()).getByText('1명 선택 · 미보유 1')).toBeTruthy();

      await act(async () => {
        fireEvent.keyDown(document, { key: 'Escape' });
        await settle();
      });
      expect(screen.queryByRole('region', { name: '선택한 학생' })).toBeNull();
      expect(document.activeElement).toBe(entry());
      expect(entry().textContent).toBe('여러 명 선택');

      await click(entry());
      await click(screen.getByRole('button', { name: '아루, 미보유' }));
      await click(within(bar()).getByRole('button', { name: '취소' }));
      expect(cardNames()[1]).toBe('아루, 미보유, 눌러서 보유로 추가');

      await click(entry());
      await click(screen.getByRole('button', { name: '아루, 미보유' }));
      await click(screen.getByRole('button', { name: '자세히' }));
      expect(screen.queryByRole('button', { name: /여러 명 선택|선택 끝내기/ })).toBeNull();
      await click(screen.getByRole('button', { name: '간략히' }));
      expect(entry().textContent).toBe('여러 명 선택');
    });

    it('counts by kind, draws only the finals with a count, and picks every shown card', async () => {
      serve([owned(30, { spec: { star: 3 } })]);
      await open();
      await click(entry());
      await click(screen.getByRole('button', { name: '세리카, ★3' }));
      expect(within(bar()).getByText('1명 선택 · 보유 1')).toBeTruthy();
      expect(within(bar()).queryByRole('button', { name: /등록/ })).toBeNull();
      expect(within(bar()).getByRole('button', { name: '1명 빼기' }).className).toContain(
        'ig-danger',
      );
      // After the 미보유 filter, select-all picks only those, and the 세리카 pick stays hidden.
      await click(screen.getByRole('button', { name: '미보유' }));
      const all = within(bar()).getByRole('button', { name: '보이는 학생 모두 선택 (2)' });
      await click(all);
      expect(within(bar()).getByText('3명 선택 · 미보유 2 · 보유 1')).toBeTruthy();
      expect(all.getAttribute('aria-disabled')).toBe('true');
      expect(within(bar()).getByRole('button', { name: '2명 등록' }).className).toContain(
        'ig-final',
      );
    });

    it('registers the 미보유 picks with one add, and stays with the 보유 picks', async () => {
      const add = deferred();
      const server = serve([owned(30, { spec: { star: 3 } })], {
        'POST /api/v1/me/students/add': () => add.promise,
      });
      await open();
      await click(entry());
      // The live region is there before the first pick, so the first count is said.
      const live = document.querySelector(
        '.mys-main > p.visually-hidden[aria-live]',
      ) as HTMLElement;
      expect(live.textContent).toBe('');
      for (const name of ['히나, 미보유', '세리카, ★3', '아루, 미보유'])
        await click(screen.getByRole('button', { name }));
      await click(within(bar()).getByRole('button', { name: '2명 등록' }));
      expect(server.sent.find((request) => request.url.endsWith('/add'))?.body).toEqual({
        studentIds: [20, 10],
      });
      const busy = within(bar()).getByRole('button', { name: '등록하는 중' });
      expect(busy.getAttribute('aria-disabled')).toBe('true');
      expect(
        within(bar()).getByRole('button', { name: '1명 빼기' }).getAttribute('aria-disabled'),
      ).toBe('true');
      expect(grid().getAttribute('aria-busy')).toBe('true');
      expect(live.textContent).toBe('3명 선택 · 미보유 2 · 보유 1');
      // Select-all waits for the register too.
      const all = within(bar()).getByRole('button', { name: /보이는 학생 모두 선택/ });
      expect(all.getAttribute('aria-disabled')).toBe('true');
      await act(async () => {
        add.resolve(
          Response.json({
            students: [
              owned(10, { spec: { star: 1 } }),
              owned(20, { spec: { star: 1 } }),
              owned(30),
            ],
          }),
        );
        await settle();
      });
      expect(screen.getAllByText('2명을 보유로 등록했습니다.').length).toBeGreaterThan(0);
      expect(within(bar()).getByText('1명 선택 · 보유 1')).toBeTruthy();
      expect(within(bar()).queryByRole('button', { name: /등록/ })).toBeNull();
      // The pressed final went: the focus is on the one left.
      expect(document.activeElement).toBe(within(bar()).getByRole('button', { name: '1명 빼기' }));
    });

    it('keeps the picks when the register fails', async () => {
      serve([], {
        'POST /api/v1/me/students/add': () => new Response(null, { status: 500 }),
      });
      await open();
      await click(entry());
      await click(screen.getByRole('button', { name: '아루, 미보유' }));
      await click(within(bar()).getByRole('button', { name: '1명 등록' }));
      expect(screen.getByRole('alert').closest('.toast')).toBeTruthy();
      expect(within(bar()).getByText('1명 선택 · 미보유 1')).toBeTruthy();
    });

    it('asks before taking the 보유 picks out, then removes and registers, and closes', async () => {
      const server = serve([owned(10, { spec: { star: 5 } }), owned(30, { spec: { star: 3 } })], {
        'POST /api/v1/me/students/remove': () => Response.json({ students: [] }),
        'POST /api/v1/me/students/add': () => Response.json({ students: [owned(20)] }),
      });
      await open();
      await click(entry());
      for (const name of ['세리카, ★3', '히나, 미보유', '아루, ★5'])
        await click(screen.getByRole('button', { name }));
      await click(within(bar()).getByRole('button', { name: '2명 빼기' }));
      const confirm = screen.getByRole('alertdialog', { name: '2명을 내 학생에서 뺄까요?' });
      expect(confirm.textContent).toContain('세리카, 아루의 레벨·스킬·장비');
      expect(confirm.textContent).toContain('선택한 미보유 1명은 함께 등록됩니다.');
      const message = document.getElementById(confirm.getAttribute('aria-describedby') ?? '');
      expect(message?.textContent).toContain('되돌릴 수 없습니다.');
      expect(server.requests()).not.toContain('POST /api/v1/me/students/remove');
      await click(within(confirm).getByRole('button', { name: '2명 빼기' }));
      expect(server.requests().filter((request) => request.startsWith('POST'))).toEqual([
        'POST /api/v1/me/students/remove',
        'POST /api/v1/me/students/add',
      ]);
      expect(server.sent.find((request) => request.url.endsWith('/remove'))?.body).toEqual({
        studentIds: [30, 10],
      });
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(screen.getAllByText('1명을 등록하고 2명을 뺐습니다.').length).toBeGreaterThan(0);
      expect(screen.queryByRole('region', { name: '선택한 학생' })).toBeNull();
      expect(cardNames()).toEqual([
        '히나',
        '세리카, 미보유, 눌러서 보유로 추가',
        '아루, 미보유, 눌러서 보유로 추가',
      ]);
    });

    it('says the remove and keeps the 미보유 picks when the add after it fails', async () => {
      const server = serve([owned(30, { spec: { star: 3 } })], {
        'POST /api/v1/me/students/remove': () => Response.json({ students: [] }),
        'POST /api/v1/me/students/add': () => new Response(null, { status: 500 }),
      });
      await open();
      await click(entry());
      for (const name of ['세리카, ★3', '히나, 미보유'])
        await click(screen.getByRole('button', { name }));
      await click(within(bar()).getByRole('button', { name: '1명 빼기' }));
      const confirm = screen.getByRole('alertdialog', { name: '세리카를 내 학생에서 뺄까요?' });
      await click(within(confirm).getByRole('button', { name: '1명 빼기' }));
      expect(server.requests().filter((request) => request.startsWith('POST'))).toEqual([
        'POST /api/v1/me/students/remove',
        'POST /api/v1/me/students/add',
      ]);
      expect(screen.getAllByText('1명을 내 학생에서 뺐습니다.').length).toBeGreaterThan(0);
      expect(screen.getByRole('alert').closest('.toast')).toBeTruthy();
      expect(within(bar()).getByText('1명 선택 · 미보유 1')).toBeTruthy();
      expect(document.activeElement).toBe(within(bar()).getByRole('button', { name: '1명 등록' }));
    });

    it('keeps the confirm, its error and the picks when the remove fails', async () => {
      const server = serve([owned(30, { spec: { star: 3 } })], {
        'POST /api/v1/me/students/remove': () => new Response(null, { status: 500 }),
      });
      await open();
      await click(entry());
      for (const name of ['세리카, ★3', '히나, 미보유'])
        await click(screen.getByRole('button', { name }));
      await click(within(bar()).getByRole('button', { name: '1명 빼기' }));
      const confirm = screen.getByRole('alertdialog', { name: '세리카를 내 학생에서 뺄까요?' });
      await click(within(confirm).getByRole('button', { name: '1명 빼기' }));
      expect(within(confirm).getByRole('alert')).toBeTruthy();
      expect(server.requests()).not.toContain('POST /api/v1/me/students/add');
      expect(within(bar()).getByText('2명 선택 · 미보유 1 · 보유 1')).toBeTruthy();
    });

    it('does not enter the mode while a grey card is being added', async () => {
      const add = deferred();
      serve([], { 'POST /api/v1/me/students/add': () => add.promise });
      await open();
      await click(screen.getByRole('button', { name: /^아루, 미보유/ }));
      await click(entry());
      expect(entry().textContent).toBe('여러 명 선택');
      expect(screen.queryByRole('region', { name: '선택한 학생' })).toBeNull();
    });
  });

  it('keeps the place of a missing face in the table with the card stand-in (67.2)', async () => {
    localStorage.setItem(VIEW_STORAGE_KEY, 'table');
    serve([owned(10), owned(20)], {
      'GET /api/v1/students': () =>
        Response.json({
          students: [student(10, '아루'), student(20, '히나', { imageUrl: '/images/20.webp' })],
          anyReleasedOn: false,
        }),
    });
    await open();
    const face = (name: string) =>
      screen.getByRole('rowheader', { name }).querySelector('.spec-face') as HTMLElement;
    const standsIn = (element: HTMLElement) =>
      element.getAttribute('aria-hidden') === 'true' &&
      element.querySelector('.portrait-shape > span') !== null;
    expect(standsIn(face('아루'))).toBe(true);
    expect(face('히나').tagName).toBe('IMG');
    fireEvent.error(face('히나'));
    expect(standsIn(face('히나'))).toBe(true);
  });

  it('forgets a wrong table cell once the edit dialog has saved the student', async () => {
    localStorage.setItem(VIEW_STORAGE_KEY, 'table');
    serve([owned(10, { spec: { star: 5 } })], {
      'PUT /api/v1/me/students': (request) =>
        Response.json({ students: (request.body as { students: MyStudent[] }).students }),
    });
    await open();
    const level = () => screen.getByRole<HTMLInputElement>('textbox', { name: '아루 레벨' });
    fireEvent.change(level(), { target: { value: '999' } });
    await click(screen.getByRole('button', { name: '간략히' }));
    await click(screen.getByRole('button', { name: '아루, ★5' }));
    const dialog = screen.getByRole('dialog', { name: '아루' });
    await more(dialog);
    fireEvent.change(within(dialog).getByRole('textbox', { name: '레벨' }), {
      target: { value: '90' },
    });
    await click(within(dialog).getByRole('button', { name: '저장' }));
    await click(screen.getByRole('button', { name: '자세히' }));
    expect(level().value).toBe('90');
    expect(level().getAttribute('aria-invalid')).toBeNull();
  });

  it('says a logout was stopped by a wrong value or a failed save', async () => {
    localStorage.setItem(VIEW_STORAGE_KEY, 'table');
    const server = serve([owned(10, { spec: { star: 5 } })], {
      'PUT /api/v1/me/students': () => new Response(null, { status: 500 }),
    });
    await open();
    for (const value of ['999', '90']) {
      fireEvent.change(screen.getByRole('textbox', { name: '아루 레벨' }), { target: { value } });
      await click(screen.getAllByRole('button', { name: '로그아웃' })[0]);
      const said = screen.getByText(
        '저장하지 못한 값이 있어 로그아웃하지 않았습니다. 표에서 값을 확인해 주세요.',
      );
      await click(
        within(said.closest('.toast') as HTMLElement).getByRole('button', { name: '닫기' }),
      );
    }
    expect(server.requests()).not.toContain('POST /logout');
  });

  it('says in the menu drawer that a logout was stopped, once, until the value is saved', async () => {
    localStorage.setItem(VIEW_STORAGE_KEY, 'table');
    let answer = () => new Response(null, { status: 500 });
    const server = serve([owned(10, { spec: { star: 5 } })], {
      'PUT /api/v1/me/students': () => answer(),
    });
    await open();
    const text = '저장하지 못한 값이 있어 로그아웃하지 않았습니다. 표에서 값을 확인해 주세요.';
    const drawer = document.querySelector('.frame-drawer-dialog') as HTMLElement;
    const band = () => drawer.querySelector('.frame-alert')?.textContent;
    const type = (value: string) =>
      fireEvent.change(screen.getByRole('textbox', { name: '아루 레벨', hidden: true }), {
        target: { value },
      });
    await click(screen.getByRole('button', { name: '메뉴' }));
    for (const value of ['999', '90']) {
      type(value);
      await click(within(drawer).getByRole('button', { name: '로그아웃' }));
      expect(band()).toBe(text);
      expect(drawer.hasAttribute('open')).toBe(true);
      expect([...document.querySelectorAll('.toast-text')].map((e) => e.textContent)).not.toContain(
        text,
      );
    }
    expect(server.requests()).not.toContain('POST /logout');
    // Saved from the table: the band no longer holds.
    answer = () => Response.json({ students: [owned(10, { spec: { star: 5, level: 90 } })] });
    vi.useFakeTimers();
    fireEvent.blur(screen.getByRole('textbox', { name: '아루 레벨', hidden: true }));
    await tick(ROW_SAVE_DELAY_MS);
    expect(band()).toBeUndefined();
  });

  it('does not say a stopped logout once the person has left the table', async () => {
    localStorage.setItem(VIEW_STORAGE_KEY, 'table');
    const put = deferred();
    const server = serve([owned(10, { spec: { star: 5 } })], {
      'PUT /api/v1/me/students': () => put.promise,
    });
    const router = await open();
    fireEvent.change(screen.getByRole('textbox', { name: '아루 레벨' }), {
      target: { value: '90' },
    });
    const drawer = document.querySelector('.frame-drawer-dialog') as HTMLElement;
    await click(screen.getByRole('button', { name: '메뉴' }));
    await click(within(drawer).getByRole('button', { name: '로그아웃' }));
    await act(async () => {
      await router.navigate('/me');
      await settle();
    });
    await act(async () => {
      put.resolve(new Response(null, { status: 500 }));
      await settle();
    });
    expect(document.querySelector('.frame-alert')).toBeNull();
    // The failed save itself is told, once, and the person stays logged in.
    expect([...document.querySelectorAll('.toast-text')].map((e) => e.textContent)).toEqual([
      '저장하지 못했습니다. 잠시 뒤 다시 시도해 주세요. (HTTP 500)',
    ]);
    expect(server.requests()).not.toContain('POST /logout');
  });

  it('still says a stopped logout, and takes it back, when the value changed during the save', async () => {
    localStorage.setItem(VIEW_STORAGE_KEY, 'table');
    const put = deferred();
    serve([owned(10, { spec: { star: 5 } })], { 'PUT /api/v1/me/students': () => put.promise });
    await open();
    const type = (value: string) =>
      fireEvent.change(screen.getByRole('textbox', { name: '아루 레벨', hidden: true }), {
        target: { value },
      });
    type('90');
    const drawer = document.querySelector('.frame-drawer-dialog') as HTMLElement;
    const band = () => drawer.querySelector('.frame-alert')?.textContent;
    await click(screen.getByRole('button', { name: '메뉴' }));
    await click(within(drawer).getByRole('button', { name: '로그아웃' }));
    // Back to what is saved, and off it again: the screen's question was set anew.
    type('');
    type('95');
    await act(async () => {
      put.resolve(new Response(null, { status: 500 }));
      await settle();
    });
    expect(band()).toBe(
      '저장하지 못한 값이 있어 로그아웃하지 않았습니다. 표에서 값을 확인해 주세요.',
    );
    type('');
    expect(band()).toBeUndefined();
  });

  it('asks for the list only after the save that left with the screen', async () => {
    localStorage.setItem(VIEW_STORAGE_KEY, 'table');
    const put = deferred();
    let mine = [owned(10, { spec: { star: 5 } })];
    const server = serve([], {
      'GET /api/v1/me/students': () => Response.json({ students: mine }),
      'PUT /api/v1/me/students': () => put.promise,
    });
    const router = await open();
    fireEvent.change(screen.getByRole('textbox', { name: '아루 레벨' }), {
      target: { value: '90' },
    });
    const move = (to: string) =>
      act(async () => {
        await router.navigate(to);
        await settle();
      });
    await move('/me');
    await move('/me/students');
    const asked = () =>
      server.requests().filter((each) => each === 'GET /api/v1/me/students').length;
    expect(asked()).toBe(1);
    mine = [owned(10, { spec: { star: 5, level: 90 } })];
    await act(async () => {
      put.resolve(Response.json({ students: mine }));
      await settle();
    });
    expect(asked()).toBe(2);
    expect(screen.getByRole('textbox', { name: '아루 레벨' })).toHaveProperty('value', '90');
  });
});
