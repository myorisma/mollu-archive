import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { readLinkFlag } from '../accountLinks';
import type { Me, SignupStatus } from '../api';
import {
  clearCsrfCookie,
  fakeServer,
  heldAnswer,
  isOff,
  member,
  notLoggedIn,
  openAt,
  problem,
  type Sent,
  setCsrfCookie,
  signupStatus,
} from '../testing/fakeServer';
import { doneToast } from '../testing/toasts';

const goTo = vi.hoisted(() => vi.fn());
vi.mock('../navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../navigation')>()),
  goTo,
}));

beforeEach(() => {
  openAt('/me');
  setCsrfCookie('settings-token');
});

afterEach(() => {
  cleanup();
  clearCsrfCookie();
  vi.unstubAllGlobals();
  goTo.mockReset();
  openAt('/');
});

const BOTH: Me['identities'] = [{ provider: 'google' }, { provider: 'discord' }];

type Answer = (request: Sent) => Response | Promise<Response>;

/** 내 정보 of [me], with `GET /signup` answering [status] and any [routes] more. */
function serve(
  me: Me = member(),
  {
    status = signupStatus(),
    routes = {},
  }: { status?: SignupStatus; routes?: Record<string, Answer> } = {},
) {
  return fakeServer({
    'GET /api/v1/me': () => Response.json(me),
    'GET /api/v1/signup': () => Response.json(status),
    'GET /api/v1/me/passkeys': () => Response.json([]),
    'GET /api/v1/students': () => Response.json({ students: [] }),
    ...routes,
  });
}

function main(): HTMLElement {
  return screen.getByRole('main');
}

/** The social row of [name] ("Google" or "Discord"). */
function row(name: string): HTMLElement {
  const rows = Array.from(document.querySelectorAll<HTMLElement>('.account-row'));
  const found = rows.find((each) => each.querySelector('.account-name')?.textContent === name);
  if (!found) throw new Error(`no row ${name}`);
  return found;
}

/**
 * The button [label] in the social row of [name], waited for: the rows and their buttons render
 * after the providers answer and change name while a link starts, so a query right after
 * [settled] or after a click can run before the button is there under that name.
 */
async function rowButton(name: string, label: string): Promise<HTMLElement> {
  return waitFor(() => within(row(name)).getByRole('button', { name: label }));
}

async function settled(): Promise<void> {
  await screen.findByRole('heading', { level: 2, name: '인증 및 보안' });
  // The providers' answer: every row not linked then has 연결하기 or the off line. A linked row's
  // 연결 끊기 comes from `me` alone, before that answer, so it is no sign of it.
  await waitFor(() => {
    const rows = Array.from(document.querySelectorAll('.account-row'));
    expect(rows).not.toHaveLength(0);
    for (const each of rows) {
      if (each.querySelector('.account-state')?.textContent !== '연결 안 됨') continue;
      expect(each.querySelector('button, .account-off')).toBeTruthy();
    }
  });
}

describe('내 정보 account settings', () => {
  it('has the 명함 and 기본 정보, then 인증 및 보안 with 연결된 계정 and 패스키, and no 계정 group', async () => {
    serve();
    render(<App />);
    await settled();

    const headings = within(main())
      .getAllByRole('heading')
      .map((heading) => `${heading.tagName} ${heading.textContent}`);
    expect(headings).toEqual([
      'H1 내 정보',
      'H2 명함',
      'H2 기본 정보',
      'H2 인증 및 보안',
      'H3 연결된 계정',
      'H3 패스키',
    ]);
    expect(document.title).toBe('내 정보 · 몰루 아카이브');
  });

  it('shows the rows, keeps the last account, and guides to link both', async () => {
    serve();
    render(<App />);
    await settled();

    const google = row('Google');
    expect(within(google).getByText('연결됨')).toBeTruthy();
    const unlink = within(google).getByRole('button', { name: '연결 끊기' });
    expect(isOff(unlink)).toBe(true);
    const hint = document.getElementById(unlink.getAttribute('aria-describedby') ?? '');
    expect(hint?.textContent).toBe(
      'Google이나 Discord 가운데 하나는 남아 있어야 해서 끊을 수 없습니다. 다른 계정을 먼저 연결해 주세요.',
    );
    fireEvent.click(unlink);
    expect(screen.queryByRole('dialog')).toBeNull();
    // The press moves the focus to the reason line under the row (51.4).
    expect(document.activeElement).toBe(hint);

    const discord = row('Discord');
    expect(within(discord).getByText('연결 안 됨')).toBeTruthy();
    expect(within(discord).getByRole('button', { name: '연결하기' })).toBeTruthy();
    expect(
      screen.getByText('둘 다 연결해 두면 하나를 쓸 수 없게 되어도 로그인할 수 있습니다.'),
    ).toBeTruthy();
  });

  it('shows a provider that is off without a button, and shortens the hint', async () => {
    serve(member(), { status: signupStatus({ providers: ['google'] }) });
    render(<App />);
    await settled();

    const discord = row('Discord');
    expect(within(discord).getByText('지금은 연결할 수 없습니다.')).toBeTruthy();
    expect(within(discord).queryByRole('button')).toBeNull();
    const unlink = await rowButton('Google', '연결 끊기');
    expect(
      document.getElementById(unlink.getAttribute('aria-describedby') ?? '')?.textContent,
    ).toBe('Google이나 Discord 가운데 하나는 남아 있어야 해서 끊을 수 없습니다.');
    expect(screen.queryByText(/둘 다 연결해 두면/)).toBeNull();
  });

  it('keeps a linked provider that is off, which can be unlinked', async () => {
    serve(member({ identities: BOTH }), { status: signupStatus({ providers: ['google'] }) });
    render(<App />);
    await settled();

    const unlink = await rowButton('Discord', '연결 끊기');
    expect(isOff(unlink)).toBe(false);
    expect(screen.queryByText(/둘 다 연결해 두면/)).toBeNull();
  });

  // ---- linking ----

  it('starts a link with a POST and the CSRF header, and opens the start address here', async () => {
    const held = heldAnswer();
    const server = serve(member(), {
      routes: { 'POST /api/v1/me/identities/discord/link': held.answer },
    });
    render(<App />);
    await settled();

    const button = await rowButton('Discord', '연결하기');
    fireEvent.click(button);
    expect(button.textContent).toBe('연결하는 중');
    expect(isOff(button)).toBe(true);
    fireEvent.click(button);
    expect(server.requests().filter((each) => each.startsWith('POST'))).toHaveLength(1);
    const post = server.sent.find((each) => each.method === 'POST');
    expect(post?.headers.get('X-XSRF-TOKEN')).toBe('settings-token');

    await act(async () =>
      held.release(Response.json({ location: '/oauth2/authorization/discord?return=/me' })),
    );
    expect(goTo).toHaveBeenCalledWith('/oauth2/authorization/discord?return=/me');
    expect(button.textContent).toBe('연결하는 중');

    // Back from the provider through the back-forward cache: the start is over.
    act(() => {
      window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: false }));
    });
    expect(button.textContent).toBe('연결하는 중');
    act(() => {
      window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
    });
    expect(button.textContent).toBe('연결하기');
    expect(isOff(button)).toBe(false);
  });

  it('reloads me when the provider is linked already', async () => {
    let me = member();
    const server = serve(member(), {
      routes: {
        'GET /api/v1/me': () => Response.json(me),
        'POST /api/v1/me/identities/discord/link': () => {
          me = member({ identities: BOTH });
          return problem(409, 'providerAlreadyLinked');
        },
      },
    });
    render(<App />);
    await settled();

    fireEvent.click(await rowButton('Discord', '연결하기'));
    const toast = await screen.findByRole('alert');
    expect(toast.textContent).toBe('이미 연결한 로그인 방법입니다.');
    await waitFor(() => expect(within(row('Discord')).getByText('연결됨')).toBeTruthy());
    // The button became 연결 끊기: the focus is on it, not lost to the body.
    const unlink = await rowButton('Discord', '연결 끊기');
    await waitFor(() => expect(document.activeElement).toBe(unlink));
    expect(server.requests().filter((each) => each === 'GET /api/v1/me')).toHaveLength(2);
    expect(goTo).not.toHaveBeenCalled();
  });

  it('reloads the providers when the provider is off now', async () => {
    let status = signupStatus();
    // The second answer, held until the toast is up, so the row loses its button after the click.
    let answer: (response: Response) => void = () => {};
    let held = false;
    serve(member(), {
      routes: {
        'GET /api/v1/signup': () =>
          held
            ? new Promise<Response>((resolve) => {
                answer = resolve;
              })
            : Response.json(status),
        'POST /api/v1/me/identities/discord/link': () => {
          status = signupStatus({ providers: ['google'] });
          held = true;
          return problem(400, 'providerOff');
        },
      },
    });
    render(<App />);
    await settled();

    fireEvent.click(await rowButton('Discord', '연결하기'));
    const toast = await screen.findByRole('alert');
    expect(toast.textContent).toBe('지금은 연결할 수 없는 로그인 방법입니다.');
    await act(async () => answer(Response.json(status)));
    // The row has no button now: the focus is on the area's heading (65.2).
    await within(row('Discord')).findByText('지금은 연결할 수 없습니다.');
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: '연결된 계정' }));
  });

  it('says the start failed for anything else, and goes home when the session ended', async () => {
    let answer = () => problem(500);
    serve(member(), { routes: { 'POST /api/v1/me/identities/discord/link': () => answer() } });
    render(<App />);
    await settled();

    fireEvent.click(await rowButton('Discord', '연결하기'));
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Discord 연결을 시작하지 못했습니다. 다시 시도해 주세요.',
    );

    answer = notLoggedIn;
    fireEvent.click(await rowButton('Discord', '연결하기'));
    expect(await screen.findByText('로그인하면 볼 수 있는 페이지예요')).toBeTruthy();
    expect(window.location.pathname).toBe('/');
  });

  it.each([
    ['done', 'status', 'Discord 계정을 연결했습니다.'],
    [
      'already',
      'alert',
      '이미 다른 Discord 계정이 연결되어 있습니다. 바꾸려면 먼저 연결을 끊어 주세요.',
    ],
    [
      'taken',
      'alert',
      '이 Discord 계정은 이미 다른 회원과 연결되어 있어 연결할 수 없습니다. 계정은 합칠 수 없습니다.',
    ],
    ['cancelled', 'status', 'Discord 연결을 취소했습니다.'],
    ['error', 'alert', 'Discord 계정을 연결하지 못했습니다. 다시 시도해 주세요.'],
  ])(
    'shows the link result %s as a toast, focuses the row, and removes the flag',
    async (result, role, text) => {
      openAt(`/me?link=${result}&provider=discord`);
      serve(member({ identities: BOTH }));
      render(<App />);

      if (role === 'status') await waitFor(() => expect(doneToast()).toBe(text));
      else expect((await screen.findByRole('alert')).textContent).toBe(text);
      const unlink = await rowButton('Discord', '연결 끊기');
      await waitFor(() => expect(document.activeElement).toBe(unlink));
      await waitFor(() => expect(window.location.search).toBe(''));
      expect(window.location.pathname).toBe('/me');
    },
  );

  it('waits for the providers before it focuses 연결하기 after a cancelled link', async () => {
    openAt('/me?link=cancelled&provider=discord');
    let answer: (response: Response) => void = () => {};
    serve(member(), {
      routes: {
        'GET /api/v1/signup': () =>
          new Promise<Response>((resolve) => {
            answer = resolve;
          }),
      },
    });
    render(<App />);
    await waitFor(() => expect(doneToast()).toBe('Discord 연결을 취소했습니다.'));
    await act(async () => answer(Response.json(signupStatus())));

    const relink = await rowButton('Discord', '연결하기');
    await waitFor(() => expect(document.activeElement).toBe(relink));
  });

  it('shows nothing for a flag it does not know, and still removes it', async () => {
    openAt('/me?link=pwned&provider=discord');
    serve();
    render(<App />);
    await settled();
    await waitFor(() => expect(window.location.search).toBe(''));
    expect(doneToast()).toBe('');
    expect(screen.queryByRole('alert')).toBeNull();

    cleanup();
    openAt('/me?link=done&provider=Evil%20Corp');
    serve();
    render(<App />);
    await settled();
    await waitFor(() => expect(window.location.search).toBe(''));
    expect(doneToast()).toBe('');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByText(/Evil/)).toBeNull();
  });

  it('reads the flag apart from the rest of the query', () => {
    expect(readLinkFlag('?a=1&link=done&provider=google')).toEqual({
      flag: { result: 'done', provider: 'google' },
      present: true,
      rest: '?a=1',
    });
    expect(readLinkFlag('?provider=google')).toEqual({
      flag: null,
      present: false,
      rest: '?provider=google',
    });
    expect(readLinkFlag('?link=done')).toEqual({ flag: null, present: true, rest: '' });
  });

  // ---- unlinking ----

  it('unlinks after the confirm, and gives the focus to 연결하기', async () => {
    const server = serve(member({ identities: BOTH }), {
      routes: { 'DELETE /api/v1/me/identities/google': () => new Response(null, { status: 204 }) },
    });
    render(<App />);
    await settled();

    fireEvent.click(await rowButton('Google', '연결 끊기'));
    const dialog = screen.getByRole('dialog', { name: 'Google 연결 끊기' });
    expect(
      within(dialog).getByText(/끊으면 Google로는 이 계정에 로그인할 수 없습니다/),
    ).toBeTruthy();
    expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: '취소' }));

    fireEvent.click(within(dialog).getByRole('button', { name: '연결 끊기' }));
    await waitFor(() => expect(doneToast()).toBe('Google 연결을 끊었습니다.'));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(within(row('Google')).getByText('연결 안 됨')).toBeTruthy();
    const relink = await rowButton('Google', '연결하기');
    await waitFor(() => expect(document.activeElement).toBe(relink));
    const request = server.sent.find((each) => each.method === 'DELETE');
    expect(request?.headers.get('X-XSRF-TOKEN')).toBe('settings-token');
    // The other account is the last one now.
    expect(isOff(await rowButton('Discord', '연결 끊기'))).toBe(true);
  });

  it('closes on lastSocialAccount, reloads me and focuses the row', async () => {
    let me = member({ identities: BOTH });
    const server = serve(me, {
      routes: {
        'GET /api/v1/me': () => Response.json(me),
        'DELETE /api/v1/me/identities/google': () => {
          me = member({ identities: [{ provider: 'google' }] });
          return problem(409, 'lastSocialAccount');
        },
      },
    });
    render(<App />);
    await settled();

    fireEvent.click(await rowButton('Google', '연결 끊기'));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '연결 끊기' }));
    const toast = await screen.findByRole('alert');
    expect(toast.textContent).toBe(
      'Google이나 Discord 가운데 하나는 남아 있어야 해서 끊을 수 없습니다.',
    );
    expect(screen.queryByRole('dialog')).toBeNull();
    const kept = await rowButton('Google', '연결 끊기');
    await waitFor(() => expect(document.activeElement).toBe(kept));
    await waitFor(() => expect(within(row('Discord')).getByText('연결 안 됨')).toBeTruthy());
    expect(server.requests().filter((each) => each === 'GET /api/v1/me')).toHaveLength(2);
  });

  it('keeps the provider that designates the admin, with its own hint', async () => {
    serve(member({ role: 'admin', identities: BOTH, adminProvider: 'google' }));
    render(<App />);
    await settled();

    const unlink = await rowButton('Google', '연결 끊기');
    expect(isOff(unlink)).toBe(true);
    expect(unlink.getAttribute('aria-haspopup')).toBeNull();
    expect(
      document.getElementById(unlink.getAttribute('aria-describedby') ?? '')?.textContent,
    ).toBe('관리자로 지정된 계정이라 끊을 수 없습니다.');
    fireEvent.click(unlink);
    expect(screen.queryByRole('dialog')).toBeNull();
    // The admin's other login can go.
    const other = await rowButton('Discord', '연결 끊기');
    expect(isOff(other)).toBe(false);
    expect(other.getAttribute('aria-describedby')).toBeNull();

    // Alone, it still says the admin's reason: linking another does not lift it.
    cleanup();
    serve(member({ role: 'admin', identities: [{ provider: 'google' }], adminProvider: 'google' }));
    render(<App />);
    await settled();
    const alone = await rowButton('Google', '연결 끊기');
    expect(document.getElementById(alone.getAttribute('aria-describedby') ?? '')?.textContent).toBe(
      '관리자로 지정된 계정이라 끊을 수 없습니다.',
    );
  });

  it('closes on adminIdentity, reloads me and focuses the row', async () => {
    let me = member({ identities: BOTH });
    const server = serve(me, {
      routes: {
        'GET /api/v1/me': () => Response.json(me),
        'DELETE /api/v1/me/identities/google': () => {
          me = member({ role: 'admin', identities: BOTH, adminProvider: 'google' });
          return problem(409, 'adminIdentity');
        },
      },
    });
    render(<App />);
    await settled();

    fireEvent.click(await rowButton('Google', '연결 끊기'));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '연결 끊기' }));
    const toast = await screen.findByRole('alert');
    expect(toast.textContent).toBe('관리자로 지정된 로그인 방법은 끊을 수 없습니다.');
    expect(screen.queryByRole('dialog')).toBeNull();
    const kept = await rowButton('Google', '연결 끊기');
    await waitFor(() => expect(document.activeElement).toBe(kept));
    await waitFor(() =>
      expect(isOff(within(row('Google')).getByRole('button', { name: '연결 끊기' }))).toBe(true),
    );
    expect(server.requests().filter((each) => each === 'GET /api/v1/me')).toHaveLength(2);
  });

  it('says an unlink that is already done as done (404)', async () => {
    serve(member({ identities: BOTH }), {
      routes: { 'DELETE /api/v1/me/identities/discord': () => problem(404, 'identityNotFound') },
    });
    render(<App />);
    await settled();

    fireEvent.click(await rowButton('Discord', '연결 끊기'));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '연결 끊기' }));
    await waitFor(() => expect(doneToast()).toBe('이미 끊은 연결입니다.'));
  });

  it('keeps the dialog open with its error line for any other failure', async () => {
    const held = heldAnswer();
    serve(member({ identities: BOTH }), {
      routes: { 'DELETE /api/v1/me/identities/discord': held.answer },
    });
    render(<App />);
    await settled();

    fireEvent.click(await rowButton('Discord', '연결 끊기'));
    const dialog = screen.getByRole('dialog');
    const confirm = within(dialog).getByRole('button', { name: '연결 끊기' });
    fireEvent.click(confirm);
    expect(confirm.textContent).toBe('끊는 중');
    expect(isOff(confirm)).toBe(true);

    await act(async () => held.release(problem(500)));
    expect(within(dialog).getByRole('alert').textContent).toBe(
      '연결을 끊지 못했습니다. 다시 시도해 주세요.',
    );
    expect(screen.getByRole('dialog')).toBe(dialog);
    expect(confirm.textContent).toBe('연결 끊기');
  });

  // ---- withdrawal ----

  it('leaves after the check, and lands home with "탈퇴했습니다." once', async () => {
    const server = serve(member(), {
      routes: { 'DELETE /api/v1/me': () => new Response(null, { status: 204 }) },
    });
    render(<App />);
    await settled();

    fireEvent.click(within(main()).getByRole('button', { name: '회원 탈퇴' }));
    const dialog = screen.getByRole('dialog', { name: '탈퇴할까요?' });
    // Not inside the 회원 탈퇴 paragraph: a paragraph holds no heading.
    expect(dialog.closest('p')).toBeNull();
    expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: '취소' }));
    expect(
      within(dialog)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual([
      '내가 쓴 택틱 모두(비공개·링크 공유·전체 공개, 임시저장본 포함)',
      '내 좋아요',
      '연결한 로그인 방법과 패스키',
    ]);
    const leave = within(dialog).getByRole('button', { name: '탈퇴하기' });
    const check = within(dialog).getByRole('checkbox', {
      name: '되돌릴 수 없다는 것을 확인했습니다',
    });
    // On without the check (51.4): a press moves the focus to the check, its error its description.
    expect(isOff(leave)).toBe(false);
    fireEvent.click(leave);
    expect(server.requests()).not.toContain('DELETE /api/v1/me');
    expect(document.activeElement).toBe(check);
    expect(check.getAttribute('aria-invalid')).toBe('true');
    expect(document.getElementById(check.getAttribute('aria-describedby') ?? '')?.textContent).toBe(
      '확인에 체크하면 탈퇴할 수 있습니다.',
    );

    fireEvent.click(check);
    expect(check.getAttribute('aria-invalid')).toBeNull();
    fireEvent.click(leave);

    await screen.findByRole('heading', { level: 1, name: '몰루 아카이브' });
    expect(window.location.pathname).toBe('/');
    // A done toast now, not a line in the page (direction.md 65.5).
    await waitFor(() => expect(doneToast()).toBe('탈퇴했습니다.'));
    expect(within(main()).queryByRole('status')).toBeNull();
    expect(screen.queryByText('로그인하면 볼 수 있는 페이지예요')).toBeNull();
    // Home draws the line from the entry at once and takes it off the entry in its effect, a
    // later task: wait for that.
    await waitFor(() => expect(window.history.state?.usr ?? null).toBeNull());
    const request = server.sent.find((each) => each.method === 'DELETE');
    expect(request?.headers.get('X-XSRF-TOKEN')).toBe('settings-token');

    // Once is once: a member page reached again (back) goes home without it.
    act(() => {
      window.history.pushState(null, '', '/me');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    await waitFor(() => expect(window.location.pathname).toBe('/'));
    await screen.findByRole('heading', { level: 1, name: '몰루 아카이브' });
    expect(within(main()).queryByText('탈퇴했습니다.')).toBeNull();
    expect(screen.queryByText('로그인하면 볼 수 있는 페이지예요')).toBeNull();
  });

  it('keeps the dialog with the error line when leaving fails', async () => {
    let answer = () => problem(500);
    serve(member(), { routes: { 'DELETE /api/v1/me': () => answer() } });
    render(<App />);
    await settled();

    fireEvent.click(within(main()).getByRole('button', { name: '회원 탈퇴' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByRole('checkbox'));
    fireEvent.click(within(dialog).getByRole('button', { name: '탈퇴하기' }));
    expect((await within(dialog).findByRole('alert')).textContent).toBe(
      '탈퇴하지 못했습니다. 다시 시도해 주세요.',
    );

    answer = () => problem(403, 'adminCannotWithdraw');
    fireEvent.click(within(dialog).getByRole('button', { name: '탈퇴하기' }));
    await waitFor(() =>
      expect(within(dialog).getByRole('alert').textContent).toBe(
        '관리자 계정은 탈퇴할 수 없습니다.',
      ),
    );
  });

  it('gives the admin no way to leave', async () => {
    serve(member({ role: 'admin' }));
    render(<App />);
    await settled();

    expect(within(main()).getByText('관리자 계정은 탈퇴할 수 없습니다.')).toBeTruthy();
    expect(within(main()).queryByRole('button', { name: '회원 탈퇴' })).toBeNull();
  });
});
