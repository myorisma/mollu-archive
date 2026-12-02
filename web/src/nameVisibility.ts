/**
 * The read screen's "이름 보기" (spec 4.1, direction.md 4.2): off by default, so a tactic followed in
 * a hurry shows the fewest letters (2026-11-30), and the browser remembers the choice either way,
 * the way theme.ts remembers dark. A person who saw the names only because nothing was stored sees
 * them off now; no value is moved over.
 */

/** The localStorage key. It holds NAMES_SHOWN or NAMES_HIDDEN; anything else is off. */
export const NAMES_STORAGE_KEY = 'mollu-archive.names';
export const NAMES_SHOWN = 'shown';
export const NAMES_HIDDEN = 'hidden';

function storage(): Storage | null {
  try {
    return window.localStorage ?? null;
  } catch {
    return null;
  }
}

/** Whether the names are shown: only when "shown" is stored. Storage that throws is off. */
export function storedNamesShown(): boolean {
  try {
    return storage()?.getItem(NAMES_STORAGE_KEY) === NAMES_SHOWN;
  } catch {
    return false;
  }
}

/** Remembers [shown] as "shown" or "hidden". Storage that throws is left. */
export function storeNamesShown(shown: boolean): void {
  try {
    storage()?.setItem(NAMES_STORAGE_KEY, shown ? NAMES_SHOWN : NAMES_HIDDEN);
  } catch {
    // Not remembered; the screen keeps the choice until it is left.
  }
}
