import type { ReactNode } from 'react';

/**
 * A form's submit button that is off without leaving the tab order: `aria-disabled`, not
 * `disabled`. A disabled button drops the focus, so a keyboard user would start again from the top
 * of the page after each try. The form's submit handler checks the same condition and does nothing
 * while the button is off.
 *
 * It is the screen's primary button: the sky start band when on, a straight dashed box when off
 * (docs/design/direction.md 4.4, 5.2). An off button needs a hint that says why, in `describedBy`.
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
  return (
    <button
      type="submit"
      className="primary-button"
      aria-disabled={!ready}
      aria-describedby={describedBy}
    >
      {children}
    </button>
  );
}
