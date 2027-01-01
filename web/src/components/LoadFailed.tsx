import { useLayoutEffect, useRef } from 'react';

/**
 * The load error panel with its 다시 불러오기 (rules §12). The caller keeps it while the request
 * runs again, so a second failure leaves the focus on the button. When the panel goes with the
 * focus on it, the focus moves to [after], not to the body.
 */
export function LoadFailed({
  message,
  retrying,
  onRetry,
  after,
}: {
  message: string;
  retrying: boolean;
  onRetry: () => void;
  after: () => HTMLElement | null;
}) {
  const button = useRef<HTMLButtonElement>(null);
  const target = useRef(after);
  target.current = after;
  useLayoutEffect(() => {
    const pressed = button.current;
    return () => {
      if (document.activeElement !== pressed) return;
      // After the answer is drawn; a screen that takes the focus itself (the draft notice) wins.
      setTimeout(() => {
        if (document.activeElement === document.body) target.current()?.focus();
      });
    };
  }, []);
  return (
    <div className="list-failed">
      <p role="alert" className="error">
        {message}
      </p>
      <p>
        <button
          ref={button}
          type="button"
          className="text-action"
          aria-disabled={retrying || undefined}
          onClick={(event) => {
            // WebKit gives a pressed button no focus, and what happens to it next depends on it.
            event.currentTarget.focus();
            if (!retrying) onRetry();
          }}
        >
          {retrying ? '불러오는 중' : '다시 불러오기'}
        </button>
      </p>
    </div>
  );
}
