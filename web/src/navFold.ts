import { useSyncExternalStore } from 'react';

/*
 * Which named groups of the 3안 menu this device keeps folded (docs/design/direction.md 31.1
 * "Groups fold"): every group is open on the first visit, and a group the person folds stays
 * folded on that device, not per account. With storage blocked the choice lasts for the page.
 * The group holding the current page is shown open whatever is stored (SiteFrame.tsx); what is
 * stored for it still holds on the pages outside it.
 * The sidebar's copy and the narrow menu's read the same state.
 */

/** The localStorage key: a JSON list of folded group ids. Nothing stored is "all open". */
export const NAV_FOLD_STORAGE_KEY = 'mollu-archive.nav-folded';

function storage(): Storage | null {
  try {
    return window.localStorage ?? null;
  } catch {
    return null;
  }
}

/** The ids stored, or none when nothing (or nothing readable) is stored. */
export function readStoredFolds(): string[] {
  try {
    const raw = storage()?.getItem(NAV_FOLD_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((id) => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

function store(ids: readonly string[]): void {
  try {
    const place = storage();
    if (ids.length === 0) place?.removeItem(NAV_FOLD_STORAGE_KEY);
    else place?.setItem(NAV_FOLD_STORAGE_KEY, JSON.stringify(ids));
  } catch {
    // Not remembered: the page keeps the folds until it is left.
  }
}

let folded: readonly string[] | null = null;
const listeners = new Set<() => void>();

function current(): readonly string[] {
  folded ??= readStoredFolds();
  return folded;
}

/** Folds [id] if it is open, opens it if it is folded, and remembers the result. */
export function toggleFold(id: string): void {
  const now = current();
  folded = now.includes(id) ? now.filter((other) => other !== id) : [...now, id];
  store(folded);
  for (const listener of listeners) listener();
}

/** Forgets what this page read, so the next read is the stored state again (tests). */
export function resetFoldsForTest(): void {
  folded = null;
  for (const listener of listeners) listener();
}

/** The folded group ids of this device. */
export function useFoldedGroups(): readonly string[] {
  return useSyncExternalStore((listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }, current);
}
