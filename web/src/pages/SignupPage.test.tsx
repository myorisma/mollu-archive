import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import type { SignupStatus } from '../api';
import { goTo } from '../navigation';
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
  signupStatus,
} from '../testing/fakeServer';

// jsdom cannot load a page; the test checks where the screen would go. The rest of the module is
// the real one: App tidies the address with it (tidyPath).
vi.mock('../navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../navigation')>()),
  goTo: vi.fn(),
}));

// The edition the bundle's terms pages show. Not 1, the fake server's default, so that a version
// written into the code instead of the server's shows.
const { EDITION } = vi.hoisted(() => ({ EDITION: 3 }));
vi.mock('../legal', () => ({ TERMS_VERSION: EDITION }));

const waitingSignup = signupStatus({
  termsVersion: EDITION,
  pending: { provider: 'google', reason: 'signup' },
});
const waitingReconsent = signupStatus({
  termsVersion: EDITION,
  pending: { provider: 'google', reason: 'reconsent' },
});

beforeEach(() => {
  openAt('/signup');
  setCsrfCookie('signup-token');
});

afterEach(() => {
  cleanup();
  clearCsrfCookie();
  vi.unstubAllGlobals();
  vi.mocked(goTo).mockReset();
  openAt('/');
});

/** The server: a visitor (sign-up comes before being a member), with these sign-up states in turn. */
function serve(states: SignupStatus[], post?: () => Response | Promise<Response>) {
  let reads = 0;
  return fakeServer({
    'GET /api/v1/me': notLoggedIn,
    'GET /api/v1/signup': () => Response.json(states[Math.min(reads++, states.length - 1)]),
    'POST /api/v1/signup': post ?? (() => Response.json(member())),
  });
}

function button(name: string): HTMLButtonElement {
  return screen.getByRole('button', { name }) as HTMLButtonElement;
}

function checkbox(name: string): HTMLInputElement {
  return screen.getByRole('checkbox', { name }) as HTMLInputElement;
}

function nameInput(): HTMLInputElement {
  return screen.getByRole('textbox', { name: '표시 이름' }) as HTMLInputElement;
}

function posts(server: ReturnType<typeof fakeServer>): number {
  return server.requests().filter((request) => request === 'POST /api/v1/signup').length;
}

const TERMS = '이용약관과 개인정보처리방침에 동의합니다';
const AGE = '만 14세 이상입니다';
const NEW_TAB = '두 글은 새 탭에서 열립니다.';

/** The text of what [element] is described by (aria-describedby), or null without it. */
function describedText(element: Element): string | null {
  const id = element.getAttribute('aria-describedby');
  return id === null ? null : (document.getElementById(id)?.textContent ?? null);
}

async function fillSignup(name = '테스트선생') {
  fireEvent.change(await screen.findByRole('textbox', { name: '표시 이름' }), {
    target: { value: name },
  });
  fireEvent.click(checkbox(TERMS));
  fireEvent.click(checkbox(AGE));
}

describe('SignupPage', () => {
  it('asks for a display name and both checks before it lets sign-up go', async () => {
    const server = serve([waitingSignup]);
    render(<App />);

    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('가입');
    const name = await screen.findByRole('textbox', { name: '표시 이름' });
    expect(isOff(button('가입하기'))).toBe(true);

    fireEvent.change(name, { target: { value: '테스트선생' } });
    expect(isOff(button('가입하기'))).toBe(true);
    fireEvent.click(checkbox(TERMS));
    expect(isOff(button('가입하기'))).toBe(true);
    // An off button still submits the form when pressed; the form sends nothing.
    fireEvent.click(button('가입하기'));
    expect(posts(server)).toBe(0);
    fireEvent.click(checkbox(AGE));
    expect(isOff(button('가입하기'))).toBe(false);

    fireEvent.click(checkbox(AGE));
    expect(isOff(button('가입하기'))).toBe(true);
  });

  it('says what turns the button on', async () => {
    serve([waitingSignup]);
    render(<App />);
    await screen.findByRole('textbox', { name: '표시 이름' });

    expect(describedText(button('가입하기'))).toBe(
      '표시 이름을 적고 두 항목에 체크하면 가입할 수 있습니다.',
    );
  });

  it('links the terms and the privacy policy from the agreement, in a new tab', async () => {
    serve([waitingSignup]);
    render(<App />);
    await screen.findByRole('textbox', { name: '표시 이름' });

    const agreement = checkbox(TERMS).closest('label');
    const links = [...(agreement?.querySelectorAll('a') ?? [])];
    expect(links.map((link) => link.getAttribute('href'))).toEqual(['/terms', '/privacy']);
    expect(links.map((link) => link.getAttribute('target'))).toEqual(['_blank', '_blank']);
    // Someone who reaches a link with Tab hears that it opens a new tab.
    expect(links.map((link) => describedText(link))).toEqual([NEW_TAB, NEW_TAB]);
  });

  it('counts the name as the server does and keeps a name of the wrong length back', async () => {
    serve([waitingSignup]);
    render(<App />);
    await fillSignup('  ');
    expect(isOff(button('가입하기'))).toBe(true);

    const name = nameInput();
    // 16 emoji of one code point each: 32 UTF-16 units, but 16 characters for the server.
    fireEvent.change(name, { target: { value: '😀'.repeat(16) } });
    expect(isOff(button('가입하기'))).toBe(false);
    // 16 Hangul syllables as 32 jamo (NFD): the server counts them after NFC.
    fireEvent.change(name, { target: { value: '가'.normalize('NFD').repeat(16) } });
    expect(isOff(button('가입하기'))).toBe(false);

    fireEvent.change(name, { target: { value: '가'.repeat(17) } });
    expect(isOff(button('가입하기'))).toBe(true);
    expect(name.getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByText(/16자를 넘었습니다/)).toBeTruthy();
  });

  it('tells the length next to the input', async () => {
    serve([waitingSignup]);
    render(<App />);
    await fillSignup('테스트선생');

    const hintId = nameInput().getAttribute('aria-describedby') ?? '';
    expect(document.getElementById(hintId)?.textContent).toContain('(5/16자)');
  });

  it("sends the server's terms version, the age check and the name, then goes home", async () => {
    const server = serve([waitingSignup]);
    render(<App />);
    await fillSignup(' 테스트선생 ');

    fireEvent.click(button('가입하기'));

    await waitFor(() => expect(goTo).toHaveBeenCalledWith('/'));
    const post = server.sent.find((request) => request.method === 'POST');
    expect(post?.url).toBe('/api/v1/signup');
    expect(post?.body).toEqual({
      termsVersion: EDITION,
      ageConfirmed: true,
      displayName: ' 테스트선생 ',
    });
    expect(post?.headers.get('X-XSRF-TOKEN')).toBe('signup-token');
  });

  it('sends once while the answer is out, and keeps the controls in the tab order', async () => {
    const held = heldAnswer();
    const server = serve([waitingSignup], held.answer);
    render(<App />);
    await fillSignup();

    const send = button('가입하기');
    fireEvent.click(send);

    expect(isOff(send)).toBe(true);
    // Not `disabled`: a disabled control drops the focus.
    expect(send.disabled).toBe(false);
    expect(nameInput().readOnly).toBe(true);
    expect(nameInput().disabled).toBe(false);
    fireEvent.click(send);
    fireEvent.submit(send.closest('form') as HTMLFormElement);
    fireEvent.click(checkbox(AGE));
    expect(checkbox(AGE).checked).toBe(true);
    expect(posts(server)).toBe(1);

    await act(async () => held.release(Response.json(member())));
    await waitFor(() => expect(goTo).toHaveBeenCalledWith('/'));
    expect(posts(server)).toBe(1);
  });

  it("shows the server's reason when the name is refused", async () => {
    serve([waitingSignup], () => problem(400, 'invalidDisplayName'));
    render(<App />);
    await fillSignup('관리자');

    fireEvent.click(button('가입하기'));

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('쓸 수 없는 표시 이름입니다');
    expect(goTo).not.toHaveBeenCalled();
    expect(isOff(button('가입하기'))).toBe(false);
    expect(nameInput().readOnly).toBe(false);
  });

  it('drops the last reason when it sends again', async () => {
    const held = heldAnswer();
    let tries = 0;
    serve([waitingSignup], () =>
      tries++ === 0 ? problem(400, 'invalidDisplayName') : held.answer(),
    );
    render(<App />);
    await fillSignup('관리자');
    fireEvent.click(button('가입하기'));
    await screen.findByRole('alert');

    fireEvent.change(nameInput(), { target: { value: '테스트선생' } });
    fireEvent.click(button('가입하기'));

    expect(screen.queryByRole('alert')).toBeNull();
    await act(async () => held.release(Response.json(member())));
  });

  it('asks again when the terms changed meanwhile, and lets nobody agree here', async () => {
    const changed = signupStatus({ termsVersion: EDITION + 1, pending: waitingSignup.pending });
    const reread = heldAnswer();
    let reads = 0;
    const server = fakeServer({
      'GET /api/v1/me': notLoggedIn,
      'GET /api/v1/signup': () => (reads++ === 0 ? Response.json(waitingSignup) : reread.answer()),
      'POST /api/v1/signup': () => problem(409, 'termsVersionChanged'),
    });
    render(<App />);
    await fillSignup();

    fireEvent.click(button('가입하기'));

    expect((await screen.findByRole('alert')).textContent).toContain('약관이 바뀌었습니다');
    // While the state is asked again, the form sends nothing.
    expect(isOff(button('가입하기'))).toBe(true);
    fireEvent.click(button('가입하기'));
    expect(posts(server)).toBe(1);

    await act(async () => reread.release(Response.json(changed)));
    // This bundle's terms pages show the old edition: refresh first.
    expect(await screen.findByText(/이 화면의 약관과 서버의 약관 판이 다릅니다/)).toBeTruthy();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(server.requests().filter((request) => request === 'GET /api/v1/signup')).toHaveLength(2);
  });

  it('says the login is gone when it expired meanwhile', async () => {
    const gone = signupStatus({ signupOpen: true, pending: null });
    serve([waitingSignup, gone], () => problem(401, 'noPendingIdentity'));
    render(<App />);
    await fillSignup();

    fireEvent.click(button('가입하기'));

    expect((await screen.findByRole('alert')).textContent).toContain('로그인한 지 30분이 지났거나');
    expect(await screen.findByText(/먼저 Google로 로그인해 주세요/)).toBeTruthy();
    expect(screen.getByRole('link', { name: '로그인 화면으로 가기' }).getAttribute('href')).toBe(
      '/login',
    );
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('says sign-up is closed when it closed meanwhile', async () => {
    const closed = signupStatus({ signupOpen: false, pending: null });
    serve([waitingSignup, closed], () => problem(403, 'signupClosed'));
    render(<App />);
    await fillSignup();

    fireEvent.click(button('가입하기'));

    expect((await screen.findByRole('alert')).textContent).toBe(
      '가입하는 사이에 가입이 닫혔습니다.',
    );
    expect(
      await screen.findByText('지금은 가입을 받지 않습니다. 이미 가입한 분은 로그인하면 됩니다.'),
    ).toBeTruthy();
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('asks for agreeing to new terms only, for a member on older terms', async () => {
    const server = serve([waitingReconsent]);
    render(<App />);

    expect(await screen.findByText(/약관이 바뀌었습니다/)).toBeTruthy();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('약관 동의');
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.getAllByRole('checkbox')).toHaveLength(1);
    expect(isOff(button('동의하고 로그인'))).toBe(true);

    fireEvent.click(checkbox(TERMS));
    fireEvent.click(button('동의하고 로그인'));

    await waitFor(() => expect(goTo).toHaveBeenCalledWith('/'));
    const post = server.sent.find((request) => request.method === 'POST');
    expect(post?.body).toEqual({ termsVersion: EDITION });
  });

  it('says what turns the agreeing button on, and that the links open a new tab', async () => {
    serve([waitingReconsent]);
    render(<App />);
    await screen.findByText(/약관이 바뀌었습니다/);

    expect(describedText(button('동의하고 로그인'))).toBe('동의에 체크하면 로그인할 수 있습니다.');
    const links = [...(checkbox(TERMS).closest('label')?.querySelectorAll('a') ?? [])];
    expect(links.map((link) => describedText(link))).toEqual([NEW_TAB, NEW_TAB]);
  });

  it.each(['signup', 'reconsent'] as const)(
    'shows no form for %s when the server has another terms version',
    async (reason) => {
      const server = serve([
        signupStatus({ termsVersion: EDITION + 1, pending: { provider: 'google', reason } }),
      ]);
      render(<App />);

      expect((await screen.findByRole('alert')).textContent).toBe(
        '이 화면의 약관과 서버의 약관 판이 다릅니다. 화면을 새로 고친 뒤 다시 시도해 주세요.',
      );
      expect(screen.queryByRole('checkbox')).toBeNull();
      // The page's own: the header's theme button is on every screen.
      expect(within(screen.getByRole('main')).queryByRole('button')).toBeNull();
      expect(posts(server)).toBe(0);
    },
  );

  it('says so when the sign-up state does not load', async () => {
    fakeServer({ 'GET /api/v1/me': notLoggedIn, 'GET /api/v1/signup': () => problem(500) });
    render(<App />);

    expect((await screen.findByRole('alert')).textContent).toBe(
      '가입 상태를 불러오지 못했습니다. 잠시 뒤 다시 시도해 주세요. (HTTP 500)',
    );
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('says so when the server cannot be reached', async () => {
    // No route for GET /api/v1/signup: fetch rejects, as without a network.
    fakeServer({ 'GET /api/v1/me': notLoggedIn });
    render(<App />);

    expect((await screen.findByRole('alert')).textContent).toBe(
      '가입 상태를 불러오지 못했습니다. 서버에 연결하지 못했습니다. 잠시 뒤 다시 시도해 주세요.',
    );
  });

  it('says sign-up is closed, with the way to log in, when no login waits', async () => {
    serve([signupStatus({ signupOpen: false })]);
    render(<App />);

    expect(
      await screen.findByText('지금은 가입을 받지 않습니다. 이미 가입한 분은 로그인하면 됩니다.'),
    ).toBeTruthy();
    expect(screen.getByRole('link', { name: '로그인 화면으로 가기' }).getAttribute('href')).toBe(
      '/login',
    );
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('asks to log in with Google first when sign-up is open and no login waits', async () => {
    serve([signupStatus({ signupOpen: true })]);
    render(<App />);

    expect(await screen.findByText(/먼저 Google로 로그인해 주세요/)).toBeTruthy();
    expect(screen.getByRole('link', { name: '로그인 화면으로 가기' }).getAttribute('href')).toBe(
      '/login',
    );
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('tells a member that there is nothing to do', async () => {
    fakeServer({
      'GET /api/v1/me': () => Response.json(member()),
      'GET /api/v1/signup': () => Response.json(signupStatus({ signupOpen: true })),
    });
    render(<App />);

    expect(
      await screen.findByText('이미 가입했습니다. 지금 테스트선생 선생님으로 로그인되어 있습니다.'),
    ).toBeTruthy();
    expect(screen.queryByText(/먼저 Google로 로그인해 주세요/)).toBeNull();
  });
});
