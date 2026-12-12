import { type ReactNode, useRef, useState, useSyncExternalStore } from 'react';
import { Navigate, useLocation } from 'react-router';
import { type Account, useAccount, viewerOf } from '../account';
import {
  type HomeNotice,
  type HomeNoticeState,
  noticeBack,
  readLoginFlag,
  WITHDRAWN_STATE,
} from '../login';
import { type ComingSoon, reaches } from '../siteNav';
import { useArrivalFocus } from '../useArrivalFocus';
import { useGameButton } from './GameButton';
import { useIcons } from './GameIcons';
import { useLoginPopup } from './LoginPopup';

/**
 * To home, in place of this entry (spec 7 "Addresses the site does not serve"), with one of the two
 * notices for home to show, or none. With "로그인하면 볼 수 있는 페이지예요" it also carries this
 * page, where the notice's 로그인 returns (spec 7, 2026-12-04); an admin page is never carried.
 */
export function GoHome({ notice }: { notice?: HomeNotice }) {
  const location = useLocation();
  // The one-time `?login=` flag is no part of the page (LoginPopupProvider removes it too).
  const here = `${location.pathname}${readLoginFlag(location.search).rest}`;
  const back = notice === 'login' ? noticeBack(here) : null;
  const state: HomeNoticeState | null = notice
    ? back
      ? { homeNotice: notice, back }
      : { homeNotice: notice }
    : null;
  return <Navigate to="/" replace state={state} />;
}

/**
 * "로그인" in the blue in-game look (direction.md 5.2 `ig-ok`), opening the login popup. [back] is
 * where signing in returns instead of this page (the home notice's member page).
 */
export function LoginButton({ hint, back }: { hint?: string; back?: string }) {
  const openLogin = useLoginPopup();
  const look = useGameButton('ok', { small: true });
  const button = useRef<HTMLButtonElement>(null);
  return (
    <button
      ref={button}
      type="button"
      className={look.className}
      style={look.style}
      aria-haspopup="dialog"
      onClick={() => openLogin({ hint, back, returnFocus: button })}
    >
      로그인
    </button>
  );
}

type Visitor = Extract<Account, { status: 'visitor' }>;

/**
 * What a member's page shows someone who is no member now: home, with "로그인하면 볼 수 있는
 * 페이지예요" and 로그인 (spec 7), for a guest who opened it and for a member whose session ended
 * on it alike. One who just logged out here goes home with no notice.
 */
export function VisitorGuide({ account }: { account: Visitor }) {
  // One who just left the service: home with "탈퇴했습니다." instead (direction.md 5.10b).
  if (account.withdrawn) return <Navigate to="/" replace state={WITHDRAWN_STATE} />;
  return <GoHome notice={account.loggedOut ? undefined : 'login'} />;
}

/**
 * The 준비 중 page (direction.md 5.1a; spec 7): the item's name as the h1 and one line, at the
 * item's own address. A link here (PUSH) takes the focus to the heading, from another 준비 중 page
 * too; an opened address, back and forward leave it alone (useArrivalFocus).
 */
export function ComingSoonPage({ label, line }: { label: string; line: string }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useArrivalFocus(heading);
  const clip = useIcons()?.comingSoon;
  const reduced = useReducedMotion();
  const [failed, setFailed] = useState<string | null>(null);
  // Reduced motion draws the poster as a still, or nothing (spec 11.1, direction.md 5.1a).
  const src = (reduced ? clip?.poster : clip?.video) ?? null;
  const shown = src !== null && src !== failed;

  return (
    <>
      <title>{`${label} · 몰루 아카이브`}</title>
      <h1 ref={heading} tabIndex={-1}>
        {label}
      </h1>
      {shown ? (
        <div className="soon-row">
          <span className="soon-plate">
            {reduced ? (
              <img src={src} alt="" width={200} height={200} onError={() => setFailed(src)} />
            ) : (
              <video
                src={src}
                poster={clip?.poster ?? undefined}
                autoPlay
                muted
                loop
                playsInline
                aria-hidden="true"
                tabIndex={-1}
                width={200}
                height={200}
                preload="auto"
                onError={() => setFailed(src)}
              />
            )}
          </span>
          <p>{line}</p>
        </div>
      ) : (
        <p>{line}</p>
      )}
    </>
  );
}

const REDUCE = '(prefers-reduced-motion: reduce)';

/** Follows the reduced motion setting. jsdom has no matchMedia. */
function subscribeReduced(onChange: () => void): () => void {
  if (typeof window.matchMedia !== 'function') return () => {};
  const media = window.matchMedia(REDUCE);
  media.addEventListener('change', onChange);
  return () => media.removeEventListener('change', onChange);
}

function useReducedMotion(): boolean {
  return useSyncExternalStore(
    subscribeReduced,
    () => typeof window.matchMedia === 'function' && window.matchMedia(REDUCE).matches,
    () => false,
  );
}

/**
 * A 준비 중 screen of the menu with its group's audience: a member's goes home for a guest, an
 * admin's for anyone else, with the notice of spec 7 ("없는 주소라 홈으로 왔어요" for an admin page,
 * so it reveals nothing beyond the public menu).
 */
export function ComingSoonRoute({ screen }: { screen: ComingSoon }) {
  const { account } = useAccount();
  const viewer = viewerOf(account);
  if (!reaches(viewer, screen.audience)) {
    if (viewer === 'loading') return <p role="status">불러오는 중입니다.</p>;
    if (account.status === 'visitor' && (account.loggedOut || account.withdrawn)) return <GoHome />;
    if (screen.audience === 'admin') return <GoHome notice="missing" />;
    return <GoHome notice="login" />;
  }
  return <ComingSoonPage label={screen.item.label} line={screen.line} />;
}

/**
 * An admin screen (spec 7 "관리"): the admin sees it; anyone else goes home as for an address the
 * site does not serve, the same as an admin 준비 중 page (ComingSoonRoute), so it reveals nothing.
 */
export function AdminRoute({ children }: { children: ReactNode }) {
  const { account } = useAccount();
  const viewer = viewerOf(account);
  if (viewer === 'admin') return children;
  if (viewer === 'loading') return <p role="status">불러오는 중입니다.</p>;
  if (account.status === 'visitor' && (account.loggedOut || account.withdrawn)) return <GoHome />;
  return <GoHome notice="missing" />;
}
