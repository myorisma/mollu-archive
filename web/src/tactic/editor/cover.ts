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

/** The largest integer JavaScript holds exactly, the score's upper bound (spec 6.2). */
const MAX_SCORE = Number.MAX_SAFE_INTEGER;

/** A score: digits, with or without the commas of "41,235,120". */
export function readScore(text: string): number | null | undefined {
  const digits = text.trim().replaceAll(',', '');
  if (digits === '') return null;
  if (!/^\d+$/.test(digits)) return undefined;
  const value = Number(digits);
  return value <= MAX_SCORE ? value : undefined;
}

const CLEAR_TIME = /^(\d{1,3}):([0-5]\d)\.(\d{3})$/;

/** A clear time as "mm:ss.SSS" (the read screen's form), in milliseconds. */
export function readClearTime(text: string): number | null | undefined {
  const trimmed = text.trim();
  if (trimmed === '') return null;
  const match = CLEAR_TIME.exec(trimmed);
  if (!match) return undefined;
  return Number(match[1]) * 60_000 + Number(match[2]) * 1000 + Number(match[3]);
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
