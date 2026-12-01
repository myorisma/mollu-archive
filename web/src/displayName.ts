import type { Me } from './api';

/** The same limit as the server's `DisplayName.MAX_LENGTH`, in code points. */
export const DISPLAY_NAME_MAX_LENGTH = 16;

/**
 * How the screen shows a member: the nickname and the in-game word for the player (decision 3 of
 * the step 5 plan). The one place that adds it; it is never sent or stored.
 */
export function teacherName(me: Pick<Me, 'displayName'>): string {
  return `${me.displayName} 선생님`;
}

/**
 * The length the server counts: white space at both ends dropped, NFC, then code points (an emoji
 * of one code point is 1). The server decides the rest of the rule (spec 6.2): hidden characters,
 * reserved names. The screen only keeps a name of the wrong length from being sent.
 */
export function displayNameLength(raw: string): number {
  return [...raw.trim().normalize('NFC')].length;
}

export function hasDisplayNameLength(raw: string): boolean {
  const length = displayNameLength(raw);
  return length >= 1 && length <= DISPLAY_NAME_MAX_LENGTH;
}
