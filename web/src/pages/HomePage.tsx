import { useLocation } from 'react-router';
import { useAccount } from '../account';
import { LoginButton } from '../components/Guards';
import { UNOFFICIAL_NOTICE } from '../components/SiteNotices';
import { HOME_NOTICES, homeNoticeOf } from '../login';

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
  const notice = homeNoticeOf(useLocation().state);
  const member = useAccount().account.status === 'member';
  const shown = notice === 'login' && member ? null : notice;

  return (
    <div className="home">
      <title>몰루 아카이브</title>
      {shown && (
        <div className="home-alert">
          <p role="status" className="home-alert-line">
            {HOME_NOTICES[shown]}
          </p>
          {shown === 'login' && <LoginButton />}
        </div>
      )}
      <h1 className="home-title">몰루 아카이브</h1>
      <p className="home-lead">
        몰루 아카이브는 블루 아카이브 게임 정보를 모아 두는 비공식 팬 아카이브입니다. 지금은
        총력전·대결전 택틱을 쓰고 나눌 수 있습니다.
      </p>
      <p className="home-notice">{UNOFFICIAL_NOTICE}</p>
    </div>
  );
}
