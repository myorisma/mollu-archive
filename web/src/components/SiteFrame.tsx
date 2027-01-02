import {
  type ReactNode,
  type RefObject,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { Link, useLocation } from 'react-router';
import { useAccount, viewerOf } from '../account';
import { useTwoRowPlace } from '../accountRows';
import { teacherName } from '../displayName';
import { INQUIRY_PATH, type InquiryArrival } from '../inquiry';
import { useInquiryCount } from '../inquiryCount';
import { hasStudentPanel } from '../myStudents';
import { toggleFold, useFoldedGroups } from '../navFold';
import {
  chooseRail,
  EDITOR_RAIL_QUERY,
  isEditorScreen,
  RAIL_SCREEN_QUERY,
  railFor,
  useChosenRail,
  useMediaQuery,
  usePanelNarrow,
} from '../navRail';
import { NEWS_PATH } from '../news';
import { type FrameNavGroup, frameNavFor, navRootProps } from '../siteFrameNav';
import { isCurrentItem, LOGIN_ICON } from '../siteNav';
import { DisplayNameResetNotice } from './DisplayNameResetNotice';
import { FrameDrawer } from './FrameDrawer';
import { useGameButton } from './GameButton';
import { useLoginPopup } from './LoginPopup';
import { LogoutButton } from './LogoutButton';
import { MenuToggle } from './MenuToggle';
import { NavList } from './NavList';
import { onScrollAway, placeFlyout, useRailCurrentInView, useRailLabels } from './railFloats';
import { SiteFooter, SiteLogoLink, SkipLink, SkipSlot, useNarrowMenu } from './SiteFrameParts';
import { Tag } from './Tag';
import { ThemeToggle } from './ThemeToggle';
import { ToastProvider } from './Toast';

/*
 * The site frame, 3안 (docs/design/direction.md 31; spec 7 "Site layout (3안)"), around every screen
 * but the preview window. Its styles are the `.site-frame` block of styles.css.
 *
 * From 64rem no header; a 15rem sidebar the height of the screen that sticks, with the logo,
 * the regrouped menu (siteFrameNav.ts), whose named groups fold (navFold.ts), and a foot with the
 * account place, the logout failure band and the mode button; the page from the top, the footer
 * under the page's column only. The sidebar and the drawer are navigation roots with the panel look, C or A (navRootProps, 31.4). The button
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
  const [skipSlot, setSkipSlot] = useState<HTMLElement | null>(null);
  const groups = frameNavFor(viewerOf(account));
  // The 관리 "문의" badge: the count of 접수 inquiries, asked again on each screen (66.6).
  const inquiries = useInquiryCount(viewerOf(account) === 'admin', path);
  const badges = { '/admin/inquiries': inquiries };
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
  const chosenRail = useChosenRail();
  const besidePage = useMediaQuery(RAIL_SCREEN_QUERY);
  const narrowForEditor = useMediaQuery(EDITOR_RAIL_QUERY);
  // 내 학생 and 학생부 collapse the sidebar while its filter panel would not fit beside it (67.1).
  const railNow = useRef(false);
  const narrowForPanel = usePanelNarrow(
    mainRef,
    hasStudentPanel(path) && besidePage && chosenRail === null,
    railNow,
  );
  const rail = railFor(chosenRail, path, { besidePage, narrowForEditor, narrowForPanel });
  railNow.current = rail;
  // The sidebar is on screen and open: not the rail, not hidden under 64rem.
  const sideOpen = besidePage && !rail;
  const sideRef = useRef<HTMLElement>(null);
  const flyout = useFlyout(path, rail, sideRef);
  const layout = groups.map((group) => group.id).join();
  useRailLabels(sideRef, rail, layout);
  useRailCurrentInView(sideRef, rail, path, layout);
  // The drawer is for the narrow screens: from 64rem the sidebar stands for it (5.1 "Phone header").
  // Widening past 64rem closes it for good, so narrowing again does not open it unasked.
  if (besidePage && menu.open) menu.close();
  const drawerOpen = menu.open && !besidePage;
  // The editor draws no footer, at any width (user 2026-12-28; direction.md 5.8).
  const footer = !isEditorScreen(path);
  // Where the menu button is not shown, the focus that was in the drawer goes to the sidebar's
  // first control: the same menu, now beside the page.
  const focusSidebar = () => {
    const controls = sideRef.current?.querySelectorAll<HTMLElement>('a[href], button') ?? [];
    [...controls].find((control) => control.checkVisibility?.() ?? true)?.focus();
  };

  return (
    <div className="site site-frame" data-rail={rail || undefined}>
      <SkipLink target={() => mainRef.current} />
      {/* The editor's second skip link, "택틱 수정으로 건너뛰기", goes here (direction.md 46). */}
      {isEditorScreen(path) && <span ref={setSkipSlot} />}
      {/* The toast stack comes right after the skip links, so an error toast's 닫기 is one or two
          Tabs from the top, one more in the editor; it is drawn over the content as before
          (direction.md 65.4). */}
      <ToastProvider>
        {/* Below 64rem (31.3): the 56px top bar, the logo and the menu button, which opens the
          drawer with this frame's menu and foot. */}
        <header className="frame-bar frame-narrow">
          <SiteLogoLink className="site-name frame-bar-logo" width={105} height={40} />
          <MenuToggle
            ref={menu.toggleRef}
            controls={menuId}
            expanded={drawerOpen}
            onToggle={menu.toggle}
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
            className="frame-drawer-nav"
            groups={groups}
            path={path}
            fold={fold}
            badges={badges}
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
          {/* The logo row: the logo alone, centred; in the rail the favicon mark alone (31.1, 31.2). */}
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
          </div>
          <FrameNav
            className="frame-side-nav"
            groups={groups}
            path={path}
            fold={fold}
            badges={badges}
            flyout={rail ? flyout : undefined}
            scrolls={sideOpen}
            onNavigate={flyout.close}
          />
          <FrameFoot
            alert={alert}
            onLogoutError={setLogoutError}
            flyout={rail ? flyout : undefined}
            remembersRows={sideOpen}
          >
            {/* The collapse and expand button ends the foot, the sidebar's last stop: one element in
              both states, so the focus stays on it (31.1 "Focus order", 31.2). */}
            <button
              type="button"
              className="frame-collapse"
              onClick={(event) => {
                // WebKit gives a pressed button no focus, and the rail keeps the focused one in view.
                if (!rail) event.currentTarget.focus();
                chooseRail(!rail);
              }}
            >
              <NavIcon d={PANEL} />
              <span className="rail-tip">{rail ? '사이드 메뉴 펼치기' : '사이드 메뉴 접기'}</span>
            </button>
          </FrameFoot>
        </aside>
        <main id="main" ref={mainRef} className="page">
          <SkipSlot value={skipSlot}>{children}</SkipSlot>
          <DisplayNameResetNotice />
        </main>
        {footer && <SiteFooter />}
      </ToastProvider>
    </div>
  );
}

/** The chevron of a group's head: down when open; styles.css turns it when folded. */
const CHEVRON = 'M5 7.5l5 5 5-5';
/** A panel with its side column: the collapse and expand button (31.1 "Sidebar foot"). */
const PANEL = 'M3 4h14v12H3z M8 4v12';
/** A head and shoulders: a member's account in the rail (31.2). */
const PERSON = 'M10 9.5a3 3 0 1 0 0-6 3 3 0 0 0 0 6z M4 17c.8-3 3.2-4.5 6-4.5s5.2 1.5 6 4.5';
/** A speech bubble: 제안/문의 (66.1). */
const SPEECH = 'M3.5 4.5h13v9h-7l-3.5 3v-3h-2.5z';
/** A megaphone: 소식 (design sheet 51). */
const MEGAPHONE = 'M3.5 8v4h2.5l6 3.5v-11L6 8z M14.5 7.5c1 .7 1.5 1.6 1.5 2.5s-.5 1.8-1.5 2.5';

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
 * another icon, the focus leaving it, or the rail's scroll closes it. Its element is the one marked
 * `data-flyout` with its id.
 */
function useFlyout(path: string, rail: boolean, side: RefObject<HTMLElement | null>): Flyout {
  const [openOn, setOpenOn] = useState<{ id: string; path: string } | null>(null);
  const openId = rail && openOn?.path === path ? openOn.id : null;

  // Beside its icon before it is painted, and gone when the rail scrolls the icon away from it.
  useLayoutEffect(() => {
    const rail = side.current;
    const owner = openId && rail?.querySelector<HTMLElement>(`[data-flyout="${openId}"]`);
    if (!rail || !owner) return;
    const stopPlacing = placeFlyout(owner);
    const stopWatching = onScrollAway(rail, () => {
      // A focus inside goes to the icon, not to nothing; the person's scroll stays.
      if (owner.contains(document.activeElement))
        owner.querySelector('button')?.focus({ preventScroll: true });
      setOpenOn(null);
    });
    return () => {
      stopPlacing();
      stopWatching();
    };
  }, [openId, side]);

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
      // Used here, so a listener after this one (the error toast's) leaves it.
      event.preventDefault();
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
    open: (id) => setOpenOn({ id, path }),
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
 * `<nav aria-label="사이트">` (31.1 "Menu groups"): the four top items as a list
 * without a name, then each named group as a list named by its head, a button that folds and opens
 * it (`aria-expanded`, `aria-controls`; a folded list is `hidden`). It is drawn twice on a
 * page, in the sidebar and in the drawer, and styles.css shows one of the two by the width.
 */
function FrameNav({
  className,
  groups,
  path,
  fold,
  badges,
  flyout,
  scrolls = false,
  onNavigate,
}: {
  className: string;
  groups: FrameNavGroup[];
  path: string;
  fold: { isFolded: (id: string) => boolean; toggle: (id: string) => void };
  /** A count after an item's word, by address; none when 0 or not known (the 문의 badge, 66.6). */
  badges: Record<string, number | null>;
  /** In the rail: a group's head opens its items in a flyout instead of folding them. */
  flyout?: Flyout;
  /** In the open sidebar: the list of the named groups scrolls by itself (NavList.tsx). */
  scrolls?: boolean;
  /** A press on an item: the drawer or the flyout closes, its own item included. */
  onNavigate?: () => void;
}) {
  const id = useId();
  const renderGroup = (group: FrameNavGroup) => {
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
                <span
                  className={
                    [named ? '' : 'frame-word', item.beta ? 'frame-label' : '']
                      .filter(Boolean)
                      .join(' ') || undefined
                  }
                >
                  {item.label}
                </span>
                {item.beta && (
                  <>
                    <span className="frame-beta">
                      <Tag tone="info" look="soft" size="s" hidden>
                        beta
                      </Tag>
                    </span>
                    <span className="visually-hidden">, beta</span>
                  </>
                )}
                {(badges[item.href] ?? 0) > 0 && (
                  <>
                    {' '}
                    <span className="nav-badge">{badges[item.href]}</span>
                  </>
                )}
              </Link>
            </li>
          ))}
        </ul>
      </div>
    );
  };
  // The four tiles, then the named groups in the list, the one part of the sidebar that scrolls
  // (31.1 "Only the menu list scrolls"), then 소식 and 제안/문의 under it, outside every group (66.1).
  const named = groups.filter((each) => each.label !== undefined);
  return (
    <nav className={`frame-nav ${className}`} aria-label="사이트">
      {groups.filter((each) => each.label === undefined).map(renderGroup)}
      <NavList
        scrolls={scrolls}
        path={path}
        hasCurrent={named.some((each) => each.items.some((item) => isCurrentItem(item, path)))}
      >
        {named.map(renderGroup)}
      </NavList>
      <InquiryItem path={path} onNavigate={onNavigate} />
    </nav>
  );
}

/**
 * 소식 and 제안/문의 (design sheet 51, 66.1): items under the menu list, for guests too.
 * 제안/문의 takes the page it is pressed on to the form as "보낸 곳" (66.2), but not from the form
 * itself.
 */
function InquiryItem({ path, onNavigate }: { path: string; onNavigate?: () => void }) {
  const { search } = useLocation();
  const current = path === INQUIRY_PATH;
  const state: InquiryArrival = current ? {} : { from: `${path}${search}` };
  return (
    <div className="frame-inquiry">
      <Link
        className="frame-inquiry-link"
        to={NEWS_PATH}
        aria-current={path === NEWS_PATH ? 'page' : undefined}
        onClick={onNavigate}
      >
        <NavIcon d={MEGAPHONE} className="frame-nav-icon frame-inquiry-icon" />
        <span className="frame-word">소식</span>
      </Link>
      <Link
        className="frame-inquiry-link"
        to={INQUIRY_PATH}
        state={state}
        aria-current={current ? 'page' : undefined}
        onClick={onNavigate}
      >
        <NavIcon d={SPEECH} className="frame-nav-icon frame-inquiry-icon" />
        <span className="frame-word">제안/문의</span>
      </Link>
    </div>
  );
}

/**
 * The sidebar's foot (31.1 "Sidebar foot"), also the drawer's end: a member's "{이름} 선생님"
 * and 로그아웃 with the logout failure band under them, or a guest's blue 로그인, which opens the
 * login popup (5.10a); while the account loads that place is empty but keeps its height, so the
 * answer moves nothing (31.1 "Account place, one height"). Then the mode button, and in
 * the sidebar the collapse button at the end of its row.
 */
function FrameFoot({
  alert,
  onLogoutError,
  flyout,
  remembersRows = false,
  children,
}: {
  alert: string | null;
  onLogoutError: (message: string | null) => void;
  /** In the rail: the foot is icons (31.2). */
  flyout?: Flyout;
  /** In the open sidebar on screen: a plate of two rows is remembered (accountRows.ts). */
  remembersRows?: boolean;
  /** The sidebar's collapse button, last; the same root keeps it one element in both states. */
  children?: ReactNode;
}) {
  return (
    <div className="frame-foot">
      {flyout ? (
        <RailFoot alert={alert} onLogoutError={onLogoutError} flyout={flyout} />
      ) : (
        <OpenFoot alert={alert} onLogoutError={onLogoutError} remembersRows={remembersRows} />
      )}
      {children}
    </div>
  );
}

/** From this many letters (spaces counted) the name takes the smaller step (direction.md 31.4). */
const LONG_NAME_LENGTH = 14;

/** "{이름} 선생님" on one line; the full text is its title, and a long name takes the smaller step. */
function AccountName({ me }: { me: Parameters<typeof teacherName>[0] }) {
  const full = teacherName(me);
  const long = [...me.displayName].length >= LONG_NAME_LENGTH;
  return (
    <span className={long ? 'account-name is-long' : 'account-name'} title={full}>
      {full}
    </span>
  );
}

/** The open sidebar's and the drawer's foot items. */
function OpenFoot({
  alert,
  onLogoutError,
  remembersRows,
}: {
  alert: string | null;
  onLogoutError: (message: string | null) => void;
  remembersRows: boolean;
}) {
  const { account } = useAccount();
  const viewer = viewerOf(account);
  const place = useRef<HTMLDivElement>(null);
  const twoRows = useTwoRowPlace(place, account, remembersRows);
  return (
    <>
      <div ref={place} className="frame-account-place" data-rows={twoRows ? 2 : undefined}>
        {account.status === 'member' && (
          <div className="frame-account">
            <AccountName me={account.me} />
            <LogoutButton className="link-button" onError={onLogoutError} />
          </div>
        )}
        {viewer === 'guest' && <GuestPlace />}
      </div>
      {alert && (
        <p role="alert" className="frame-alert">
          {alert}
        </p>
      )}
      <ThemeToggle />
    </>
  );
}

/** The guest's place in the foot: the blue in-game 로그인 (`ig-ok`, 5.2). */
function GuestPlace() {
  const openLogin = useLoginPopup();
  const look = useGameButton('ok', { className: 'frame-login' });
  const button = useRef<HTMLButtonElement>(null);
  return (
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
  );
}

/**
 * The rail's foot (31.2): a member's person icon, whose flyout holds "{이름} 선생님" and 로그아웃
 * (with the logout failure band), or a guest's door, which opens the login popup directly; then the
 * mode button's icon. Each icon's name shows on hover and focus.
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
  const openLogin = useLoginPopup();
  const door = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const open = flyout.isOpen('account');
  // A failed logout is shown in the account's flyout, which may have closed while the request
  // was out: it opens again with the band, once, when the failure comes (not on later screens,
  // though the band stays until the next press), and the failure is read from outside it, as a
  // closed flyout reads nothing.
  const onError = (message: string | null) => {
    onLogoutError(message);
    if (message) flyout.open('account');
  };
  return (
    <>
      <div className="frame-account-place">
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
                <AccountName me={account.me} />
                <LogoutButton className="link-button" onError={onError} />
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
      </div>
      <ThemeToggle />
    </>
  );
}
