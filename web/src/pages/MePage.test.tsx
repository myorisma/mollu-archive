import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import type { Me } from '../api';
import {
  clearCsrfCookie,
  fakeServer,
  heldAnswer,
  isOff,
  member,
  notLoggedIn,
  openAt,
  problem,
  setCsrfCookie,
  settle,
} from '../testing/fakeServer';

beforeEach(() => {
  openAt('/me');
  setCsrfCookie('me-token');
});

afterEach(() => {
  cleanup();
  clearCsrfCookie();
  vi.unstubAllGlobals();
  openAt('/');
});

function serveMember(me: Me, patch?: () => Response | Promise<Response>) {
  return fakeServer({
    'GET /api/v1/me': () => Response.json(me),
    'PATCH /api/v1/me': patch ?? (() => Response.json(member({ displayName: '새이름' }))),
    'POST /logout': () => new Response(null, { status: 204 }),
    'GET /api/v1/me/passkeys': () => Response.json({ passkeys: [] }),
  });
}

/** 프로필's definition list (direction.md 5.10b). */
function details(): HTMLElement {
  return document.querySelector('dl.details') as HTMLElement;
}

function nameInput(): HTMLInputElement {
  return screen.getByRole('textbox', { name: '새 닉네임' }) as HTMLInputElement;
}

function renameButton(): HTMLButtonElement {
  return screen.getByRole('button', { name: '바꾸기' }) as HTMLButtonElement;
}

/** The sidebar, whose foot holds the account row (direction.md 31.1). */
function accountPlace(): HTMLElement {
  return document.querySelector('.frame-side') as HTMLElement;
}

/** Home, where a logout on a member's page lands, with no notice (spec 7). */
async function landedHome() {
  await screen.findByRole('heading', { level: 1, name: '몰루 아카이브' });
  expect(window.location.pathname).toBe('/');
  expect(screen.queryByText('로그인하면 볼 수 있는 페이지예요')).toBeNull();
}

describe('MePage', () => {
  it("shows the member's name, role and join date under 프로필", async () => {
    serveMember(member());
    render(<App />);

    await screen.findByRole('textbox', { name: '새 닉네임' });
    const list = details();
    expect(list.textContent).toContain('닉네임테스트선생 선생님');
    expect(list.textContent).toContain('역할회원');
    // The linked logins are the rows of 로그인 방법 now.
    expect(list.textContent).not.toContain('연결된 로그인');
    expect(screen.getByRole('heading', { level: 2, name: '프로필' })).toBeTruthy();
    // 01:00 UTC is 10:00 in Korea, the same day.
    expect(list.textContent).toContain('가입일2026년 11월 27일');
  });

  it('gives the join date as the date in Korea', async () => {
    // 15:30 UTC on the 26th is 00:30 on the 27th in Korea.
    serveMember(member({ joinedAt: '2026-11-26T15:30:00Z' }));
    render(<App />);

    await screen.findByRole('textbox', { name: '새 닉네임' });
    expect(details().textContent).toContain('가입일2026년 11월 27일');
  });

  it('says "관리자" for the admin', async () => {
    serveMember(member({ role: 'admin' }));
    render(<App />);

    await screen.findByRole('textbox', { name: '새 닉네임' });
    expect(details().textContent).toContain('역할관리자');
  });

  it('sends the new name with the CSRF token and shows what the server stored', async () => {
    const server = serveMember(member());
    render(<App />);
    await screen.findByRole('textbox', { name: '새 닉네임' });

    fireEvent.change(nameInput(), { target: { value: '  새이름 ' } });
    fireEvent.click(renameButton());

    expect((await screen.findByRole('status')).textContent).toBe('닉네임을 바꿨습니다.');
    expect(details().textContent).toContain('새이름 선생님');
    expect(nameInput().value).toBe('새이름');
    // The account place shows the new name at once.
    expect(within(accountPlace()).getByText('새이름 선생님')).toBeTruthy();

    const patch = server.sent.find((request) => request.method === 'PATCH');
    expect(patch?.url).toBe('/api/v1/me');
    expect(patch?.body).toEqual({ displayName: '  새이름 ' });
    expect(patch?.headers.get('X-XSRF-TOKEN')).toBe('me-token');
  });

  it('sends once while the answer is out, and keeps the controls in the tab order', async () => {
    const held = heldAnswer();
    const server = serveMember(member(), held.answer);
    render(<App />);
    await screen.findByRole('textbox', { name: '새 닉네임' });
    fireEvent.change(nameInput(), { target: { value: '새이름' } });

    const send = renameButton();
    fireEvent.click(send);

    // Busy reads as words (direction.md 51.4); never `disabled`, which drops the focus.
    expect(send.textContent).toBe('바꾸는 중');
    expect(send.disabled).toBe(false);
    expect(nameInput().readOnly).toBe(true);
    expect(nameInput().disabled).toBe(false);
    fireEvent.click(send);
    fireEvent.submit(send.closest('form') as HTMLFormElement);
    expect(server.requests().filter((request) => request === 'PATCH /api/v1/me')).toHaveLength(1);

    await act(async () => held.release(Response.json(member({ displayName: '새이름' }))));
    expect((await screen.findByRole('status')).textContent).toBe('닉네임을 바꿨습니다.');
    expect(renameButton().textContent).toBe('바꾸기');
    expect(nameInput().readOnly).toBe(false);
  });

  it('puts every row action at its row end as a text action, the danger ones muted (51.3, 51.5)', async () => {
    serveMember(member());
    render(<App />);
    await screen.findByRole('textbox', { name: '새 닉네임' });
    const main = screen.getByRole('main');
    expect(within(main).getByRole('heading', { level: 2, name: '계정' })).toBeTruthy();
    for (const name of ['로그아웃', '탈퇴하기']) {
      const action = within(main).getByRole('button', { name });
      expect(action.classList.contains('text-action'), name).toBe(true);
      expect(action.closest('.account-row'), name).toBeTruthy();
    }
    expect(
      within(main)
        .getByRole('button', { name: '탈퇴하기' })
        .classList.contains('text-action-danger'),
    ).toBe(true);
    expect(within(main).queryByRole('button', { name: '로그아웃' })?.classList).not.toContain(
      'text-action-danger',
    );
    expect(main.querySelector('.button, .tool-button')).toBeNull();
  });

  it('is a text action, never off (direction.md 51.3, 51.4)', async () => {
    serveMember(member());
    render(<App />);
    await screen.findByRole('textbox', { name: '새 닉네임' });

    expect(renameButton().className).toBe('text-action');
    expect(renameButton().type).toBe('submit');
    expect(isOff(renameButton())).toBe(false);
  });

  it('sends nothing for the same name, an empty one and one too long, and goes to the field', async () => {
    const server = serveMember(member());
    render(<App />);
    await screen.findByRole('textbox', { name: '새 닉네임' });

    for (const value of [' 테스트선생 ', '', '가'.repeat(17)]) {
      fireEvent.change(nameInput(), { target: { value } });
      renameButton().focus();
      fireEvent.click(renameButton());
      expect(document.activeElement).toBe(nameInput());
    }
    expect(server.requests()).not.toContain('PATCH /api/v1/me');
    // 16 Hangul syllables as 32 jamo (NFD): the server counts them after NFC.
    fireEvent.change(nameInput(), { target: { value: '가'.normalize('NFD').repeat(16) } });
    fireEvent.click(renameButton());
    expect(server.requests()).toContain('PATCH /api/v1/me');
  });

  it('describes the field with what a 바꾸기 needs', async () => {
    serveMember(member());
    render(<App />);
    await screen.findByRole('textbox', { name: '새 닉네임' });

    const ids = (nameInput().getAttribute('aria-describedby') ?? '').split(' ');
    expect(document.getElementById(ids[0])?.textContent).toBe(
      '지금 닉네임과 다른 1~16자 이름을 입력하면 바꿀 수 있습니다.',
    );
    expect(ids).toHaveLength(2);
  });

  it("shows the server's reason when the name is refused, and keeps the old one", async () => {
    serveMember(member(), () => problem(400, 'invalidDisplayName'));
    render(<App />);
    await screen.findByRole('textbox', { name: '새 닉네임' });

    fireEvent.change(nameInput(), { target: { value: 'admin' } });
    fireEvent.click(renameButton());

    expect(
      (await within(screen.getByRole('main')).findByText(/쓸 수 없는 닉네임입니다/)).getAttribute(
        'role',
      ),
    ).toBe('alert');
    expect(details().textContent).toContain('테스트선생 선생님');
    expect(isOff(renameButton())).toBe(false);
  });

  it('goes home with the login notice when the session ended meanwhile', async () => {
    serveMember(member(), notLoggedIn);
    render(<App />);
    await screen.findByRole('textbox', { name: '새 닉네임' });

    fireEvent.change(nameInput(), { target: { value: '새이름' } });
    fireEvent.click(renameButton());

    // As a guest who opened the page (spec 7): home, with the notice and 로그인 opening the popup.
    const main = screen.getByRole('main');
    expect((await within(main).findByRole('status')).textContent).toBe(
      '로그인하면 볼 수 있는 페이지예요',
    );
    const login = within(main).getByRole('button', { name: '로그인' });
    expect(login.getAttribute('aria-haspopup')).toBe('dialog');
    expect(screen.getByRole('heading', { level: 1, name: '몰루 아카이브' })).toBeTruthy();
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('logs out from the page', async () => {
    const server = serveMember(member());
    render(<App />);
    await screen.findByRole('textbox', { name: '새 닉네임' });

    const main = screen.getByRole('main');
    fireEvent.click(within(main).getByRole('button', { name: '로그아웃' }));

    await landedHome();
    // Logging out is no surprise: no alert.
    expect(screen.queryByRole('alert')).toBeNull();
    expect(server.requests()).toContain('POST /logout');
  });

  it('stays logged out when a rename answers after the logout', async () => {
    const held = heldAnswer();
    serveMember(member(), held.answer);
    render(<App />);
    await screen.findByRole('textbox', { name: '새 닉네임' });

    fireEvent.change(nameInput(), { target: { value: '새이름' } });
    fireEvent.click(renameButton());
    fireEvent.click(within(screen.getByRole('main')).getByRole('button', { name: '로그아웃' }));
    await landedHome();

    await act(async () => {
      held.release(Response.json(member({ displayName: '새이름' })));
      await settle();
    });

    expect(window.location.pathname).toBe('/');
    expect(within(accountPlace()).getByRole('button', { name: '로그인' })).toBeTruthy();
    expect(within(accountPlace()).queryByText('새이름 선생님')).toBeNull();
  });

  it('asks a visitor to log in (401)', async () => {
    fakeServer({ 'GET /api/v1/me': notLoggedIn });
    render(<App />);

    // A member's page sends a guest home with the notice (spec 7, 2026-12-04).
    expect(await screen.findByText('로그인하면 볼 수 있는 페이지예요')).toBeTruthy();
    expect(window.location.pathname).toBe('/');
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('says so when the server could not say who it is, and not that nobody is logged in', async () => {
    fakeServer({ 'GET /api/v1/me': () => problem(500) });
    render(<App />);

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe(
      '내 정보를 불러오지 못했습니다. 잠시 뒤 다시 시도해 주세요. (HTTP 500)',
    );
    expect(screen.queryByText(/로그인하지 않았습니다/)).toBeNull();
  });

  it('says it is loading until the server answers', () => {
    fakeServer({ 'GET /api/v1/me': () => new Promise<Response>(() => {}) });
    render(<App />);

    expect(screen.getByRole('status').textContent).toBe('불러오는 중입니다.');
  });
});
