import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App, routes } from '../App';
import type { SignupStatus } from '../api';
import { TERMS_VERSION } from '../legal';
import {
  clearCsrfCookie,
  fakeServer,
  member,
  notLoggedIn,
  problem,
  setCsrfCookie,
  settle,
  signupStatus,
} from '../testing/fakeServer';
import { doneToast } from '../testing/toasts';

const goTo = vi.hoisted(() => vi.fn());
vi.mock('../navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../navigation')>()),
  goTo,
}));

beforeEach(() => setCsrfCookie('popup-token'));

afterEach(() => {
  cleanup();
  clearCsrfCookie();
  vi.unstubAllGlobals();
  goTo.mockReset();
  Reflect.deleteProperty(navigator, 'credentials');
});

const pending = (reason: 'signup' | 'reconsent', changes: Partial<SignupStatus> = {}) =>
  signupStatus({ signupOpen: true, pending: { provider: 'discord', reason }, ...changes });

/** The list at [entry] for a guest (or [me]), with `GET /signup` answering [status]. */
async function open(
  entry: string,
  {
    status = signupStatus(),
    me = notLoggedIn,
    answers = {},
  }: {
    status?: SignupStatus;
    me?: () => Response;
    answers?: Record<string, () => Response | Promise<Response>>;
  } = {},
) {
  const server = fakeServer({
    'GET /api/v1/me': me,
    'GET /api/v1/signup': () => Response.json(status),
    'DELETE /api/v1/signup': () => new Response(null, { status: 204 }),
    ...answers,
  });
  const router = createMemoryRouter(routes, { initialEntries: [entry] });
  render(<App router={router} />);
  await act(() => settle());
  return { server, router };
}

const address = (router: ReturnType<typeof createMemoryRouter>) =>
  `${router.state.location.pathname}${router.state.location.search}`;
const sidebar = () => document.querySelector('.frame-side') as HTMLElement;
const popup = (name = '로그인') => screen.getByRole('dialog', { name });
/** The footer's button words, in order. */
const footer = (dialog: HTMLElement) =>
  [...dialog.querySelectorAll('.dialog-actions button')].map((button) => button.textContent);

describe('step 1 (direction.md 5.10a)', () => {
  it("opens over the page from the sidebar's 로그인, with the ways to log in and the way back", async () => {
    await open('/terms');
    const login = within(sidebar()).getByRole('button', { name: '로그인' });
    login.focus();

    fireEvent.click(login);
    await act(() => settle());

    const dialog = popup();
    const google = within(dialog).getByRole('link', { name: 'Google 계정으로 계속하기' });
    expect(google.getAttribute('href')).toBe('/oauth2/authorization/google?return=%2Fterms');
    expect(
      within(dialog).getByRole('link', { name: 'Discord 계정으로 계속하기' }).getAttribute('href'),
    ).toBe('/oauth2/authorization/discord?return=%2Fterms');
    const passkey = within(dialog).getByRole('button', { name: '패스키로 로그인' });
    expect(passkey.getAttribute('aria-describedby')).not.toBeNull();
    expect(document.activeElement).toBe(google);
    expect(within(dialog).queryByRole('alert')).toBeNull();

    // The x closes it and gives the focus back.
    fireEvent.click(within(dialog).getByRole('button', { name: '닫기' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(login);
  });

  it('offers no Discord when the server has it off', async () => {
    await open('/terms', { status: signupStatus({ providers: ['google'] }) });

    fireEvent.click(within(sidebar()).getByRole('button', { name: '로그인' }));
    await act(() => settle());

    expect(within(popup()).queryByRole('link', { name: /Discord/ })).toBeNull();
    expect(within(popup()).getByRole('link', { name: /Google/ })).toBeTruthy();
  });

  it.each([
    { providers: ['discord'] as const, role: 'link', name: 'Discord 계정으로 계속하기' },
    { providers: [] as const, role: 'button', name: '패스키로 로그인' },
  ])(
    'keeps the focus in the popup when the server has no Google ($name)',
    async ({ providers, role, name }) => {
      let answer: (status: SignupStatus) => void = () => {};
      const late = new Promise<Response>((resolve) => {
        answer = (status) => resolve(Response.json(status));
      });
      await open('/terms', { answers: { 'GET /api/v1/signup': () => late } });

      fireEvent.click(within(sidebar()).getByRole('button', { name: '로그인' }));
      await act(() => settle());
      // Before the answer Google is assumed, and has the focus.
      expect(document.activeElement).toBe(within(popup()).getByRole('link', { name: /Google/ }));

      await act(async () => {
        answer(signupStatus({ providers: [...providers] }));
        await settle();
      });
      expect(within(popup()).queryByRole('link', { name: /Google/ })).toBeNull();
      expect(document.activeElement).toBe(within(popup()).getByRole(role, { name }));
    },
  );

  it('comes back to the page with its conditions', async () => {
    await open('/tactics?boss=binah', {
      answers: { 'GET /api/v1/tactics?boss=binah': () => Response.json({ items: [] }) },
    });

    fireEvent.click(within(sidebar()).getByRole('button', { name: '로그인' }));

    expect(
      within(popup())
        .getByRole('link', { name: /Google/ })
        .getAttribute('href'),
    ).toBe('/oauth2/authorization/google?return=%2Ftactics%3Fboss%3Dbinah');
  });
});

describe('the ?login= flag (spec 14 item 70)', () => {
  it.each([
    ['error', '로그인하지 못했어요. 다시 시도해 주세요.'],
    ['cancelled', '로그인을 취소했어요.'],
  ])('opens step 1 with the line for %s and takes the flag off the address', async (flag, line) => {
    const { router } = await open(`/terms?login=${flag}`);

    expect(within(popup()).getByRole('alert').textContent).toBe(line);
    expect(address(router)).toBe('/terms');
    // The way back leaves the flag out.
    expect(
      within(popup())
        .getByRole('link', { name: /Google/ })
        .getAttribute('href'),
    ).toBe('/oauth2/authorization/google?return=%2Fterms');
  });

  it('ignores a value it does not know, and leaves it in the address', async () => {
    const { router } = await open('/terms?login=other');

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(address(router)).toBe('/terms?login=other');
  });

  it('opens nothing for a member, and still takes the flag off', async () => {
    const { router, server } = await open('/terms?login=signup', {
      me: () => Response.json(member()),
    });

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(address(router)).toBe('/terms');
    expect(server.requests()).not.toContain('GET /api/v1/signup');
  });

  it('shows the closed notice for `signup` with no waiting login while sign-up is closed', async () => {
    await open('/terms?login=signup', { status: signupStatus({ signupOpen: false }) });

    const dialog = popup('가입');
    expect(within(dialog).getByText('지금은 가입을 받지 않아요.')).toBeTruthy();
    // The x and the step's own 닫기 both close it.
    const closes = within(dialog).getAllByRole('button', { name: '닫기' });
    expect(closes).toHaveLength(2);
    fireEvent.click(closes[1]);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it.each([
    ['signup', 'a 500', () => problem(500)],
    ['signup', 'a cut connection', () => Promise.reject(new TypeError('Load failed'))],
    ['consent', 'a 500', () => problem(500)],
    ['consent', 'a cut connection', () => Promise.reject(new TypeError('Load failed'))],
  ])(
    'says a lost login for %s when its one question ends in %s, and keeps the way back',
    async (flag, _, answer) => {
      const { router } = await open(`/me/tactics?login=${flag}`, {
        answers: { 'GET /api/v1/signup': answer },
      });

      expect(address(router)).toBe('/');
      expect(within(popup()).getByRole('alert').textContent).toBe(
        '로그인하지 못했어요. 다시 시도해 주세요.',
      );
      expect(
        within(popup())
          .getByRole('link', { name: /Google/ })
          .getAttribute('href'),
      ).toBe('/oauth2/authorization/google?return=%2Fme%2Ftactics');
    },
  );

  it('opens nothing when the waiting login ran out while sign-up is open', async () => {
    await open('/terms?login=signup', { status: signupStatus({ signupOpen: true }) });

    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('step 2: 가입', () => {
  it('signs up with the name and the two checks, then loads the page it started on', async () => {
    const { server } = await open('/terms?login=signup', {
      status: pending('signup'),
      answers: { 'POST /api/v1/signup': () => Response.json(member()) },
    });
    const dialog = popup('가입');
    expect(within(dialog).getByText(/Discord 계정으로 처음 오셨어요/)).toBeTruthy();
    const submit = within(dialog).getByRole('button', { name: '가입하기' });
    expect(submit.hasAttribute('aria-disabled')).toBe(false);
    expect(submit.className).toContain('ig-final');
    // rules §11: 취소 first, the yes on the right (5.2a), as in every 내 정보 dialog.
    expect(footer(dialog)).toEqual(['취소', '가입하기']);

    // direction.md 51.4: a press with a field missing focuses the first one, its hint its
    // description, and sends nothing.
    const nameBox = within(dialog).getByRole('textbox', { name: '닉네임' });
    const terms = within(dialog).getByRole('checkbox', {
      name: '이용약관에 동의하고, 개인정보 처리방침을 확인했습니다',
    });
    const adult = within(dialog).getByRole('checkbox', { name: '만 14세 이상입니다' });
    // direction.md 51.2b: the two links open new tabs, so each starts with the external-link icon.
    for (const name of ['이용약관', '개인정보 처리방침']) {
      expect(
        within(dialog)
          .getByRole('link', { name })
          .firstElementChild?.matches('svg.external-icon[aria-hidden="true"]'),
      ).toBe(true);
    }
    fireEvent.click(submit);
    await act(() => settle());
    expect(document.activeElement).toBe(nameBox);
    expect(nameBox.getAttribute('aria-invalid')).toBe('true');
    expect(server.sent.some((request) => request.method === 'POST')).toBe(false);

    fireEvent.change(nameBox, { target: { value: '새선생' } });
    fireEvent.click(submit);
    await act(() => settle());
    expect(document.activeElement).toBe(terms);
    expect(document.getElementById(terms.getAttribute('aria-describedby') ?? '')?.textContent).toBe(
      '닉네임을 입력하고 두 항목에 체크하면 가입할 수 있어요.',
    );

    fireEvent.click(terms);
    fireEvent.click(adult);
    expect(terms.getAttribute('aria-invalid')).toBeNull();
    fireEvent.click(submit);
    await act(() => settle());

    const sent = server.sent.find((request) => request.method === 'POST');
    expect(sent?.body).toEqual({
      termsVersion: TERMS_VERSION,
      ageConfirmed: true,
      displayName: '새선생',
    });
    expect(sent?.headers.get('X-XSRF-TOKEN')).toBe('popup-token');
    expect(goTo).toHaveBeenCalledWith('/terms');
  });

  it('drops the waiting login on 취소 and stays a guest on the page', async () => {
    const { server, router } = await open('/terms?login=signup', { status: pending('signup') });

    fireEvent.click(within(popup('가입')).getByRole('button', { name: '취소' }));
    await act(() => settle());

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(server.requests()).toContain('DELETE /api/v1/signup');
    expect(address(router)).toBe('/terms');
  });

  it('says a refused name in the popup and keeps the step', async () => {
    await open('/terms?login=signup', {
      status: pending('signup'),
      answers: { 'POST /api/v1/signup': () => problem(400, 'invalidDisplayName') },
    });
    const dialog = popup('가입');
    fireEvent.change(within(dialog).getByRole('textbox', { name: '닉네임' }), {
      target: { value: 'admin' },
    });
    fireEvent.click(
      within(dialog).getByRole('checkbox', {
        name: '이용약관에 동의하고, 개인정보 처리방침을 확인했습니다',
      }),
    );
    fireEvent.click(within(dialog).getByRole('checkbox', { name: '만 14세 이상입니다' }));
    fireEvent.click(within(dialog).getByRole('button', { name: '가입하기' }));

    expect((await within(dialog).findByRole('alert')).textContent).toMatch(
      /^쓸 수 없는 닉네임입니다/,
    );
    expect(popup('가입')).toBe(dialog);
    expect(goTo).not.toHaveBeenCalled();
  });
});

describe('step 2 against a stray press (2026-12-08)', () => {
  /** The popup's dialog, its box given a place on the screen, which jsdom has not. */
  const placed = (name: string) => {
    const dialog = popup(name) as HTMLDialogElement;
    dialog.getBoundingClientRect = () => new DOMRect(100, 100, 300, 300);
    return dialog;
  };
  const pressBackdrop = (dialog: HTMLElement) => {
    fireEvent.pointerDown(dialog, { clientX: 10, clientY: 10 });
    fireEvent.click(dialog, { clientX: 10, clientY: 10 });
  };

  it('keeps the name and the waiting login on a press on the backdrop', async () => {
    const { server } = await open('/terms?login=signup', { status: pending('signup') });
    const dialog = placed('가입');
    const name = within(dialog).getByRole('textbox', { name: '닉네임' }) as HTMLInputElement;
    fireEvent.change(name, { target: { value: '새선생' } });

    pressBackdrop(dialog);
    await act(() => settle());

    expect(popup('가입')).toBe(dialog);
    expect(name.value).toBe('새선생');
    expect(server.requests()).not.toContain('DELETE /api/v1/signup');
  });

  it('keeps 약관 동의 and its waiting login on a press on the backdrop, even with nothing ticked', async () => {
    const { server } = await open('/terms?login=consent', { status: pending('reconsent') });
    const dialog = placed('약관 동의');

    pressBackdrop(dialog);
    await act(() => settle());

    expect(popup('약관 동의')).toBe(dialog);
    expect(server.requests()).not.toContain('DELETE /api/v1/signup');
  });

  it('closes on nothing while the sign-up is on the way, Esc and × included', async () => {
    let answer: (response: Response) => void = () => {};
    const { server } = await open('/terms?login=signup', {
      status: pending('signup'),
      answers: { 'POST /api/v1/signup': () => new Promise<Response>((done) => (answer = done)) },
    });
    const dialog = placed('가입');
    fireEvent.change(within(dialog).getByRole('textbox', { name: '닉네임' }), {
      target: { value: '새선생' },
    });
    fireEvent.click(
      within(dialog).getByRole('checkbox', {
        name: '이용약관에 동의하고, 개인정보 처리방침을 확인했습니다',
      }),
    );
    fireEvent.click(within(dialog).getByRole('checkbox', { name: '만 14세 이상입니다' }));
    fireEvent.click(within(dialog).getByRole('button', { name: '가입하기' }));
    await act(() => settle());

    fireEvent(dialog, new Event('cancel', { cancelable: true }));
    fireEvent.click(within(dialog).getByRole('button', { name: '닫기' }));
    await act(() => settle());

    expect(popup('가입')).toBe(dialog);
    expect(server.requests()).not.toContain('DELETE /api/v1/signup');
    answer(Response.json(member()));
    await act(() => settle());
    expect(goTo).toHaveBeenCalledWith('/terms');
  });
});

describe('step 2: 약관 동의', () => {
  it('sends the version alone and logs in', async () => {
    const { server } = await open('/terms?login=consent', {
      status: pending('reconsent'),
      answers: { 'POST /api/v1/signup': () => Response.json(member()) },
    });
    const dialog = popup('약관 동의');
    expect(within(dialog).queryByRole('textbox')).toBeNull();
    const submit = within(dialog).getByRole('button', { name: '동의하고 로그인' });
    expect(submit.className).toContain('ig-ok');
    expect(footer(dialog)).toEqual(['취소', '동의하고 로그인']);

    fireEvent.click(
      within(dialog).getByRole('checkbox', {
        name: '바뀐 이용약관에 동의하고, 바뀐 개인정보 처리방침을 확인했습니다',
      }),
    );
    fireEvent.click(submit);
    await act(() => settle());

    expect(server.sent.find((request) => request.method === 'POST')?.body).toEqual({
      termsVersion: TERMS_VERSION,
    });
    expect(goTo).toHaveBeenCalledWith('/terms');
  });

  it('leaves instead through the withdrawal confirm, and goes home a guest (5.10a)', async () => {
    const { server, router } = await open('/terms?login=consent', {
      status: pending('reconsent'),
      answers: { 'DELETE /api/v1/signup/member': () => new Response(null, { status: 204 }) },
    });
    const dialog = popup('약관 동의');
    const leave = within(dialog).getByRole('button', { name: '탈퇴' });
    expect(leave.getAttribute('aria-haspopup')).toBe('dialog');

    // 취소 goes back to the re-consent step, nothing sent.
    fireEvent.click(leave);
    await act(() => settle());
    fireEvent.click(within(popup('탈퇴할까요?')).getByRole('button', { name: '취소' }));
    await act(() => settle());
    expect(screen.queryByRole('dialog', { name: '탈퇴할까요?' })).toBeNull();
    expect(popup('약관 동의')).toBe(dialog);
    expect(document.activeElement).toBe(leave);

    fireEvent.click(leave);
    await act(() => settle());
    const confirm = popup('탈퇴할까요?');
    fireEvent.click(
      within(confirm).getByRole('checkbox', { name: '되돌릴 수 없다는 것을 확인했습니다' }),
    );
    fireEvent.click(within(confirm).getByRole('button', { name: '탈퇴하기' }));
    await act(() => settle());

    expect(server.requests()).toContain('DELETE /api/v1/signup/member');
    // The waiting login went with the member: no second request to drop it.
    expect(server.requests()).not.toContain('DELETE /api/v1/signup');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(address(router)).toBe('/');
    // A done toast (direction.md 65.5).
    await waitFor(() => expect(doneToast()).toBe('탈퇴했습니다.'));
  });

  it('keeps a refused leave in the confirm, with the server line', async () => {
    await open('/terms?login=consent', {
      status: pending('reconsent'),
      answers: {
        'DELETE /api/v1/signup/member': () => problem(403, 'adminCannotWithdraw'),
      },
    });
    fireEvent.click(within(popup('약관 동의')).getByRole('button', { name: '탈퇴' }));
    await act(() => settle());
    const confirm = popup('탈퇴할까요?');
    fireEvent.click(
      within(confirm).getByRole('checkbox', { name: '되돌릴 수 없다는 것을 확인했습니다' }),
    );
    fireEvent.click(within(confirm).getByRole('button', { name: '탈퇴하기' }));
    await act(() => settle());

    expect(within(confirm).getByRole('alert').textContent).not.toBe('');
    expect(popup('약관 동의')).toBeTruthy();
  });

  // Sign-up open or closed: the expired re-consent goes to 로그인 with its line, never 가입 (QA PR 258).
  it.each([true, false])(
    'closes the confirm and the step when nothing waits any more, and says to log in again (sign-up open: %s)',
    async (signupOpen) => {
      let now = pending('reconsent');
      await open('/terms?login=consent', {
        answers: {
          'GET /api/v1/signup': () => Response.json(now),
          'DELETE /api/v1/signup/member': () => problem(404, 'noPendingReconsent'),
        },
      });
      fireEvent.click(within(popup('약관 동의')).getByRole('button', { name: '탈퇴' }));
      await act(() => settle());
      const confirm = popup('탈퇴할까요?');
      fireEvent.click(
        within(confirm).getByRole('checkbox', { name: '되돌릴 수 없다는 것을 확인했습니다' }),
      );
      // The server has no pending login now: the state says so.
      now = signupStatus({ signupOpen });
      fireEvent.click(within(confirm).getByRole('button', { name: '탈퇴하기' }));
      await act(() => settle());

      expect(screen.queryByRole('dialog', { name: '탈퇴할까요?' })).toBeNull();
      expect(screen.queryByRole('dialog', { name: '약관 동의' })).toBeNull();
      const line = within(popup('로그인')).getByRole('alert').textContent;
      expect(line).toBe('다시 동의하는 단계가 끝났습니다. 다시 로그인해 주세요.');
    },
  );

  it('has no 탈퇴 on the first-time sign-up step', async () => {
    await open('/terms?login=signup', { status: pending('signup') });
    expect(within(popup('가입')).queryByRole('button', { name: '탈퇴' })).toBeNull();
  });
});

/** A browser with passkeys whose `get` does [get]. */
function passkeyBrowser(get: () => Promise<unknown>) {
  class FakeCredential {
    id = 'cred';
    type = 'public-key';
    rawId = new Uint8Array([1, 2, 3]).buffer;
    authenticatorAttachment = 'platform';
    response = {
      authenticatorData: new Uint8Array([4]).buffer,
      clientDataJSON: new Uint8Array([5]).buffer,
      signature: new Uint8Array([6]).buffer,
      userHandle: null,
    };
    getClientExtensionResults() {
      return {};
    }
  }
  vi.stubGlobal('PublicKeyCredential', FakeCredential);
  Object.defineProperty(navigator, 'credentials', {
    configurable: true,
    value: { get: vi.fn(async () => get().then(() => new FakeCredential())) },
  });
}

const OPTIONS = {
  'POST /webauthn/authenticate/options': () =>
    Response.json({ challenge: 'AQID', allowCredentials: [], rpId: 'localhost' }),
};

async function pressPasskey(answers: Record<string, () => Response> = {}, status = signupStatus()) {
  const opened = await open('/terms', { answers: { ...OPTIONS, ...answers }, status });
  fireEvent.click(within(sidebar()).getByRole('button', { name: '로그인' }));
  await act(() => settle());
  fireEvent.click(within(popup()).getByRole('button', { name: '패스키로 로그인' }));
  await act(() => settle());
  return opened;
}

describe('the passkey', () => {
  it('says so in a browser without passkeys', async () => {
    await pressPasskey();

    expect(within(popup()).getByRole('alert').textContent).toBe(
      '이 브라우저에서는 패스키를 쓸 수 없어요.',
    );
  });

  it('reads "패스키 확인하는 중" while the browser asks, and is not pressed twice (51.4)', async () => {
    passkeyBrowser(() => new Promise(() => {}));
    await pressPasskey();

    const button = within(popup()).getByRole('button', { name: '패스키 확인하는 중' });
    expect(button.getAttribute('aria-disabled')).toBe('true');
  });

  it('says there is no passkey when the browser gives none, and asks the server nothing more', async () => {
    passkeyBrowser(() => Promise.reject(new DOMException('no', 'NotAllowedError')));
    const { server } = await pressPasskey();

    expect(within(popup()).getByRole('alert').textContent).toBe(
      '등록한 패스키가 없어요. 구글이나 디스코드로 로그인한 뒤 내 정보에서 등록하세요',
    );
    expect(server.requests()).not.toContain('POST /login/webauthn');
  });

  it('signs in and loads the page again', async () => {
    passkeyBrowser(() => Promise.resolve());
    const { server } = await pressPasskey({
      'POST /login/webauthn': () => Response.json({ authenticated: true }),
    });

    const login = server.sent.find((request) => request.url === '/login/webauthn');
    expect(login?.body).toMatchObject({ id: 'cred', rawId: 'AQID', type: 'public-key' });
    expect(login?.headers.get('X-XSRF-TOKEN')).toBe('popup-token');
    expect(goTo).toHaveBeenCalledWith('/terms');
  });

  it('goes on to 약관 동의 for a member on older terms', async () => {
    passkeyBrowser(() => Promise.resolve());
    let asked = 0;
    await open('/terms', {
      answers: {
        ...OPTIONS,
        'POST /login/webauthn': () => Response.json({ authenticated: false, step: 'consent' }),
        'GET /api/v1/signup': () =>
          Response.json(asked++ === 0 ? signupStatus() : pending('reconsent')),
      },
    });
    fireEvent.click(within(sidebar()).getByRole('button', { name: '로그인' }));
    await act(() => settle());
    fireEvent.click(within(popup()).getByRole('button', { name: '패스키로 로그인' }));

    await waitFor(() => expect(popup('약관 동의')).toBeTruthy());
    expect(goTo).not.toHaveBeenCalled();
  });

  it('says a passkey the server did not take', async () => {
    passkeyBrowser(() => Promise.resolve());
    await pressPasskey({ 'POST /login/webauthn': () => problem(401, 'passkeyNotAccepted') });

    expect(within(popup()).getByRole('alert').textContent).toBe(
      '이 패스키로는 로그인할 수 없어요. 구글이나 디스코드로 로그인한 뒤 내 정보에서 다시 등록하세요.',
    );
    expect(goTo).not.toHaveBeenCalled();
  });
});

/** The 로그인 of the home notice "로그인하면 볼 수 있는 페이지예요" (spec 7, 2026-12-04). */
const noticeLogin = () =>
  within(document.querySelector('.home-alert') as HTMLElement).getByRole('button', {
    name: '로그인',
  });
const googleHref = () =>
  within(popup())
    .getByRole('link', { name: /Google/ })
    .getAttribute('href');

describe("the home notice's 로그인 (spec 7)", () => {
  it('returns to the member page the guest tried to open, by Google and Discord', async () => {
    const { router } = await open('/me/tactics');
    expect(address(router)).toBe('/');
    // The target left the entry with the notice: a refresh has neither.
    expect(router.state.location.state).toBeNull();

    fireEvent.click(noticeLogin());
    await act(() => settle());

    expect(googleHref()).toBe('/oauth2/authorization/google?return=%2Fme%2Ftactics');
    expect(
      within(popup())
        .getByRole('link', { name: /Discord/ })
        .getAttribute('href'),
    ).toBe('/oauth2/authorization/discord?return=%2Fme%2Ftactics');
  });

  it('returns there by passkey too', async () => {
    passkeyBrowser(() => Promise.resolve());
    await open('/tactics/new', {
      answers: { ...OPTIONS, 'POST /login/webauthn': () => Response.json({ authenticated: true }) },
    });
    fireEvent.click(noticeLogin());
    await act(() => settle());
    fireEvent.click(within(popup()).getByRole('button', { name: '패스키로 로그인' }));
    await act(() => settle());

    expect(goTo).toHaveBeenCalledWith('/tactics/new');
  });

  it("leaves the sidebar's 로그인 on home returning home", async () => {
    await open('/me');
    fireEvent.click(within(sidebar()).getByRole('button', { name: '로그인' }));
    await act(() => settle());

    expect(googleHref()).toBe('/oauth2/authorization/google?return=%2F');
  });

  it.each([
    ['an admin page', '/admin/settings'],
    ['the admin root', '/admin'],
    ['another site', '//evil.example/me'],
    ['an address with a host', 'https://evil.example/me'],
    ['no path', 'me/tactics'],
    ['no string', 42],
  ])('drops %s from the entry and returns home', async (_, back) => {
    fakeServer({
      'GET /api/v1/me': notLoggedIn,
      'GET /api/v1/signup': () => Response.json(signupStatus()),
    });
    const router = createMemoryRouter(routes, {
      initialEntries: [{ pathname: '/', state: { homeNotice: 'login', back } }],
    });
    render(<App router={router} />);
    await act(() => settle());

    fireEvent.click(noticeLogin());
    await act(() => settle());

    expect(googleHref()).toBe('/oauth2/authorization/google?return=%2F');
  });

  it('keeps the member page when the provider comes back to it with a flag', async () => {
    const { router } = await open('/me/tactics?login=error');

    expect(address(router)).toBe('/');
    expect(within(popup()).getByRole('alert').textContent).toBe(
      '로그인하지 못했어요. 다시 시도해 주세요.',
    );
    expect(googleHref()).toBe('/oauth2/authorization/google?return=%2Fme%2Ftactics');

    // The notice's own 로그인 carries the page without the flag as well.
    fireEvent.click(within(popup()).getByRole('button', { name: '닫기' }));
    fireEvent.click(noticeLogin());
    await act(() => settle());
    expect(googleHref()).toBe('/oauth2/authorization/google?return=%2Fme%2Ftactics');
  });

  it('signs up and loads the member page the provider came back to', async () => {
    const { router } = await open('/me/tactics?login=signup', {
      status: pending('signup'),
      answers: { 'POST /api/v1/signup': () => Response.json(member()) },
    });
    expect(address(router)).toBe('/');
    const dialog = popup('가입');
    fireEvent.change(within(dialog).getByRole('textbox', { name: '닉네임' }), {
      target: { value: '새선생' },
    });
    fireEvent.click(
      within(dialog).getByRole('checkbox', {
        name: '이용약관에 동의하고, 개인정보 처리방침을 확인했습니다',
      }),
    );
    fireEvent.click(within(dialog).getByRole('checkbox', { name: '만 14세 이상입니다' }));
    fireEvent.click(within(dialog).getByRole('button', { name: '가입하기' }));
    await act(() => settle());

    expect(goTo).toHaveBeenCalledWith('/me/tactics');
  });
});

describe('Esc', () => {
  it('closes the popup alone, leaving the drawer it was opened from open', async () => {
    await open('/terms');
    const header = screen.getByRole('banner');
    const toggle = within(header).getByRole('button', { name: '메뉴' });
    fireEvent.click(toggle);
    const login = within(screen.getByRole('dialog', { name: '메뉴' })).getByRole('button', {
      name: '로그인',
    });
    fireEvent.click(login);
    await act(() => settle());
    const google = within(popup()).getByRole('link', { name: /Google/ });

    fireEvent.keyDown(google, { key: 'Escape' });

    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(document.activeElement).not.toBe(toggle);
  });
});
