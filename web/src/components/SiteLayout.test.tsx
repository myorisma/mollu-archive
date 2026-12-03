import {
  act,
  cleanup,
  fireEvent,
  render as renderBare,
  screen,
  within,
} from '@testing-library/react';
import { type ReactElement, useRef } from 'react';
import {
  createMemoryRouter,
  MemoryRouter,
  Navigate,
  Outlet,
  RouterProvider,
  useLocation,
} from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AccountProvider, useAccount } from '../account';
import { tidyPath } from '../navigation';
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
import { useArrivalFocus } from '../useArrivalFocus';
import { LogoutButton } from './LogoutButton';
import { SiteLayout } from './SiteLayout';
import { GUEST_HINT } from './SiteNav';

afterEach(() => {
  cleanup();
  clearCsrfCookie();
  vi.unstubAllGlobals();
});

/** The menu's items are the router's links: every frame here sits in a router. */
const render = (ui: ReactElement) => renderBare(ui, { wrapper: MemoryRouter });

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
  // The sidebar's copy; the narrow menu has the same row, and styles.css shows one of the two.
  const menu = document.querySelector('nav.sidebar') as HTMLElement;
  const logout = await within(menu).findByRole('button', { name: '로그아웃' });
  return { header, menu, logout };
}

describe('SiteLayout', () => {
  it('keeps only the theme button in the header: no account there (5.1, 2026-12-04)', async () => {
    const { header } = await renderMember(() => new Response(null, { status: 204 }));
    expect(within(header).queryByRole('navigation', { name: '계정' })).toBeNull();
    // Outside the folded menu (the narrow width's copy of the sidebar) the header has two buttons.
    const outside = [...header.querySelectorAll('button, a')].filter(
      (control) => !control.closest('.header-menu'),
    );
    expect(
      outside.map((control) => control.textContent || control.getAttribute('aria-label')),
    ).toEqual(['몰루 아카이브', '다크 모드', '메뉴']);
    expect(within(header).getByRole('button', { name: '다크 모드' })).toBeTruthy();
  });

  it('shows a failed logout of the account place in a band under the header band', async () => {
    const { header, menu, logout } = await renderMember(() => problem(500));
    // No band, so no alert at all.
    expect(screen.queryByRole('alert')).toBeNull();

    fireEvent.click(logout);

    const alert = await within(header).findByRole('alert');
    expect(alert.textContent).toBe(FAILED);
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(alert.className).toBe('header-alert');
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
    expect(await within(menu).findByRole('button', { name: '로그인' })).toBeTruthy();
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
    const sidebar = document.querySelector('nav.sidebar') as HTMLElement;
    await within(sidebar).findByText('테스트선생 선생님');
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
    expect(await within(sidebar).findByRole('button', { name: '로그인' })).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('drops the band when the session ends and the member is a visitor', async () => {
    const { header, menu, logout } = await renderMember(() => problem(500));
    fireEvent.click(logout);
    await within(header).findByRole('alert');

    // The logout button that would clear the text is gone with the member.
    fireEvent.click(screen.getByRole('button', { name: '세션 끝내기' }));

    expect(await within(menu).findByRole('button', { name: '로그인' })).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

/** The narrow header's menu button and the menu it folds (direction.md 5.1 "폰 헤더", 5.1a). */
function menuParts() {
  const header = screen.getByRole('banner');
  const toggle = within(header).getByRole('button', { name: '메뉴' });
  const menu = within(header).getByRole('navigation', { name: '사이트' });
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

/** A page that takes the focus to its h1 as the real ones do (useArrivalFocus). */
function Page({ name }: { name: string }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useArrivalFocus(heading);
  return (
    <h1 ref={heading} tabIndex={-1}>
      {name}
    </h1>
  );
}

/** The frame of the app's routes (App.tsx Layout) without the providers the test needs not. */
function Frame() {
  return (
    <AccountProvider>
      <SiteLayout path={tidyPath(useLocation().pathname)}>
        <Outlet />
      </SiteLayout>
    </AccountProvider>
  );
}

describe('the menu button', () => {
  it('is a closed "메뉴" that controls the menu, which holds the site menu alone', async () => {
    renderVisitor();
    const { header, toggle, menu, folded } = menuParts();
    await within(menu).findByRole('button', { name: '로그인' });

    expect(toggle.getAttribute('type')).toBe('button');
    expect(toggle.getAttribute('aria-controls')).toBe(folded.id);
    expect(folded.id).not.toBe('');
    expect(folded.contains(menu)).toBe(true);
    expect(toggle.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    expectOpen(false);
    // A visitor's top-level items, in the menu and beside the page, then the login place.
    const sites = screen.getAllByRole('navigation', { name: '사이트' });
    expect(sites).toHaveLength(2);
    for (const site of sites) {
      expect(
        within(site)
          .getAllByRole('link')
          .map((link) => link.textContent),
      ).toEqual(TOP_NAMES);
      expect(within(site).getByText(GUEST_HINT)).toBeTruthy();
      const login = within(site).getByRole('button', { name: '로그인' });
      expect(login.getAttribute('aria-haspopup')).toBe('dialog');
      expect(login.className).toContain('ig-ok');
    }
    expect(within(header).getAllByRole('navigation')).toHaveLength(1);
    expect([...folded.children]).toEqual([menu]);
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
    const login = await within(menu).findByRole('button', { name: '로그인' });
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

  it('closes on a press of one of its items, the current page included', async () => {
    renderVisitor('/terms');
    const { toggle, menu } = menuParts();
    await within(menu).findByRole('button', { name: '로그인' });
    for (const name of ['학생부', '홈']) {
      fireEvent.click(toggle);
      expectOpen(true);
      fireEvent.click(within(menu).getByRole('link', { name }));
      expectOpen(false);
    }
  });

  it('gives the focus to the menu button when an item closes it, and a new screen takes it on', async () => {
    fakeServer({ 'GET /api/v1/me': () => Response.json(member()) });
    // /me/tactics stands for a member's page that a guard sends home in place of its entry.
    const router = createMemoryRouter(
      [
        {
          element: <Frame />,
          children: [
            { index: true, element: <Page name="홈" /> },
            { path: 'students', element: <Page name="학생부" /> },
            { path: 'me/tactics', element: <Navigate to="/" replace /> },
          ],
        },
      ],
      { initialEntries: ['/'] },
    );
    renderBare(<RouterProvider router={router} />);
    const { toggle, menu } = menuParts();
    await within(menu).findByRole('button', { name: '로그아웃' });
    const pressItem = async (name: string) => {
      fireEvent.click(toggle);
      expectOpen(true);
      const item = within(menu).getByRole('link', { name });
      item.focus();
      await act(async () => {
        fireEvent.click(item);
      });
      expectOpen(false);
    };

    // The current page's item: a replace, which brings no h1 focus.
    await pressItem('홈');
    expect(router.state.historyAction).toBe('REPLACE');
    expect(document.activeElement).toBe(toggle);

    // A guard's redirect: home again, in place of the entry.
    await pressItem('내 택틱');
    expect(router.state.location.pathname).toBe('/');
    expect(router.state.historyAction).toBe('REPLACE');
    expect(document.activeElement).toBe(toggle);

    // A new screen (a PUSH) takes the focus on to its h1.
    await pressItem('학생부');
    expect(router.state.historyAction).toBe('PUSH');
    expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1, name: '학생부' }));
  });

  it('stays open after a failed logout, with the band under the header band', async () => {
    const { header } = await renderMember(() => problem(500));
    const menu = menuParts().menu;
    const logout = within(menu).getByRole('button', { name: '로그아웃' });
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
async function renderMemberAt(path: string, me = member()) {
  fakeServer({ 'GET /api/v1/me': () => Response.json(me) });
  render(
    <AccountProvider>
      <SiteLayout path={path}>
        <p>본문</p>
      </SiteLayout>
    </AccountProvider>,
  );
  await within(document.querySelector('nav.sidebar') as HTMLElement).findByRole('button', {
    name: '로그아웃',
  });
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

const TOP = [
  '홈 /',
  '미래시 /future',
  '총력전·대결전 /raids',
  '택틱 /tactics',
  '학생부 /students',
  '메인 스토리 /stories/main',
  '이벤트 스토리 /stories/events',
  '쿠폰 /coupons',
];
const TOP_NAMES = TOP.map((each) => each.slice(0, each.lastIndexOf(' ')));
const OFFICE = [
  '내 택틱 /me/tactics',
  '내 학생 /me/students',
  '내 모집 기록 /me/recruitment',
  '내 총력전/대결전 기록 /me/raids',
  '내 정보 /me',
];
const ITEMS = [
  [null, ...TOP],
  ['나의 집무실', ...OFFICE],
];
const ADMIN = [
  '관리',
  '기초 데이터 /admin/base-data',
  '확정 일정 /admin/schedule',
  '기믹 목록 /admin/gimmicks',
  '기믹 제안 /admin/gimmick-proposals',
  '신고 /admin/reports',
  '설정 /admin/settings',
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

  it("ends a member's 나의 집무실 with the name and 로그아웃, in both copies", async () => {
    const { sidebar, inMenu } = await renderMemberAt('/terms');
    const { folded, toggle } = menuParts();

    expect(toggle.getAttribute('aria-controls')).toBe(folded.id);
    expect([...folded.children]).toEqual([inMenu]);
    for (const nav of [sidebar, inMenu]) {
      const row = nav.querySelector('.site-nav-account') as HTMLElement;
      expect(row.parentElement?.lastElementChild).toBe(row);
      expect(row.closest('ul')?.getAttribute('aria-labelledby')).not.toBeNull();
      expect(within(row).getByText('테스트선생 선생님').tagName).toBe('SPAN');
      expect(within(row).getByRole('button', { name: '로그아웃' })).toBeTruthy();
      expect(within(nav).queryByRole('button', { name: '로그인' })).toBeNull();
      expect(within(nav).queryByText(GUEST_HINT)).toBeNull();
    }
  });

  it('adds 관리 for an admin, after 나의 집무실', async () => {
    const { sidebar, inMenu } = await renderMemberAt('/terms', member({ role: 'admin' }));

    expect(items(sidebar)).toEqual([...ITEMS, ADMIN]);
    expect(items(inMenu)).toEqual([...ITEMS, ADMIN]);
  });

  it('draws the top-level items alone while the account loads: no 로그인 flash', () => {
    fakeServer({ 'GET /api/v1/me': () => new Promise<Response>(() => {}) });
    render(
      <AccountProvider>
        <SiteLayout path="/terms">
          <p>본문</p>
        </SiteLayout>
      </AccountProvider>,
    );
    const sidebar = document.querySelector('nav.sidebar') as HTMLElement;

    expect(items(sidebar)).toEqual([[null, ...TOP]]);
    expect(within(sidebar).queryByRole('button')).toBeNull();
    expect(within(sidebar).queryByText(GUEST_HINT)).toBeNull();
    expect(screen.queryByText('나의 집무실')).toBeNull();
  });

  it('gives a guest 나의 집무실 with the hint and 로그인 in place of its items', async () => {
    renderVisitor();
    const sidebar = document.querySelector('nav.sidebar') as HTMLElement;
    await within(sidebar).findByRole('button', { name: '로그인' });

    expect(items(sidebar)).toEqual([[null, ...TOP]]);
    expect(within(sidebar).getByText('나의 집무실')).toBeTruthy();
    expect(within(sidebar).getByText(GUEST_HINT)).toBeTruthy();
    expect(screen.queryByText('관리')).toBeNull();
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
    expect(
      within(sidebar)
        .queryAllByRole('button')
        .map((button) => button.textContent),
    ).toEqual(['로그아웃']);
    expect(sidebar.querySelectorAll('svg')).toHaveLength(0);
    cleanup();

    const editor = await renderMemberAt('/tactics/abc/edit');
    // The named group alone: a top-level item is a link of its own in the rail.
    expect(
      within(editor.sidebar)
        .getAllByRole('button')
        .map((button) => button.textContent),
    ).toEqual(['나의 집무실', '로그아웃']);
    expect(
      within(editor.inMenu)
        .queryAllByRole('button')
        .map((button) => button.textContent),
    ).toEqual(['로그아웃']);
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
    const office = within(sidebar).getByRole('button', { name: '나의 집무실' });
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
    expect([...(panel?.querySelectorAll('a') ?? [])].map((a) => a.textContent)).toEqual(
      OFFICE.map((each) => each.slice(0, each.lastIndexOf(' '))),
    );
    // The account row ends the panel.
    expect(panel?.lastElementChild?.className).toBe('site-nav-account');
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
