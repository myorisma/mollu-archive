import { type ReactNode, useId, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Link } from 'react-router';
import { useAccount, viewerOf } from '../account';
import { teacherName } from '../displayName';
import { toggleFold, useFoldedGroups } from '../navFold';
import { NEW_SITE_FRAME, turnPreviewOff, usePreviewLayout } from '../siteFrame';
import { type FrameNavGroup, frameNavFor, navRootProps } from '../siteFrameNav';
import { isCurrentItem } from '../siteNav';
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
 * narrow menu are navigation roots with the panel look, C or A (navRootProps, 31.4). Still to
 * come: the collapse button and the rail (31.2), and below 64rem the 56px top bar with the drawer
 * (31.3). Until that last one, the narrow screens keep today's header band and menu button, with
 * this frame's menu and foot in the menu.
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
  // The folds of this device, and the group of the current page, always open on arrival: a press
  // on its head folds it for this page still (pressedOn), and the next page in it opens it again.
  const folds = useFoldedGroups();
  const [pressedOn, setPressedOn] = useState<string | null>(null);
  // A new screen forgets that press, so coming back to the same page opens its group again.
  const [seenPath, setSeenPath] = useState(path);
  if (seenPath !== path) {
    setSeenPath(path);
    setPressedOn(null);
  }
  const currentGroup = groups.find((group) =>
    group.items.some((item) => isCurrentItem(item, path)),
  )?.id;
  const fold = {
    isFolded: (id: string) => folds.includes(id) && (id !== currentGroup || pressedOn === path),
    toggle: (id: string) => {
      if (id === currentGroup) {
        // Folding it here, or opening it again: the stored state follows what the eye sees.
        const shownFolded = folds.includes(id) && pressedOn === path;
        if (folds.includes(id) === shownFolded) toggleFold(id);
        setPressedOn(shownFolded ? null : path);
        return;
      }
      toggleFold(id);
    },
  };

  return (
    <div className="site site-frame">
      <SkipLink target={mainRef} />
      {/* Below 64rem only, until the 56px top bar (31.3): today's header band, with this frame's
          menu and foot in its menu. */}
      <header className="site-header frame-narrow">
        <div className="site-band">
          <SiteLogoLink />
          <div className="site-tools">
            <ThemeToggle />
            <MenuToggle
              ref={menu.toggleRef}
              controls={menuId}
              expanded={menu.open}
              onToggle={menu.toggle}
            />
            <div id={menuId} className="header-menu" data-open={menu.open || undefined}>
              <div className={`frame-drawer ${look.className}`} data-nav={look['data-nav']}>
                <FrameNav
                  className="menu-nav"
                  groups={groups}
                  path={path}
                  fold={fold}
                  onNavigate={menu.closeByItem}
                />
                <FrameFoot alert={alert} onLogoutError={setLogoutError} />
              </div>
            </div>
          </div>
        </div>
      </header>
      {/* From 64rem: the sidebar, the height of the screen, beside the page and the footer. A
          landmark of its own, so the logo and the foot are inside one too (axe "region"). */}
      <aside
        className={`frame-side ${look.className}`}
        data-nav={look['data-nav']}
        aria-label="사이드 메뉴"
      >
        <SiteLogoLink className="site-name frame-logo" width={160} height={61} />
        <FrameNav className="frame-side-nav" groups={groups} path={path} fold={fold} />
        <FrameFoot alert={alert} onLogoutError={setLogoutError} />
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
  onNavigate,
}: {
  className: string;
  groups: FrameNavGroup[];
  path: string;
  fold: { isFolded: (id: string) => boolean; toggle: (id: string) => void };
  /** A press on an item: the narrow menu closes, its own item included. */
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
        return (
          <div
            key={group.id}
            className="frame-nav-group"
            data-group={group.id}
            data-current={current || undefined}
            data-folded={folded || undefined}
          >
            {named && (
              <button
                id={headId}
                type="button"
                className="frame-nav-head"
                aria-expanded={!folded}
                aria-controls={listId}
                onClick={() => fold.toggle(group.id)}
              >
                {group.icon && <NavIcon d={group.icon} />}
                <span>{group.label}</span>
                <NavIcon d={CHEVRON} className="frame-nav-chevron" />
              </button>
            )}
            <ul
              id={named ? listId : undefined}
              aria-labelledby={named ? headId : undefined}
              hidden={folded}
            >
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
                    <span>{item.label}</span>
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
}: {
  alert: string | null;
  onLogoutError: (message: string | null) => void;
}) {
  const { account } = useAccount();
  const viewer = viewerOf(account);
  const preview = usePreviewLayout();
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
