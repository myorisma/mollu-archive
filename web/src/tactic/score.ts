/** A whole number as written with no leading zero: the only score that gets separators. */
const PLAIN_NUMBER = /^[1-9][0-9]*$/;

/**
 * The score as a screen writes it (spec 6.5: free text, up to 30 characters; direction.md 5.10c
 * "Score format"), or null when there is none. One formatter for the board card, the read screen
 * head and My tactics.
 *
 * A score of digits alone with no leading zero gets a "," every three digits, counted from the
 * right ("39528000" → "39,528,000"). It is done on the string, never through a number, since 30
 * digits do not fit one. Anything else ("4006+", "0123", "약 3천만") is shown as written.
 */
export function shownScore(score: string | null | undefined): string | null {
  const written = score?.trim() ?? '';
  if (written === '') return null;
  if (!PLAIN_NUMBER.test(written)) return written;
  return written.replace(/\B(?=(\d{3})+$)/g, ',');
}
