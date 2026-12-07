import { Fragment, useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router';
import { useAccount } from '../account';
import { teacherName } from '../displayName';
import { isCurrentItem, LOGIN_ICON, type SiteNavGroup } from '../siteNav';
import { useGameButton } from './GameButton';
import { useLoginPopup } from './LoginPopup';
import { LogoutButton } from './LogoutButton';
import { GUEST_HINT } from './SiteFrameParts';

type Props = {
  className: string;
  /** From siteNavFor: with none, nothing is drawn, not an empty navigation. */
  groups: SiteNavGroup[];
  /** The screen's path (navigation.ts `tidyPath`): its item is the current page. */
  path: string;
  /**
   * The editor's sidebar: each named group also gets a button, which styles.css shows between
   * 64rem and 80rem in place of the group's label, with the items in a panel beside it, and each
   * top-level item gets its picture over its words. At other widths the button and the pictures
   * are not shown and the items are listed as on every screen.
   */
  rail?: boolean;
  /** A failed logout's text, and `null` when logout is pressed again (SiteLayout's band). */
  onLogoutError: (message: string | null) => void;
  /** A press on an item: the header's menu closes, its own item included. */
  onNavigate?: () => void;
};

/** The guest's hint in the account place (direction.md 5.1a "Account place"), shared with 3안. */
export { GUEST_HINT };

/**
 * The words of an item, free to break after a middle dot only: the narrow rail puts
 * "총력전·대결전" on two lines there, and never inside a word (styles.css keeps the words whole).
 */
function breakAfterDots(label: string) {
  return label.split('·').map((part, at) => (
    <Fragment key={part}>
      {at > 0 && (
        <>
          ·<wbr />
        </>
      )}
      {part}
    </Fragment>
  ));
}

/** A 20px line drawing of ours (siteNav.ts): it says nothing, the words beside it do. */
function NavIcon({ d, className }: { d: string; className?: string }) {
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
 * The guest's account place (direction.md 5.1a): the hint and the blue in-game 로그인, which opens
 * the login popup over the page. In the editor's rail a door button in their place opens it too.
 */
function GuestPlace({ rail }: { rail: boolean }) {
  const openLogin = useLoginPopup();
  const look = useGameButton('ok', { className: 'site-nav-login' });
  const button = useRef<HTMLButtonElement>(null);
  const railButton = useRef<HTMLButtonElement>(null);
  return (
    <>
      <div className="site-nav-guest">
        <p className="site-nav-hint">{GUEST_HINT}</p>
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
      {rail && (
        <button
          ref={railButton}
          type="button"
          className="rail-button rail-login"
          aria-haspopup="dialog"
          onClick={() => openLogin({ returnFocus: railButton })}
        >
          <NavIcon d={LOGIN_ICON} />
          <span>로그인</span>
        </button>
      )}
    </>
  );
}

/**
 * `<nav aria-label="사이트">` (docs/design/direction.md 5.1a): the top-level items as a list
 * without a name, then the groups as labelled lists, with the account place in 나의 집무실: a
 * member's items end with "{이름} 선생님" and 로그아웃, a guest has the hint and 로그인 instead, and
 * while the account loads the group is not drawn (siteNavFor). In the editor's rail a top-level
 * item is a link of its own (no panel), and a group is a button with its items in a panel. It is
 * drawn twice on a page, as the sidebar and inside the header menu, and styles.css shows one of the
 * two by the width, so an item is never read twice.
 */
export function SiteNav({
  className,
  groups,
  path,
  rail = false,
  onLogoutError,
  onNavigate,
}: Props) {
  const id = useId();
  const { account } = useAccount();
  // The group whose panel is open in the rail.
  const [openId, setOpenId] = useState<string | null>(null);
  const openRef = useRef<HTMLDivElement>(null);

  // Esc closes the panel and gives the focus back to its button. A press outside the group closes
  // it too, another group's button included, whose own click then opens that one. So does the
  // focus moving out of the group (Tab): an open panel must not cover what has it.
  useEffect(() => {
    const group = openRef.current;
    if (openId === null || !group) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      // Esc in a dialog over the page (the login popup) closes that dialog alone.
      if ((event.target as Element | null)?.closest?.('dialog')) return;
      group.querySelector('button')?.focus();
      setOpenId(null);
    };
    const onPointerDown = (event: PointerEvent) => {
      if (!group.contains(event.target as Node)) setOpenId(null);
    };
    // With no new target (a press on nothing that takes focus) the pointer handler decides.
    const onFocusOut = (event: FocusEvent) => {
      const next = event.relatedTarget as Node | null;
      if (next && !group.contains(next)) setOpenId(null);
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onPointerDown, true);
    group.addEventListener('focusout', onFocusOut);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('pointerdown', onPointerDown, true);
      group.removeEventListener('focusout', onFocusOut);
    };
  }, [openId]);

  if (groups.length === 0) return null;

  return (
    <nav className={`site-nav ${className}`} aria-label="사이트">
      {groups.map((group) => {
        const open = openId === group.id;
        const labelId = `${id}${group.id}-label`;
        const listId = `${id}${group.id}-list`;
        const named = group.label !== undefined;
        const guest = group.id === 'office' && account.status !== 'member';
        const groupClass = ['site-nav-group', named ? '' : 'is-top', guest ? 'is-guest' : '']
          .filter(Boolean)
          .join(' ');
        return (
          <div
            key={group.id}
            ref={open ? openRef : undefined}
            className={groupClass}
            data-open={open || undefined}
          >
            {rail && named && !guest && (
              <button
                type="button"
                className="rail-button"
                aria-expanded={open}
                aria-controls={listId}
                onClick={() => setOpenId(open ? null : group.id)}
              >
                {group.icon && <NavIcon d={group.icon} />}
                <span>{group.label}</span>
              </button>
            )}
            {named && (
              <p id={labelId} className="site-nav-label">
                {group.label}
              </p>
            )}
            {guest ? (
              <GuestPlace rail={rail} />
            ) : (
              <ul id={listId} aria-labelledby={named ? labelId : undefined}>
                {group.items.map((item) => (
                  <li key={item.href}>
                    {/* The router's link: a move inside the app, so the new screen takes the
                        focus to its h1 (a PUSH), and the editor asks before leaving its edits. */}
                    <Link
                      to={item.href}
                      aria-current={isCurrentItem(item, path) ? 'page' : undefined}
                      onClick={onNavigate}
                    >
                      {rail && !named && item.icon && (
                        <NavIcon className="rail-icon" d={item.icon} />
                      )}
                      <span>{breakAfterDots(item.label)}</span>
                    </Link>
                  </li>
                ))}
                {group.id === 'office' && account.status === 'member' && (
                  // The member's last row: the name is text, not a link (5.1a "Account place").
                  <li className="site-nav-account">
                    <span className="account-name">{teacherName(account.me)}</span>
                    <LogoutButton className="link-button" onError={onLogoutError} />
                  </li>
                )}
              </ul>
            )}
          </div>
        );
      })}
    </nav>
  );
}
