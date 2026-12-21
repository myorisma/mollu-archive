import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchMyStudents, type MyStudent } from '../../api';
import { ownedMap } from '../../myStudents';
import { tableSaved } from '../mystudents/tableEdits';

export type Owned = ReadonlyMap<number, MyStudent>;

const NONE: Owned = new Map();

/**
 * The author's 내 학생 by student ID, for 내 학생으로 채우기 (direction.md 67.5), and [ask], which reads
 * it again for one press: 내 학생 may have been edited in another tab or window. [ask] gives null
 * while a press before it is still reading. The list is also read when the window is looked at
 * again, for the button of a list that was empty; a failed read keeps what was there.
 */
export function useOwned(): { owned: Owned; ask: () => Promise<Owned | null> } {
  const [owned, setOwned] = useState(NONE);
  /** The read that is out: a newer one ends it, so an older answer never wins. */
  const out = useRef<AbortController | null>(null);
  const asking = useRef(false);

  const read = useCallback(async () => {
    out.current?.abort();
    const controller = new AbortController();
    out.current = controller;
    await tableSaved();
    const list = await fetchMyStudents(controller.signal);
    const next = ownedMap(list.students);
    setOwned(next);
    return next;
  }, []);

  useEffect(() => {
    const look = () => {
      if (document.visibilityState === 'hidden' || asking.current) return;
      read().catch(() => {});
    };
    look();
    document.addEventListener('visibilitychange', look);
    return () => {
      document.removeEventListener('visibilitychange', look);
      out.current?.abort();
    };
  }, [read]);

  const ask = useCallback(async () => {
    if (asking.current) return null;
    asking.current = true;
    try {
      return await read();
    } finally {
      asking.current = false;
    }
  }, [read]);

  return { owned, ask };
}
