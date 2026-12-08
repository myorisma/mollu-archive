import { type ReactNode, type RefObject, useEffect, useRef } from 'react';
import { SiteLogoLink } from './SiteFrameParts';

/** What takes the Tab key inside the drawer; a folded group's items are `hidden`. */
const FOCUSABLE = 'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * The site's drawer below 64rem (direction.md 31.3): a `<dialog>` opened with showModal
 * while [open], so the page behind it is inert, over a scrim. Its head is the logo and a × "메뉴
 * 닫기"; then the menu and the foot ([children]). The focus goes to the ×, Tab and Shift+Tab go
 * round its controls (all of them, links too, in every engine), and Esc, the ×, a press on the
 * scrim or [onClose]'s other callers close it. Once it is closed, and so the page is no longer
 * inert, the focus goes back to [returnFocus], the menu button, or, where that is not shown (the
 * screen widened past 64rem), [focusElsewhere] places it. While it is open the page does not
 * scroll.
 *
 * jsdom has no showModal: there the `open` attribute alone shows it.
 */
export function FrameDrawer({
  id,
  open,
  onClose,
  returnFocus,
  focusElsewhere,
  className,
  nav,
  children,
}: {
  id: string;
  open: boolean;
  onClose: () => void;
  returnFocus: RefObject<HTMLElement | null>;
  /** Places the focus when [returnFocus] cannot take it. */
  focusElsewhere: () => void;
  /** The navigation root's classes and look (31.4): the drawer is one of the three roots. */
  className: string;
  nav: string | undefined;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  // The close handler changes with every render of the frame; the effect runs per opening.
  const close = useRef(onClose);
  close.current = onClose;
  const elsewhere = useRef(focusElsewhere);
  elsewhere.current = focusElsewhere;
  // Only a press that starts on the scrim closes: a drag out of the panel keeps the drawer.
  const pressedScrim = useRef(false);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog || !open) return;
    if (typeof dialog.showModal === 'function') {
      if (!dialog.open) dialog.showModal();
    } else {
      dialog.setAttribute('open', '');
    }
    dialog.querySelector<HTMLElement>('.frame-drawer-close')?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        close.current();
        return;
      }
      if (event.key !== 'Tab') return;
      const stops = [...dialog.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
        (element) =>
          !element.closest('[hidden]') &&
          (typeof element.checkVisibility !== 'function' || element.checkVisibility()),
      );
      if (stops.length === 0) return;
      event.preventDefault();
      const at = stops.indexOf(document.activeElement as HTMLElement);
      const step = event.shiftKey ? -1 : 1;
      const next = at === -1 ? (event.shiftKey ? stops.length - 1 : 0) : at + step;
      stops[(next + stops.length) % stops.length]?.focus();
    };
    // Esc reaches the keydown first; this is the browser's own close request, should one come.
    const onCancel = (event: Event) => {
      event.preventDefault();
      close.current();
    };
    dialog.addEventListener('keydown', onKeyDown);
    dialog.addEventListener('cancel', onCancel);
    return () => {
      dialog.removeEventListener('keydown', onKeyDown);
      dialog.removeEventListener('cancel', onCancel);
      if (typeof dialog.close === 'function' && dialog.open) dialog.close();
      dialog.removeAttribute('open');
      const back = returnFocus.current;
      back?.focus();
      if (document.activeElement !== back) elsewhere.current();
    };
  }, [open, returnFocus]);

  return (
    // A press on the dialog itself, not on the panel that fills it, is a press on the scrim.
    // biome-ignore lint/a11y/useKeyWithClickEvents: the scrim is for the pointer; Esc and × close it by keyboard.
    <dialog
      ref={ref}
      id={id}
      className="frame-drawer-dialog"
      aria-label="메뉴"
      // Mousedown too: after a native link drag WebKit sends the next press no pointerdown.
      onPointerDown={(event) => {
        pressedScrim.current = event.target === event.currentTarget;
      }}
      onMouseDown={(event) => {
        pressedScrim.current = event.target === event.currentTarget;
      }}
      onClick={(event) => {
        if (pressedScrim.current && event.target === event.currentTarget) close.current();
        pressedScrim.current = false;
      }}
    >
      <div className={`frame-drawer ${className}`} data-nav={nav}>
        <div className="frame-drawer-head">
          <SiteLogoLink className="site-name frame-bar-logo" width={105} height={40} />
          <button
            type="button"
            className="frame-drawer-close"
            aria-label="메뉴 닫기"
            onClick={() => close.current()}
          >
            <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false">
              <path
                d="M3 3l10 10M13 3L3 13"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
              />
            </svg>
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
