import type { ReactNode } from 'react';
import { useGameButton } from './GameButton';

/**
 * A form's submit button. It stays on while a field is missing or wrong: the form's submit handler
 * moves the focus to that field, whose error is its description (direction.md 51.4). Only while the
 * form is sent is it off, `aria-disabled` (not `disabled`, which would drop the focus).
 *
 * It is the screen's primary button: the small blue `ig-ok` of the game's button family, its
 * family's dashed plate when off (docs/design/direction.md 5.2 "In-game family as the primary").
 */
export function SubmitButton({
  busy = false,
  describedBy,
  final = false,
  children,
}: {
  busy?: boolean;
  /** The page's final commit (direction.md 51.3): the yellow ig-final in place of the blue. */
  final?: boolean;
  /** The id of a text that says what the button needs and does. */
  describedBy: string;
  children: ReactNode;
}) {
  const look = useGameButton(final ? 'final' : 'ok', { small: true });
  return (
    <button
      type="submit"
      className={look.className}
      style={look.style}
      aria-disabled={busy || undefined}
      aria-describedby={describedBy}
    >
      {children}
    </button>
  );
}
