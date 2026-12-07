import type { Ref } from 'react';

type Props = {
  ref?: Ref<HTMLButtonElement>;
  /** The id of the drawer it opens. */
  controls: string;
  expanded: boolean;
  onToggle: () => void;
};

/**
 * The top bar's "메뉴" (docs/design/direction.md 31.3): shown below 64rem only, it opens the
 * drawer. The name is hidden text, so the picture says nothing: three lines, also while the drawer
 * is open (then the drawer's own × is the one to close it, and aria-expanded tells the state). The
 * same button for a visitor and while the account is still loading.
 */
export function MenuToggle({ ref, controls, expanded, onToggle }: Props) {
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
          d="M2 3.5h12M2 8h12M2 12.5h12"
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
