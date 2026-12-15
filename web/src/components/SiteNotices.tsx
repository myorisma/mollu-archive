/** The unofficial fan site notice, in the footer of every screen and on the home (5.7). */
export const UNOFFICIAL_NOTICE =
  '몰루 아카이브는 <블루 아카이브>의 비공식 팬 사이트입니다. 넥슨 및 넥슨게임즈와 관련이 없고 상업적으로 운영하지 않습니다.';

/**
 * The footer's notices (spec 7): the unofficial fan site notice, which the home repeats as its
 * guide (docs/design/direction.md 5.7), the rights holders and the copyright line, in the user's
 * words (2026-12-12, direction.md 5.6), then the contact as a mail link (spec 11.3, user decision
 * 2026-12-15). The name line comes first, as text, not a link (5.6). The data source and the font
 * license are on the references page (/references), which the footer links. Only the site's frame
 * carries them: the editor's preview and the read popup are windows with the tactic only (user
 * request 2026-12-15).
 */
export function SiteNotices() {
  return (
    <>
      <p className="footer-name">몰루 아카이브</p>
      <p>{UNOFFICIAL_NOTICE}</p>
      <p>
        게임 &lt;블루 아카이브&gt;의 게임 이미지와 콘텐츠에 대한 권리는 넥슨 및 넥슨게임즈에
        있습니다.
      </p>
      <p>© 2026 Myorisma. All rights reserved.</p>
      <p className="footer-contact">
        문의: <a href="mailto:molluarchive.app@gmail.com">molluarchive.app@gmail.com</a>
      </p>
    </>
  );
}
