import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AccountProvider } from '../account';
import {
  clearCsrfCookie,
  fakeServer,
  isOff,
  member,
  notLoggedIn,
  problem,
  setCsrfCookie,
} from '../testing/fakeServer';
import { AccountMenu } from './AccountMenu';

afterEach(() => {
  cleanup();
  clearCsrfCookie();
  vi.unstubAllGlobals();
});

/** The menu on the screen at [path]. A failed logout's text is SiteLayout's (SiteLayout.test.tsx). */
function renderMenu(path = '/terms') {
  render(
    <AccountProvider>
      <AccountMenu path={path} onLogoutError={vi.fn()} />
    </AccountProvider>,
  );
  return screen.getByRole('navigation', { name: '계정' });
}

describe('AccountMenu', () => {
  it('shows a member as "{name} 선생님" and logout alone: the screens are in the sidebar', async () => {
    fakeServer({ 'GET /api/v1/me': () => Response.json(member()) });
    const menu = renderMenu();

    expect(await within(menu).findByText('테스트선생 선생님')).toBeTruthy();
    expect(within(menu).getByRole('button', { name: '로그아웃' })).toBeTruthy();
    expect(within(menu).queryAllByRole('link')).toHaveLength(0);
    // No separator between the two: the CSS spaces them.
    expect(menu.textContent).toBe('테스트선생 선생님로그아웃');
  });

  it('marks "로그인" as the current page on /login', async () => {
    fakeServer({ 'GET /api/v1/me': notLoggedIn });
    const menu = renderMenu('/login');

    const login = await within(menu).findByRole('link', { name: '로그인' });
    expect(login.getAttribute('aria-current')).toBe('page');
  });

  it('marks nothing for a member, whose screens are not in this menu', async () => {
    fakeServer({ 'GET /api/v1/me': () => Response.json(member()) });
    const menu = renderMenu('/me');

    await within(menu).findByRole('button', { name: '로그아웃' });
    expect(menu.querySelectorAll('[aria-current]')).toHaveLength(0);
  });

  it('does not mark "로그인" for a visitor on another screen', async () => {
    fakeServer({ 'GET /api/v1/me': notLoggedIn });
    const menu = renderMenu('/me');

    const login = await within(menu).findByRole('link', { name: '로그인' });
    expect(login.hasAttribute('aria-current')).toBe(false);
  });

  it('shows "로그인" to a visitor (401)', async () => {
    fakeServer({ 'GET /api/v1/me': notLoggedIn });
    const menu = renderMenu();

    const login = await within(menu).findByRole('link', { name: '로그인' });
    expect(login.getAttribute('href')).toBe('/login');
    expect(within(menu).queryByRole('button', { name: '로그아웃' })).toBeNull();
  });

  it("shows nothing but the narrow menu's loading line until the server answers", () => {
    // An answer that never comes.
    fakeServer({ 'GET /api/v1/me': () => new Promise<Response>(() => {}) });
    const menu = renderMenu();

    // The line is drawn below 64rem only (styles.css .account-loading), so the phone menu is not
    // a dotted line over nothing.
    expect(menu.textContent).toBe('불러오는 중입니다.');
    expect(menu.querySelector('.account-loading')).not.toBeNull();
    expect(within(menu).queryAllByRole('link')).toHaveLength(0);
    expect(within(menu).queryAllByRole('button')).toHaveLength(0);
  });

  it('offers "로그인" when the server could not say who it is', async () => {
    fakeServer({ 'GET /api/v1/me': () => problem(500) });
    const menu = renderMenu();

    expect(await within(menu).findByRole('link', { name: '로그인' })).toBeTruthy();
  });

  it('logs out with the CSRF token and then shows "로그인"', async () => {
    setCsrfCookie('menu-token');
    const server = fakeServer({
      'GET /api/v1/me': () => Response.json(member()),
      'POST /logout': () => new Response(null, { status: 204 }),
    });
    const menu = renderMenu();

    const button = await within(menu).findByRole('button', { name: '로그아웃' });
    fireEvent.click(button);
    expect(isOff(button)).toBe(true);
    // Pressed again while the request is out: still one logout.
    fireEvent.click(button);

    expect(await within(menu).findByRole('link', { name: '로그인' })).toBeTruthy();
    expect(within(menu).queryByText('테스트선생 선생님')).toBeNull();
    expect(server.requests()).toEqual(['GET /api/v1/me', 'POST /logout']);
    expect(server.sent[1].headers.get('X-XSRF-TOKEN')).toBe('menu-token');
  });
});
