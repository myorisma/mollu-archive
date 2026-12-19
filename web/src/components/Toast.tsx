import {
  createContext,
  type ReactNode,
  use,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';

type Shown = { id: number; text: string };

/** Shows a done toast; outside a [ToastProvider] nothing shows. */
export type ShowToast = (text: string) => void;

const ToastContext = createContext<ShowToast>(() => {});

/** How long a done toast stays (direction.md 65.4): 4 s, 1 s more per 20 letters over 20, at most 6 s. */
export function toastTime(text: string): number {
  const extra = Math.ceil(Math.max(0, [...text].length - 20) / 20);
  return Math.min(4000 + extra * 1000, 6000);
}

/**
 * The done toasts (알림, direction.md 65.4): small notices at the top of the content area for the
 * result of an action, gone by themselves, the timer held while the pointer or the focus is on one.
 * At most two, newest on top; the same text again replaces the one showing. They are read from one
 * live region that is always in the page, and never take the focus. The error and action toasts of
 * 65.4 come with their first user.
 */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Shown[]>([]);
  const next = useRef(0);
  const show = useCallback<ShowToast>((text) => {
    next.current += 1;
    const id = next.current;
    setToasts((now) => [{ id, text }, ...now.filter((each) => each.text !== text)].slice(0, 2));
  }, []);
  const close = useCallback(
    (id: number) => setToasts((now) => now.filter((each) => each.id !== id)),
    [],
  );
  return (
    <ToastContext value={show}>
      {children}
      <div className="toasts">
        <p className="visually-hidden" role="status" aria-live="polite">
          {toasts[0]?.text}
        </p>
        {toasts.map((each) => (
          <Toast key={each.id} toast={each} onClose={close} />
        ))}
      </div>
    </ToastContext>
  );
}

function Toast({ toast, onClose }: { toast: Shown; onClose: (id: number) => void }) {
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (held) return;
    const timer = setTimeout(() => onClose(toast.id), toastTime(toast.text));
    return () => clearTimeout(timer);
  }, [toast, held, onClose]);
  return (
    // The text is read from the live region above, once; hovering only holds the timer.
    <div
      className="toast"
      aria-hidden="true"
      onPointerEnter={() => setHeld(true)}
      onPointerLeave={() => setHeld(false)}
    >
      <span className="toast-mark" />
      <span className="toast-text">{toast.text}</span>
    </div>
  );
}

/** Shows a done toast through the [ToastProvider] above. */
export function useToast(): ShowToast {
  return use(ToastContext);
}
