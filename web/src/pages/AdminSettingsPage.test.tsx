import {
  act,
  cleanup,
  configure,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import type { SuspendedMember } from '../api';
import {
  clearCsrfCookie,
  fakeServer,
  heldAnswer,
  isOff,
  member,
  openAt,
  problem,
  type Sent,
  setCsrfCookie,
  settle,
} from '../testing/fakeServer';
import { doneToast } from '../testing/toasts';

// The page's live region repeats the visible lines: queries look at the visible ones.
configure({ defaultIgnore: 'script, style, .visually-hidden[aria-live]' });

// 설정 (design standard 59.4; spec 11.3): the sign-up switch, saved on press, the 조력자 찾기
// numbers (assist board plan 14 R2), and the members whose writing is suspended, each with 정지 풀기.

const SETTINGS = '/api/v1/admin/settings';
const SUSPENDED = 'GET /api/v1/admin/users/suspended';
const UNSUSPEND = (id: number) => `POST /api/v1/admin/users/${id}/unsuspend`;

const SETTINGS_NOW = {
  signupOpen: true,
  assistLendMax: 10,
  assistSeekMax: 5,
  assistReportThreshold: 5,
};

const MEMBERS: SuspendedMember[] = [
  { id: 7, displayName: '도배선생', suspendedAt: '2026-12-14T03:00:00Z', reason: '스팸·도배' },
  { id: 3, displayName: '그림선생', suspendedAt: '2026-11-30T16:00:00Z', reason: null },
];

type Answer = (request: Sent) => Response | Promise<Response>;

function serve(routes: Record<string, Answer> = {}) {
  return fakeServer({
    'GET /api/v1/me': () => Response.json(member({ role: 'admin' })),
    'GET /api/v1/icons': () => problem(404),
    [`GET ${SETTINGS}`]: () => Response.json(SETTINGS_NOW),
    [`PUT ${SETTINGS}`]: (request) => Response.json(request.body),
    [SUSPENDED]: () => Response.json(MEMBERS),
    [UNSUSPEND(7)]: () => new Response(null, { status: 204 }),
    [UNSUSPEND(3)]: () => new Response(null, { status: 204 }),
    ...routes,
  });
}

async function open() {
  render(<App />);
  await screen.findByRole('heading', { level: 1, name: '설정' });
  await act(() => settle());
}

const signupSwitch = () => screen.getByRole('switch', { name: '새 회원가입 받기' });
const rows = () => [...document.querySelectorAll<HTMLElement>('.suspended-row')];

beforeEach(() => {
  openAt('/admin/settings');
  setCsrfCookie('settings-token');
});

afterEach(() => {
  cleanup();
  clearCsrfCookie();
  vi.unstubAllGlobals();
  openAt('/');
});

describe('AdminSettingsPage', () => {
  it('is in the admin menu as a screen, not 준비 중', async () => {
    serve();
    await open();
    expect(screen.getByRole('link', { name: '설정' }).getAttribute('aria-current')).toBe('page');
    expect(screen.queryByText('이 화면은 준비 중입니다.')).toBeNull();
    expect(document.title).toBe('설정 · 몰루 아카이브');
  });

  it('shows the sign-up switch on with its hint, and turns it off on press', async () => {
    const server = serve();
    await open();
    expect(screen.getByRole('heading', { level: 2, name: '회원가입' })).toBeTruthy();
    expect(signupSwitch().getAttribute('aria-checked')).toBe('true');
    expect(signupSwitch().className).toBe('growth-switch');
    expect(signupSwitch().textContent).toBe('ON');
    expect(
      screen.getByText(
        '끄면 새 회원은 가입할 수 없습니다. 이미 가입한 회원은 그대로 로그인합니다.',
      ),
    ).toBeTruthy();

    fireEvent.click(signupSwitch());
    await act(() => settle());
    const put = server.sent.find((each) => each.method === 'PUT');
    expect(put?.body).toEqual({ signupOpen: false });
    expect(put?.headers.get('X-XSRF-TOKEN')).toBe('settings-token');
    expect(signupSwitch().getAttribute('aria-checked')).toBe('false');
    expect(signupSwitch().textContent).toBe('OFF');
    expect(screen.getByText('지금 새 회원가입을 받지 않습니다.')).toBeTruthy();
  });

  it('sends once while the answer is out', async () => {
    const held = heldAnswer();
    const server = serve({ [`PUT ${SETTINGS}`]: held.answer });
    await open();
    fireEvent.click(signupSwitch());
    expect(isOff(signupSwitch())).toBe(true);
    fireEvent.click(signupSwitch());
    expect(server.requests().filter((each) => each === `PUT ${SETTINGS}`)).toHaveLength(1);
    await act(async () => {
      held.release(Response.json({ signupOpen: false }));
      await settle();
    });
    expect(isOff(signupSwitch())).toBe(false);
    expect(signupSwitch().getAttribute('aria-checked')).toBe('false');
  });

  it('keeps the switch and says why when the change fails', async () => {
    serve({ [`PUT ${SETTINGS}`]: () => problem(403, 'forbidden') });
    await open();
    fireEvent.click(signupSwitch());
    await act(() => settle());
    expect(signupSwitch().getAttribute('aria-checked')).toBe('true');
    // A failure is an error toast (65.5, from 2027-01-02).
    const line = screen.getByRole('alert');
    expect(line.closest('.toast.is-error')).not.toBeNull();
    expect(line.textContent).toBe('바꾸지 못했습니다. 권한이 없습니다.');
  });

  it('takes the failure toast away at the next press, which works', async () => {
    let fail = true;
    serve({
      [`PUT ${SETTINGS}`]: (request) =>
        fail ? problem(403, 'forbidden') : Response.json(request.body),
    });
    await open();
    fireEvent.click(signupSwitch());
    await act(() => settle());
    expect(screen.getByRole('alert')).toBeTruthy();
    fail = false;
    fireEvent.click(signupSwitch());
    await act(() => settle());
    expect(signupSwitch().getAttribute('aria-checked')).toBe('false');
    await waitFor(() => expect(document.querySelector('.toast.is-error')).toBeNull());
  });

  it('lists the suspended members, newest first, with the day and the reason', async () => {
    serve();
    await open();
    expect(screen.getByRole('heading', { level: 2, name: '글쓰기 정지된 회원 2명' })).toBeTruthy();
    expect(screen.getByText("정지는 택틱 화면의 '작성자 글쓰기 정지'로 합니다.")).toBeTruthy();
    expect(rows().map((row) => row.querySelector('b')?.textContent)).toEqual([
      '도배선생 선생님',
      '그림선생 선생님',
    ]);
    // Korea's day: 2026-11-30T16:00Z is December 1 there.
    expect(rows().map((row) => row.querySelector('.suspended-meta')?.textContent)).toEqual([
      '2026.12.14 정지 · 스팸·도배',
      '2026.12.01 정지',
    ]);
    expect(within(rows()[0]).getByRole('button', { name: '정지 풀기' })).toBeTruthy();
  });

  it('says when no member is suspended', async () => {
    serve({ [SUSPENDED]: () => Response.json([]) });
    await open();
    expect(screen.getByRole('heading', { level: 2, name: '글쓰기 정지된 회원 0명' })).toBeTruthy();
    expect(screen.getByText('글쓰기가 정지된 회원이 없습니다.')).toBeTruthy();
  });

  it('lifts a suspension with no dialog: the row goes and a done toast says so', async () => {
    const server = serve();
    await open();
    fireEvent.click(within(rows()[0]).getByRole('button', { name: '정지 풀기' }));
    await act(() => settle());
    const sent = server.sent.find((each) => each.url.endsWith('/7/unsuspend'));
    expect(sent?.body).toEqual({ reason: '정지 풀기' });
    expect(sent?.headers.get('X-XSRF-TOKEN')).toBe('settings-token');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(rows()).toHaveLength(1);
    expect(screen.getByRole('heading', { level: 2, name: '글쓰기 정지된 회원 1명' })).toBeTruthy();
    expect(doneToast()).toBe('도배선생 선생님의 정지를 풀었습니다.');
    expect(document.querySelector('.done')).toBeNull();
    // The pressed button went: the focus goes to the section's heading, not the toast.
    expect(document.activeElement).toBe(
      screen.getByRole('heading', { level: 2, name: '글쓰기 정지된 회원 1명' }),
    );
  });

  it('keeps the row and says why when lifting fails', async () => {
    serve({ [UNSUSPEND(7)]: () => new Response('', { status: 500 }) });
    await open();
    fireEvent.click(within(rows()[0]).getByRole('button', { name: '정지 풀기' }));
    await act(() => settle());
    expect(rows()).toHaveLength(2);
    const line = screen.getByRole('alert');
    expect(line.closest('.toast.is-error')).not.toBeNull();
    expect(line.textContent).toBe('정지를 풀지 못했습니다. 잠시 뒤 다시 시도해 주세요. (HTTP 500)');
  });

  it('says when the page could not load', async () => {
    serve({
      [`GET ${SETTINGS}`]: () => new Response('', { status: 500 }),
      [SUSPENDED]: () => new Response('', { status: 500 }),
    });
    await open();
    expect(screen.queryByRole('switch')).toBeNull();
    expect(screen.getAllByRole('alert').map((each) => each.textContent)).toEqual([
      '설정을 불러오지 못했습니다. 잠시 뒤 다시 시도해 주세요. (HTTP 500)',
      '설정을 불러오지 못했습니다. 잠시 뒤 다시 시도해 주세요. (HTTP 500)',
      '목록을 불러오지 못했습니다. 잠시 뒤 다시 시도해 주세요. (HTTP 500)',
    ]);
  });

  describe('조력자 찾기', () => {
    const field = (name: string) => screen.getByLabelText<HTMLInputElement>(name);
    const save = () => screen.getByRole('button', { name: '저장' });
    const puts = (server: ReturnType<typeof serve>) =>
      server.sent.filter((each) => each.method === 'PUT');

    it('shows the three numbers with their hints', async () => {
      serve();
      await open();
      expect(screen.getByRole('heading', { level: 2, name: '조력자 찾기' })).toBeTruthy();
      expect(field('빌려줘요 글 수').value).toBe('10');
      expect(field('구해요 글 수').value).toBe('5');
      expect(field('자동 숨김 신고 수').value).toBe('5');
      expect(field('자동 숨김 신고 수').getAttribute('aria-describedby')).toBeTruthy();
      expect(screen.getByText('이만큼의 회원이 신고하면 글이 목록에서 숨겨집니다.')).toBeTruthy();
    });

    it('saves the three numbers together, with a done toast, and leaves sign-up alone', async () => {
      const server = serve({
        [`PUT ${SETTINGS}`]: (request) =>
          Response.json({ ...SETTINGS_NOW, ...(request.body as object) }),
      });
      await open();
      fireEvent.change(field('빌려줘요 글 수'), { target: { value: ' 12 ' } });
      fireEvent.change(field('자동 숨김 신고 수'), { target: { value: '3' } });
      fireEvent.click(save());
      await act(() => settle());
      expect(puts(server).map((each) => each.body)).toEqual([
        { assistLendMax: 12, assistSeekMax: 5, assistReportThreshold: 3 },
      ]);
      expect(puts(server)[0].headers.get('X-XSRF-TOKEN')).toBe('settings-token');
      expect(field('빌려줘요 글 수').value).toBe('12');
      expect(doneToast()).toBe('조력자 찾기 설정을 저장했습니다.');
      expect(signupSwitch().getAttribute('aria-checked')).toBe('true');
    });

    it('sends nothing for a number outside 1 to 100, and says so at the field', async () => {
      const server = serve();
      await open();
      fireEvent.change(field('구해요 글 수'), { target: { value: '101' } });
      fireEvent.change(field('자동 숨김 신고 수'), { target: { value: '0' } });
      fireEvent.click(save());
      await act(() => settle());
      expect(puts(server)).toHaveLength(0);
      expect(field('구해요 글 수').getAttribute('aria-invalid')).toBe('true');
      expect(field('자동 숨김 신고 수').getAttribute('aria-invalid')).toBe('true');
      expect(field('빌려줘요 글 수').getAttribute('aria-invalid')).toBeNull();
      expect(document.activeElement).toBe(field('구해요 글 수'));
      expect(screen.getAllByText('1부터 100까지의 정수만 넣을 수 있습니다.')).toHaveLength(2);
    });

    it('keeps the typed numbers and says why when saving fails', async () => {
      serve({ [`PUT ${SETTINGS}`]: () => problem(400, 'invalidAssistSettings') });
      await open();
      fireEvent.change(field('빌려줘요 글 수'), { target: { value: '12' } });
      fireEvent.click(save());
      await act(() => settle());
      expect(field('빌려줘요 글 수').value).toBe('12');
      const line = screen.getByRole('alert');
      expect(line.closest('.toast.is-error')).not.toBeNull();
      expect(line.textContent?.startsWith('저장하지 못했습니다.')).toBe(true);
    });
  });
});
