import { type MouseEvent, type ReactNode, type RefObject, useEffect, useId, useRef } from 'react';
import logoNight from '../assets/logo/mollu-archive-r4b-small-night.svg';
import logoPaper from '../assets/logo/mollu-archive-r4b-small-paper.svg';
import { useGameButton } from './GameButton';

/**
 * A modal window (direction.md 5.8 "창"): a `<dialog>` opened with showModal, so the page behind it
 * is inert and Esc closes it. The caller renders it only while it is open, and [onClose] is how it
 * goes (Esc, "취소", or a choice made inside). The focus goes to the element [initialFocus] finds,
 * or to the dialog's first control, and back when it closes: to [returnFocus] when the caller
 * names the button that opened it, else to the element that had the focus before. WebKit does not
 * focus a button that is clicked, so for a mouse press "before" is the body there. A press on the
 * backdrop calls [onClose] as Esc does, but only one that starts there too: a drag out of the box
 * (selecting text) keeps the window, and [backdropClose] false turns the backdrop off (the person's
 * own words typed in, user decision 2026-12-08).
 *
 * jsdom has no showModal: there the `open` attribute alone shows it.
 */
export function Dialog({
  title,
  nameId,
  onClose,
  children,
  className,
  initialFocus,
  returnFocus,
  closeButton = false,
  headLogo = false,
  backdropClose = true,
  alert = false,
  describedBy,
}: {
  /** A confirm that asks before something cannot be undone: role alertdialog. */
  alert?: boolean;
  /** The id of the text that says what the window asks (an alertdialog's message). */
  describedBy?: string;
  /**
   * A head band with the title and a × "닫기" that calls [onClose] (the login popup,
   * direction.md 5.10a).
   */
  closeButton?: boolean;
  /** The site logo at the head band's left, above the title (the login popup, direction.md 5.10a). */
  headLogo?: boolean;
  title: ReactNode;
  /** The id of the element in [title] that names the window, when the title holds more than its name. */
  nameId?: string;
  /** May answer false, "not now" (a save is out): the window stays. */
  onClose: () => unknown;
  children: ReactNode;
  className?: string;
  /** A selector inside the dialog for the element that takes the focus first. */
  initialFocus?: string;
  /** The button that opened the window, which takes the focus back when it closes. */
  returnFocus?: RefObject<HTMLElement | null>;
  /** Whether a press on the backdrop closes it; Esc and "취소" close it either way. */
  backdropClose?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  // The close handler changes with every render of the caller; the effect below runs once.
  const close = useRef(onClose);
  close.current = onClose;
  const back = useRef(returnFocus);
  back.current = returnFocus;
  const pressedOutside = useRef(false);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (typeof dialog.showModal === 'function') {
      if (!dialog.open) dialog.showModal();
    } else {
      dialog.setAttribute('open', '');
    }
    const first =
      (initialFocus ? dialog.querySelector<HTMLElement>(initialFocus) : null) ??
      dialog.querySelector<HTMLElement>('input, select, textarea, button');
    first?.focus();
    // Where the focus was inside, for the window that opens again below.
    let inside = first ?? null;
    const onFocusIn = (event: FocusEvent) => {
      if (event.target instanceof HTMLElement) inside = event.target;
    };
    const onCancel = (event: Event) => {
      event.preventDefault();
      close.current();
    };
    // A second Esc with no press between closes it whatever cancel says (Chromium and WebKit).
    // An open dialog was not closed by this event: it is the late close event of an earlier
    // cleanup's close() (StrictMode mounts twice), which the browser sends in a task of its own.
    // Refused (a busy yes), it opens again with the focus where it was.
    const onNativeClose = () => {
      if (dialog.open || close.current() !== false) return;
      // showModal focuses the first control, 취소 before the yes (5.2a): keep the one from before.
      const kept = inside;
      if (typeof dialog.showModal === 'function') dialog.showModal();
      else dialog.setAttribute('open', '');
      kept?.focus();
    };
    dialog.addEventListener('focusin', onFocusIn);
    dialog.addEventListener('cancel', onCancel);
    dialog.addEventListener('close', onNativeClose);
    return () => {
      dialog.removeEventListener('cancel', onCancel);
      dialog.removeEventListener('close', onNativeClose);
      dialog.removeEventListener('focusin', onFocusIn);
      if (typeof dialog.close === 'function' && dialog.open) dialog.close();
      // The opener may be gone (a slot that got its student): the caller moves the focus then.
      const named = back.current?.current;
      if (named?.isConnected) named.focus();
      else if (opener?.isConnected) opener.focus();
    };
  }, [initialFocus]);

  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: the backdrop is for the pointer; Esc closes it by keyboard.
    <dialog
      ref={ref}
      className={className ? `dialog ${className}` : 'dialog'}
      role={alert ? 'alertdialog' : undefined}
      aria-labelledby={nameId ?? titleId}
      aria-describedby={describedBy}
      // Mousedown too: after a native link drag WebKit sends the next press no pointerdown.
      onPointerDown={(event) => {
        pressedOutside.current = onBackdrop(event);
      }}
      onMouseDown={(event) => {
        pressedOutside.current = onBackdrop(event);
      }}
      onClick={(event) => {
        if (backdropClose && pressedOutside.current && onBackdrop(event)) close.current();
        pressedOutside.current = false;
      }}
    >
      {closeButton ? (
        <div className="dialog-head">
          {headLogo && (
            <span className="dialog-head-logo" aria-hidden="true">
              <img className="dialog-logo-paper" src={logoPaper} alt="" />
              <img className="dialog-logo-night" src={logoNight} alt="" />
            </span>
          )}
          <h2 id={titleId} className="dialog-title">
            {title}
          </h2>
          <button
            type="button"
            className="dialog-close"
            aria-label="닫기"
            onClick={() => close.current()}
          >
            <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true" focusable="false">
              <path
                d="M2.5 2.5l7 7M9.5 2.5l-7 7"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
              />
            </svg>
          </button>
        </div>
      ) : (
        <h2 id={titleId} className="dialog-title">
          {title}
        </h2>
      )}
      {children}
    </dialog>
  );
}

/**
 * Whether [event] is on the backdrop: the backdrop's presses reach the dialog itself, as do those on
 * its padding, so the point must also lie outside the box.
 */
function onBackdrop(event: MouseEvent<HTMLDialogElement>): boolean {
  if (event.target !== event.currentTarget) return false;
  const box = event.currentTarget.getBoundingClientRect();
  return (
    event.clientX < box.left ||
    event.clientX > box.right ||
    event.clientY < box.top ||
    event.clientY > box.bottom
  );
}

/** A yes-or-no window: a sentence, "취소" and the action's button on its right (direction.md 5.2a). */
export function ConfirmDialog({
  title,
  children,
  confirm,
  danger = false,
  onConfirm,
  onCancel,
  returnFocus,
}: {
  title: string;
  children: ReactNode;
  /** The button's words: what pressing it does ("지우기", "나가기"). */
  confirm: string;
  /** It removes or throws away something real: the red ig-danger, else the yellow ig-final. */
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  /** The button that opened it: WebKit does not focus a clicked one (see [Dialog]). */
  returnFocus: RefObject<HTMLElement | null>;
}) {
  // The in-game pair with its pattern (direction.md 5.2 "Four colours by role").
  const yes = useGameButton(danger ? 'danger' : 'final', { small: true });
  const no = useGameButton('sub', { small: true });
  return (
    <Dialog
      title={title}
      onClose={onCancel}
      initialFocus=".dialog-cancel"
      returnFocus={returnFocus}
    >
      <div className="dialog-body">{children}</div>
      <p className="dialog-actions">
        <button
          type="button"
          className={`${no.className} dialog-cancel`}
          style={no.style}
          onClick={onCancel}
        >
          취소
        </button>
        <button type="button" className={yes.className} style={yes.style} onClick={onConfirm}>
          {confirm}
        </button>
      </p>
    </Dialog>
  );
}
