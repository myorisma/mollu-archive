/**
 * The read screen's "이름 보기" (spec 4.1, direction.md 4.2): shown by default, and the browser
 * remembers a person who turns the names off, the way theme.ts remembers dark.
 */

/** The localStorage key. It holds NAMES_HIDDEN, or nothing: no stored value is shown. */
export const NAMES_STORAGE_KEY = 'mollu-archive.names';
export const NAMES_HIDDEN = 'hidden';

function storage(): Storage | null {
  try {
    return window.localStorage ?? null;
  } catch {
    return null;
  }
}

/** Whether the names are shown: yes when nothing is stored or storage cannot be read. */
export function storedNamesShown(): boolean {
  try {
    return storage()?.getItem(NAMES_STORAGE_KEY) !== NAMES_HIDDEN;
  } catch {
    return true;
  }
}

/** Remembers [shown]: hidden is stored, shown removes the value. Storage that throws is left. */
export function storeNamesShown(shown: boolean): void {
  try {
    const store = storage();
    if (shown) store?.removeItem(NAMES_STORAGE_KEY);
    else store?.setItem(NAMES_STORAGE_KEY, NAMES_HIDDEN);
  } catch {
    // Not remembered; the screen keeps the choice until it is left.
  }
}
