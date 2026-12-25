import { useIcons } from '../GameIcons';
import { useFace } from '../StudentFace';

/**
 * 초회 (direction.md 103): the official picture at the portrait's top right, else our drawing in the
 * same box, then the hidden word. [silent] drops the word where the tile's button already says it
 * (the form). No title: the mark takes no pointer.
 */
export function FirstMark({ silent = false }: { silent?: boolean }) {
  const mark = useFace(useIcons()?.gacha?.first);
  return (
    <span className="first-mark">
      {mark.src ? (
        <img src={mark.src} alt="" aria-hidden="true" width={22} height={23} onError={mark.fail} />
      ) : (
        // The picture's 30px circle in its 40 × 41 box, the 20-unit drawing laid over it at 1.5×:
        // a 1.5-unit white ring and a 2-unit white hand.
        <svg className="first-mark-drawn" viewBox="0 0 40 41" aria-hidden="true">
          <circle className="first-mark-disc" cx="20" cy="20.5" r="14.25" strokeWidth="2.25" />
          <path
            className="first-mark-hand"
            d="M10 4.6V10.4L13.9 12.8"
            transform="translate(5 5.5) scale(1.5)"
            fill="none"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      )}
      {!silent && <span className="visually-hidden">초회</span>}
    </span>
  );
}
