import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App, routes } from '../App';
import type { Me } from '../api';
import { editServer } from '../testing/editorFixtures';
import {
  clearCsrfCookie,
  fakeServer,
  isOff,
  member,
  problem,
  setCsrfCookie,
  settle,
  signupStatus,
  suspendedMember,
} from '../testing/fakeServer';
import { tacticResponse } from '../testing/tacticFixtures';

// A suspended member (design standard 59.5; spec 11.3): the notice on 내 택틱, the editor, the read
// screen and 내 정보; the refused presses' lines; the editor that cannot save.

const NOTICE =
  '글쓰기가 정지된 계정입니다. 택틱 저장·공개·복제, 그림 올리기, 좋아요, 이름·명함 바꾸기를 할 수 없습니다. 내 택틱 지우기와 탈퇴는 할 수 있습니다.';
const ID = 'e2eReadExample00000001';
const LIKE = `PUT /api/v1/tactics/${ID}/like`;
const FORK = `POST /api/v1/tactics/${ID}/fork`;

afterEach(() => {
  cleanup();
  clearCsrfCookie();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function serve(me: Me, routesToo: Parameters<typeof fakeServer>[0] = {}) {
  setCsrfCookie('token-1');
  return fakeServer({
    'GET /api/v1/me': () => Response.json(me),
    'GET /api/v1/signup': () => Response.json(signupStatus()),
    'GET /api/v1/students': () => Response.json({ students: [] }),
    'GET /api/v1/bosses': () => Response.json({ bosses: [] }),
    'GET /api/v1/me/tactics': () =>
      Response.json({ items: [], page: 1, totalPages: 0, totalCount: 0 }),
    'GET /api/v1/me/passkeys': () => Response.json([]),
    [`GET /api/v1/tactics/${ID}`]: () => Response.json(tacticResponse()),
    ...routesToo,
  });
}

async function open(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<App router={router} />);
  await screen.findByRole('heading', { level: 1 });
  await act(() => settle());
  return router;
}

const notice = () => document.querySelector<HTMLElement>('.suspension-notice');

describe('the suspension notice', () => {
  it.each(['/me/tactics', '/me', `/tactics/${ID}`])(
    'is at the top of %s, with the reason on its own line',
    async (path) => {
      serve(suspendedMember('스팸·도배'));
      await open(path);
      const shown = notice();
      expect(shown?.classList.contains('read-notice')).toBe(true);
      expect(shown?.getAttribute('role')).toBe('note');
      const [first, second] = [...(shown?.querySelectorAll('p') ?? [])];
      expect(first.textContent).toBe(NOTICE);
      // The two dot-joined phrases never break, so no line starts with "·".
      expect([...first.querySelectorAll('.nowrap')].map((each) => each.textContent)).toEqual([
        '저장·공개·복제',
        '이름·명함',
      ]);
      expect(second.textContent).toBe('정지 이유: 스팸·도배');
    },
  );

  it('is at the top of the editor', async () => {
    editServer({ 'GET /api/v1/me': () => Response.json(suspendedMember(null)) });
    const router = createMemoryRouter(routes, { initialEntries: ['/tactics/T1/edit'] });
    render(<App router={router} />);
    await screen.findByRole('textbox', { name: '택틱 제목' });
    await act(() => settle());
    // No reason: no second line.
    expect([...(notice()?.querySelectorAll('p') ?? [])].map((each) => each.textContent)).toEqual([
      NOTICE,
    ]);
  });

  it('is not there for a member who is not suspended', async () => {
    serve(member());
    await open('/me');
    expect(notice()).toBeNull();
  });
});

describe('a refused press', () => {
  it('says the fork is refused', async () => {
    serve(suspendedMember(), { [FORK]: () => problem(403, 'writeSuspended') });
    await open(`/tactics/${ID}`);
    fireEvent.click(screen.getByRole('button', { name: '복제해서 쓰기' }));
    fireEvent.click(screen.getByRole('button', { name: '복제' }));
    expect((await screen.findByRole('alert')).textContent).toBe(
      '글쓰기가 정지된 계정이라 복제할 수 없습니다.',
    );
  });

  it('says the like is refused, and the like goes back', async () => {
    serve(suspendedMember(), { [LIKE]: () => problem(403, 'writeSuspended') });
    await open(`/tactics/${ID}`);
    const like = screen.getByRole('button', { name: /^좋아요, / });
    const before = like.getAttribute('aria-label');
    fireEvent.click(like);
    expect((await screen.findByRole('alert')).textContent).toBe(
      '글쓰기가 정지된 계정이라 좋아요를 누를 수 없습니다.',
    );
    expect(like.getAttribute('aria-pressed')).toBe('false');
    expect(like.getAttribute('aria-label')).toBe(before);
  });

  it('says the name change is refused on 내 정보', async () => {
    serve(suspendedMember(), { 'PATCH /api/v1/me': () => problem(403, 'writeSuspended') });
    await open('/me');
    const card = screen.getByRole('region', { name: '기본 정보' });
    fireEvent.change(within(card).getByRole('textbox', { name: '닉네임' }), {
      target: { value: '새이름' },
    });
    fireEvent.click(within(card).getByRole('button', { name: '저장' }));
    await act(() => settle());
    // Not a wrong value: an error toast, and the field keeps what was typed (65.5).
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toBe('글쓰기가 정지된 계정이라 이름을 바꿀 수 없습니다.');
    expect(alert.closest('.toast.is-error')).not.toBeNull();
    expect(within(card).getByRole('textbox', { name: '닉네임' })).toHaveProperty('value', '새이름');
  });
});

describe('the editor of a suspended member', () => {
  it('sends no draft, says it cannot save, and keeps 저장 and 공유 설정 off', async () => {
    const server = editServer({ 'GET /api/v1/me': () => Response.json(suspendedMember()) });
    const router = createMemoryRouter(routes, { initialEntries: ['/tactics/T1/edit'] });
    render(<App router={router} />);
    await screen.findByRole('textbox', { name: '택틱 제목' });
    await act(() => settle());

    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: false });
    fireEvent.change(screen.getByRole('textbox', { name: '택틱 제목' }), {
      target: { value: '새 제목' },
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(server.requests().filter((each) => !each.startsWith('GET '))).toEqual([]);
    expect(document.querySelector('.editor-state .draft-failed')?.textContent).toBe(
      '저장할 수 없습니다',
    );

    const noticeId = notice()?.id;
    expect(noticeId).toBeTruthy();
    for (const name of ['저장', '공유 설정']) {
      const button = screen.getByRole('button', { name });
      expect(isOff(button)).toBe(true);
      expect(button.getAttribute('aria-describedby')).toBe(noticeId);
      fireEvent.click(button);
    }
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(server.requests().filter((each) => !each.startsWith('GET '))).toEqual([]);
  });
});
