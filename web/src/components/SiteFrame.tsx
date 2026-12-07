import { type ReactNode, useId, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Link } from 'react-router';
import { useAccount, viewerOf } from '../account';
import { teacherName } from '../displayName';
import { NEW_SITE_FRAME, turnPreviewOff, usePreviewLayout } from '../siteFrame';
import { type FrameNavGroup, frameNavFor } from '../siteFrameNav';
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
 * What is here so far (the first PR of the work): from 64rem no header; a 15rem sidebar the
 * height of the screen that sticks, with the logo, the regrouped menu (siteFrameNav.ts) and a
 * foot with the account place, the logout failure band, the mode button and, during the preview,
 * the preview note; the page from the top, the footer under the page's column only. Still to
 * come: the look (C, with A as a switch, 31.4), folding groups (31.1), the collapse button and the
 * rail (31.2), and below 64rem the 56px top bar with the drawer (31.3). Until that last one, the
 * narrow screens keep today's header band and menu button, with this frame's menu and foot in the
 * menu.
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
              <FrameNav
                className="menu-nav"
                groups={groups}
                path={path}
                onNavigate={menu.closeByItem}
              />
              <FrameFoot alert={alert} onLogoutError={setLogoutError} />
            </div>
          </div>
        </div>
      </header>
      {/* From 64rem: the sidebar, the height of the screen, beside the page and the footer. A
          landmark of its own, so the logo and the foot are inside one too (axe "region"). */}
      <aside className="frame-side" aria-label="사이드 메뉴">
        <SiteLogoLink className="site-name frame-logo" width={160} height={61} />
        <FrameNav className="frame-side-nav" groups={groups} path={path} />
        <FrameFoot alert={alert} onLogoutError={setLogoutError} />
      </aside>
      <main id="main" ref={mainRef} className="page">
        {children}
      </main>
      <SiteFooter />
    </div>
  );
}

/** A 20px line drawing of ours (siteNav.ts): it says nothing, the words beside it do. */
function NavIcon({ d }: { d: string }) {
  return (
    <svg
      className="frame-nav-icon"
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
 * without a name, then each named group as a labelled list. It is drawn twice on a page, in the
 * sidebar and in the narrow menu, and styles.css shows one of the two by the width.
 */
function FrameNav({
  className,
  groups,
  path,
  onNavigate,
}: {
  className: string;
  groups: FrameNavGroup[];
  path: string;
  /** A press on an item: the narrow menu closes, its own item included. */
  onNavigate?: () => void;
}) {
  const id = useId();
  return (
    <nav className={`frame-nav ${className}`} aria-label="사이트">
      {groups.map((group) => {
        const labelId = `${id}${group.id}-label`;
        const current = group.items.some((item) => isCurrentItem(item, path));
        return (
          <div
            key={group.id}
            className="frame-nav-group"
            data-group={group.id}
            data-current={current || undefined}
          >
            {group.label !== undefined && (
              <p id={labelId} className="frame-nav-label">
                {group.icon && <NavIcon d={group.icon} />}
                {group.label}
              </p>
            )}
            <ul aria-labelledby={group.label !== undefined ? labelId : undefined}>
              {group.items.map((item) => (
                <li key={item.href}>
                  {/* The router's link: a move inside the app, so the new screen takes the focus
                      to its h1 (a PUSH), and the editor asks before leaving its edits. */}
                  <Link
                    to={item.href}
                    aria-current={isCurrentItem(item, path) ? 'page' : undefined}
                    onClick={onNavigate}
                  >
                    {group.label === undefined && item.icon && <NavIcon d={item.icon} />}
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
