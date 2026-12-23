import { type ReactNode, useEffect, useId, useRef, useState } from 'react';
import { HelpButton } from './HelpButton';

type Open = 'hover' | 'press' | null;

/**
 * An inline "?" (direction.md 70, kind inline) and the bubble it opens, as the 미래시 title's
 * toggletip: the mouse's hover opens and leaving closes a hover-open; a click, Enter or Space
 * toggles; Esc and a press outside close it; focus alone opens nothing. The bubble (`role="note"`)
 * sits under the row: the row around it is the positioned box (`.has-help`).
 */
export function InlineHelp({
  label,
  lines,
  example,
  more,
}: {
  /** The visible label's words: the button is "{label} 도움말". */
  label: string;
  lines: readonly string[];
  example: string;
  /** A link at the bubble's end, such as the guide's "자세히 보기" (72.5). */
  more?: ReactNode;
}) {
  const [open, setOpen] = useState<Open>(null);
  const button = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLSpanElement>(null);
  const id = useId();

  useEffect(() => {
    if (!open) return;
    function onKey(event: KeyboardEvent) {
      if (event.key !== 'Escape') return;
      setOpen(null);
      button.current?.focus();
    }
    function onPress(event: PointerEvent) {
      if (!box.current?.contains(event.target as Node)) setOpen(null);
    }
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onPress);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onPress);
    };
  }, [open]);

  return (
    <span
      ref={box}
      className="inline-help"
      onPointerLeave={(event) => {
        if (event.pointerType === 'mouse' && open === 'hover') setOpen(null);
      }}
    >
      <HelpButton
        ref={button}
        kind="inline"
        label={`${label} 도움말`}
        expanded={open !== null}
        aria-controls={id}
        onPointerEnter={(event) => {
          if (event.pointerType === 'mouse' && !open) setOpen('hover');
        }}
        onClick={() => setOpen(open === null || open === 'hover' ? 'press' : null)}
      />
      {open && (
        <span id={id} role="note" className="inline-help-bubble">
          {lines.map((line) => (
            <span key={line} className="inline-help-line">
              {line}
            </span>
          ))}
          <span className="inline-help-example">{example}</span>
          {more}
        </span>
      )}
    </span>
  );
}
