import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AccountProvider } from '../account';
import { NAV_FOLD_STORAGE_KEY, resetFoldsForTest } from '../navFold';
import { NAV_RAIL_STORAGE_KEY, resetRailForTest } from '../navRail';
import { readPreviewOnLoad, turnPreviewOff } from '../siteFrame';
import {
  clearCsrfCookie,
  fakeServer,
  member,
  notLoggedIn,
  problem,
  setCsrfCookie,
} from '../testing/fakeServer';
import { GUEST_HINT } from './SiteFrameParts';
import { SiteLayout } from './SiteLayout';

// The new frame, 3안 (direction.md 31), as this device's preview draws it while the switch is off.

beforeEach(() => {
  window.history.replaceState(null, '', '/?preview=layout');
  readPreviewOnLoad();
});

afterEach(() => {
  cleanup();
  clearCsrfCookie();
  turnPreviewOff();
  localStorage.clear();
  resetFoldsForTest();
  resetRailForTest();
  window.history.replaceState(null, '', '/');
  vi.unstubAllGlobals();
});

function renderAt(path: string, heading = <h1>본문</h1>) {
  render(
    <AccountProvider>
      <SiteLayout path={path}>{heading}</SiteLayout>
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
    expect(document.querySelector('.site-framed')).toBeNull();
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
    ).toEqual(['다크 모드', '끄기']);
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

  it('has the preview note, whose 끄기 brings the old frame back', async () => {
    fakeServer({ 'GET /api/v1/me': notLoggedIn });
    const side = renderAt('/terms');
    const note = side.querySelector('.frame-preview') as HTMLElement;
    expect(note.textContent).toBe('미리 보기끄기');

    act(() => {
      fireEvent.click(within(note).getByRole('button', { name: '끄기' }));
    });

    expect(document.querySelector('.site-frame')).toBeNull();
    expect(document.querySelector('.site-framed')).not.toBeNull();
    expect(localStorage.getItem('mollu-archive.preview-layout')).toBeNull();
    // The button is gone with the frame: the focus goes to the page, as the h1 here cannot take it.
    expect(document.activeElement).toBe(screen.getByRole('main'));
  });

  it('gives the h1 the focus after 끄기 when it can take it', () => {
    fakeServer({ 'GET /api/v1/me': notLoggedIn });
    const side = renderAt('/terms', <h1 tabIndex={-1}>본문</h1>);
    act(() => {
      fireEvent.click(within(side).getByRole('button', { name: '끄기' }));
    });
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: '본문' }));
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
        <SiteLayout path={path}>
          <h1>본문</h1>
        </SiteLayout>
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

  it('leaves Esc to a field of the page, and to a handler that took it', () => {
    screenIs(1280);
    localStorage.setItem(NAV_RAIL_STORAGE_KEY, 'collapsed');
    fakeServer({ 'GET /api/v1/me': notLoggedIn });
    const side = renderAt(
      '/terms',
      <>
        <h1>본문</h1>
        <input aria-label="필드" />
      </>,
    );
    const head = within(side).getByRole('button', { name: '스토리' });
    fireEvent.click(head);
    const field = screen.getByRole('textbox', { name: '필드' });
    field.focus();
    fireEvent.keyDown(field, { key: 'Escape' });
    expect(head.getAttribute('aria-expanded')).toBe('true');
    expect(document.activeElement).toBe(field);

    // In the flyout, an Esc a handler already took is not the flyout's either.
    const item = within(side).getByRole('link', { name: '메인 스토리' });
    item.focus();
    item.addEventListener('keydown', (event) => event.preventDefault(), { once: true });
    fireEvent.keyDown(item, { key: 'Escape' });
    expect(head.getAttribute('aria-expanded')).toBe('true');
    fireEvent.keyDown(item, { key: 'Escape' });
    expect(head.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(head);
  });

  it("opens the account's flyout again when its logout fails after it closed", async () => {
    screenIs(1280);
    localStorage.setItem(NAV_RAIL_STORAGE_KEY, 'collapsed');
    setCsrfCookie('frame-token');
    fakeServer({
      'GET /api/v1/me': () => Response.json(member()),
      'POST /logout': () => problem(500),
    });
    const ui = (path: string) => (
      <AccountProvider>
        <SiteLayout path={path}>
          <h1>본문</h1>
        </SiteLayout>
      </AccountProvider>
    );
    const view = render(ui('/terms'), { wrapper: MemoryRouter });
    const side = document.querySelector('.frame-side') as HTMLElement;
    const foot = side.querySelector('.frame-foot') as HTMLElement;
    const person = await within(foot).findByRole('button', { name: '테스트선생 선생님' });
    const panel = () =>
      document.getElementById(person.getAttribute('aria-controls') ?? '') as HTMLElement;
    fireEvent.click(person);
    fireEvent.click(within(panel()).getByRole('button', { name: '로그아웃' }));
    fireEvent.pointerDown(screen.getByRole('main'));
    expect(panel().hidden).toBe(true);

    // Read from outside the flyout, and shown in it again.
    const alert = await within(foot).findByRole('alert');
    expect(alert.textContent).toBe(
      '로그아웃하지 못했습니다. 잠시 뒤 다시 시도해 주세요. (HTTP 500)',
    );
    expect(panel().contains(alert)).toBe(false);
    await waitFor(() => expect(panel().hidden).toBe(false));
    expect(panel().querySelector('.frame-alert')?.textContent).toBe(alert.textContent);

    // Once: closed again, it stays closed on the next screens, though the band stays in it.
    fireEvent.pointerDown(screen.getByRole('main'));
    expect(panel().hidden).toBe(true);
    for (const path of ['/privacy', '/future']) {
      act(() => view.rerender(ui(path)));
      expect(panel().hidden, path).toBe(true);
      expect(panel().querySelector('.frame-alert')?.textContent, path).toBe(alert.textContent);
    }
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
    expect(within(foot).getByRole('button', { name: '미리 보기 끄기' })).toBeTruthy();
  });

  it('stays the 사이드 메뉴 landmark, and its 끄기 icon puts the focus on the h1', () => {
    screenIs(1280);
    localStorage.setItem(NAV_RAIL_STORAGE_KEY, 'collapsed');
    fakeServer({ 'GET /api/v1/me': notLoggedIn });
    const side = renderAt('/terms', <h1 tabIndex={-1}>본문</h1>);
    expect(side.hasAttribute('data-collapsed')).toBe(true);
    expect(screen.getByRole('complementary', { name: '사이드 메뉴' })).toBe(side);
    act(() => {
      fireEvent.click(within(side).getByRole('button', { name: '미리 보기 끄기' }));
    });
    expect(document.querySelector('.site-frame')).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: '본문' }));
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

  it('closes for good when the screen widens past 64rem', () => {
    // A window whose width the test changes, telling each query's listeners.
    let width = 390;
    const queries: { query: string; listeners: Set<() => void> }[] = [];
    const matches = (query: string) => {
      const rule = /^\(width (<|>=) (\d+)rem\)$/.exec(query);
      if (!rule) throw new Error(`Cannot read the media query ${query}`);
      const edge = Number(rule[2]) * 16;
      return rule[1] === '<' ? width < edge : width >= edge;
    };
    vi.stubGlobal(
      'matchMedia',
      vi.fn((query: string) => {
        const entry = { query, listeners: new Set<() => void>() };
        queries.push(entry);
        return {
          get matches() {
            return matches(query);
          },
          media: query,
          addEventListener: (_: string, listener: () => void) => entry.listeners.add(listener),
          removeEventListener: (_: string, listener: () => void) =>
            entry.listeners.delete(listener),
        };
      }),
    );
    const resize = (to: number) =>
      act(() => {
        width = to;
        for (const entry of queries) for (const listener of entry.listeners) listener();
      });

    const { toggle, dialog } = open();
    expect(dialog.hasAttribute('open')).toBe(true);
    resize(1280);
    expect(dialog.hasAttribute('open')).toBe(false);
    // Not on the body. (jsdom draws no CSS, so the menu button still takes it here; in a browser
    // it is hidden and the sidebar's first control does: e2e/site-frame.spec.ts.)
    expect(document.activeElement).toBe(toggle);
    resize(390);
    expect(dialog.hasAttribute('open')).toBe(false);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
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
