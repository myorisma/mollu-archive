import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AccountProvider, useAccount } from '../account';
import {
  clearCsrfCookie,
  fakeServer,
  heldAnswer,
  isOff,
  member,
  notLoggedIn,
  problem,
  setCsrfCookie,
} from '../testing/fakeServer';
import { LogoutButton } from './LogoutButton';
import { SiteLayout } from './SiteLayout';

afterEach(() => {
  cleanup();
  clearCsrfCookie();
  vi.unstubAllGlobals();
});

const FAILED = '로그아웃하지 못했습니다. 잠시 뒤 다시 시도해 주세요. (HTTP 500)';

/**
 * A screen that ends the session as the server's 401 to a member's request does (the rename of
 * MePage): one of the two ways a member stops being one, besides logging out.
 */
function SessionEndingScreen() {
  const { setSessionEnded } = useAccount();
  return (
    <button type="button" onClick={setSessionEnded}>
      세션 끝내기
    </button>
  );
}

/** A member on /terms, with the logout answers given in turn (the last one again after that). */
async function renderMember(...logouts: (() => Response | Promise<Response>)[]) {
  setCsrfCookie('layout-token');
  let presses = 0;
  fakeServer({
    'GET /api/v1/me': () => Response.json(member()),
    'POST /logout': () => logouts[Math.min(presses++, logouts.length - 1)](),
  });
  render(
    <AccountProvider>
      <SiteLayout path="/terms">
        <SessionEndingScreen />
      </SiteLayout>
    </AccountProvider>,
  );
  const header = screen.getByRole('banner');
  const menu = within(header).getByRole('navigation', { name: '계정' });
  const logout = await within(menu).findByRole('button', { name: '로그아웃' });
  return { header, menu, logout };
}

describe('SiteLayout', () => {
  it('shows a failed logout of the menu in a band under the header band, not in the menu', async () => {
    const { header, menu, logout } = await renderMember(() => problem(500));
    // No band, so no alert at all.
    expect(screen.queryByRole('alert')).toBeNull();

    fireEvent.click(logout);

    const alert = await within(header).findByRole('alert');
    expect(alert.textContent).toBe(FAILED);
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(within(menu).queryByRole('alert')).toBeNull();
    expect(menu.contains(alert)).toBe(false);
    // Still logged in, and the button can be pressed again.
    expect(within(menu).getByText('테스트선생 선생님')).toBeTruthy();
    expect(isOff(within(menu).getByRole('button', { name: '로그아웃' }))).toBe(false);
  });

  it('drops the band when logout is pressed again, and has none after it worked', async () => {
    const held = heldAnswer();
    const { header, menu, logout } = await renderMember(() => problem(500), held.answer);
    fireEvent.click(logout);
    await within(header).findByRole('alert');

    fireEvent.click(within(menu).getByRole('button', { name: '로그아웃' }));
    // Gone at once, while the second logout is still out.
    expect(screen.queryByRole('alert')).toBeNull();

    await act(async () => held.release(new Response(null, { status: 204 })));
    expect(await within(menu).findByRole('link', { name: '로그인' })).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('leaves a failed logout of the page right after its button, and not in the band', async () => {
    // MePage's logout takes no onError: its text stays in the page (direction.md 5.1, 5.4).
    setCsrfCookie('layout-token');
    const held = heldAnswer();
    let presses = 0;
    fakeServer({
      'GET /api/v1/me': () => Response.json(member()),
      'POST /logout': () => (presses++ === 0 ? problem(500) : held.answer()),
    });
    render(
      <AccountProvider>
        <SiteLayout path="/me">
          <LogoutButton />
        </SiteLayout>
      </AccountProvider>,
    );
    const header = screen.getByRole('banner');
    const main = screen.getByRole('main');
    await within(header).findByText('테스트선생 선생님');
    const logout = within(main).getByRole('button', { name: '로그아웃' });

    fireEvent.click(logout);

    const alert = await within(main).findByRole('alert');
    expect(alert.textContent).toBe(FAILED);
    expect(logout.nextElementSibling).toBe(alert);
    expect(within(header).queryByRole('alert')).toBeNull();
    expect(screen.getAllByRole('alert')).toHaveLength(1);

    // Pressed again, the text goes at once, while the second logout is still out.
    fireEvent.click(logout);
    expect(screen.queryByRole('alert')).toBeNull();
    await act(async () => held.release(new Response(null, { status: 204 })));
    expect(await within(header).findByRole('link', { name: '로그인' })).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('drops the band when the session ends and the member is a visitor', async () => {
    const { header, menu, logout } = await renderMember(() => problem(500));
    fireEvent.click(logout);
    await within(header).findByRole('alert');

    // The logout button that would clear the text is gone with the member.
    fireEvent.click(screen.getByRole('button', { name: '세션 끝내기' }));

    expect(await within(menu).findByRole('link', { name: '로그인' })).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

/** The narrow header's menu button and the menu it folds (direction.md 5.1 "폰 헤더", 5.1a). */
function menuParts() {
  const header = screen.getByRole('banner');
  const toggle = within(header).getByRole('button', { name: '메뉴' });
  const menu = within(header).getByRole('navigation', { name: '계정' });
  const folded = header.querySelector('.header-menu') as HTMLElement;
  return { header, toggle, menu, folded };
}

/** Open as styles.css reads it: data-open on the menu, and aria-expanded on the button. */
function expectOpen(open: boolean) {
  const { toggle, folded } = menuParts();
  expect(toggle.getAttribute('aria-expanded')).toBe(String(open));
  expect(folded.hasAttribute('data-open')).toBe(open);
}

function renderVisitor(path = '/terms') {
  fakeServer({ 'GET /api/v1/me': notLoggedIn });
  return render(
    <AccountProvider>
      <SiteLayout path={path}>
        <p>본문</p>
      </SiteLayout>
    </AccountProvider>,
  );
}

describe('the menu button', () => {
  it('is a closed "메뉴" that controls the menu with the one account menu', async () => {
    renderVisitor();
    const { header, toggle, menu, folded } = menuParts();
    await within(menu).findByRole('link', { name: '로그인' });

    expect(toggle.getAttribute('type')).toBe('button');
    expect(toggle.getAttribute('aria-controls')).toBe(folded.id);
    expect(folded.id).not.toBe('');
    expect(folded.contains(menu)).toBe(true);
    expect(toggle.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    expectOpen(false);
    // A visitor's top-level items, in the menu and beside the page; and the account menu is
    // one for every width, its links never drawn twice.
    const sites = screen.getAllByRole('navigation', { name: '사이트' });
    expect(sites).toHaveLength(2);
    for (const site of sites) {
      expect(
        within(site)
          .getAllByRole('link')
          .map((link) => link.textContent),
      ).toEqual(['총력전·대결전', '택틱']);
    }
    expect(within(header).getAllByRole('navigation')).toHaveLength(2);
    expect(within(header).getAllByRole('navigation', { name: '계정' })).toHaveLength(1);
    expect(within(header).getAllByRole('link', { name: '로그인' })).toHaveLength(1);
    // The theme button stands next to it.
    expect(within(header).getByRole('button', { name: '다크 모드' })).toBeTruthy();
  });

  it('opens on a press, draws the x, and closes on the next', async () => {
    renderVisitor();
    const { toggle } = menuParts();
    const closedIcon = toggle.querySelector('path')?.getAttribute('d');

    fireEvent.click(toggle);
    expectOpen(true);
    expect(toggle.querySelector('path')?.getAttribute('d')).not.toBe(closedIcon);
    // The name stays "메뉴" in both states: aria-expanded says which.
    expect(menuParts().toggle).toBe(toggle);

    fireEvent.click(toggle);
    expectOpen(false);
    expect(toggle.querySelector('path')?.getAttribute('d')).toBe(closedIcon);
  });

  it('closes on Esc and gives the focus back to the button', async () => {
    renderVisitor();
    const { toggle, menu } = menuParts();
    fireEvent.click(toggle);
    const login = await within(menu).findByRole('link', { name: '로그인' });
    login.focus();

    fireEvent.keyDown(login, { key: 'Escape' });

    expectOpen(false);
    expect(document.activeElement).toBe(toggle);
  });

  it('leaves other keys and a closed menu alone', () => {
    renderVisitor();
    const { toggle } = menuParts();
    fireEvent.click(toggle);
    fireEvent.keyDown(document.body, { key: 'Enter' });
    expectOpen(true);

    fireEvent.click(toggle);
    document.body.focus();
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expectOpen(false);
    // Closed already, Esc does not pull the focus to the button.
    expect(document.activeElement).toBe(document.body);
  });

  it('closes when the screen changes', () => {
    const { rerender } = renderVisitor('/terms');
    fireEvent.click(menuParts().toggle);
    expectOpen(true);

    rerender(
      <AccountProvider>
        <SiteLayout path="/privacy">
          <p>본문</p>
        </SiteLayout>
      </AccountProvider>,
    );

    expectOpen(false);
  });

  it('stays open after a failed logout, with the band under the header band', async () => {
    const { header, menu, logout } = await renderMember(() => problem(500));
    fireEvent.click(within(header).getByRole('button', { name: '메뉴' }));
    expectOpen(true);

    fireEvent.click(logout);

    const alert = await within(header).findByRole('alert');
    expect(alert.textContent).toBe(FAILED);
    expect(menu.contains(alert)).toBe(false);
    // After the band: under the sky line, which is the band's edge.
    expect(header.querySelector('.site-band')?.contains(alert)).toBe(false);
    expectOpen(true);
    expect(isOff(within(menu).getByRole('button', { name: '로그아웃' }))).toBe(false);
  });
});

/** A member's frame at [path], once the account has arrived. */
async function renderMemberAt(path: string) {
  fakeServer({ 'GET /api/v1/me': () => Response.json(member()) });
  render(
    <AccountProvider>
      <SiteLayout path={path}>
        <p>본문</p>
      </SiteLayout>
    </AccountProvider>,
  );
  await within(screen.getByRole('banner')).findByRole('button', { name: '로그아웃' });
  // Both copies are in the page: styles.css shows one of them by the width.
  const sidebar = document.querySelector('nav.sidebar') as HTMLElement;
  const inMenu = within(screen.getByRole('banner')).getByRole('navigation', { name: '사이트' });
  return { sidebar, inMenu };
}

const items = (nav: HTMLElement) =>
  within(nav)
    .getAllByRole('list')
    .map((list) => [
      // The top-level items' list has no name (5.1a).
      document.getElementById(list.getAttribute('aria-labelledby') ?? '')?.textContent ?? null,
      ...within(list)
        .getAllByRole('link')
        .map((link) => `${link.textContent} ${link.getAttribute('href')}`),
    ]);

const ITEMS = [
  [null, '총력전·대결전 /raids', '택틱 /tactics'],
  ['내 집무실', '내 택틱 /me/tactics', '북마크 /bookmarks', '내 정보 /me'],
];

describe('the sidebar', () => {
  it('is a "사이트" navigation of the top-level items and labelled lists, between the header and the page', async () => {
    const { sidebar, inMenu } = await renderMemberAt('/terms');

    expect(sidebar.getAttribute('aria-label')).toBe('사이트');
    expect(items(sidebar)).toEqual(ITEMS);
    expect(items(inMenu)).toEqual(ITEMS);
    const follows = (a: Node, b: Node) =>
      Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(follows(screen.getByRole('banner'), sidebar)).toBe(true);
    expect(follows(sidebar, screen.getByRole('main'))).toBe(true);
    expect(screen.getByRole('contentinfo').contains(sidebar)).toBe(false);
  });

  it('puts the items before the account in the folded menu', async () => {
    const { inMenu } = await renderMemberAt('/terms');
    const { folded, menu, toggle } = menuParts();

    expect(toggle.getAttribute('aria-controls')).toBe(folded.id);
    expect([...folded.children]).toEqual([inMenu, menu]);
  });

  it.each([
    ['/me/tactics', '내 택틱'],
    ['/raids', '총력전·대결전'],
    ['/tactics', '택틱'],
    // Writing starts from the list's 작성, so the list's item stays current (5.1a).
    ['/tactics/new', '택틱'],
    ['/me', '내 정보'],
  ])('marks the item of %s as the current page, and nothing else', async (path, name) => {
    const { sidebar, inMenu } = await renderMemberAt(path);

    for (const nav of [sidebar, inMenu]) {
      const link = within(nav).getByRole('link', { name });
      expect(link.getAttribute('aria-current')).toBe('page');
      expect(nav.querySelectorAll('[aria-current]')).toHaveLength(1);
    }
  });

  it('marks nothing on the editor', async () => {
    const { sidebar, inMenu } = await renderMemberAt('/tactics/abc/edit');

    expect(sidebar.querySelectorAll('[aria-current]')).toHaveLength(0);
    expect(inMenu.querySelectorAll('[aria-current]')).toHaveLength(0);
  });

  it('has group buttons and item pictures on the editor only, and never in the menu', async () => {
    const { sidebar } = await renderMemberAt('/tactics/new');
    expect(within(sidebar).queryAllByRole('button')).toHaveLength(0);
    expect(sidebar.querySelectorAll('svg')).toHaveLength(0);
    cleanup();

    const editor = await renderMemberAt('/tactics/abc/edit');
    // The named group alone: a top-level item is a link of its own in the rail.
    expect(
      within(editor.sidebar)
        .getAllByRole('button')
        .map((button) => button.textContent),
    ).toEqual(['내 집무실']);
    expect(within(editor.inMenu).queryAllByRole('button')).toHaveLength(0);
    expect(editor.inMenu.querySelectorAll('svg')).toHaveLength(0);
  });

  it('gives the top-level items of the rail a picture that says nothing', async () => {
    const { sidebar } = await renderMemberAt('/tactics/abc/edit');

    for (const name of ['총력전·대결전', '택틱']) {
      const link = within(sidebar).getByRole('link', { name });
      const picture = link.querySelector('svg');
      expect(picture?.getAttribute('aria-hidden')).toBe('true');
      expect(link.closest('[aria-expanded]')).toBeNull();
    }
  });
});

describe('the rail of the editor', () => {
  async function renderRail() {
    const { sidebar } = await renderMemberAt('/tactics/abc/edit');
    const office = within(sidebar).getByRole('button', { name: '내 집무실' });
    return { sidebar, office };
  }

  /** Which buttons say their panel is open; the group's data-open, which styles.css reads, agrees. */
  function openOf(...buttons: HTMLElement[]) {
    return buttons.map((button) => {
      const expanded = button.getAttribute('aria-expanded') === 'true';
      expect(button.parentElement?.hasAttribute('data-open')).toBe(expanded);
      return expanded;
    });
  }

  it('controls the list of its group, closed at first', async () => {
    const { office } = await renderRail();

    expect(openOf(office)).toEqual([false]);
    const panel = document.getElementById(office.getAttribute('aria-controls') ?? '');
    expect([...(panel?.querySelectorAll('a') ?? [])].map((a) => a.textContent)).toEqual([
      '내 택틱',
      '북마크',
      '내 정보',
    ]);
    // The picture says nothing: the group's name is the button's.
    expect(office.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('opens on a press and closes on the next, and on a press of a top-level item', async () => {
    const { sidebar, office } = await renderRail();

    fireEvent.click(office);
    expect(openOf(office)).toEqual([true]);
    fireEvent.click(office);
    expect(openOf(office)).toEqual([false]);
    fireEvent.click(office);
    fireEvent.pointerDown(within(sidebar).getByRole('link', { name: '택틱' }));
    expect(openOf(office)).toEqual([false]);
  });

  it('closes on Esc and gives the focus back to its button', async () => {
    const { sidebar, office } = await renderRail();
    fireEvent.click(office);
    const link = within(sidebar).getByRole('link', { name: '내 택틱' });
    link.focus();

    fireEvent.keyDown(link, { key: 'Escape' });

    expect(openOf(office)).toEqual([false]);
    expect(document.activeElement).toBe(office);
  });

  it('closes on a press outside, but not on one inside', async () => {
    const { sidebar, office } = await renderRail();
    fireEvent.click(office);

    fireEvent.pointerDown(within(sidebar).getByRole('link', { name: '내 정보' }));
    expect(openOf(office)).toEqual([true]);

    fireEvent.pointerDown(screen.getByRole('main'));
    expect(openOf(office)).toEqual([false]);
  });

  it('closes when the focus moves out of the group', async () => {
    const { sidebar, office } = await renderRail();
    office.focus();
    fireEvent.click(office);

    act(() => within(sidebar).getByRole('link', { name: '내 택틱' }).focus());
    expect(openOf(office)).toEqual([true]);

    act(() => screen.getByRole('link', { name: '이용약관' }).focus());
    expect(openOf(office)).toEqual([false]);
  });
});

describe('the skip link', () => {
  it('comes before the header and moves the focus to the page, keeping the address', () => {
    renderVisitor();
    const skip = screen.getByRole('link', { name: '본문으로 건너뛰기' });
    const main = screen.getByRole('main');

    expect(
      skip.compareDocumentPosition(screen.getByRole('banner')) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(skip.getAttribute('href')).toBe(`#${main.id}`);
    // The page cannot take the focus by itself, or a press inside it would give it the focus.
    expect(main.hasAttribute('tabindex')).toBe(false);
    // Not followed: fireEvent.click is false when the click's default was prevented.
    expect(fireEvent.click(skip)).toBe(false);
    expect(document.activeElement).toBe(main);
  });

  it.each([
    ['the focus leaves it', (main: HTMLElement) => act(() => main.blur())],
    ['it is pressed', (main: HTMLElement) => fireEvent.pointerDown(main)],
  ])('lets the page go once %s', (_, leave) => {
    renderVisitor();
    const main = screen.getByRole('main');
    fireEvent.click(screen.getByRole('link', { name: '본문으로 건너뛰기' }));
    expect(main.getAttribute('tabindex')).toBe('-1');

    leave(main);

    expect(main.hasAttribute('tabindex')).toBe(false);
  });
});
