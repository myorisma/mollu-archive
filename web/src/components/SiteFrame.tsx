import {
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';
import { flushSync } from 'react-dom';
import { Link } from 'react-router';
import { useAccount, viewerOf } from '../account';
import { teacherName } from '../displayName';
import { toggleFold, useFoldedGroups } from '../navFold';
import {
  chooseRail,
  EDITOR_RAIL_QUERY,
  isWidePage,
  RAIL_SCREEN_QUERY,
  railFor,
  useChosenRail,
  useMediaQuery,
} from '../navRail';
import { NEW_SITE_FRAME, turnPreviewOff, usePreviewLayout } from '../siteFrame';
import { type FrameNavGroup, frameNavFor, navRootProps } from '../siteFrameNav';
import { isCurrentItem, LOGIN_ICON } from '../siteNav';
import { FrameDrawer } from './FrameDrawer';
import { useGameButton } from './GameButton';
import { useLoginPopup } from './LoginPopup';
import { LogoutButton } from './LogoutButton';
import { MenuToggle } from './MenuToggle';
import { GUEST_HINT, SiteFooter, SiteLogoLink, SkipLink, useNarrowMenu } from './SiteFrameParts';
import { ThemeToggle } from './ThemeToggle';

/*
 * The new site frame, 3안 (docs/design/direction.md 31; spec 7 "Site layout (3안)"), drawn where
 * siteFrame.ts turns it on. Its styles are the `.site-frame` block of styles.css.
 *
 * From 64rem no header; a 15rem sidebar the height of the screen that sticks, with the logo,
 * the regrouped menu (siteFrameNav.ts), whose named groups fold (navFold.ts), and a foot with the
 * account place, the logout failure band, the mode button and, during the preview, the preview
 * note; the page from the top, the footer under the page's column only. The sidebar and the
 * narrow menu are navigation roots with the panel look, C or A (navRootProps, 31.4). The button
 * at the logo's end collapses the sidebar into the 72px rail (navRail.ts, 31.2): icons with their
 * names on hover and focus, a flyout per group and for the account. Below 64rem a 56px top bar
 * holds the logo and the menu button, which opens the same menu and foot in a drawer
 * (FrameDrawer.tsx, 31.3).
 */

type Props = { path: string; children: ReactNode };

export function SiteFrame({ path, children }: Props) {
  const { account } = useAccount();
  // A failed logout of the foot's 로그아웃: a band under the account row (31.1 "Logout failure
  // band"). For a member only: after a logout or an ended session the button is gone.
  const [logoutError, setLogoutError] = useState<string | null>(null);
  const menu = useNarrowMenu(path);
  const menuId = useId();
  const mainRef = useRef<HTMLElement>(null);
  const groups = frameNavFor(viewerOf(account));
  const alert = account.status === 'member' ? logoutError : null;
  // Look C or A on each navigation root (31.4).
  const look = navRootProps();
  // The folds of this device. The group holding the current page is always open (31.1): its
  // head does nothing there, and a fold stored for it is kept for its other pages' sake but not
  // applied on these.
  const folds = useFoldedGroups();
  const currentGroup = groups.find((group) =>
    group.items.some((item) => isCurrentItem(item, path)),
  )?.id;
  const fold = {
    isFolded: (id: string) => id !== currentGroup && folds.includes(id),
    toggle: (id: string) => {
      if (id !== currentGroup) toggleFold(id);
    },
  };

  // The rail (31.2): the person's choice on this device, else the editor's start below 80rem.
  // While it is the rail, the editor and the list pages widen their frame to 76rem.
  const chosenRail = useChosenRail();
  const besidePage = useMediaQuery(RAIL_SCREEN_QUERY);
  const narrowForEditor = useMediaQuery(EDITOR_RAIL_QUERY);
  const rail = railFor(chosenRail, path, { besidePage, narrowForEditor });
  const wide = rail && isWidePage(path);
  const sideRef = useRef<HTMLElement>(null);
  const flyout = useFlyout(path, rail, sideRef);
  // The drawer is for the narrow screens: from 64rem the sidebar stands for it (5.1 "Phone header").
  // Widening past 64rem closes it for good, so narrowing again does not open it unasked.
  if (besidePage && menu.open) menu.close();
  const drawerOpen = menu.open && !besidePage;
  // Where the menu button is not shown, the focus that was in the drawer goes to the sidebar's
  // first control: the same menu, now beside the page.
  const focusSidebar = () => {
    const controls = sideRef.current?.querySelectorAll<HTMLElement>('a[href], button') ?? [];
    [...controls].find((control) => control.checkVisibility?.() ?? true)?.focus();
  };

  return (
    <div className="site site-frame" data-rail={rail || undefined} data-wide={wide || undefined}>
      <SkipLink target={mainRef} />
      {/* Below 64rem (31.3): the 56px top bar, the logo and the menu button, which opens the
          drawer with this frame's menu and foot. */}
      <header className="frame-bar frame-narrow">
        <SiteLogoLink className="site-name frame-bar-logo" width={105} height={40} />
        <MenuToggle
          ref={menu.toggleRef}
          controls={menuId}
          expanded={drawerOpen}
          onToggle={menu.toggle}
          opensDrawer
        />
      </header>
      <FrameDrawer
        id={menuId}
        open={drawerOpen}
        onClose={menu.closeByItem}
        returnFocus={menu.toggleRef}
        focusElsewhere={focusSidebar}
        className={look.className}
        nav={look['data-nav']}
      >
        <FrameNav
          className="menu-nav"
          groups={groups}
          path={path}
          fold={fold}
          onNavigate={menu.closeByItem}
        />
        <FrameFoot alert={alert} onLogoutError={setLogoutError} />
      </FrameDrawer>
      {/* From 64rem: the sidebar, the height of the screen, beside the page and the footer. A
          landmark of its own, so the logo and the foot are inside one too (axe "region"); the
          rail is the same landmark. */}
      <aside
        ref={sideRef}
        className={`frame-side ${look.className}`}
        data-nav={look['data-nav']}
        data-collapsed={rail || undefined}
        aria-label="사이드 메뉴"
      >
        {/* The logo row: the logo and the collapse button at its end; in the rail the favicon mark
            over the expand button, the same button, so the focus stays on it (31.1, 31.2). */}
        <div className="frame-logo-row">
          <SiteLogoLink className="site-name frame-logo" width={160} height={61} />
          {rail && (
            <a className="frame-mark" href="/" aria-label="몰루 아카이브">
              <img
                className="frame-mark-light"
                src="/favicon-light.svg"
                alt=""
                width={40}
                height={40}
              />
              <img
                className="frame-mark-dark"
                src="/favicon-dark.svg"
                alt=""
                width={40}
                height={40}
              />
            </a>
          )}
          <button type="button" className="frame-collapse" onClick={() => chooseRail(!rail)}>
            <NavIcon d={PANEL} />
            <span className="rail-tip">{rail ? '사이드 메뉴 펼치기' : '사이드 메뉴 접기'}</span>
          </button>
        </div>
        <FrameNav
          className="frame-side-nav"
          groups={groups}
          path={path}
          fold={fold}
          flyout={rail ? flyout : undefined}
          onNavigate={flyout.close}
        />
        <FrameFoot
          alert={alert}
          onLogoutError={setLogoutError}
          flyout={rail ? flyout : undefined}
        />
      </aside>
      <main id="main" ref={mainRef} className="page">
        {children}
      </main>
      <SiteFooter />
    </div>
  );
}

/** The chevron of a group's head: down when open; styles.css turns it when folded. */
const CHEVRON = 'M5 7.5l5 5 5-5';
/** A panel with its side column: the collapse and expand button (31.1 "Logo row"). */
const PANEL = 'M3 4h14v12H3z M8 4v12';
/** A head and shoulders: a member's account in the rail (31.2). */
const PERSON = 'M10 9.5a3 3 0 1 0 0-6 3 3 0 0 0 0 6z M4 17c.8-3 3.2-4.5 6-4.5s5.2 1.5 6 4.5';
/** An eye struck through: the preview's 끄기 in the rail. */
const PREVIEW_OFF =
  'M2.5 10s2.8-5 7.5-5 7.5 5 7.5 5-2.8 5-7.5 5-7.5-5-7.5-5z M10 12a2 2 0 1 0 0-4 2 2 0 0 0 0 4z M4 16L16 4';

/** The open flyout of the rail: a group's or the account's (31.2 "Flyout behaviour"). */
type Flyout = {
  isOpen: (id: string) => boolean;
  toggle: (id: string) => void;
  /** Opens [id] whatever is open (the account's, when its logout fails). */
  open: (id: string) => void;
  close: () => void;
};

/**
 * One flyout open at a time, for the screen it was opened on and only in the rail. A press opens
 * it; Esc in it or on its button (the focus back to the button), a press outside it, a press on
 * another icon, or the focus leaving it closes it. Its element is the one marked `data-flyout` with its id.
 */
function useFlyout(path: string, rail: boolean, side: RefObject<HTMLElement | null>): Flyout {
  const [openOn, setOpenOn] = useState<{ id: string; path: string } | null>(null);
  const openId = rail && openOn?.path === path ? openOn.id : null;
  // Stable for a screen, so an effect can call it when something happens, not on every render.
  const open = useCallback((id: string) => setOpenOn({ id, path }), [path]);

  useEffect(() => {
    const owner = openId && side.current?.querySelector<HTMLElement>(`[data-flyout="${openId}"]`);
    if (!owner) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      // Esc in a dialog over the page (the login popup) closes that dialog alone.
      if ((event.target as Element | null)?.closest?.('dialog')) return;
      // Only while the focus is in the flyout or on its button, or nowhere (after a mouse press
      // that gave no focus): Esc in a field of the page is that field's.
      const focused = document.activeElement;
      if (focused && focused !== document.body && !owner.contains(focused)) return;
      owner.querySelector('button')?.focus();
      setOpenOn(null);
    };
    const onPointerDown = (event: PointerEvent) => {
      if (!owner.contains(event.target as Node)) setOpenOn(null);
    };
    // With no new target (a press on nothing that takes focus) the pointer handler decides.
    const onFocusOut = (event: FocusEvent) => {
      const next = event.relatedTarget as Node | null;
      if (next && !owner.contains(next)) setOpenOn(null);
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onPointerDown, true);
    owner.addEventListener('focusout', onFocusOut);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('pointerdown', onPointerDown, true);
      owner.removeEventListener('focusout', onFocusOut);
    };
  }, [openId, side]);

  return {
    isOpen: (id) => openId === id,
    toggle: (id) => setOpenOn(openId === id ? null : { id, path }),
    open,
    close: () => setOpenOn(null),
  };
}

/** A 20px line drawing of ours (siteNav.ts): it says nothing, the words beside it do. */
function NavIcon({ d, className = 'frame-nav-icon' }: { d: string; className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 20 20"
      width="20"
      height="20"
      aria-hidden="true"
      focusable="false"
    >
      <path
        d={d}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/**
 * `<nav aria-label="사이트">` of the new frame (31.1 "Menu groups"): the four top items as a list
 * without a name, then each named group as a list named by its head, a button that folds and opens
 * it (`aria-expanded`, `aria-controls`; a folded list is `hidden`). It is drawn twice on a
 * page, in the sidebar and in the narrow menu, and styles.css shows one of the two by the width.
 */
function FrameNav({
  className,
  groups,
  path,
  fold,
  flyout,
  onNavigate,
}: {
  className: string;
  groups: FrameNavGroup[];
  path: string;
  fold: { isFolded: (id: string) => boolean; toggle: (id: string) => void };
  /** In the rail: a group's head opens its items in a flyout instead of folding them. */
  flyout?: Flyout;
  /** A press on an item: the narrow menu or the flyout closes, its own item included. */
  onNavigate?: () => void;
}) {
  const id = useId();
  return (
    <nav className={`frame-nav ${className}`} aria-label="사이트">
      {groups.map((group) => {
        const headId = `${id}${group.id}-head`;
        const listId = `${id}${group.id}-list`;
        const current = group.items.some((item) => isCurrentItem(item, path));
        const named = group.label !== undefined;
        const folded = named && fold.isFolded(group.id);
        const flying = named && flyout !== undefined;
        const open = flying && flyout.isOpen(group.id);
        const shown = flying ? open : !folded;
        // The current page's group outside the rail: always open, its head inert. The rail's
        // flyouts are not folds, so its heads keep working there.
        const locked = current && !flying;
        return (
          <div
            key={group.id}
            className="frame-nav-group"
            data-group={group.id}
            data-current={current || undefined}
            data-folded={(!flying && folded) || undefined}
            data-flyout={flying ? group.id : undefined}
            data-open={open || undefined}
          >
            {/* The current page's group is always open: its head stays (it names the list)
                but is aria-disabled, with no chevron, and a press does nothing (not in the rail). */}
            {named && (
              <button
                id={headId}
                type="button"
                className="frame-nav-head"
                aria-expanded={shown}
                aria-controls={listId}
                aria-disabled={locked || undefined}
                onClick={
                  flying
                    ? () => flyout.toggle(group.id)
                    : locked
                      ? undefined
                      : () => fold.toggle(group.id)
                }
              >
                {group.icon && <NavIcon d={group.icon} />}
                <span className="frame-word">{group.label}</span>
                {!locked && <NavIcon d={CHEVRON} className="frame-nav-chevron" />}
              </button>
            )}
            <ul
              id={named ? listId : undefined}
              aria-labelledby={named ? headId : undefined}
              hidden={named && !shown}
            >
              {flying && (
                // The flyout's title: its button already names the list, so it says nothing.
                <li className="frame-flyout-title" aria-hidden="true">
                  {group.label}
                </li>
              )}
              {group.items.map((item) => (
                <li key={item.href}>
                  {/* The router's link: a move inside the app, so the new screen takes the focus
                      to its h1 (a PUSH), and the editor asks before leaving its edits. */}
                  <Link
                    to={item.href}
                    aria-current={isCurrentItem(item, path) ? 'page' : undefined}
                    onClick={onNavigate}
                  >
                    {!named && item.icon && <NavIcon d={item.icon} />}
                    <span className={named ? undefined : 'frame-word'}>{item.label}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </nav>
  );
}

/**
 * The sidebar's foot (31.1 "Sidebar foot"), also the narrow menu's end: a member's "{이름} 선생님"
 * and 로그아웃 with the logout failure band under them, or a guest's hint over the blue 로그인,
 * which opens the login popup (5.10a); nothing in that place while the account loads. Then the
 * mode button, and during the preview the "미리 보기" note with 끄기 (31.5 "Preview note").
 */
function FrameFoot({
  alert,
  onLogoutError,
  flyout,
}: {
  alert: string | null;
  onLogoutError: (message: string | null) => void;
  /** In the rail: the foot is icons (31.2). */
  flyout?: Flyout;
}) {
  const { account } = useAccount();
  const viewer = viewerOf(account);
  const preview = usePreviewLayout();
  if (flyout) return <RailFoot alert={alert} onLogoutError={onLogoutError} flyout={flyout} />;
  return (
    <div className="frame-foot">
      {account.status === 'member' && (
        <div className="frame-account">
          <span className="account-name">{teacherName(account.me)}</span>
          <LogoutButton className="link-button" onError={onLogoutError} />
        </div>
      )}
      {alert && (
        <p role="alert" className="frame-alert">
          {alert}
        </p>
      )}
      {viewer === 'guest' && <GuestPlace />}
      <ThemeToggle />
      {preview && !NEW_SITE_FRAME && (
        <p className="frame-preview">
          <span>미리 보기</span>
          <button type="button" className="link-button" onClick={leavePreview}>
            끄기
          </button>
        </p>
      )}
    </div>
  );
}

/**
 * The preview note's 끄기: today's frame takes the place of this one at once, so the button that
 * had the focus is gone. The focus goes where an arrival puts it: the page's h1, or the page.
 */
function leavePreview() {
  flushSync(() => turnPreviewOff());
  focusPageStart();
}

/** The page's h1 takes the focus; a page whose h1 cannot (no tabindex) gives it to the page. */
function focusPageStart(doc: Document = document) {
  const heading = doc.querySelector<HTMLElement>('main h1');
  heading?.focus();
  if (heading && doc.activeElement === heading) return;
  const main = doc.querySelector<HTMLElement>('main');
  if (!main) return;
  main.tabIndex = -1;
  main.addEventListener('blur', () => main.removeAttribute('tabindex'), { once: true });
  main.focus();
}

/** The guest's place in the foot: the hint over the blue in-game 로그인 (`ig-ok`, 5.2). */
function GuestPlace() {
  const openLogin = useLoginPopup();
  const look = useGameButton('ok', { className: 'frame-login' });
  const button = useRef<HTMLButtonElement>(null);
  return (
    <div className="frame-guest">
      <p className="frame-hint">{GUEST_HINT}</p>
      <button
        ref={button}
        type="button"
        className={look.className}
        style={look.style}
        aria-haspopup="dialog"
        onClick={() => openLogin({ returnFocus: button })}
      >
        로그인
      </button>
    </div>
  );
}

/**
 * The rail's foot (31.2): a member's person icon, whose flyout holds "{이름} 선생님" and 로그아웃
 * (with the logout failure band), or a guest's door, which opens the login popup directly; then the
 * mode button's icon, and during the preview an icon for 끄기. Each icon's name shows on hover and
 * focus.
 */
function RailFoot({
  alert,
  onLogoutError,
  flyout,
}: {
  alert: string | null;
  onLogoutError: (message: string | null) => void;
  flyout: Flyout;
}) {
  const { account } = useAccount();
  const viewer = viewerOf(account);
  const preview = usePreviewLayout();
  const openLogin = useLoginPopup();
  const door = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const open = flyout.isOpen('account');
  // A failed logout is shown in the account's flyout, which may have closed while the request
  // was out: it opens again with the band, and the failure is read from outside it, as a closed
  // flyout reads nothing.
  const { open: openFlyout } = flyout;
  useEffect(() => {
    if (alert) openFlyout('account');
  }, [alert, openFlyout]);
  return (
    <div className="frame-foot">
      {account.status === 'member' && (
        <div className="frame-rail-account" data-flyout="account" data-open={open || undefined}>
          <button
            type="button"
            className="frame-rail-button"
            aria-expanded={open}
            aria-controls={panelId}
            onClick={() => flyout.toggle('account')}
          >
            <NavIcon d={PERSON} />
            <span className="rail-tip">{teacherName(account.me)}</span>
          </button>
          <div id={panelId} className="frame-flyout" hidden={!open}>
            <div className="frame-account">
              <span className="account-name">{teacherName(account.me)}</span>
              <LogoutButton className="link-button" onError={onLogoutError} />
            </div>
            {alert && <p className="frame-alert">{alert}</p>}
          </div>
          <p role="alert" className="visually-hidden">
            {alert}
          </p>
        </div>
      )}
      {viewer === 'guest' && (
        <button
          ref={door}
          type="button"
          className="frame-rail-button"
          aria-haspopup="dialog"
          onClick={() => openLogin({ returnFocus: door })}
        >
          <NavIcon d={LOGIN_ICON} />
          <span className="rail-tip">로그인</span>
        </button>
      )}
      <ThemeToggle />
      {preview && !NEW_SITE_FRAME && (
        <button type="button" className="frame-rail-button" onClick={leavePreview}>
          <NavIcon d={PREVIEW_OFF} />
          <span className="rail-tip">미리 보기 끄기</span>
        </button>
      )}
    </div>
  );
}
