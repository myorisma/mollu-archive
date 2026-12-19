import { type RefObject, useEffect, useState } from 'react';
import { useToast } from './Toast';

/** The 5.10b line when the browser refuses the clipboard. */
export const COPY_REFUSED = '복사하지 못했습니다. 길게 눌러 복사해 주세요.';

/**
 * The copy icon (direction.md 66.8), every copy action on the site: two sheets in a 32px quiet
 * square right after the value, named for what it copies ([label], also its title). Pressed, the
 * icon is a check for 2 s and the done toast says [done]; a refused clipboard selects the value in
 * [target] and says so. A place that answers in its own line (공유 설정's link, 5.10a) passes
 * [onCopy] instead, and no toast shows.
 */
export function CopyIconButton({
  value,
  label,
  done,
  target,
  onCopy,
}: {
  value: string;
  label: string;
  done?: string;
  /** The element that shows the value, selected when the clipboard is refused. */
  target: RefObject<HTMLElement | null>;
  /** Told whether the clipboard took the value, in place of the toasts. */
  onCopy?: (copied: boolean) => void;
}) {
  const toast = useToast();
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [copied]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      if (onCopy) onCopy(true);
      else if (done) toast(done);
    } catch {
      const element = target.current;
      if (element instanceof HTMLInputElement) {
        element.focus();
        element.select();
      } else if (element) {
        const range = document.createRange();
        range.selectNodeContents(element);
        const selection = window.getSelection();
        selection?.removeAllRanges();
        selection?.addRange(range);
      }
      if (onCopy) onCopy(false);
      else toast(COPY_REFUSED);
    }
  }

  return (
    <button
      type="button"
      className="copy-icon"
      aria-label={label}
      title={label}
      onClick={() => void copy()}
    >
      <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
        <path
          d={copied ? 'M3 8.5l3 3 7-7' : 'M5.5 5.5h7v8h-7z M3.5 10.5v-8h7'}
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </button>
  );
}
