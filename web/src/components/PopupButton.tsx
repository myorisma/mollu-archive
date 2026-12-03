import { PopupWindowIcon } from './icons';

/** Said after a popup button's name: the press opens a window (direction.md 5.2). */
export const NEW_WINDOW = '(새 창에서 열림)';

/**
 * The button that opens a page in a new window (direction.md 5.2 "Popup button", the q1 plate):
 * a plate leaned 10°, white in light and navy in dark, with the two windows' picture. With [word]
 * it shows the word after the picture (the read screen's "팝업 창으로 보기", the editor's
 * "미리보기"), and the name is the word and "(새 창에서 열림)". Without it, the picture alone, 44 by
 * 44 (the My tactics card), and [label] is the whole name.
 */
export function PopupButton(
  props: { onClick: () => void; className?: string } & (
    | { word: string; label?: undefined }
    | { label: string; word?: undefined }
  ),
) {
  const { onClick, className } = props;
  const classes = ['popup-button', props.word === undefined ? 'is-icon-only' : '', className ?? '']
    .filter(Boolean)
    .join(' ');
  if (props.word === undefined) {
    return (
      <button type="button" className={classes} aria-label={props.label} onClick={onClick}>
        <PopupWindowIcon />
      </button>
    );
  }
  return (
    <button type="button" className={classes} onClick={onClick}>
      <PopupWindowIcon />
      {props.word}
      <span className="visually-hidden">{` ${NEW_WINDOW}`}</span>
    </button>
  );
}
