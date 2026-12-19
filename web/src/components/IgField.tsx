import type { InputHTMLAttributes, MouseEvent, ReactNode, Ref } from 'react';

/**
 * The site's single-line text field `ig-field` (direction.md 51.2a): the input on the leaned white
 * `ig-sub` plate. The plate is the wrapper's `::before`, so the text and the caret stay upright; it
 * draws the hover, focus, error (`aria-invalid`) and read-only looks of the input inside. The label,
 * hint and error lines stay the caller's (51.2). The search kind ([search]) puts the magnifier
 * first and, while the field has a value and [onClear] is given, a 지우기 × at its end that empties
 * it and keeps the focus. [end] sits inside the plate's end (the inline edit's 저장).
 */
export function IgField({
  ref,
  type = 'text',
  search = false,
  className,
  onClear,
  end,
  ...input
}: Omit<InputHTMLAttributes<HTMLInputElement>, 'className'> & {
  ref?: Ref<HTMLInputElement>;
  /** Added to the plate (`ig-field`), for a width in a row. */
  className?: string;
  /**
   * The search kind. The input stays `type="text"`: Chromium's `type="search"` takes the first
   * Escape to empty the field, where a picker's Escape closes the window (5.8).
   */
  search?: boolean;
  onClear?: () => void;
  end?: ReactNode;
}) {
  const filled = input.value !== undefined && String(input.value) !== '';

  function clear(event: MouseEvent<HTMLButtonElement>) {
    onClear?.();
    event.currentTarget.parentElement?.querySelector('input')?.focus();
  }

  return (
    <span className={className ? `ig-field ${className}` : 'ig-field'}>
      {search && <MagnifierIcon />}
      <input ref={ref} type={type} className="ig-field-input" {...input} />
      {search && filled && onClear && (
        <button type="button" className="ig-field-clear" aria-label="지우기" onClick={clear}>
          <span className="ig-field-clear-face" aria-hidden="true">
            ×
          </span>
        </button>
      )}
      {end}
    </span>
  );
}

/** The site magnifier line icon (direction.md 67.1): 16px grid, 1.5px stroke. */
function MagnifierIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 16 16"
      aria-hidden="true"
      className="ig-field-icon"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
    >
      <circle cx="7" cy="7" r="4.75" />
      <path d="M10.5 10.5 14 14" />
    </svg>
  );
}
