import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { UndoIcon } from './GameIcons';
import { ExternalIcon } from './icons';

/**
 * done: a check, goes by itself. lasting: a done one that stays until 닫기, for a notice that changes
 * what is on screen. refused: goes by itself with the "!" mark, when a press did nothing. error:
 * the "!" mark, an alert, stays until 닫기 (direction.md 65.4, 65.5).
 */
type Kind = 'done' | 'lasting' | 'refused' | 'error';
/**
 * The one action a toast may carry besides 닫기 (65.4 "Action toast", "More actions"): an undo,
 * a 다시 실행 ([redo]: the undo icon turned round), or [href], a link that opens a new tab.
 * [source]: a new action toast replaces only one from the same source (the party, the steps).
 * [back]: where 닫기 gives the focus when the button that raised it is gone. [said]: what is read,
 * when it says more than the pill.
 */
type Action = {
  label: string;
  run?: () => void;
  href?: string;
  redo?: boolean;
  source?: string;
  back?: () => HTMLElement | null;
  said?: string;
};
/** [trigger]: what had the focus as it was raised (the copy that failed), for 닫기 to give it back. */
type Toast = {
  id: number;
  kind: Kind;
  text: string;
  action?: Action;
  trigger?: HTMLElement | null;
};

/**
 * Shows a toast: a done one goes by itself, an error one and one with an [action] stay until 닫기 or
 * the action (direction.md 65.4). Gives the way to take it away before that.
 */
export type ShowToast = (kind: Kind, text: string, action?: Action) => () => void;

/** Whether it stays until it is closed: an error, a lasting one, or one with an action. */
const stays = (toast: Toast) =>
  toast.kind === 'error' || toast.kind === 'lasting' || toast.action !== undefined;

const ToastContext = createContext<ShowToast | null>(null);

/** The toasts of the site frame (direction.md 65.4); only inside a [ToastProvider]. */
export function useToast(): ShowToast {
  const show = useContext(ToastContext);
  if (show === null) throw new Error('useToast outside ToastProvider');
  return show;
}

/**
 * An error toast that the next try takes away, as the line it replaced went on the next press
 * (65.5 "From 2027-01-02"): a sentence replaces the last one, null only takes it away.
 */
export function useFailureToast(): (text: string | null) => void {
  const toast = useToast();
  const last = useRef<(() => void) | null>(null);
  return useCallback(
    (text: string | null) => {
      last.current?.();
      last.current = text === null ? null : toast('error', text);
    },
    [toast],
  );
}

/** A done toast stays 4 s, 1 s more for every 20 characters over 20, at most 6 s (65.4). */
export function doneTime(text: string): number {
  return Math.min(6000, 4000 + Math.floor(Math.max(0, text.length - 20) / 20) * 1000);
}

/**
 * The stack after [added] (65.4 "Stacking"): the same text again replaces the one showing; past
 * two, the oldest done toast goes (one that stays does not), so with two of those up a done one is
 * a third, and under three that stay a fourth. One that stays keeps the stack at three. One with
 * an action replaces the one before it from the same source.
 */
export function stacked(list: readonly Toast[], added: Toast): Toast[] {
  const sameAction = (toast: Toast) =>
    added.action !== undefined &&
    toast.action !== undefined &&
    toast.action.source === added.action.source;
  const next = [...list.filter((toast) => toast.text !== added.text && !sameAction(toast)), added];
  while (next.length > 2) {
    const oldest = next.findIndex((toast) => !stays(toast) && toast !== added);
    if (oldest < 0) break;
    next.splice(oldest, 1);
  }
  // Three at most (65.4), but a done or refused one never pushes out one that stays (29.4 "No
  // timer"): under three that stay it shows as a fourth, and the next one replaces it. A new one
  // that stays pushes out the oldest that is no error.
  while (next.length > 3 && stays(added)) {
    const oldest = next.findIndex((toast) => toast.kind !== 'error' && toast !== added);
    next.splice(oldest < 0 ? 0 : oldest, 1);
  }
  return next;
}

/**
 * The drawn order (65.4): newest on top, except that a done toast added while two toasts stay
 * (an error, or one with an action) shows under them.
 */
export function shownOrder(list: readonly Toast[]): Toast[] {
  const newestFirst = list.toReversed();
  if (newestFirst.filter(stays).length < 2) return newestFirst;
  return [...newestFirst.filter(stays), ...newestFirst.filter((toast) => !stays(toast))];
}

/**
 * The toasts (알림, direction.md 65.4): the result of a save or change, at the top of the content
 * area, newest on top. The stack comes first after the skip links in the tab order (the editor has
 * two, direction.md 46), so 닫기 is near the top; Esc closes the newest error toast. Done toasts are read through one live region that is
 * always in the page; an error toast is an alert with 닫기.
 */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [leaving, setLeaving] = useState<ReadonlySet<number>>(new Set());
  const nextId = useRef(0);
  // The done toast the live region reads, and one waiting for every open modal to close: outside
  // a modal the page is inert, so a line written there is not heard (65.7).
  const [heard, setHeard] = useState<Toast | null>(null);
  const [waiting, setWaiting] = useState<Toast | null>(null);

  useEffect(() => {
    if (waiting === null) return;
    const read = () => {
      if (document.querySelector('dialog[open]')) return false;
      setHeard(waiting);
      setWaiting(null);
      return true;
    };
    if (read()) return;
    const timer = setInterval(read, 100);
    return () => clearInterval(timer);
  }, [waiting]);

  const stack = useRef<HTMLDivElement>(null);

  // 닫기 with the focus in that toast gives it back to what raised the toast (59.1), or to the
  // page's heading when that is gone, hidden or was nothing; never the body.
  const close = useCallback(({ id, trigger, action }: Toast) => {
    const pill = stack.current?.querySelector(`#toast-${id}`);
    if (pill?.contains(document.activeElement)) {
      (trigger?.isConnected ? trigger : (action?.back?.() ?? trigger))?.focus();
      if (pill.contains(document.activeElement)) {
        const heading = document.querySelector<HTMLElement>('main h1');
        if (heading !== null && !heading.hasAttribute('tabindex')) heading.tabIndex = -1;
        heading?.focus({ preventScroll: true });
      }
    }
    setLeaving((ids) => new Set(ids).add(id));
    // The fade out (160ms, 120ms with reduced motion) before it leaves the page.
    setTimeout(() => {
      setToasts((list) => list.filter((toast) => toast.id !== id));
      setLeaving((ids) => {
        const rest = new Set(ids);
        rest.delete(id);
        return rest;
      });
    }, 160);
  }, []);

  const show = useCallback<ShowToast>(
    (kind, text, action) => {
      nextId.current += 1;
      const focused = document.activeElement;
      const trigger = focused instanceof HTMLElement && focused !== document.body ? focused : null;
      const added = { id: nextId.current, kind, text, action, trigger };
      setToasts((list) => stacked(list, added));
      if (kind !== 'error') setWaiting(added);
      return () => close(added);
    },
    [close],
  );

  // Esc closes the newest error toast (65.4, from 2026-12-24), when nothing else takes it. On the
  // window, after the page's own listeners: an Esc they used (a menu, a bubble, the editor) is
  // marked so, and one in an open dialog or popover or in a text field is theirs.
  useEffect(() => {
    const newest = toasts.findLast((toast) => toast.kind === 'error' && !leaving.has(toast.id));
    if (newest === undefined) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || escTaken(event.target)) return;
      event.preventDefault();
      close(newest);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [toasts, leaving, close]);

  return (
    <ToastContext.Provider value={show}>
      <div ref={stack} className="toasts">
        {shownOrder(toasts).map((toast) => (
          <ToastPill
            key={toast.id}
            toast={toast}
            leaving={leaving.has(toast.id)}
            onClose={() => close(toast)}
          />
        ))}
      </div>
      {children}
      {/* A live region, not role=status, after the page: its own status lines and live regions stay the first. */}
      <div aria-live="polite" aria-atomic="true" className="visually-hidden toast-live">
        {heard && <p key={heard.id}>{heard.action?.said ?? heard.text}</p>}
      </div>
    </ToastContext.Provider>
  );
}

/** Whether an Esc is another part's: an open dialog or popover, or a text field. */
function escTaken(target: EventTarget | null): boolean {
  if (document.querySelector('dialog[open]')) return true;
  try {
    if (document.querySelector(':popover-open')) return true;
  } catch {
    // A browser without popovers has none open.
  }
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable ||
      target.matches(
        'textarea, select, input:not([type="button"], [type="checkbox"], [type="radio"], [type="submit"], [type="reset"])',
      ))
  );
}

function ToastPill({
  toast,
  leaving,
  onClose,
}: {
  toast: Toast;
  leaving: boolean;
  onClose: () => void;
}) {
  const [paused, setPaused] = useState(false);
  // What is left of a done toast's time; the pointer over it pauses the clock.
  const left = useRef(doneTime(toast.text));

  useEffect(() => {
    if (stays(toast) || paused || leaving) return;
    const started = Date.now();
    const timer = setTimeout(onClose, left.current);
    return () => {
      clearTimeout(timer);
      left.current -= Date.now() - started;
    };
  }, [toast, paused, leaving, onClose]);

  const className = `toast is-${toast.kind}${leaving ? ' is-leaving' : ''}`;
  const { action } = toast;
  const textId = `toast-${toast.id}-text`;
  if (!stays(toast)) {
    // Read through the live region; the pill is for the eye.
    return (
      <div
        className={className}
        aria-hidden="true"
        onPointerEnter={() => setPaused(true)}
        onPointerLeave={() => setPaused(false)}
      >
        <span className="toast-mark" />
        <span className="toast-text">{toast.text}</span>
      </div>
    );
  }
  return (
    // An error's sentence is the alert; 닫기 stays out of what is read. A done one's is read through
    // the live region.
    <div id={`toast-${toast.id}`} className={className}>
      <span className="toast-mark" />
      {toast.kind === 'error' ? (
        <span id={textId} role="alert" className="toast-text">
          {toast.text}
        </span>
      ) : (
        <span id={textId} aria-hidden="true" className="toast-text">
          {toast.text}
        </span>
      )}
      {action?.href !== undefined && (
        <a
          className="toast-close toast-action"
          href={action.href}
          target="_blank"
          rel="noopener"
          aria-label={`${action.label} (새 탭)`}
          aria-describedby={textId}
          onClick={() => {
            if (!leaving) onClose();
          }}
        >
          <ExternalIcon />
          {action.label}
        </a>
      )}
      {action && action.href === undefined && (
        <button
          type="button"
          className="toast-close toast-action"
          aria-describedby={textId}
          onClick={() => {
            if (leaving) return;
            action.run?.();
            onClose();
          }}
        >
          <UndoIcon redo={action.redo} />
          {action.label}
        </button>
      )}
      <button type="button" className="toast-close" aria-describedby={textId} onClick={onClose}>
        닫기
      </button>
    </div>
  );
}
