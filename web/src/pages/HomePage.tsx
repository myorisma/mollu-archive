import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useNavigationType } from 'react-router';
import { useAccount } from '../account';
import { LoginButton } from '../components/Guards';
import { UNOFFICIAL_NOTICE } from '../components/SiteNotices';
import {
  HOME_NOTICES,
  homeNoticeBackOf,
  homeNoticeOf,
  WITHDRAWN_NOTICE,
  withdrawnOf,
} from '../login';
import { useArrivalFocus } from '../useArrivalFocus';

/**
 * `/` (direction.md 5.7 "홈", spec 7): a short guide for now, what the site is and the unofficial
 * fan site notice in the footer's words. What the home shows later is open (spec 14 item 68).
 * Writing starts from the tactic list's "작성" (direction.md 5.9), not here.
 *
 * An address the site does not serve comes here with one of two notices in its history entry
 * (spec 7): "로그인하면 볼 수 있는 페이지예요" with 로그인 for a member's page, "없는 주소라 홈으로
 * 왔어요" for anything else. A member has nothing to log in to, so the first is not shown to one.
 */
export function HomePage() {
  const location = useLocation();
  const navigationType = useNavigationType();
  const navigate = useNavigate();
  const [notice, setNotice] = useState(() => homeNoticeOf(location.state));
  // The member page the 로그인 notice came from: signing in from it returns there (spec 7,
  // 2026-12-04). It leaves the entry with the notice, so after a refresh 로그인 returns home.
  const [back, setBack] = useState(() => homeNoticeBackOf(location.state));
  // After leaving the service on 내 정보: "탈퇴했습니다." in place of the notices (direction.md
  // 5.10b), shown once in the same way.
  const [withdrawn, setWithdrawn] = useState(() => withdrawnOf(location.state));
  const { account, setWithdrawnShown } = useAccount();
  // A guard's way here replaces the entry: the notice is read as a status, the focus stays.
  const heading = useRef<HTMLHeadingElement>(null);
  useArrivalFocus(heading);

  // Shown once: the notice leaves the history entry at once, as the `?login` flag leaves the
  // address, so a refresh or coming back does not show it again. Replacing the entry keeps the
  // notice on screen; going anywhere else (a link, back or forward) drops it.
  useEffect(() => {
    const incoming = homeNoticeOf(location.state);
    const left = withdrawnOf(location.state);
    if (incoming !== null || left) {
      setNotice(incoming);
      setBack(homeNoticeBackOf(location.state));
      setWithdrawn(left);
      // Once is once: back to a member page later goes home without it.
      if (left) setWithdrawnShown();
      navigate(
        { pathname: location.pathname, search: location.search, hash: location.hash },
        { replace: true, state: null },
      );
    } else if (navigationType !== 'REPLACE') {
      setNotice(null);
      setBack(null);
      setWithdrawn(false);
    }
  }, [location, navigationType, navigate, setWithdrawnShown]);

  const member = account.status === 'member';
  const shown = notice === 'login' && member ? null : notice;

  return (
    <div className="home">
      <title>몰루 아카이브</title>
      {withdrawn && (
        <p role="status" className="done home-done">
          {WITHDRAWN_NOTICE}
        </p>
      )}
      {shown && (
        <div className="home-alert">
          <p role="status" className="home-alert-line">
            {HOME_NOTICES[shown]}
          </p>
          {shown === 'login' && <LoginButton back={back ?? undefined} />}
        </div>
      )}
      <h1 ref={heading} tabIndex={-1} className="home-title">
        몰루 아카이브
      </h1>
      <p className="home-lead">
        몰루 아카이브는 블루 아카이브 게임 정보를 모아 두는 비공식 팬 아카이브입니다. 지금은
        총력전·대결전 택틱을 쓰고 공유할 수 있습니다.
      </p>
      <p className="home-notice">{UNOFFICIAL_NOTICE}</p>
    </div>
  );
}
