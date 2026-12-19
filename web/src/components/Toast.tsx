import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';

type Kind = 'done' | 'error';
/** [trigger]: what had the focus as it was raised (the copy that failed), for 닫기 to give it back. */
type Toast = { id: number; kind: Kind; text: string; trigger?: HTMLElement | null };

/** Shows a toast: a done one goes by itself, an error one stays until 닫기 (direction.md 65.4). */
export type ShowToast = (kind: Kind, text: string) => void;

const ToastContext = createContext<ShowToast | null>(null);

/** The toasts of the site frame (direction.md 65.4); only inside a [ToastProvider]. */
export function useToast(): ShowToast {
  const show = useContext(ToastContext);
  if (show === null) throw new Error('useToast outside ToastProvider');
  return show;
}

/** A done toast stays 4 s, 1 s more for every 20 characters over 20, at most 6 s (65.4). */
export function doneTime(text: string): number {
  return Math.min(6000, 4000 + Math.floor(Math.max(0, text.length - 20) / 20) * 1000);
}

/**
 * The stack after [added] (65.4 "Stacking"): the same text again replaces the one showing; past
 * two, the oldest done toast goes (an error stays), so with two errors up a done one is a third.
 */
export function stacked(list: readonly Toast[], added: Toast): Toast[] {
  const next = [...list.filter((toast) => toast.text !== added.text), added];
  while (next.length > 2) {
    const oldest = next.findIndex((toast) => toast.kind === 'done' && toast !== added);
    if (oldest < 0) break;
    next.splice(oldest, 1);
  }
  return next;
}

/**
 * The drawn order (65.4): newest on top, except that a done toast added while two toasts stay
 * (only errors stay) shows under them.
 */
export function shownOrder(list: readonly Toast[]): Toast[] {
  const newestFirst = list.toReversed();
  if (newestFirst.filter((toast) => toast.kind !== 'done').length < 2) return newestFirst;
  return [
    ...newestFirst.filter((toast) => toast.kind !== 'done'),
    ...newestFirst.filter((toast) => toast.kind === 'done'),
  ];
}

/**
 * The toasts (알림, direction.md 65.4): the result of a save or change, at the top of the content
 * area, newest on top. The stack comes first in the content's tab order. Done toasts are read
 * through one live region that is always in the page; an error toast is an alert with 닫기.
 */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [leaving, setLeaving] = useState<ReadonlySet<number>>(new Set());
  const nextId = useRef(0);
  // The done toast the live region reads, and one waiting for every open modal to close: outside
  // a modal the page is inert, so a line written there is not heard (65.7).
  const [heard, setHeard] = useState<Toast | null>(null);
  const [waiting, setWaiting] = useState<Toast | null>(null);

  const show = useCallback<ShowToast>((kind, text) => {
    nextId.current += 1;
    const focused = document.activeElement;
    const trigger = focused instanceof HTMLElement && focused !== document.body ? focused : null;
    const added = { id: nextId.current, kind, text, trigger };
    setToasts((list) => stacked(list, added));
    if (kind === 'done') setWaiting(added);
  }, []);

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

  // 닫기 with the focus in the stack gives it back to what raised the toast (59.1), or to the
  // page's heading when that is gone or was nothing; never the body.
  const close = useCallback((id: number, trigger?: HTMLElement | null) => {
    if (stack.current?.contains(document.activeElement)) {
      let back = trigger?.isConnected ? trigger : null;
      if (back === null) {
        back = document.querySelector<HTMLElement>('main h1');
        if (back !== null && !back.hasAttribute('tabindex')) back.tabIndex = -1;
      }
      back?.focus();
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

  return (
    <ToastContext.Provider value={show}>
      <div ref={stack} className="toasts">
        {shownOrder(toasts).map((toast) => (
          <ToastPill
            key={toast.id}
            toast={toast}
            leaving={leaving.has(toast.id)}
            onClose={() => close(toast.id, toast.trigger)}
          />
        ))}
      </div>
      {children}
      {/* A live region, not role=status, after the page: its own status lines and live regions stay the first. */}
      <div aria-live="polite" aria-atomic="true" className="visually-hidden toast-live">
        {heard && <p key={heard.id}>{heard.text}</p>}
      </div>
    </ToastContext.Provider>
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
    if (toast.kind !== 'done' || paused || leaving) return;
    const started = Date.now();
    const timer = setTimeout(onClose, left.current);
    return () => {
      clearTimeout(timer);
      left.current -= Date.now() - started;
    };
  }, [toast.kind, paused, leaving, onClose]);

  const className = `toast is-${toast.kind}${leaving ? ' is-leaving' : ''}`;
  if (toast.kind === 'done') {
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
    // The sentence is the alert; 닫기 stays out of what is read.
    <div className={className}>
      <span className="toast-mark" />
      <span role="alert" className="toast-text">
        {toast.text}
      </span>
      <button type="button" className="toast-close" onClick={onClose}>
        닫기
      </button>
    </div>
  );
}
