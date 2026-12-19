import { useEffect, useState } from 'react';
import { CopyIcon } from './icons';
import { useToast } from './Toast';

/** What a copy says when the clipboard is refused (direction.md 5.10b, 66.8). */
export const COPY_FAILED = '복사하지 못했습니다. 길게 눌러 복사해 주세요.';

/**
 * The copy icon (direction.md 66.8), right after the value it copies; [label] says what it copies.
 * [copy] resolves true once the value is on the clipboard: the icon is a check for 2 seconds.
 */
export function CopyButton({ label, copy }: { label: string; copy: () => Promise<boolean> }) {
  // Counts the copies, so each one starts the 2 seconds again; 0: the sheets.
  const [done, setDone] = useState(0);

  useEffect(() => {
    if (done === 0) return;
    const timer = setTimeout(() => setDone(0), 2000);
    return () => clearTimeout(timer);
  }, [done]);

  return (
    <button
      type="button"
      className="copy-button"
      aria-label={label}
      title={label}
      onClick={async () => {
        if (await copy()) setDone((count) => count + 1);
      }}
    >
      <span className="copy-face">
        <CopyIcon done={done > 0} />
      </span>
    </button>
  );
}

/**
 * A [CopyButton]'s copy for a value shown in [shown]: a done toast saying [done], or the value
 * selected for the person to copy and the 5.10b error toast. Resolves whether it went.
 */
export function useCopyText(): (
  value: string,
  shown: HTMLElement | null,
  done: string,
) => Promise<boolean> {
  const toast = useToast();
  return async (value, shown, done) => {
    try {
      if (!navigator.clipboard) throw new Error('no clipboard');
      await navigator.clipboard.writeText(value);
      toast('done', done);
      return true;
    } catch {
      const selection = window.getSelection();
      if (shown && selection) selection.selectAllChildren(shown);
      toast('error', COPY_FAILED);
      return false;
    }
  };
}
