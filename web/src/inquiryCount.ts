import { useEffect, useState } from 'react';
import { fetchInquiryCount } from './api';

const listeners = new Set<() => void>();

/** After the admin handles one: every count on the screen asks again (the menu's badge drops). */
export function inquiriesChanged(): void {
  for (const listener of listeners) listener();
}

/**
 * The count of 접수 inquiries (direction.md 66.6), for the admin's menu badge and tab: null until
 * known, and when [enabled] is false (anyone but the admin). Asked again when [key] changes (the
 * page, so a new inquiry shows on the next screen) and after [inquiriesChanged].
 */
export function useInquiryCount(enabled = true, key?: string): number | null {
  const [count, setCount] = useState<number | null>(null);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    const listener = () => setVersion((now) => now + 1);
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);
  // [key] and [version] only ask again.
  // biome-ignore lint/correctness/useExhaustiveDependencies: see above
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    fetchInquiryCount(controller.signal)
      .then(setCount)
      .catch(() => {
        // The badge is a hint: without it the menu still works.
      });
    return () => controller.abort();
  }, [enabled, key, version]);
  return enabled ? count : null;
}
