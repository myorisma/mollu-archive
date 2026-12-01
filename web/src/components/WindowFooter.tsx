import { SiteNotices } from './SiteNotices';

/**
 * The footer of a window outside the site's frame: the editor's preview and the read screen's
 * popup (plan step 8, 4.12-9; plan step 11, 7.1). Its notices and the font license open in a new
 * tab, so that a link does not take the narrow window away from the tactic. The fonts' license text
 * carries the rights holder of the title font (spec 7, direction.md 5.6), so these windows, which
 * draw with it, link there too. No terms link: the frame's footer has those.
 */
export function WindowFooter() {
  return (
    <footer className="site-footer">
      <SiteNotices newTab />
      <nav className="footer-links" aria-label="라이선스">
        <a href="/licenses/fonts.txt" target="_blank" rel="noopener">
          글꼴 라이선스<span className="visually-hidden"> (새 탭에서 열림)</span>
        </a>
      </nav>
    </footer>
  );
}
