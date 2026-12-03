import { useEffect, useRef } from 'react';
import { Navigate, useNavigationType } from 'react-router';
import { type Account, useAccount, viewerOf } from '../account';
import { codeMessage } from '../errorMessages';
import type { HomeNotice } from '../login';
import { type ComingSoon, reaches } from '../siteNav';
import { useGameButton } from './GameButton';
import { useLoginPopup } from './LoginPopup';

/**
 * To home, in place of this entry (spec 7 "Addresses the site does not serve"), with one of the two
 * notices for home to show, or none.
 */
export function GoHome({ notice }: { notice?: HomeNotice }) {
  return <Navigate to="/" replace state={notice ? { homeNotice: notice } : null} />;
}

/** "로그인" in the blue in-game look (direction.md 5.2 `ig-ok`), opening the login popup. */
export function LoginButton({ hint }: { hint?: string }) {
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
      onClick={() => openLogin({ hint, returnFocus: button })}
    >
      로그인
    </button>
  );
}

type Visitor = Extract<Account, { status: 'visitor' }>;

/**
 * What a member's page shows someone who is no member now. A guest who opened it goes home with
 * "로그인하면 볼 수 있는 페이지예요" (spec 7), and one who just logged out here goes home with no
 * notice. A member whose session ended on the page stays, told why, with 로그인: the page may hold
 * what they were doing.
 */
export function VisitorGuide({ account }: { account: Visitor }) {
  if (!account.sessionEnded) return <GoHome notice={account.loggedOut ? undefined : 'login'} />;
  return (
    <>
      <p role="alert" className="error">
        {codeMessage('unauthenticated')}
      </p>
      <p>
        <LoginButton />
      </p>
    </>
  );
}

/**
 * The 준비 중 page (direction.md 5.1a; spec 7): the item's name as the h1 and one line, at the
 * item's own address. A link here (PUSH) takes the focus to the heading; an opened address, back
 * and forward leave it alone.
 */
export function ComingSoonPage({ label, line }: { label: string; line: string }) {
  const navigationType = useNavigationType();
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (navigationType === 'PUSH') heading.current?.focus();
  }, [navigationType]);

  return (
    <>
      <title>{`${label} · 몰루 아카이브`}</title>
      <h1 ref={heading} tabIndex={-1}>
        {label}
      </h1>
      <p>{line}</p>
    </>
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
    if (account.status === 'visitor' && account.loggedOut) return <GoHome />;
    if (screen.audience === 'admin') return <GoHome notice="missing" />;
    if (account.status === 'visitor' && account.sessionEnded) {
      return (
        <>
          <title>{`${screen.item.label} · 몰루 아카이브`}</title>
          <h1>{screen.item.label}</h1>
          <VisitorGuide account={account} />
        </>
      );
    }
    return <GoHome notice="login" />;
  }
  return <ComingSoonPage label={screen.item.label} line={screen.line} />;
}
