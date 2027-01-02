import { useLayoutEffect, useRef, useState } from 'react';
import { useLocation, useNavigationType } from 'react-router';

/** The window's scroll place per history entry (the router's location key), for this page load. */
const places = new Map<string, number>();

const scrollOf = (state: unknown) => (state as { scrollOf?: string } | null)?.scrollOf;

/**
 * Back to a page comes back to its scroll place (direction.md 68.1: Back from a student detail
 * finds 학생부 where it was). The page loads its data after it is drawn, so the browser's own
 * restoring finds it too short; this keeps the place of each entry while the page is shown and
 * scrolls there again once [ready] (the data is drawn), on Back or Forward, and on a link that
 * names an earlier entry's key in its state as `scrollOf` (the detail's "‹ 학생부"). Other pages and
 * other moves are left as they are. Says whether it puts a place back, so the page can keep its
 * arrival focus from scrolling to the top.
 */
export function useScrollPlace(ready: boolean): boolean {
  const location = useLocation();
  const key = useRef(location.key);
  key.current = location.key;
  // Read once, before this page writes anything under the entry.
  const from = useNavigationType() === 'POP' ? location.key : scrollOf(location.state);
  const target = useRef(places.get(from ?? ''));
  const restored = useRef(false);

  // Each entry the page is shown under (a filter replaces it) keeps the place from its start.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the entry's key is read through [key]
  useLayoutEffect(() => {
    if (!ready) return;
    if (!restored.current) {
      restored.current = true;
      if (target.current !== undefined) window.scrollTo(0, target.current);
    }
    const keep = () => places.set(key.current, window.scrollY);
    keep();
    window.addEventListener('scroll', keep, { passive: true });
    return () => window.removeEventListener('scroll', keep);
  }, [ready, location.key]);
  return target.current !== undefined;
}

/** Other state of each entry the page wants back with its scroll place: its folds. */
const kept = new Map<string, unknown>();

/**
 * A state of the page kept per history entry, as [useScrollPlace] keeps the scroll place: back to
 * an entry (Back, or a link that names it in `scrollOf`) starts from the value it had there, so a
 * fold open above the list is open again before the scroll place is put back. Each [name] is its
 * own value.
 */
export function useEntryState<T>(name: string, initial: T): [T, (value: T) => void] {
  const location = useLocation();
  const from = useNavigationType() === 'POP' ? location.key : scrollOf(location.state);
  const [value, setValue] = useState<T>(() => {
    const id = `${name} ${from ?? ''}`;
    return kept.has(id) ? (kept.get(id) as T) : initial;
  });
  useLayoutEffect(() => {
    kept.set(`${name} ${location.key}`, value);
  }, [name, location.key, value]);
  return [value, setValue];
}

/** Tests only: every test starts on a router entry of the same key. */
export const forgetEntryState = () => kept.clear();
