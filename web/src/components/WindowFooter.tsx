import { REFERENCES_PATH, REFERENCES_TITLE } from '../references';
import { SiteNotices } from './SiteNotices';

/**
 * The footer of a window outside the site's frame: the editor's preview and the read screen's
 * popup (plan step 8, 4.12-9; plan step 11, 7.1). Under the notices, the references page, which
 * holds the data source and the fonts' license text (spec 7, direction.md 5.6). It opens in a new
 * tab, so that the link does not take the narrow window away from the tactic. No terms link: the
 * frame's footer has those.
 */
export function WindowFooter() {
  return (
    <footer className="site-footer">
      <SiteNotices />
      <nav className="footer-links" aria-label={REFERENCES_TITLE}>
        <a href={REFERENCES_PATH} target="_blank" rel="noopener">
          {REFERENCES_TITLE}
          <span className="visually-hidden"> (새 탭에서 열림)</span>
        </a>
      </nav>
    </footer>
  );
}
