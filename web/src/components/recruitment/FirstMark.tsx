import { useIcons } from '../GameIcons';
import { useFace } from '../StudentFace';

/**
 * 초회 (direction.md 103, 2026-12-28): the official 「초회!」 lettering at the portrait's top right, its
 * box cutting the file's side margins, else the words 「초회!」 drawn as New's text, then the hidden
 * word. [silent] drops the word where the tile's button already says it (the form). No title: the
 * mark takes no pointer.
 */
export function FirstMark({ silent = false }: { silent?: boolean }) {
  const mark = useFace(useIcons()?.gacha?.first);
  return (
    <span className="first-mark">
      {mark.src ? (
        <img src={mark.src} alt="" aria-hidden="true" width={44} height={17} onError={mark.fail} />
      ) : (
        <span className="first-mark-text slant" aria-hidden="true">
          초회!
        </span>
      )}
      {!silent && <span className="visually-hidden">초회</span>}
    </span>
  );
}
