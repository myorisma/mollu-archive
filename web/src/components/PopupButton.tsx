import { PopupWindowIcon } from './icons';

/** Said after a popup button's name: the press opens a window (direction.md 5.2). */
export const NEW_WINDOW = '(새 창에서 열림)';

/**
 * The button that opens a page in a new window (direction.md 5.2 "Popup button", the q1 plate):
 * a plate leaned 10°, white in light and navy in dark, with the two windows' picture and [word]
 * after it (the read screen's "팝업 창으로 보기", the editor's "미리보기"). The name is the word and
 * "(새 창에서 열림)". (The My tactics card's picture-only button went with the card's like mark,
 * 2026-12-05.)
 */
export function PopupButton({ word, onClick }: { word: string; onClick: () => void }) {
  return (
    <button type="button" className="popup-button" onClick={onClick}>
      <PopupWindowIcon />
      {word}
      <span className="visually-hidden">{` ${NEW_WINDOW}`}</span>
    </button>
  );
}
