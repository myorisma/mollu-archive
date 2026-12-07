import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AccountProvider, useAccount } from '../account';
import { NAV_FOLD_STORAGE_KEY, resetFoldsForTest } from '../navFold';
import { NAV_RAIL_STORAGE_KEY, resetRailForTest } from '../navRail';
import {
  clearCsrfCookie,
  fakeServer,
  heldAnswer,
  member,
  notLoggedIn,
  problem,
  setCsrfCookie,
} from '../testing/fakeServer';
import { LogoutButton } from './LogoutButton';
import { SiteFrame } from './SiteFrame';
import { GUEST_HINT } from './SiteFrameParts';

// The site frame, 3안 (direction.md 31).

afterEach(() => {
  cleanup();
  clearCsrfCookie();
  localStorage.clear();
  resetFoldsForTest();
  resetRailForTest();
  window.history.replaceState(null, '', '/');
  vi.unstubAllGlobals();
});

function renderAt(path: string, heading = <h1>본문</h1>) {
  render(
    <AccountProvider>
      <SiteFrame path={path}>{heading}</SiteFrame>
    </AccountProvider>,
    { wrapper: MemoryRouter },
  );
  return document.querySelector('.frame-side') as HTMLElement;
}

/** The names of each list of a navigation: a named group's, or null for the top items. */
const lists = (nav: HTMLElement) =>
  [...nav.querySelectorAll('ul')].map((list) => {
    const labelId = list.getAttribute('aria-labelledby');
    return [
      labelId ? document.getElementById(labelId)?.textContent : null,
      ...[...list.querySelectorAll('a')].map((link) => link.textContent),
    ];
  });

const TOP = [null, '홈', '미래시', '학생부', '쿠폰'];
const RAIDS = ['총력전·대결전', '시즌·보스 정보', '택틱'];
const STORY = ['스토리', '메인 스토리', '이벤트 스토리'];
const OFFICE = [
  '나의 집무실',
  '내 택틱',
  '내 학생',
  '내 모집 기록',
  '내 총력전/대결전 기록',
  '내 정보',
];

function memberAt(
  path: string,
  logout: () => Response = () => new Response(null, { status: 204 }),
) {
  setCsrfCookie('frame-token');
  fakeServer({ 'GET /api/v1/me': () => Response.json(member()), 'POST /logout': logout });
  return renderAt(path);
}

describe('the new frame', () => {
  it('has the sidebar between the skip link and the page, outside the footer', () => {
    fakeServer({ 'GET /api/v1/me': notLoggedIn });
    const side = renderAt('/terms');
    expect(document.querySelector('.site-frame')).not.toBeNull();
    const follows = (a: Node, b: Node) =>
      Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(follows(screen.getByRole('link', { name: '본문으로 건너뛰기' }), side)).toBe(true);
    expect(follows(side, screen.getByRole('main'))).toBe(true);
    expect(screen.getByRole('contentinfo').contains(side)).toBe(false);
    expect(within(side).getByRole('link', { name: '몰루 아카이브' })).toBeTruthy();
  });

  it("gives a guest the regrouped menu and the foot's hint and 로그인, no 나의 집무실", async () => {
    fakeServer({ 'GET /api/v1/me': notLoggedIn });
    const side = renderAt('/terms');
    const foot = side.querySelector('.frame-foot') as HTMLElement;
    await within(foot).findByRole('button', { name: '로그인' });

    expect(lists(within(side).getByRole('navigation', { name: '사이트' }))).toEqual([
      TOP,
      RAIDS,
      STORY,
    ]);
    expect(within(foot).getByText(GUEST_HINT)).toBeTruthy();
    expect(within(side).queryByText('나의 집무실')).toBeNull();
    expect(within(foot).getByRole('button', { name: '다크 모드' })).toBeTruthy();
  });

  it("gives a member 나의 집무실 and the foot's name and 로그아웃, no 로그인", async () => {
    const side = memberAt('/me/tactics');
    const foot = side.querySelector('.frame-foot') as HTMLElement;
    await within(foot).findByRole('button', { name: '로그아웃' });

    expect(lists(within(side).getByRole('navigation', { name: '사이트' }))).toEqual([
      TOP,
      RAIDS,
      STORY,
      OFFICE,
    ]);
    expect(within(foot).getByText('테스트선생 선생님')).toBeTruthy();
    expect(within(foot).queryByRole('button', { name: '로그인' })).toBeNull();
    expect(within(foot).queryByText(GUEST_HINT)).toBeNull();
    expect(side.querySelector('[aria-current="page"]')?.textContent).toBe('내 택틱');
  });

  it('draws no account place while the account loads', () => {
    fakeServer({ 'GET /api/v1/me': () => new Promise<Response>(() => {}) });
    const side = renderAt('/terms');
    const foot = side.querySelector('.frame-foot') as HTMLElement;
    expect(lists(side)).toEqual([TOP, RAIDS, STORY]);
    expect(
      within(foot)
        .getAllByRole('button')
        .map((button) => button.textContent),
    ).toEqual(['다크 모드']);
  });

  it('shows a failed logout in a band under the account row, in the foot', async () => {
    const side = memberAt('/terms', () => problem(500));
    const foot = side.querySelector('.frame-foot') as HTMLElement;
    fireEvent.click(await within(foot).findByRole('button', { name: '로그아웃' }));

    const alert = await within(foot).findByRole('alert');
    expect(alert.textContent).toBe(
      '로그아웃하지 못했습니다. 잠시 뒤 다시 시도해 주세요. (HTTP 500)',
    );
    expect(alert.previousElementSibling?.className).toBe('frame-account');
  });

  it('marks the item of /raids, named 시즌·보스 정보, and its group', async () => {
    fakeServer({ 'GET /api/v1/me': notLoggedIn });
    const side = renderAt('/raids');
    const current = side.querySelector('[aria-current="page"]') as HTMLElement;
    expect(current.textContent).toBe('시즌·보스 정보');
    expect(current.closest('.frame-nav-group')?.hasAttribute('data-current')).toBe(true);
  });

  it('is a landmark holding the logo, the menu and the foot', () => {
    fakeServer({ 'GET /api/v1/me': notLoggedIn });
    const side = renderAt('/terms');
    expect(screen.getByRole('complementary', { name: '사이드 메뉴' })).toBe(side);
    expect(within(side).getByRole('link', { name: '몰루 아카이브' })).toBeDefined();
    expect(within(side).getByRole('navigation', { name: '사이트' })).toBeDefined();
    expect(side.querySelector('.frame-foot')).not.toBeNull();
  });
});

describe('the look (direction.md 31.4)', () => {
  it('puts the panel class and the tiles attribute on both navigation roots', () => {
    fakeServer({ 'GET /api/v1/me': notLoggedIn });
    const side = renderAt('/terms');
    const drawer = document.querySelector('.frame-drawer') as HTMLElement;
    for (const root of [side, drawer]) {
      expect(root.classList.contains('panel')).toBe(true);
      expect(root.getAttribute('data-nav')).toBe('tiles');
      expect(root.querySelector('nav')?.getAttribute('aria-label')).toBe('사이트');
    }
  });
});

describe('the folding groups (direction.md 31.1)', () => {
  /** The frame on [first], and a way to move it to another path as the router would. */
  function frameOn(first: string) {
    fakeServer({ 'GET /api/v1/me': notLoggedIn });
    const ui = (path: string) => (
      <AccountProvider>
        <SiteFrame path={path}>
          <h1>본문</h1>
        </SiteFrame>
      </AccountProvider>
    );
    const view = render(ui(first), { wrapper: MemoryRouter });
    const side = document.querySelector('.frame-side') as HTMLElement;
    const head = (name: string) => within(side).getByRole('button', { name });
    const list = (name: string) =>
      document.getElementById(head(name).getAttribute('aria-controls') ?? '') as HTMLElement;
    return { side, head, list, moveTo: (path: string) => view.rerender(ui(path)) };
  }

  it('makes each named group a head button that controls its list, all open at first', () => {
    const { side, head, list } = frameOn('/terms');
    expect(
      within(side)
        .getAllByRole('button', { expanded: true })
        .map((b) => b.textContent),
    ).toEqual(['총력전·대결전', '스토리']);
    expect(list('스토리').getAttribute('aria-labelledby')).toBe(head('스토리').id);
    expect(list('스토리').hidden).toBe(false);
  });

  it('folds and opens a group on a press, in both copies, and remembers it', () => {
    const { head, list } = frameOn('/terms');
    fireEvent.click(head('스토리'));
    expect(head('스토리').getAttribute('aria-expanded')).toBe('false');
    expect(list('스토리').hidden).toBe(true);
    // The drawer's copy follows.
    fireEvent.click(screen.getByRole('button', { name: '메뉴' }));
    const drawer = document.querySelector('.frame-drawer') as HTMLElement;
    expect(
      within(drawer).getByRole('button', { name: '스토리' }).getAttribute('aria-expanded'),
    ).toBe('false');
    expect(JSON.parse(localStorage.getItem(NAV_FOLD_STORAGE_KEY) ?? '')).toEqual(['story']);

    fireEvent.click(within(drawer).getByRole('button', { name: '스토리' }));
    expect(list('스토리').hidden).toBe(false);
    expect(localStorage.getItem(NAV_FOLD_STORAGE_KEY)).toBeNull();
  });

  it('keeps the group of the current page open, its head inert, the stored fold kept', () => {
    localStorage.setItem(NAV_FOLD_STORAGE_KEY, JSON.stringify(['raids', 'story']));
    const { head, list, moveTo } = frameOn('/tactics');
    expect(head('총력전·대결전').getAttribute('aria-expanded')).toBe('true');
    expect(list('총력전·대결전').hidden).toBe(false);
    expect(head('스토리').getAttribute('aria-expanded')).toBe('false');

    // Its head is aria-disabled with no chevron, and a press neither folds it nor stores anything.
    expect(head('총력전·대결전').getAttribute('aria-disabled')).toBe('true');
    expect(head('총력전·대결전').querySelector('.frame-nav-chevron')).toBeNull();
    expect(head('스토리').hasAttribute('aria-disabled')).toBe(false);
    fireEvent.click(head('총력전·대결전'));
    expect(list('총력전·대결전').hidden).toBe(false);
    expect(JSON.parse(localStorage.getItem(NAV_FOLD_STORAGE_KEY) ?? '')).toEqual([
      'raids',
      'story',
    ]);

    // On a page outside it the stored fold holds again, and its head folds and opens.
    act(() => moveTo('/future'));
    expect(list('총력전·대결전').hidden).toBe(true);
    expect(head('총력전·대결전').hasAttribute('aria-disabled')).toBe(false);
    fireEvent.click(head('총력전·대결전'));
    expect(list('총력전·대결전').hidden).toBe(false);
    fireEvent.click(head('총력전·대결전'));
    expect(list('총력전·대결전').hidden).toBe(true);
    // Back on one of its pages it is open again.
    act(() => moveTo('/raids'));
    expect(list('총력전·대결전').hidden).toBe(false);
  });
});

describe('the rail (direction.md 31.2)', () => {
  /** Makes window.matchMedia answer as a window [width] px wide would (1rem = 16px). */
  function screenIs(width: number) {
    vi.stubGlobal(
      'matchMedia',
      vi.fn((query: string) => {
        const rule = /^\(width (<|>=) (\d+)rem\)$/.exec(query);
        if (!rule) throw new Error(`Cannot read the media query ${query}`);
        const edge = Number(rule[2]) * 16;
        return {
          matches: rule[1] === '<' ? width < edge : width >= edge,
          media: query,
          addEventListener: () => {},
          removeEventListener: () => {},
        };
      }),
    );
  }

  const frame = () => document.querySelector('.site-frame') as HTMLElement;
  const collapse = (side: HTMLElement, name: string) => within(side).getByRole('button', { name });

  it('collapses on the logo row button, remembered, and expands again', () => {
    screenIs(1280);
    fakeServer({ 'GET /api/v1/me': notLoggedIn });
    const side = renderAt('/terms');
    expect(side.hasAttribute('data-collapsed')).toBe(false);
    expect(within(side).getAllByRole('link', { name: '몰루 아카이브' })).toHaveLength(1);

    fireEvent.click(collapse(side, '사이드 메뉴 접기'));
    expect(side.hasAttribute('data-collapsed')).toBe(true);
    expect(frame().hasAttribute('data-rail')).toBe(true);
    expect(localStorage.getItem(NAV_RAIL_STORAGE_KEY)).toBe('collapsed');
    // The rail's own home link, the favicon mark, joins the logo (styles.css shows one).
    expect(within(side).getAllByRole('link', { name: '몰루 아카이브' })).toHaveLength(2);

    fireEvent.click(collapse(side, '사이드 메뉴 펼치기'));
    expect(side.hasAttribute('data-collapsed')).toBe(false);
    expect(localStorage.getItem(NAV_RAIL_STORAGE_KEY)).toBe('expanded');
  });

  it('is never the rail as the narrow drawer, whatever is stored', () => {
    screenIs(900);
    localStorage.setItem(NAV_RAIL_STORAGE_KEY, 'collapsed');
    fakeServer({ 'GET /api/v1/me': notLoggedIn });
    const side = renderAt('/tactics/new');
    expect(side.hasAttribute('data-collapsed')).toBe(false);
    expect(frame().hasAttribute('data-wide')).toBe(false);
  });

  it('starts the editor collapsed below 80rem without storing it, and widens it', () => {
    screenIs(1100);
    fakeServer({ 'GET /api/v1/me': notLoggedIn });
    const side = renderAt('/tactics/new');
    expect(side.hasAttribute('data-collapsed')).toBe(true);
    expect(frame().hasAttribute('data-wide')).toBe(true);
    expect(localStorage.getItem(NAV_RAIL_STORAGE_KEY)).toBeNull();
  });

  it('keeps the editor expanded from 80rem, and a stored expand wins below it', () => {
    screenIs(1440);
    fakeServer({ 'GET /api/v1/me': notLoggedIn });
    expect(renderAt('/tactics/3/edit').hasAttribute('data-collapsed')).toBe(false);
    cleanup();
    screenIs(1100);
    localStorage.setItem(NAV_RAIL_STORAGE_KEY, 'expanded');
    resetRailForTest();
    expect(renderAt('/tactics/3/edit').hasAttribute('data-collapsed')).toBe(false);
  });

  it('widens only the editor and the two tactic lists while collapsed', () => {
    screenIs(1440);
    localStorage.setItem(NAV_RAIL_STORAGE_KEY, 'collapsed');
    fakeServer({ 'GET /api/v1/me': notLoggedIn });
    for (const [path, wide] of [
      ['/tactics', true],
      ['/me/tactics', true],
      ['/tactics/new', true],
      ['/tactics/3', false],
      ['/terms', false],
    ] as const) {
      renderAt(path);
      expect(frame().hasAttribute('data-wide'), path).toBe(wide);
      cleanup();
    }
  });

  it("opens a group's items in a flyout, closed by Esc onto its icon or a press outside", () => {
    screenIs(1280);
    localStorage.setItem(NAV_RAIL_STORAGE_KEY, 'collapsed');
    fakeServer({ 'GET /api/v1/me': notLoggedIn });
    const side = renderAt('/terms');
    const head = within(side).getByRole('button', { name: '스토리' });
    const list = document.getElementById(head.getAttribute('aria-controls') ?? '') as HTMLElement;
    expect(head.getAttribute('aria-expanded')).toBe('false');
    expect(list.hidden).toBe(true);

    fireEvent.click(head);
    expect(head.getAttribute('aria-expanded')).toBe('true');
    expect(list.hidden).toBe(false);
    expect(list.querySelector('.frame-flyout-title')?.textContent).toBe('스토리');
    // A flyout is not a fold: nothing is stored.
    expect(localStorage.getItem(NAV_FOLD_STORAGE_KEY)).toBeNull();

    // Another group's icon takes its place: one at a time.
    const raids = within(side).getByRole('button', { name: '총력전·대결전' });
    fireEvent.click(raids);
    expect(list.hidden).toBe(true);
    expect(raids.getAttribute('aria-expanded')).toBe('true');

    within(side).getByRole('link', { name: '택틱' }).focus();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(raids.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(raids);

    fireEvent.click(head);
    fireEvent.pointerDown(screen.getByRole('main'));
    expect(list.hidden).toBe(true);
  });

  it("gives a member's account an icon whose flyout holds the name and 로그아웃", async () => {
    screenIs(1280);
    localStorage.setItem(NAV_RAIL_STORAGE_KEY, 'collapsed');
    const side = memberAt('/terms');
    const foot = side.querySelector('.frame-foot') as HTMLElement;
    const person = await within(foot).findByRole('button', { name: '테스트선생 선생님' });
    const panel = document.getElementById(
      person.getAttribute('aria-controls') ?? '',
    ) as HTMLElement;
    expect(panel.hidden).toBe(true);
    fireEvent.click(person);
    expect(panel.hidden).toBe(false);
    expect(within(panel).getByRole('button', { name: '로그아웃' })).toBeTruthy();
    expect(within(foot).getByRole('button', { name: '다크 모드' })).toBeTruthy();
  });

  it('stays the 사이드 메뉴 landmark', () => {
    screenIs(1280);
    localStorage.setItem(NAV_RAIL_STORAGE_KEY, 'collapsed');
    fakeServer({ 'GET /api/v1/me': notLoggedIn });
    const side = renderAt('/terms');
    expect(side.hasAttribute('data-collapsed')).toBe(true);
    expect(screen.getByRole('complementary', { name: '사이드 메뉴' })).toBe(side);
  });

  it("keeps the current page's group head working in the rail: it opens the flyout", () => {
    screenIs(1280);
    localStorage.setItem(NAV_RAIL_STORAGE_KEY, 'collapsed');
    fakeServer({ 'GET /api/v1/me': notLoggedIn });
    const side = renderAt('/tactics');
    const head = within(side).getByRole('button', { name: '총력전·대결전' });
    expect(head.hasAttribute('aria-disabled')).toBe(false);
    fireEvent.click(head);
    expect(head.getAttribute('aria-expanded')).toBe('true');
  });

  it('gives a guest a door named 로그인 that opens the login popup', async () => {
    screenIs(1280);
    localStorage.setItem(NAV_RAIL_STORAGE_KEY, 'collapsed');
    fakeServer({ 'GET /api/v1/me': notLoggedIn });
    const side = renderAt('/terms');
    const foot = side.querySelector('.frame-foot') as HTMLElement;
    const door = await within(foot).findByRole('button', { name: '로그인' });
    expect(door.getAttribute('aria-haspopup')).toBe('dialog');
    expect(within(foot).queryByText(GUEST_HINT)).toBeNull();
  });
});

describe('the top bar and the drawer (direction.md 31.3)', () => {
  function open() {
    fakeServer({ 'GET /api/v1/me': notLoggedIn });
    renderAt('/terms');
    const bar = document.querySelector('.frame-bar') as HTMLElement;
    const toggle = within(bar).getByRole('button', { name: '메뉴' });
    const dialog = document.getElementById(toggle.getAttribute('aria-controls') ?? '');
    fireEvent.click(toggle);
    return { bar, toggle, dialog: dialog as HTMLDialogElement };
  }

  it('has a bar with the logo and the menu button only, and a closed drawer', () => {
    fakeServer({ 'GET /api/v1/me': notLoggedIn });
    renderAt('/terms');
    const bar = document.querySelector('.frame-bar') as HTMLElement;
    expect(bar.tagName).toBe('HEADER');
    expect(
      [...bar.querySelectorAll('a, button')].map(
        (control) => control.getAttribute('aria-label') ?? control.textContent,
      ),
    ).toEqual(['몰루 아카이브', '메뉴']);
    const toggle = within(bar).getByRole('button', { name: '메뉴' });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(document.querySelector('.frame-drawer-dialog')?.hasAttribute('open')).toBe(false);
  });

  it('opens the drawer as a named dialog with the menu and the foot, the focus on ×', async () => {
    const { toggle, dialog } = open();
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    // The bar's button keeps its three lines: the drawer's × is the only one.
    expect(toggle.querySelector('path')?.getAttribute('d')).toBe('M2 3.5h12M2 8h12M2 12.5h12');
    expect(dialog.tagName).toBe('DIALOG');
    expect(dialog.hasAttribute('open')).toBe(true);
    expect(dialog.getAttribute('aria-label')).toBe('메뉴');
    const close = within(dialog).getByRole('button', { name: '메뉴 닫기' });
    expect(document.activeElement).toBe(close);
    expect(within(dialog).getByRole('navigation', { name: '사이트' })).toBeTruthy();
    expect(await within(dialog).findByRole('button', { name: '로그인' })).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: '다크 모드' })).toBeTruthy();
  });

  it('closes on ×, Esc and the scrim, the focus back on the menu button each time', () => {
    const { toggle, dialog } = open();
    fireEvent.click(within(dialog).getByRole('button', { name: '메뉴 닫기' }));
    expect(dialog.hasAttribute('open')).toBe(false);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(toggle);

    fireEvent.click(toggle);
    fireEvent.keyDown(within(dialog).getByRole('link', { name: '홈' }), { key: 'Escape' });
    expect(dialog.hasAttribute('open')).toBe(false);
    expect(document.activeElement).toBe(toggle);

    fireEvent.click(toggle);
    // A press inside the panel keeps it; one on the dialog itself is the scrim's.
    fireEvent.click(dialog.querySelector('.frame-drawer') as HTMLElement);
    expect(dialog.hasAttribute('open')).toBe(true);
    fireEvent.click(dialog);
    expect(dialog.hasAttribute('open')).toBe(false);
    expect(document.activeElement).toBe(toggle);
  });

  it('closes when an item is pressed', () => {
    const { toggle, dialog } = open();
    fireEvent.click(within(dialog).getByRole('link', { name: '미래시' }));
    expect(dialog.hasAttribute('open')).toBe(false);
    expect(document.activeElement).toBe(toggle);
  });

  it('keeps Tab and Shift+Tab inside, past folded items', () => {
    const { dialog } = open();
    const stops = [...dialog.querySelectorAll<HTMLElement>('a[href], button')].filter(
      (element) => !element.closest('[hidden]'),
    );
    const last = stops[stops.length - 1];
    // The first stop is the logo; the focus starts on × next to it.
    expect(stops[1]?.getAttribute('aria-label')).toBe('메뉴 닫기');
    stops[0].focus();
    fireEvent.keyDown(stops[0], { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(last);
    fireEvent.keyDown(last, { key: 'Tab' });
    expect(document.activeElement).toBe(stops[0]);
  });

  it('is the sidebar, not a drawer, from 64rem', () => {
    vi.stubGlobal(
      'matchMedia',
      vi.fn((query: string) => ({
        matches: query === '(width >= 64rem)',
        media: query,
        addEventListener: () => {},
        removeEventListener: () => {},
      })),
    );
    const { toggle, dialog } = open();
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(dialog.hasAttribute('open')).toBe(false);
  });
});

/** A screen that ends the session, as the server's 401 to a member's request does. */
function SessionEndingScreen() {
  const { setSessionEnded } = useAccount();
  return (
    <button type="button" onClick={setSessionEnded}>
      세션 끝내기
    </button>
  );
}

describe('the logout failure band and the account (direction.md 31.1, 5.1)', () => {
  function renderMember(
    path: string,
    page: ReactNode,
    ...logouts: (() => Response | Promise<Response>)[]
  ) {
    setCsrfCookie('frame-token');
    let presses = 0;
    fakeServer({
      'GET /api/v1/me': () => Response.json(member()),
      'POST /logout': () => logouts[Math.min(presses++, logouts.length - 1)](),
    });
    render(
      <AccountProvider>
        <SiteFrame path={path}>{page}</SiteFrame>
      </AccountProvider>,
      { wrapper: MemoryRouter },
    );
    return document.querySelector('.frame-side .frame-foot') as HTMLElement;
  }

  it('drops the band when logout is pressed again, and has none after it worked', async () => {
    const held = heldAnswer();
    const foot = renderMember('/terms', <p>본문</p>, () => problem(500), held.answer);
    fireEvent.click(await within(foot).findByRole('button', { name: '로그아웃' }));
    await within(foot).findByRole('alert');

    fireEvent.click(within(foot).getByRole('button', { name: '로그아웃' }));
    expect(screen.queryByRole('alert')).toBeNull();

    await act(async () => held.release(new Response(null, { status: 204 })));
    expect(await within(foot).findByRole('button', { name: '로그인' })).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('drops the band when the session ends and the member is a visitor', async () => {
    const foot = renderMember('/terms', <SessionEndingScreen />, () => problem(500));
    fireEvent.click(await within(foot).findByRole('button', { name: '로그아웃' }));
    await within(foot).findByRole('alert');

    fireEvent.click(screen.getByRole('button', { name: '세션 끝내기' }));

    expect(await within(foot).findByRole('button', { name: '로그인' })).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it("leaves a failed logout of the page right after its button, not in the foot's band", async () => {
    // MePage's logout takes no onError: its text stays in the page (direction.md 5.1, 5.4).
    const foot = renderMember('/me', <LogoutButton />, () => problem(500));
    await within(foot).findByText('테스트선생 선생님');
    const main = screen.getByRole('main');
    const logout = within(main).getByRole('button', { name: '로그아웃' });

    fireEvent.click(logout);

    const alert = await within(main).findByRole('alert');
    expect(logout.nextElementSibling).toBe(alert);
    expect(within(foot).queryByRole('alert')).toBeNull();
  });

  it('adds 관리 for an admin, after 나의 집무실', async () => {
    setCsrfCookie('frame-token');
    fakeServer({ 'GET /api/v1/me': () => Response.json(member({ role: 'admin' })) });
    const side = renderAt('/terms');
    await within(side).findByRole('button', { name: '로그아웃' });
    const names = lists(side).map((list) => list[0]);
    expect(names).toEqual([null, '총력전·대결전', '스토리', '나의 집무실', '관리']);
  });
});

describe('the skip link', () => {
  it('moves the focus to the page, keeping the address, and lets it go once it leaves', () => {
    fakeServer({ 'GET /api/v1/me': notLoggedIn });
    renderAt('/terms');
    const skip = screen.getByRole('link', { name: '본문으로 건너뛰기' });
    const main = screen.getByRole('main');
    expect(skip.getAttribute('href')).toBe(`#${main.id}`);
    expect(main.hasAttribute('tabindex')).toBe(false);
    // Not followed: fireEvent.click is false when the click's default was prevented.
    expect(fireEvent.click(skip)).toBe(false);
    expect(document.activeElement).toBe(main);

    fireEvent.pointerDown(main);
    expect(main.hasAttribute('tabindex')).toBe(false);
  });
});
