import { act, cleanup, fireEvent, render, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AccountProvider } from '../account';
import { ACCOUNT_ROWS_STORAGE_KEY } from '../accountRows';
import { resetFoldsForTest } from '../navFold';
import { resetRailForTest } from '../navRail';
import {
  clearCsrfCookie,
  fakeServer,
  heldAnswer,
  member,
  notLoggedIn,
  problem,
  setCsrfCookie,
} from '../testing/fakeServer';
import { SiteFrame } from './SiteFrame';

// The sidebar's account place and its menu list's cue (direction.md 31.1 "Account place, one
// height", "More below, more above"), with the sizes jsdom does not lay out.

/** The window's width, which the matchMedia below follows. */
let width = 1280;
const queryListeners = new Set<() => void>();

/** How the plate is drawn: its rows, or 0 for one that is not on screen. */
let plateRows = 1;

/** The list's room and its rows, 44px each from the top; the scroll is the element's own. */
const LIST_TOP = 240;
const ROW = 44;
let room = 300;

const rowsOf = (list: Element) => [...list.querySelectorAll('.frame-nav-head, a')];

beforeEach(() => {
  width = 1280;
  plateRows = 1;
  room = 300;
  vi.stubGlobal('matchMedia', (query: string) => {
    const rule = /^\(width (<|>=) (\d+)rem\)$/.exec(query);
    if (!rule) throw new Error(`Cannot read the media query ${query}`);
    const edge = Number(rule[2]) * 16;
    return {
      get matches() {
        return rule[1] === '<' ? width < edge : width >= edge;
      },
      media: query,
      addEventListener: (_: string, listener: () => void) => queryListeners.add(listener),
      removeEventListener: (_: string, listener: () => void) => queryListeners.delete(listener),
    };
  });
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (
    this: HTMLElement,
  ) {
    return this.className === 'frame-account' ? [0, 47, 69][plateRows] : 0;
  });
  // One row: 로그아웃 (44px) from the plate's top, the name on its middle; two: the name first.
  vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockImplementation(function (
    this: HTMLElement,
  ) {
    if (plateRows === 0 || this.parentElement?.className !== 'frame-account') return 0;
    const isName = this.classList.contains('account-name');
    if (plateRows === 1) return isName ? 13 : 2;
    return isName ? 2 : 24;
  });
  const isList = (element: Element) => element.className === 'frame-nav-list';
  vi.spyOn(Element.prototype, 'clientHeight', 'get').mockImplementation(function (this: Element) {
    return isList(this) ? room : 0;
  });
  vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockImplementation(function (this: Element) {
    return isList(this) ? rowsOf(this).length * ROW : 0;
  });
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const list = this.closest('.frame-nav-list');
    if (!list) return new DOMRect();
    if (list === this) return new DOMRect(0, LIST_TOP, 240, room);
    return new DOMRect(0, LIST_TOP + rowsOf(list).indexOf(this) * ROW - list.scrollTop, 240, ROW);
  });
});

afterEach(() => {
  cleanup();
  clearCsrfCookie();
  localStorage.clear();
  resetFoldsForTest();
  resetRailForTest();
  queryListeners.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const resize = (to: number) =>
  act(() => {
    width = to;
    for (const listener of [...queryListeners]) listener();
  });

/** The frame on [first] with the account's answer held back, and the sidebar's parts. */
function frameAt(first: string) {
  setCsrfCookie('frame-token');
  const held = heldAnswer();
  fakeServer({
    'GET /api/v1/me': held.answer,
    'POST /logout': () => new Response(null, { status: 204 }),
  });
  const ui = (path: string) => (
    <AccountProvider>
      <SiteFrame path={path}>
        <h1>본문</h1>
      </SiteFrame>
    </AccountProvider>
  );
  const view = render(ui(first), { wrapper: MemoryRouter });
  const side = document.querySelector('.frame-side') as HTMLElement;
  return {
    side,
    list: side.querySelector('.frame-nav-list') as HTMLElement,
    place: () => side.querySelector('.frame-account-place') as HTMLElement,
    answer: (response: Response) => act(async () => held.release(response)),
    moveTo: (path: string) => view.rerender(ui(path)),
    press: (name: string) => fireEvent.click(within(side).getByRole('button', { name })),
  };
}

const stored = () => localStorage.getItem(ACCOUNT_ROWS_STORAGE_KEY);
const store = () => localStorage.setItem(ACCOUNT_ROWS_STORAGE_KEY, '2');
const drawerPlace = () =>
  document.querySelector('.frame-drawer .frame-account-place') as HTMLElement;

describe('the account place', () => {
  it('is there and empty while the account loads, then holds the plate or 로그인', async () => {
    const asMember = frameAt('/terms');
    const place = asMember.place();
    expect(place.childNodes).toHaveLength(0);
    await asMember.answer(Response.json(member()));
    expect(asMember.place()).toBe(place);
    expect(place.firstElementChild?.className).toBe('frame-account');

    cleanup();
    const asGuest = frameAt('/terms');
    await asGuest.answer(notLoggedIn());
    expect(within(asGuest.place()).getByRole('button', { name: '로그인' })).toBeTruthy();
  });

  it('is there in the rail too', async () => {
    const frame = frameAt('/terms');
    frame.press('사이드 메뉴 접기');
    expect(frame.place().childNodes).toHaveLength(0);
    await frame.answer(Response.json(member()));
    expect(frame.place().firstElementChild?.className).toBe('frame-rail-account');
  });

  it('remembers a plate of two rows, not the name, and keeps its height', async () => {
    plateRows = 2;
    const frame = frameAt('/terms');
    expect(frame.place().dataset.rows).toBeUndefined();
    await frame.answer(Response.json(member()));
    expect(stored()).toBe('2');
    expect(frame.place().dataset.rows).toBe('2');

    // The next visit, while the account loads.
    cleanup();
    expect(frameAt('/terms').place().dataset.rows).toBe('2');
  });

  it('forgets it for a plate of one row and for a guest, but not for a failed answer', async () => {
    store();
    const oneRow = frameAt('/terms');
    await oneRow.answer(Response.json(member()));
    expect(stored()).toBeNull();
    expect(oneRow.place().dataset.rows).toBeUndefined();

    cleanup();
    store();
    const guest = frameAt('/terms');
    await guest.answer(notLoggedIn());
    expect(stored()).toBeNull();
    expect(guest.place().dataset.rows).toBeUndefined();

    cleanup();
    store();
    const failed = frameAt('/terms');
    await failed.answer(problem(500));
    await within(failed.side).findByRole('button', { name: '로그인' });
    expect(stored()).toBe('2');
    expect(failed.place().dataset.rows).toBe('2');
  });

  it("goes by this page's own answer, not by what another tab stores later", async () => {
    const guest = frameAt('/terms');
    await guest.answer(notLoggedIn());
    store();
    guest.moveTo('/future');
    expect(guest.place().dataset.rows).toBeUndefined();

    cleanup();
    localStorage.clear();
    const oneRow = frameAt('/terms');
    await oneRow.answer(Response.json(member()));
    store();
    oneRow.moveTo('/future');
    expect(oneRow.place().dataset.rows).toBeUndefined();
  });

  it('counts no rows of a plate that is not drawn, nor before the fonts are in', async () => {
    store();
    plateRows = 0;
    await frameAt('/terms').answer(Response.json(member()));
    expect(stored()).toBe('2');

    cleanup();
    const fonts = Object.assign(new EventTarget(), { status: 'loading' });
    Object.defineProperty(document, 'fonts', { value: fonts, configurable: true });
    try {
      plateRows = 1;
      const frame = frameAt('/terms');
      await frame.answer(Response.json(member()));
      expect(stored()).toBe('2');
      expect(frame.place().dataset.rows).toBe('2');
      fonts.status = 'loaded';
      act(() => void fonts.dispatchEvent(new Event('loadingdone')));
      expect(stored()).toBeNull();
      expect(frame.place().dataset.rows).toBeUndefined();
    } finally {
      Reflect.deleteProperty(document, 'fonts');
    }
  });

  it('stays at one row where storage is blocked', async () => {
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
      removeItem: () => {
        throw new Error('blocked');
      },
      clear: () => {},
    });
    plateRows = 2;
    const frame = frameAt('/terms');
    await frame.answer(Response.json(member()));
    expect(frame.place().firstElementChild?.className).toBe('frame-account');
    expect(frame.place().dataset.rows).toBeUndefined();
  });

  it('leaves the key alone below 64rem, in the drawer and the hidden sidebar', async () => {
    width = 390;
    const get = vi.spyOn(Storage.prototype, 'getItem');
    const set = vi.spyOn(Storage.prototype, 'setItem');
    const remove = vi.spyOn(Storage.prototype, 'removeItem');
    const touched = () =>
      [get, set, remove].flatMap((spy) =>
        spy.mock.calls.filter(([key]) => key === ACCOUNT_ROWS_STORAGE_KEY),
      );
    plateRows = 2;
    const twoRows = frameAt('/terms');
    fireEvent.click(document.querySelector('.frame-bar button') as HTMLElement);
    await twoRows.answer(Response.json(member()));
    expect(drawerPlace().firstElementChild?.className).toBe('frame-account');
    expect(drawerPlace().dataset.rows).toBeUndefined();

    cleanup();
    plateRows = 1;
    await frameAt('/terms').answer(Response.json(member()));
    cleanup();
    await frameAt('/terms').answer(notLoggedIn());
    expect(touched()).toEqual([]);
  });

  it('leaves the key alone in the rail, and the open sidebar takes it up again', async () => {
    const first = frameAt('/terms');
    first.press('사이드 메뉴 접기');
    cleanup();

    store();
    const get = vi.spyOn(Storage.prototype, 'getItem');
    const rail = frameAt('/terms');
    expect(rail.side.hasAttribute('data-collapsed')).toBe(true);
    await rail.answer(notLoggedIn());
    expect(get.mock.calls.some(([key]) => key === ACCOUNT_ROWS_STORAGE_KEY)).toBe(false);
    expect(stored()).toBe('2');

    cleanup();
    plateRows = 2;
    const opened = frameAt('/terms');
    await opened.answer(Response.json(member()));
    opened.press('사이드 메뉴 펼치기');
    expect(opened.place().dataset.rows).toBe('2');
  });
});

describe("the menu list's cue", () => {
  const cueOf = (list: HTMLElement) =>
    (list.parentElement as HTMLElement).className.replace('frame-nav-scroll', '').trim();
  const scrollTo = (list: HTMLElement, top: number) => {
    list.scrollTop = top;
    fireEvent.scroll(list);
  };

  it('shows at each edge with hidden rows, on scroll, with the answer and with a fold', async () => {
    // A guest's two groups, 7 rows of 308px, fit 310px.
    room = 310;
    const frame = frameAt('/future');
    expect(cueOf(frame.list)).toBe('');
    // 나의 집무실 adds 6 rows: 572px.
    await frame.answer(Response.json(member()));
    expect(cueOf(frame.list)).toBe('has-end');
    scrollTo(frame.list, 100);
    expect(cueOf(frame.list)).toBe('has-start has-end');
    scrollTo(frame.list, 262);
    expect(cueOf(frame.list)).toBe('has-start');
    scrollTo(frame.list, 0);
    room = 572;
    frame.press('스토리');
    expect(cueOf(frame.list)).toBe('');
  });

  it('is not in the rail nor below 64rem', async () => {
    const frame = frameAt('/future');
    await frame.answer(Response.json(member()));
    expect(cueOf(frame.list)).toBe('has-end');
    frame.press('사이드 메뉴 접기');
    expect(cueOf(frame.list)).toBe('');
    frame.press('사이드 메뉴 펼치기');
    expect(cueOf(frame.list)).toBe('has-end');
    resize(800);
    expect(cueOf(frame.list)).toBe('');
    const drawerList = document.querySelector('.frame-drawer .frame-nav-list') as HTMLElement;
    expect(cueOf(drawerList)).toBe('');
  });
});

describe("the current page's row", () => {
  // 내 학생 is the 10th of a member's 13 rows: 396 to 440px, so 156px down shows it 16px clear.
  const STUDENTS = 440 + 16 - 300;

  it('comes into view when the answer adds it, and the person keeps the scroll after', async () => {
    const frame = frameAt('/me/students');
    expect(frame.list.scrollTop).toBe(0);
    await frame.answer(Response.json(member()));
    expect(frame.list.scrollTop).toBe(STUDENTS);
    frame.list.scrollTop = 0;
    fireEvent.scroll(frame.list);
    frame.press('스토리');
    frame.moveTo('/me/students');
    expect(frame.list.scrollTop).toBe(0);
  });

  it('comes into view on the first draw and on another page, by the least', async () => {
    // 택틱 is the 4th row, 132 to 176px: 92px down in a room of 100px.
    room = 100;
    const frame = frameAt('/tactics');
    expect(frame.list.scrollTop).toBe(92);
    await frame.answer(Response.json(member()));
    expect(frame.list.scrollTop).toBe(92);
    // Up again: 시즌 정보 is the 2nd, 44px, less the 16px kept clear.
    frame.moveTo('/raids');
    expect(frame.list.scrollTop).toBe(28);
    // A page with no row in the list leaves it.
    frame.moveTo('/future');
    expect(frame.list.scrollTop).toBe(28);
  });

  it('stays in view when the list gets shorter, unless the person scrolled it away', async () => {
    const frame = frameAt('/me/students');
    await frame.answer(Response.json(member()));
    expect(frame.list.scrollTop).toBe(STUDENTS);
    // The foot takes 80px of the list's room; the fold draws the menu again.
    room = 220;
    frame.press('스토리');
    expect(frame.list.scrollTop).toBe(STUDENTS + 80);

    frame.list.scrollTop = 0;
    room = 180;
    frame.press('스토리');
    expect(frame.list.scrollTop).toBe(0);
  });

  it('comes into view when the open sidebar comes back', async () => {
    const frame = frameAt('/me/students');
    await frame.answer(Response.json(member()));
    // As if the scroll were lost meanwhile.
    frame.press('사이드 메뉴 접기');
    frame.list.scrollTop = 0;
    frame.press('사이드 메뉴 펼치기');
    expect(frame.list.scrollTop).toBe(STUDENTS);
    resize(800);
    frame.list.scrollTop = 0;
    resize(1280);
    await waitFor(() => expect(frame.list.scrollTop).toBe(STUDENTS));
  });
});

describe('the rail in a short window (direction.md 31.2)', () => {
  let windowHeight = 500;
  beforeEach(() => {
    windowHeight = 500;
  });

  /** The rail, its icons 50px apart from the top, 44px each, and 300px flyouts. */
  function collapsedAt(path: string) {
    const frame = frameAt(path);
    const { side } = frame;
    const icons = () => [
      ...side.querySelectorAll(
        '[data-group="top"] a, .frame-nav-head, .frame-inquiry a, .frame-foot button:not(.frame-flyout *)',
      ),
    ];
    vi.stubGlobal('innerHeight', windowHeight);
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: Element,
    ) {
      if (this === side) return new DOMRect(0, 0, 72, windowHeight);
      return new DOMRect(14, icons().indexOf(this) * 50 - side.scrollTop, 44, 44);
    });
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(300);
    const icon = (name: string) => within(side).getByRole('button', { name });
    const scrollTo = (top: number) =>
      act(() => {
        side.scrollTop = top;
        fireEvent.scroll(side);
      });
    const collapse = icon('사이드 메뉴 접기');
    act(() => collapse.focus());
    fireEvent.click(collapse);
    return { ...frame, icon, scrollTo };
  }

  /** The same with a member's groups, the focus nowhere. */
  async function railAt(path: string) {
    const frame = collapsedAt(path);
    act(() => (document.activeElement as HTMLElement).blur());
    await frame.answer(Response.json(member()));
    return frame;
  }

  it('keeps the button that collapsed the sidebar in view, before the current icon', async () => {
    windowHeight = 300;
    // A guest's icons while the account loads: the expand button is the 9th, at 400px.
    const { side, icon, answer } = collapsedAt('/future');
    const expand = icon('사이드 메뉴 펼치기');
    expect(document.activeElement).toBe(expand);
    expect(side.scrollTop).toBe(144);
    expect(expand.style.getPropertyValue('--tip-top')).toBe('278px');
    // 나의 집무실 and the account's icon come above it: it stays in view, its label beside it.
    await answer(Response.json(member()));
    expect(side.scrollTop).toBe(244);
    expect(expand.dataset.tip).toBe('');
    expect(expand.style.getPropertyValue('--tip-top')).toBe('278px');
  });

  it('keeps the labelled icon in view as the window resizes, not one the person scrolled away', async () => {
    windowHeight = 550;
    const { side, icon, scrollTo } = await railAt('/future');
    const last = icon('사이드 메뉴 펼치기');
    act(() => last.focus());
    expect(last.dataset.tip).toBe('');
    const resizeTo = (height: number) =>
      act(() => {
        windowHeight = height;
        window.dispatchEvent(new Event('resize'));
      });
    // It ends at 544px; a scroll may stop up to 1px short of it.
    resizeTo(543.1);
    expect(last.dataset.tip).toBe('');
    resizeTo(400);
    expect(side.scrollTop).toBe(144);
    expect(last.dataset.tip).toBe('');
    scrollTo(0);
    resizeTo(390);
    expect(side.scrollTop).toBe(0);
    expect(last.dataset.tip).toBeUndefined();
    resizeTo(550);
    expect(last.dataset.tip).toBe('');
  });

  it('gives the button that collapses the sidebar the focus, which a press in WebKit does not', () => {
    const frame = frameAt('/future');
    const button = within(frame.side).getByRole('button', { name: '사이드 메뉴 접기' });
    fireEvent.click(button);
    expect(document.activeElement).toBe(button);
    // Expanding leaves the focus as the press left it.
    act(() => button.blur());
    fireEvent.click(button);
    expect(document.activeElement).not.toBe(button);
  });

  it("brings the inquiry page's icon back as the account's groups come above it", async () => {
    windowHeight = 300;
    const frame = collapsedAt('/inquiry');
    act(() => (document.activeElement as HTMLElement).blur());
    frame.side.scrollTop = 0;
    await frame.answer(Response.json(member()));
    // The 8th of a member's icons, at 350px.
    expect(frame.side.scrollTop).toBe(94);
  });

  it('puts a flyout level with its icon, moved up to end 8px inside the window', async () => {
    const { side, icon } = await railAt('/future');
    const panelOf = (name: string) =>
      document.getElementById(icon(name).getAttribute('aria-controls') ?? '') as HTMLElement;
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(200);
    // The 5th icon, at 200px.
    fireEvent.click(icon('총·대결전'));
    expect(panelOf('총·대결전').style.top).toBe('200px');
    // The 7th, at 300px: 200px more would pass 492px.
    fireEvent.click(icon('나의 집무실'));
    expect(panelOf('나의 집무실').style.top).toBe('292px');
    expect(panelOf('총·대결전').style.top).toBe('');
    // Never above 8px, and again on a resize.
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(490);
    act(() => void window.dispatchEvent(new Event('resize')));
    expect(panelOf('나의 집무실').style.top).toBe('8px');
    expect(side.querySelectorAll('[data-open]')).toHaveLength(1);
  });

  it('closes a flyout when the rail scrolls, the focus in it going to its icon', async () => {
    const { side, icon, scrollTo } = await railAt('/future');
    scrollTo(20);
    fireEvent.click(icon('스토리'));
    // The event of the scroll before the press comes late: nothing moved since.
    act(() => void fireEvent.scroll(side));
    expect(icon('스토리').getAttribute('aria-expanded')).toBe('true');
    within(side).getByRole('link', { name: '메인 스토리' }).focus();
    // 스토리, at 250px, is cut off by 20px now: the person's scroll stays.
    scrollTo(270);
    expect(side.scrollTop).toBe(270);
    expect(icon('스토리').getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(icon('스토리'));
  });

  it("shows a label at its icon's middle until the rail scrolls", async () => {
    const { icon, scrollTo } = await railAt('/future');
    const story = icon('스토리');
    fireEvent.pointerOver(story.firstElementChild as Element);
    expect(story.dataset.tip).toBe('');
    expect(story.style.getPropertyValue('--tip-top')).toBe('272px');
    scrollTo(30);
    expect(story.dataset.tip).toBeUndefined();
  });

  it('brings an icon the keyboard came to whole into view, with its label', async () => {
    const { side, icon, scrollTo } = await railAt('/future');
    const last = icon('사이드 메뉴 펼치기');
    // The last of the icons, at 500px. Firefox leaves one that is partly in view as it is, and
    // sends no scroll event.
    scrollTo(10);
    act(() => last.focus());
    expect(side.scrollTop).toBe(44);
    expect(last.dataset.tip).toBe('');
    expect(last.style.getPropertyValue('--tip-top')).toBe('478px');
    // The event of that scroll, then the person's own.
    scrollTo(44);
    expect(last.dataset.tip).toBe('');
    scrollTo(30);
    expect(last.dataset.tip).toBeUndefined();
  });

  it("brings the next icon whole into view after a flyout's last item", async () => {
    windowHeight = 380;
    const { side, icon, scrollTo } = await railAt('/future');
    scrollTo(0);
    fireEvent.click(icon('나의 집무실'));
    act(() => within(side).getByRole('link', { name: '내 정보' }).focus());
    // 제안/문의, at 350px, is cut off by 14px.
    const inquiry = within(side).getByRole('link', { name: '제안/문의' });
    act(() => inquiry.focus());
    expect(side.scrollTop).toBe(14);
    expect(inquiry.dataset.tip).toBe('');
  });

  it("brings a flyout's own icon whole into view as Esc gives the focus back", async () => {
    windowHeight = 330;
    const { side, icon, scrollTo } = await railAt('/future');
    scrollTo(0);
    const office = icon('나의 집무실');
    fireEvent.pointerOver(office);
    fireEvent.click(office);
    act(() => within(side).getByRole('link', { name: '내 정보' }).focus());
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(document.activeElement).toBe(office);
    expect(side.scrollTop).toBe(14);
    expect(office.dataset.tip).toBe('');
  });

  it('leaves no label behind where an icon is pointed at before the scroll event', async () => {
    const { side, icon } = await railAt('/future');
    act(() => icon('스토리').focus());
    expect(icon('스토리').dataset.tip).toBe('');
    side.scrollTop = 30;
    fireEvent.pointerOver(icon('나의 집무실'));
    act(() => void fireEvent.scroll(side));
    expect(icon('나의 집무실').dataset.tip).toBe('');
    expect(icon('스토리').dataset.tip).toBeUndefined();
  });

  it("brings the current page's icon into view on another page", async () => {
    const { side, moveTo, scrollTo } = await railAt('/future');
    scrollTo(320);
    // 나의 집무실 is the 7th icon, at 300px: 20px above the edge.
    moveTo('/me/students');
    expect(side.scrollTop).toBe(300);
    scrollTo(0);
    moveTo('/me/students');
    expect(side.scrollTop).toBe(0);
  });
});
