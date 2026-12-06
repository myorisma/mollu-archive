import type { ReactNode } from 'react';
import { useGameButton } from './GameButton';

/**
 * A form's submit button that is off without leaving the tab order: `aria-disabled`, not
 * `disabled`. A disabled button drops the focus, so a keyboard user would start again from the top
 * of the page after each try. The form's submit handler checks the same condition and does nothing
 * while the button is off.
 *
 * It is the screen's primary button: the small blue `ig-ok` of the game's button family, its
 * family's dashed plate when off (docs/design/direction.md 5.2 "In-game family as the primary"). An
 * off button needs a hint that says why, in `describedBy`.
 */
export function SubmitButton({
  ready,
  describedBy,
  children,
}: {
  ready: boolean;
  /** The id of a text that says what turns the button on. */
  describedBy: string;
  children: ReactNode;
}) {
  const look = useGameButton('ok', { small: true });
  return (
    <button
      type="submit"
      className={look.className}
      style={look.style}
      aria-disabled={!ready}
      aria-describedby={describedBy}
    >
      {children}
    </button>
  );
}
