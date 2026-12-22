import type { ButtonHTMLAttributes, Ref } from 'react';

type Props = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'aria-label' | 'aria-expanded'> & {
  /** The accessible name, e.g. "미래시 도움말"; the "?" is drawn only. */
  label: string;
  /** Whether the help it opens is open: the plate turns blue. */
  expanded: boolean;
  /** m beside a title; s beside a small label (28px target, 44px under a 40rem window). */
  size?: 'm' | 's';
  ref?: Ref<HTMLButtonElement>;
};

/**
 * The shared help button (user decision 2026-12-22, direction A "버튼 판"): the site's white button
 * plate made small, slanted, with a bold "?", blue while its help is open. A 44px target that does
 * not grow the row it sits in; size s is smaller beside a small label. The caller keeps the open state and the help it opens.
 */
export function HelpButton({ label, expanded, size = 'm', className, ...rest }: Props) {
  const base = size === 's' ? 'help-button is-s' : 'help-button';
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
