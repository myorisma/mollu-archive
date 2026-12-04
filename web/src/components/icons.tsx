// The small line pictures before the words of a tool button (14px) and of the read screen's like
// and bookmark (16px, filled when on), in the text's color (direction.md 5.8 "Tool buttons", 5.10).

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
export function PopupWindowIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true" className="popup-icon">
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

/** The play triangle before "여기서 재생". */
export function PlayIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true" className="tool-icon">
      <path d="M5 3.5v9l7-4.5Z" {...LINE} />
    </svg>
  );
}

/** Two sheets before "링크 복사". */
export function CopyIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true" className="tool-icon">
      <path d="M5.5 5.5h7v8h-7z M3.5 10.5v-8h7" {...LINE} />
    </svg>
  );
}

/** The bookmark, filled when [on]. */
export function BookmarkIcon({ on }: { on: boolean }) {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" className="react-icon">
      <path d="M4 2.5h8v11L8 10.5l-4 3Z" {...LINE} fill={on ? 'currentColor' : 'none'} />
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
