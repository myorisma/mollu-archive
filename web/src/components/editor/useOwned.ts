import { useEffect, useState } from 'react';
import { fetchMyStudents, type MyStudent } from '../../api';
import { ownedMap } from '../../myStudents';
import { tableSaved } from '../mystudents/tableEdits';

const NONE: ReadonlyMap<number, MyStudent> = new Map();

/**
 * The author's 내 학생 by student ID, for 내 학생으로 채우기 (direction.md 67.5). Read again when the
 * window is looked at again: 내 학생 may have been edited in another tab. Empty until it is read; a
 * failed read keeps what was there, and the button of an empty list is not drawn.
 */
export function useOwned(): ReadonlyMap<number, MyStudent> {
  const [owned, setOwned] = useState(NONE);
  useEffect(() => {
    const controller = new AbortController();
    const read = () => {
      if (document.visibilityState === 'hidden') return;
      tableSaved()
        .then(() => fetchMyStudents(controller.signal))
        .then((list) => setOwned(ownedMap(list.students)))
        .catch(() => {});
    };
    read();
    document.addEventListener('visibilitychange', read);
    return () => {
      document.removeEventListener('visibilitychange', read);
      controller.abort();
    };
  }, []);
  return owned;
}
