import { TACTIC_LIMITS, textLength } from '../limits';

// Reading what a person types into the cover's and the cards' number fields (plan step 8, sections
// 4.2, 4.12-3; spec 6.5-8). Each gives the value to store, null for an empty field, or undefined
// when the text is not a value yet: the field then says so and the content keeps what it had.

/** A reference video's address: http or https, at most [TACTIC_LIMITS.VIDEO_URL] (spec 6.5-8). */
export function readVideoUrl(text: string): string | null | undefined {
  const trimmed = text.trim();
  if (trimmed === '') return null;
  if (textLength(trimmed) > TACTIC_LIMITS.VIDEO_URL) return undefined;
  try {
    const url = new URL(trimmed);
    return url.protocol === 'https:' || url.protocol === 'http:' ? trimmed : undefined;
  } catch {
    return undefined;
  }
}

/**
 * A free text field such as the score ("4006+") or the clear time (spec 6.5): null when nothing but
 * spaces is typed, else the text as typed. The save checks the length.
 */
export function freeText(text: string): string | null {
  return text.trim() === '' ? null : text;
}

/** A cost: 0 or more, at most three digits after the point (spec 6.5 numberOutOfRange). */
export function readCost(text: string): number | undefined {
  const trimmed = text.trim();
  if (!/^\d+(\.\d{1,3})?$/.test(trimmed)) return undefined;
  return Number(trimmed);
}

const TIME_REMAINING = /^\d{2}:[0-5]\d\.\d{3}$/;

/** The time remaining as the band writes it, "03:30.000" (spec 6.5 invalidTimeRemaining). */
export function readTimeRemaining(text: string): string | undefined {
  const trimmed = text.trim();
  return TIME_REMAINING.test(trimmed) ? trimmed : undefined;
}

/** The boss's health at the start: 0 or more, as typed ("3800", "2.5"), three decimals at most. */
export function readStartHp(text: string): number | null | undefined {
  const trimmed = text.trim().replaceAll(',', '');
  if (trimmed === '') return null;
  if (!/^\d+(\.\d{1,3})?$/.test(trimmed)) return undefined;
  return Number(trimmed);
}
