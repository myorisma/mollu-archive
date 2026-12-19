import logoNight from '../assets/logo/mollu-archive-r4b-small-night.svg';
import logoPaper from '../assets/logo/mollu-archive-r4b-small-paper.svg';
import { ExternalIcon } from '../components/icons';
import { TacticPage } from './TacticPage';

/**
 * `/tactics/{publicId}/popup`, the read screen in a narrow window (plan step 11, section 7.1;
 * direction.md 5.10 "팝업 창"): the saved tactic from the read API, with no header and no sidebar.
 * A line on top has the small logo, a picture and not the home link, and "읽기 화면에서 열기" in a
 * new tab. No footer under the tactic: the window has the tactic only (user request 2026-12-15).
 * No button row: it only shows.
 */
export function TacticPopupPage({ publicId }: { publicId: string }) {
  return (
    <div className="site popup-window">
      <header className="popup-top">
        {/* The two logos switch with the theme, as the header's do (direction.md 5.1). */}
        <img
          className="popup-logo popup-logo-paper"
          src={logoPaper}
          alt="몰루 아카이브"
          width={189}
          height={72}
        />
        <img
          className="popup-logo popup-logo-night"
          src={logoNight}
          alt="몰루 아카이브"
          width={189}
          height={72}
        />
        <a
          className="standalone-link"
          href={`/tactics/${encodeURIComponent(publicId)}`}
          target="_blank"
          rel="noopener"
        >
          <ExternalIcon />
          택틱 페이지에서 열기<span className="visually-hidden"> (새 탭에서 열림)</span>
        </a>
      </header>
      <main className="page">
        <TacticPage publicId={publicId} popup />
      </main>
    </div>
  );
}
