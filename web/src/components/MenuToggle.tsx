import type { Ref } from 'react';

type Props = {
  ref?: Ref<HTMLButtonElement>;
  /** The id of the menu it folds. */
  controls: string;
  expanded: boolean;
  onToggle: () => void;
  /**
   * The new frame's top bar (31.3): the button opens a modal drawer with its own ×, so it keeps
   * its three lines while the drawer is open and only aria-expanded tells the state.
   */
  opensDrawer?: boolean;
};

/**
 * The narrow header's "메뉴" (docs/design/direction.md 5.1 "폰 헤더", 5.1a): shown below 64rem
 * only, it folds the menu (the sidebar's items and the account's) open under the header's first
 * line and closed again. The name is hidden text, so the picture says nothing: three lines closed,
 * an x open, on --mist. The same button for a visitor and while the account is still loading.
 */
export function MenuToggle({ ref, controls, expanded, onToggle, opensDrawer = false }: Props) {
  return (
    <button
      ref={ref}
      type="button"
      className="menu-toggle"
      aria-expanded={expanded}
      aria-controls={controls}
      onClick={onToggle}
    >
      <svg
        className="menu-toggle-icon"
        viewBox="0 0 16 16"
        width="16"
        height="16"
        aria-hidden="true"
        focusable="false"
      >
        <path
          d={expanded && !opensDrawer ? 'M3 3l10 10M13 3L3 13' : 'M2 3.5h12M2 8h12M2 12.5h12'}
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
      </svg>
      <span className="visually-hidden">메뉴</span>
    </button>
  );
}
