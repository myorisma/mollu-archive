import type { ReactNode } from 'react';
import type { CardStep } from '../../api';
import { timingLabel, timingText } from '../../tactic/format';
import type { TacticNames } from '../../tactic/names';
import { BlockList } from './BlockList';
import { CardPicture } from './CardPicture';

/** What the editor's dragging adds to a card's item (direction.md 5.8 "끌기 손잡이"). */
export type CardDrag = {
  itemRef: (element: Element | null) => void;
  /** The drag handle, first in the item, at its left outside. */
  handle: ReactNode;
  /** A dragged block would land in this card. */
  over: boolean;
};

/** The item's class and attributes for a [CardDrag]. */
export function cardItem(id: string, base: string, drag?: CardDrag) {
  return {
    id: `card-${id}`,
    className: drag?.over ? `${base} is-drop-card` : base,
    ref: drag?.itemRef,
    'data-drop-card': drag ? id : undefined,
  };
}

/**
 * One card (direction.md 5.5): the timing band, the blocks and the memo. The band is the card's
 * button, since a button cannot hold the block list; its ::after covers the whole card, so a press
 * anywhere on it counts (styles.css, .card-toggle). Its name is one hidden piece, "코스트 6.5" or
 * "남은 시간 3분 30초, 03:30.000", which holds the letters it shows (WCAG 2.5.3); the drawn
 * letters are hidden, or they would be said twice.
 *
 * The editor draws its cards that are not chosen with it too (direction.md 5.8 "카드"): then
 * [focusKey] names the band for the editor's focus moves, [children] (the card's errors) come at
 * its end, [drag] and [slot] are the editor's drag and drop, and [side] (the card's picture) goes
 * with the memo in one `.card-side`, the right column of the side layout (direction.md 37.2), and
 * [mark] (the 「그림 실패」 tag, 32.10) right after the band.
 * Without [side], a read card: its picture is the small "그림" button of [CardPicture].
 */
export function TacticCard({
  step,
  names,
  pressed,
  onPress,
  focusKey,
  drag,
  slot,
  side,
  mark,
  children,
}: {
  step: CardStep;
  names: TacticNames;
  pressed: boolean;
  onPress: () => void;
  focusKey?: string;
  drag?: CardDrag;
  slot?: { before: number; size: { width: number; height: number } } | null;
  side?: ReactNode;
  mark?: ReactNode;
  children?: ReactNode;
}) {
  const memo = step.memo ? <p className="step-memo">{step.memo}</p> : null;
  return (
    <li {...cardItem(step.id, pressed ? 'tactic-card is-pressed' : 'tactic-card', drag)}>
      {drag?.handle}
      <TimingButton
        step={step}
        pressed={pressed}
        onPress={onPress}
        focusKey={focusKey}
        mark={mark}
      />
      {side === undefined && <CardPicture step={step} />}
      <BlockList blocks={step.blocks} names={names} slot={slot} />
      {side === undefined ? (
        memo
      ) : (
        <div className="card-side">
          {memo}
          {side}
        </div>
      )}
      {children}
    </li>
  );
}

/** The card's band as its button (see [TacticCard]); the editor's chosen card has it too. */
export function TimingButton({
  step,
  pressed,
  onPress,
  focusKey,
  keyShortcuts,
  mark,
}: {
  step: CardStep;
  pressed: boolean;
  onPress: () => void;
  focusKey?: string;
  /** The editor's open card says that Esc closes it (T8). */
  keyShortcuts?: string;
  /** Said after the band, inside the button, so it is part of the card's name. */
  mark?: ReactNode;
}) {
  const shown = timingText(step.timing);
  return (
    <button
      type="button"
      className="card-toggle"
      aria-pressed={pressed}
      aria-keyshortcuts={keyShortcuts}
      data-focus={focusKey}
      onClick={onPress}
    >
      <span className={shown === null ? 'timing-band is-empty' : 'timing-band'}>
        <span className="visually-hidden">{timingLabel(step.timing)}</span>
        {shown !== null && (
          // The open card cuts a long timing with an ellipsis: the pointer's tooltip has it whole.
          <span className="timing-value slant" aria-hidden="true" title={shown}>
            {shown}
          </span>
        )}
      </span>
      {mark}
    </button>
  );
}
