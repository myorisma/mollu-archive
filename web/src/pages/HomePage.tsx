import { UNOFFICIAL_NOTICE } from '../components/SiteNotices';

/**
 * `/` (direction.md 5.7 "홈", spec 7): a short guide for now, what the site is and the unofficial
 * fan site notice in the footer's words. What the home shows later is open (spec 14 item 68).
 * Writing starts from the tactic list's "작성" (direction.md 5.9), not here.
 */
export function HomePage() {
  return (
    <div className="home">
      <title>몰루 아카이브</title>
      <h1 className="home-title">몰루 아카이브</h1>
      <p className="home-lead">
        몰루 아카이브는 블루 아카이브 게임 정보를 모아 두는 비공식 팬 아카이브입니다. 지금은
        총력전·대결전 택틱을 쓰고 나눌 수 있습니다.
      </p>
      <p className="home-notice">{UNOFFICIAL_NOTICE}</p>
    </div>
  );
}
