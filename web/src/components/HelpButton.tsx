import type { ButtonHTMLAttributes, Ref } from 'react';

type Props = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'aria-label' | 'aria-expanded'> & {
  /** `page`: the button plate beside the page's h1; `inline`: the thin circle inside the content. */
  kind: 'page' | 'inline';
  /** The accessible name, "{화면 or label} 도움말"; the "?" is drawn only. */
  label: string;
  /** Whether the help it opens is open: the plate turns blue, the circle --link. */
  expanded: boolean;
  ref?: Ref<HTMLButtonElement>;
};

/**
 * The shared help button (direction.md 70). Page help: the site's white button plate made small,
 * slanted, a bold "?", blue while its help is open; a 44px target. Inline help: a 20px outlined
 * circle, a 28px target (44px under a 40rem window). Neither grows the row it sits in. The caller
 * keeps the open state and the help it opens.
 */
export function HelpButton({ kind, label, expanded, className, ...rest }: Props) {
  const base = kind === 'inline' ? 'help-button is-inline' : 'help-button';
  return (
    <button
      type="button"
      {...rest}
      className={className ? `${base} ${className}` : base}
      aria-label={label}
      aria-expanded={expanded}
    >
      <span className="help-button-face" aria-hidden="true">
        ?
      </span>
    </button>
  );
}
