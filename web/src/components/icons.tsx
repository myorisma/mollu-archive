// The small line pictures before the words of a tool button (14px) and of the read screen's like
// (16px, filled when on), in the text's color (direction.md 5.8 "Tool buttons", 5.10).

const LINE = {
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.5,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
} as const;

/**
 * The popup button's picture (direction.md 5.2 "Popup button"): two windows, 20 by 20, stroke 1.8,
 * the front one with a filled title bar. Its inside takes the plate's color (--popup-fill), so it
 * covers the back window.
 */
export function PopupWindowIcon({ className = 'popup-icon' }: { className?: string }) {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true" className={className}>
      <rect
        x="6.5"
        y="2.5"
        width="11"
        height="9"
        rx="1.8"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
      />
      <rect
        x="2.5"
        y="7.5"
        width="11"
        height="10"
        rx="1.8"
        className="popup-icon-front"
        stroke="currentColor"
        strokeWidth="1.8"
      />
      <path
        d="M2.5 9.3a1.8 1.8 0 0 1 1.8-1.8h7.4a1.8 1.8 0 0 1 1.8 1.8v1.7h-11z"
        fill="currentColor"
      />
    </svg>
  );
}

/** The up arrow out of a tray before "공유". */
export function ShareIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true" className="tool-icon">
      <path d="M8 10V2.5 M5 5.5l3-3 3 3 M3 9v4.5h10V9" {...LINE} />
    </svg>
  );
}

/** A pencil before the read screen's "편집". */
export function PencilIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true" className="tool-icon">
      <path d="M10.5 2.5l3 3-8 8h-3v-3z M9 4l3 3" {...LINE} />
    </svg>
  );
}

/** The filled play triangle before "참고 영상" on the read screen head (direction.md 5.10c). */
export function PlayIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true" className="tool-icon">
      <path d="M4 2.5v11l9-5.5Z" fill="currentColor" />
    </svg>
  );
}

/** Two rounded squares before the read screen's "복제해서 쓰기" (direction.md 29.7). */
export function ForkIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true" className="tool-icon">
      <rect x="5.5" y="5.5" width="8" height="8" rx="1.5" {...LINE} />
      <path d="M10.5 3.5V3a.9.9 0 0 0-1-1H3a1 1 0 0 0-1 1v6.5a1 1 0 0 0 1 1h.5" {...LINE} />
    </svg>
  );
}

/** A flag on its pole before the read screen's "신고" (direction.md 59.1). */
export function FlagIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true" className="tool-icon">
      <path d="M3.5 14V2.5 M3.5 3h8.5l-2 3 2 3H3.5" {...LINE} />
    </svg>
  );
}

/** The copy icon's picture (direction.md 66.8): two sheets, a check for a while once [done]. */
export function CopyIcon({ done }: { done: boolean }) {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 16 16"
      aria-hidden="true"
      className={done ? 'copy-check' : undefined}
    >
      <path d={done ? 'M3 8.5l3.5 3.5 6.5-7.5' : 'M5.5 5.5h7v8h-7z M3.5 10.5v-8h7'} {...LINE} />
    </svg>
  );
}

/** The heart, filled when [on]. */
export function HeartIcon({ on }: { on: boolean }) {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" className="react-icon">
      <path
        d="M8 13.5S2 10 2 6a3 3 0 0 1 6-1 3 3 0 0 1 6 1c0 4-6 7.5-6 7.5Z"
        {...LINE}
        fill={on ? 'currentColor' : 'none'}
      />
    </svg>
  );
}

/**
 * The external-link icon before a link's words (direction.md 51.2b): a square open at its top right
 * with an arrow leaving it, at the text's size (1em) and in its colour.
 */
export function ExternalIcon() {
  return (
    <svg className="external-icon" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <path
        d="M7 2.75H4a1.25 1.25 0 0 0-1.25 1.25v8A1.25 1.25 0 0 0 4 13.25h8A1.25 1.25 0 0 0 13.25 12V9M9.5 2.75h3.75V6.5M13.25 2.75 7.75 8.25"
        {...LINE}
      />
    </svg>
  );
}
