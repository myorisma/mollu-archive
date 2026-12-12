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

/** Typed text made plain: full-width to ASCII (NFKC), "," as the decimal point, trimmed. */
function plain(text: string): string {
  return text.normalize('NFKC').replaceAll(',', '.').trim();
}

/** A cost: 0 or more, at most three digits after the point (spec 6.5 numberOutOfRange). */
export function readCost(text: string): number | undefined {
  const cleaned = plain(text);
  if (!/^\d+(\.\d{1,3})?$/.test(cleaned)) return undefined;
  return Number(cleaned);
}

const pad2 = (n: number) => String(n).padStart(2, '0');

/** "03:30.500" from minutes, seconds and the fraction's digits ("5", or none). */
function stored(minutes: number, seconds: number, fraction: string | undefined): string {
  return `${pad2(minutes)}:${pad2(seconds)}.${(fraction ?? '').padEnd(3, '0')}`;
}

type TimeReading = { value: string } | { problem: 'seconds' | 'unreadable' };

/** The time remaining read from loose text (design standard 48.1). */
function readTime(text: string): TimeReading {
  const unreadable = { problem: 'unreadable' } as const;
  let rest = plain(text)
    .replace(/\s*([분초])\s*/g, '$1')
    .replace(/\s+/g, ' ');
  const endsInSeconds = rest.endsWith('초');
  if (endsInSeconds) rest = rest.slice(0, -1);
  if (rest === '') return unreadable;

  let parts: RegExpMatchArray | null = null;
  let minutes: number;
  let seconds: number;
  if (rest.includes('분')) {
    // "3분", "3분30": the "초" is already dropped.
    parts = rest.match(/^(\d{1,2})분(?:(\d{1,2})(?:\.(\d{1,3}))?)?$/);
    if (!parts) return unreadable;
    [minutes, seconds] = [Number(parts[1]), Number(parts[2] ?? 0)];
    return seconds > 59 ? { problem: 'seconds' } : { value: stored(minutes, seconds, parts[3]) };
  }
  if (endsInSeconds) {
    // Total seconds: "90초", "130.5초"; the bound is 5999.999 seconds.
    parts = rest.match(/^(\d{1,4})(?:\.(\d{1,3}))?$/);
    if (!parts || Number(parts[1]) > 5999) return unreadable;
    const whole = Number(parts[1]);
    return { value: stored(Math.floor(whole / 60), whole % 60, parts[2]) };
  }
  const separated =
    rest.match(/^(\d{1,2})[: ](\d{1,2})(?:\.(\d{1,3}))?$/) ??
    rest.match(/^(\d{1,2})\.(\d{1,2})\.(\d{1,3})$/);
  let fraction: string | undefined;
  if (separated) {
    [minutes, seconds, fraction] = [Number(separated[1]), Number(separated[2]), separated[3]];
  } else {
    // Digits only, with at most one point: the last two digits are the seconds.
    parts = rest.match(/^(\d{1,4})(?:\.(\d{1,3}))?$/);
    if (!parts) return unreadable;
    const digits = parts[1];
    minutes = digits.length > 2 ? Number(digits.slice(0, -2)) : 0;
    seconds = Number(digits.slice(-2));
    fraction = parts[2];
  }
  if (seconds > 59) return { problem: 'seconds' };
  return { value: stored(minutes, seconds, fraction) };
}

/** The time remaining as the band writes it, "03:30.000" (spec 6.5 invalidTimeRemaining). */
export function readTimeRemaining(text: string): string | undefined {
  const reading = readTime(text);
  return 'value' in reading ? reading.value : undefined;
}

/** Why a time does not read: null when it reads or the field is empty (design standard 48.3). */
export function timeProblem(text: string): 'seconds' | 'unreadable' | null {
  if (text.trim() === '') return null;
  const reading = readTime(text);
  return 'problem' in reading ? reading.problem : null;
}

/** The boss's health at the start: 0 or more, as typed ("3800", "2.5"), three decimals at most. */
export function readStartHp(text: string): number | null | undefined {
  const trimmed = text.trim().replaceAll(',', '');
  if (trimmed === '') return null;
  if (!/^\d+(\.\d{1,3})?$/.test(trimmed)) return undefined;
  return Number(trimmed);
}
