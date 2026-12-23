import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App, routes } from '../App';
import type { TacticResponse } from '../api';
import {
  clearCsrfCookie,
  fakeServer,
  member,
  notLoggedIn,
  problem,
  setCsrfCookie,
  settle,
} from '../testing/fakeServer';
import { tacticResponse } from '../testing/tacticFixtures';
import { doneToast } from '../testing/toasts';

// The read screen's 신고 (direction.md 59.1, 66.5; spec 11.4): "신고" last in the utility row
// opens 제안/문의 with 콘텐츠 신고 and this screen's address; and the admin's row (66.6).

const ID = 'e2eReadExample00000001';
const TACTIC = `GET /api/v1/tactics/${ID}`;

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  clearCsrfCookie();
});

type Routes = Parameters<typeof fakeServer>[0];

async function openRead(
  changes: Partial<TacticResponse> = {},
  routesToo: Routes = {},
  me: () => Response = () => Response.json(member()),
) {
  setCsrfCookie('token-1');
  const server = fakeServer({
    'GET /api/v1/me': me,
    [TACTIC]: () => Response.json(tacticResponse(changes)),
    'GET /api/v1/me/inquiries?page=0': () => Response.json({ items: [], hasMore: false }),
    'GET /api/v1/admin/inquiries/summary': () => Response.json({ received: 0 }),
    ...routesToo,
  });
  const router = createMemoryRouter(routes, { initialEntries: [`/tactics/${ID}?party=2`] });
  render(<App router={router} />);
  await screen.findByRole('heading', { level: 1 });
  await act(() => settle());
  return { server, router };
}

const reportButton = () => screen.getByRole('button', { name: '신고' });
// The done toasts are read through one live region (65.4).
const toastText = doneToast;

describe('the report button', () => {
  it('is the quiet text action with a flag (direction.md 51.2c), last in the row, for a member', async () => {
    await openRead();
    const row = document.querySelector('.read-actions-row') as HTMLElement;
    const buttons = within(row).getAllByRole('button');
    expect(buttons.at(-1)).toBe(reportButton());
    expect(reportButton().className).toBe('text-action');
    expect(reportButton().getAttribute('aria-haspopup')).toBeNull();
    expect(reportButton().querySelector('svg.tool-icon')).toBeTruthy();
  });

  it('is not there for the author', async () => {
    await openRead({ mine: true });
    expect(screen.queryByRole('button', { name: '신고' })).toBeNull();
  });

  it('opens the login popup for a visitor, and goes nowhere', async () => {
    const { router } = await openRead({}, {}, notLoggedIn);
    fireEvent.click(reportButton());
    const login = screen.getByRole('dialog', { name: '로그인' });
    expect(within(login).getByText('로그인하면 신고할 수 있습니다.')).toBeTruthy();
    expect(router.state.location.pathname).toBe(`/tactics/${ID}`);
  });

  it('opens 제안/문의 with 콘텐츠 신고, the address filled and the focus on 신고 이유', async () => {
    const { router } = await openRead();
    fireEvent.click(reportButton());
    await screen.findByRole('heading', { level: 1, name: '제안/문의' });
    await act(() => settle());
    expect(router.state.location.pathname).toBe('/inquiry');
    expect((screen.getByRole('radio', { name: '콘텐츠 신고' }) as HTMLInputElement).checked).toBe(
      true,
    );
    expect((screen.getByRole('textbox', { name: '신고할 주소' }) as HTMLInputElement).value).toBe(
      `${window.location.origin}/tactics/${ID}`,
    );
    const focused = document.activeElement as HTMLInputElement;
    expect(focused.type).toBe('radio');
    expect(focused.closest('.inquiry-reasons')).toBeTruthy();
    expect(screen.getByText(`보낸 곳: /tactics/${ID}?party=2`)).toBeTruthy();
  });
});

describe("the admin's row (66.6)", () => {
  const admin = () => Response.json(member({ role: 'admin' }));
  const shared: Partial<TacticResponse> = {
    visibility: 'public',
    author: { displayName: '작성자', id: 7 },
  };

  it('is under the utility row for an admin who did not write it, not for a member', async () => {
    await openRead(shared, {}, admin);
    const row = document.querySelector('.read-admin-row') as HTMLElement;
    expect(
      within(row)
        .getAllByRole('button')
        .map((each) => each.textContent),
    ).toEqual(['숨기기', '작성자 글쓰기 정지', '작성자 닉네임 초기화']);
    // The opener is plain white; the dialog holds the red (direction.md 5.2 "Four colours by role").
    expect(within(row).getByRole('button', { name: '숨기기' }).className).toBe('ig-sub is-small');
    cleanup();
    await openRead(shared);
    expect(document.querySelector('.read-admin-row')).toBeNull();
  });

  it('hides with a reason the author reads, then offers 숨김 풀기', async () => {
    const { server } = await openRead(
      shared,
      { [`POST /api/v1/admin/tactics/${ID}/hide`]: () => new Response(null, { status: 204 }) },
      admin,
    );
    fireEvent.click(screen.getByRole('button', { name: '숨기기' }));
    const dialog = screen.getByRole('dialog', { name: '이 택틱을 숨길까요?' });
    const field = within(dialog).getByRole('textbox') as HTMLTextAreaElement;
    expect(field.value).toBe('');
    fireEvent.change(field, { target: { value: '도배' } });
    fireEvent.click(within(dialog).getByRole('button', { name: '숨기기' }));
    await act(() => settle());
    expect(server.sent.at(-1)?.body).toEqual({ reason: '도배' });
    expect(screen.queryByRole('dialog')).toBeNull();
    const unhide = screen.getByRole('button', { name: '숨김 풀기' });
    // The dialog's button is gone with the swap: the focus goes to the button that took its place (59.1).
    expect(document.activeElement).toBe(unhide);
    expect(toastText()).toBe('숨겼습니다.');
  });

  it('puts the focus on 숨기기 after 숨김 풀기 (59.1)', async () => {
    await openRead(
      { ...shared, hidden: true } as Partial<TacticResponse>,
      { [`POST /api/v1/admin/tactics/${ID}/unhide`]: () => new Response(null, { status: 204 }) },
      admin,
    );
    fireEvent.click(screen.getByRole('button', { name: '숨김 풀기' }));
    await act(() => settle());
    expect(document.activeElement).toBe(screen.getByRole('button', { name: '숨기기' }));
  });

  it('suspends the author by the member ID the read gives the admin', async () => {
    const { server } = await openRead(
      shared,
      { 'POST /api/v1/admin/users/7/suspend': () => new Response(null, { status: 204 }) },
      admin,
    );
    fireEvent.click(screen.getByRole('button', { name: '작성자 글쓰기 정지' }));
    const dialog = screen.getByRole('dialog', { name: '이 회원의 글쓰기를 정지할까요?' });
    fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: '같은 글 도배' } });
    fireEvent.click(within(dialog).getByRole('button', { name: '정지' }));
    await act(() => settle());
    expect(server.requests()).toContain('POST /api/v1/admin/users/7/suspend');
    expect(server.sent.at(-1)?.body).toEqual({ reason: '같은 글 도배' });
    expect(toastText()).toBe('작성자 선생님의 글쓰기를 정지했습니다.');
  });
  it("resets the author's display name with a prefilled reason and a red yes (direction.md 75.1)", async () => {
    const { server } = await openRead(
      shared,
      {
        'POST /api/v1/admin/users/7/reset-display-name': () =>
          Response.json({ id: 7, displayName: '블평4821' }),
      },
      admin,
    );
    fireEvent.click(screen.getByRole('button', { name: '작성자 닉네임 초기화' }));
    const dialog = screen.getByRole('dialog', { name: '이 회원의 닉네임을 초기화할까요?' });
    expect(dialog.textContent).toContain(
      '닉네임이 블평과 숫자 네 자리(예: 블평4821)로 바뀝니다. 예전 닉네임은 관리 기록에만 남고 되돌릴 수 없습니다. 회원은 내 정보에서 새 닉네임을 정할 수 있습니다.',
    );
    const field = within(dialog).getByRole('textbox', {
      name: '초기화 이유 (회원에게 그대로 보입니다)',
    }) as HTMLTextAreaElement;
    expect(field.value).toBe('부적절한 닉네임');
    expect(document.activeElement).toBe(field);
    const yes = within(dialog).getByRole('button', { name: '초기화' });
    expect(yes.className).toContain('ig-danger');

    fireEvent.change(field, { target: { value: '' } });
    fireEvent.click(yes);
    expect(within(dialog).getByText('초기화 이유를 적어 주세요.')).toBeTruthy();
    expect(server.requests()).not.toContain('POST /api/v1/admin/users/7/reset-display-name');

    fireEvent.change(field, { target: { value: '욕설' } });
    fireEvent.click(yes);
    await act(() => settle());
    expect(server.sent.at(-1)?.body).toEqual({ reason: '욕설' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(toastText()).toBe('작성자 선생님의 닉네임을 블평4821로 바꿨습니다.');
  });

  it('words the toast by the new name as it is read: 블평0000으로 (75.1)', async () => {
    await openRead(
      shared,
      {
        'POST /api/v1/admin/users/7/reset-display-name': () =>
          Response.json({ id: 7, displayName: '블평0000' }),
      },
      admin,
    );
    fireEvent.click(screen.getByRole('button', { name: '작성자 닉네임 초기화' }));
    const dialog = screen.getByRole('dialog', { name: '이 회원의 닉네임을 초기화할까요?' });
    fireEvent.click(within(dialog).getByRole('button', { name: '초기화' }));
    await act(() => settle());
    expect(toastText()).toBe('작성자 선생님의 닉네임을 블평0000으로 바꿨습니다.');
  });

  it('leaves 작성자 닉네임 초기화 out when the read says the author is an admin (75.1)', async () => {
    await openRead(
      { ...shared, author: { displayName: '다른운영', id: 8, admin: true } },
      {},
      admin,
    );
    const row = document.querySelector('.read-admin-row') as HTMLElement;
    expect(
      within(row)
        .getAllByRole('button')
        .map((each) => each.textContent),
    ).toEqual(['숨기기', '작성자 글쓰기 정지']);
  });

  it('says why when the server refuses an admin author', async () => {
    await openRead(
      shared,
      {
        'POST /api/v1/admin/users/7/reset-display-name': () => problem(400, 'adminNotSuspendable'),
      },
      admin,
    );
    fireEvent.click(screen.getByRole('button', { name: '작성자 닉네임 초기화' }));
    const dialog = screen.getByRole('dialog', { name: '이 회원의 닉네임을 초기화할까요?' });
    fireEvent.click(within(dialog).getByRole('button', { name: '초기화' }));
    await act(() => settle());
    expect(within(dialog).getByRole('alert').textContent).toBe(
      '관리자의 닉네임은 초기화할 수 없습니다.',
    );
  });
});
