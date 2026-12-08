import {
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from 'react';

/** How long a finger holds a face before its name bubble shows (direction.md 4.2 "이름 풍선"). */
export const LONG_PRESS_MS = 500;
/** How far a holding finger may move, in px, before it counts as a scroll and not a hold. */
const HOLD_TOLERANCE = 10;
/** How long the bubble a hold opened stays after the finger lifts. */
const HOLD_SHOWN_MS = 1500;

/**
 * A student's face tile with its name bubble (direction.md 4.2 "이름을 끈 채 누군지 알기"): the
 * name over the tile in --ink, shown while a mouse is on the tile or on the bubble itself, while the
 * block it is the main face of has the keyboard focus (styles.css, .is-main), and after a finger
 * holds it for 500ms. Escape closes it; one the focus showed stays closed until the focus leaves.
 *
 * The bubble is drawn by styles.css from [name] (::after of the tile, content: attr(data-name)),
 * so it adds no text to the page, and the tile is aria-hidden: a screen reader hears the name
 * from the hidden texts of the block or the chip. No title attribute, which touch never shows.
 *
 * A hold that opened the bubble is not a press: its click is swallowed here, so it neither chooses
 * the editor's block (BlockPress.tsx) nor presses the card. Over a card of the read screen the tile
 * lies above the card's cover (styles.css, .tactic-card .face-tile), so a plain click on it is
 * handed to the card's button, as a click on the cover would be.
 */
export function FaceTile({
  name,
  main = false,
  className,
  children,
}: {
  name: string;
  /** The block's own student, whose bubble also shows when the block has the focus. */
  main?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const tile = useRef<HTMLSpanElement>(null);
  const timer = useRef<number | undefined>(undefined);
  const start = useRef<{ x: number; y: number } | null>(null);
  /** A hold opened the bubble: the click that follows is not a press. */
  const held = useRef(false);

  /** Escape closed the bubble its block's focus shows: it stays closed until the focus leaves. */
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  // WCAG 1.4.13: a bubble that hover or focus brought can be closed with Escape, without moving
  // the mouse or the focus. Only while one shows, so Escape keeps its other uses elsewhere. A shown
  // bubble is on top, so it takes that Escape first: in the capture phase, marked as used, the
  // editor's Esc (closing the open card) waits for the next one (T8).
  useEffect(() => {
    const press = tile.current?.closest<HTMLElement>('.block-press') ?? null;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape') return;
      const focused = main && press !== null && press === document.activeElement;
      const shownByFocus =
        focused && press.matches(':focus-visible') && !tile.current?.hasAttribute('data-dismissed');
      if (open || shownByFocus) event.preventDefault();
      if (open) {
        window.clearTimeout(timer.current);
        timer.current = undefined;
        setOpen(false);
      }
      if (focused) setDismissed(true);
    }
    function onFocusOut() {
      setDismissed(false);
    }
    document.addEventListener('keydown', onKeyDown, true);
    press?.addEventListener('focusout', onFocusOut);
    return () => {
      document.removeEventListener('keydown', onKeyDown, true);
      press?.removeEventListener('focusout', onFocusOut);
    };
  }, [open, main]);

  function clearTimer() {
    window.clearTimeout(timer.current);
    timer.current = undefined;
  }

  function onPointerEnter(event: PointerEvent) {
    if (event.pointerType !== 'touch') setOpen(true);
  }

  function onPointerLeave(event: PointerEvent) {
    if (event.pointerType !== 'touch') setOpen(false);
  }

  function onPointerDown(event: PointerEvent) {
    held.current = false;
    if (event.pointerType !== 'touch') return;
    start.current = { x: event.clientX, y: event.clientY };
    clearTimer();
    setOpen(false);
    timer.current = window.setTimeout(() => {
      timer.current = undefined;
      // A hold on the editor's chosen card may have started a drag instead: no bubble then.
      if (tile.current?.closest('[data-drag-source]')) return;
      held.current = true;
      setOpen(true);
    }, LONG_PRESS_MS);
  }

  function onPointerMove(event: PointerEvent) {
    if (event.pointerType !== 'touch' || start.current === null || timer.current === undefined) {
      return;
    }
    const moved = Math.hypot(event.clientX - start.current.x, event.clientY - start.current.y);
    if (moved > HOLD_TOLERANCE) clearTimer();
  }

  function onPointerUp(event: PointerEvent) {
    if (event.pointerType !== 'touch') return;
    start.current = null;
    clearTimer();
    if (held.current) timer.current = window.setTimeout(() => setOpen(false), HOLD_SHOWN_MS);
  }

  function onPointerCancel() {
    start.current = null;
    clearTimer();
    setOpen(false);
  }

  function onClickCapture(event: MouseEvent) {
    if (!held.current) return;
    held.current = false;
    event.preventDefault();
    event.stopPropagation();
  }

  function onClick(event: MouseEvent<HTMLSpanElement>) {
    // Inside the editor's block button the click goes on to it by itself.
    if (event.currentTarget.closest('button')) return;
    // A target's face beside the editor's block button: its drawn target presses that
    // (BlockTarget.tsx).
    if (event.currentTarget.closest('.block')?.querySelector(':scope > .block-press')) return;
    event.currentTarget
      .closest('.tactic-card')
      ?.querySelector<HTMLButtonElement>(':scope > .card-toggle')
      ?.click();
  }

  function onContextMenu(event: MouseEvent) {
    // A finger held on the face opens the bubble, not the image's menu.
    if (start.current !== null || held.current) event.preventDefault();
  }

  const classes = ['face-tile'];
  if (main) classes.push('is-main');
  if (className) classes.push(className);
  return (
    // The tile is drawn for the eye only; the events are the bubble's, not a control's, and the
    // keyboard presses the card's or the block's own button.
    <span
      ref={tile}
      className={classes.join(' ')}
      aria-hidden="true"
      data-name={name}
      data-bubble={open || undefined}
      data-dismissed={dismissed || undefined}
      onPointerEnter={onPointerEnter}
      onPointerLeave={onPointerLeave}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      onClickCapture={onClickCapture}
      onClick={onClick}
      onContextMenu={onContextMenu}
    >
      {children}
    </span>
  );
}
