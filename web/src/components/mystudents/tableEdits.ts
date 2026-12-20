import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAccount } from '../../account';
import { type MyStudent, type MyStudents, type Student, saveMyStudents } from '../../api';
import { errorMessage } from '../../errorMessages';
import {
  type FormProblems,
  formChanged,
  keptProblems,
  ownedMap,
  readForm,
  type SpecForm,
} from '../../myStudents';
import { useToast } from '../Toast';

/** How long after focus leaves a changed row the changed rows are saved (67.2). */
export const ROW_SAVE_DELAY_MS = 1500;

// The last run of saves, which may outlive the screen that started it.
let lastRun: Promise<void> = Promise.resolve();

/** Resolves once no table save is out: the list asked for before that may still hold old values. */
export const tableSaved = (): Promise<void> => lastRun;

export type TableEdits = {
  /** The rows typed into and not saved yet, by student ID. */
  edits: ReadonlyMap<number, SpecForm>;
  problems: ReadonlyMap<number, FormProblems>;
  /** A save is out: what the page holds may be older than what the server will. */
  saving: boolean;
  change: (studentId: number, form: SpecForm) => void;
  /** The focus left a row: what waits is saved after the delay. */
  leaveRow: () => void;
  /** The table goes: what waits is saved at once, and what cannot be is said in a toast. */
  leaveTable: () => void;
  /** Forgets a row saved or taken out elsewhere (the edit dialog). */
  discard: (studentId: number) => void;
};

/**
 * The 표 view's edits and their saves (direction.md 67.2), kept by the page so that they outlive
 * the table: one `PUT /me/students` at a time, all changed rows together. A row whose save failed
 * or whose value is out of range stays here. Leaving: a move inside the app sends what waits at
 * once, a whole new page (a reload, a closed tab, the logo or a footer link) is held by the
 * browser's `beforeunload` question, and 로그아웃 waits for the save (`mayLogOut`).
 */
export function useTableEdits(
  students: readonly Student[],
  owned: ReadonlyMap<number, MyStudent>,
  onSaved: (list: MyStudents) => void,
): TableEdits {
  const toast = useToast();
  const { setLogoutQuestion } = useAccount();
  const [edits, setEdits] = useState<ReadonlyMap<number, SpecForm>>(new Map());
  const [problems, setProblems] = useState<ReadonlyMap<number, FormProblems>>(new Map());
  const [saving, setSaving] = useState(false);
  const byId = useMemo(() => new Map(students.map((each) => [each.id, each])), [students]);
  // What the next save reads: up to date between renders and after the last one.
  const now = useRef({ edits, owned, byId, onSaved, toast });
  now.current = { edits: now.current.edits, owned, byId, onSaved, toast };
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const run = useRef<Promise<void> | null>(null);
  const again = useRef(false);
  const telling = useRef(false);
  /** Where a stopped logout was said, to take the words back; and whether the page is gone. */
  const said = useRef<((message: null) => void) | undefined>(undefined);
  const left = useRef(false);

  const put = useCallback((next: ReadonlyMap<number, SpecForm>) => {
    now.current.edits = next;
    setEdits(next);
  }, []);

  /** One save of every changed row that can be saved. */
  const send = useCallback(async () => {
    const next = new Map(now.current.edits);
    const sent: [number, SpecForm][] = [];
    const body = [];
    const found = new Map<number, FormProblems>();
    for (const [id, form] of next) {
      const mine = now.current.owned.get(id);
      const unique = now.current.byId.get(id)?.hasUniqueItem ?? false;
      const read = readForm(form, unique);
      if (mine === undefined) next.delete(id);
      else if (!read.ok) found.set(id, read.problems);
      else if (!formChanged(form, mine, unique)) next.delete(id);
      else {
        sent.push([id, form]);
        body.push({ studentId: id, spec: read.spec, recruitedOn: read.recruitedOn });
      }
    }
    put(next);
    setProblems(found);
    if (telling.current && found.size > 0)
      now.current.toast('error', `값을 고칠 학생 ${found.size}명은 저장하지 못했습니다.`);
    telling.current = false;
    if (body.length === 0) return;
    setSaving(true);
    try {
      const list = await saveMyStudents(body);
      now.current.owned = ownedMap(list.students);
      now.current.onSaved(list);
      // A row typed into again while it was on its way stays to be saved.
      const rest = new Map(now.current.edits);
      for (const [id, form] of sent) if (rest.get(id) === form) rest.delete(id);
      put(rest);
      now.current.toast('done', '저장했습니다.');
    } catch (error) {
      now.current.toast('error', errorMessage(error, '저장하지 못했습니다.'));
    }
  }, [put]);

  /** Saves now, or once more after the save that is out; resolves when nothing is out. */
  const flush = useCallback((): Promise<void> => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
    again.current = true;
    run.current ??= (async () => {
      while (again.current) {
        again.current = false;
        await send();
      }
      run.current = null;
      setSaving(false);
    })();
    lastRun = run.current;
    return run.current;
  }, [send]);

  const leaveTable = useCallback(() => {
    if (now.current.edits.size === 0) return;
    telling.current = true;
    void flush();
  }, [flush]);

  // Another screen of the app (a menu item, back).
  useEffect(() => leaveTable, [leaveTable]);

  const dirty = [...edits].some(([id, form]) => {
    const mine = owned.get(id);
    return mine !== undefined && formChanged(form, mine, byId.get(id)?.hasUniqueItem ?? false);
  });
  useEffect(() => {
    if (!dirty) return;
    const hold = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      leaveTable();
    };
    window.addEventListener('beforeunload', hold);
    // After a logout nothing can be saved: it waits, and stays in when something is left.
    setLogoutQuestion(async (say) => {
      telling.current = true;
      await flush();
      if (now.current.edits.size === 0) return true;
      // On another screen by now: the save's own toast has told it, and there is no table to check.
      if (left.current) return false;
      const stopped = '저장하지 못한 값이 있어 로그아웃하지 않았습니다. 표에서 값을 확인해 주세요.';
      // In the menu drawer its band says it: the toasts are behind it.
      if (say) say(stopped);
      else now.current.toast('error', stopped);
      said.current = say;
      return false;
    });
    return () => {
      window.removeEventListener('beforeunload', hold);
      setLogoutQuestion(null);
    };
  }, [dirty, flush, leaveTable, setLogoutQuestion]);
  // The words go once nothing is left to save, and with the page.
  useEffect(() => {
    if (dirty) return;
    said.current?.(null);
    said.current = undefined;
  }, [dirty]);
  useEffect(() => {
    left.current = false;
    return () => {
      left.current = true;
      said.current?.(null);
    };
  }, []);

  return {
    edits,
    problems,
    saving,
    change: (id, form) => {
      const mine = now.current.edits.get(id);
      const unique = byId.get(id)?.hasUniqueItem ?? false;
      put(new Map(now.current.edits).set(id, form));
      setProblems((current) => {
        const before = current.get(id);
        if (before === undefined || mine === undefined) return current;
        return new Map(current).set(id, keptProblems(before, mine, form, unique));
      });
    },
    leaveRow: () => {
      if (timer.current !== null) clearTimeout(timer.current);
      timer.current = setTimeout(() => void flush(), ROW_SAVE_DELAY_MS);
    },
    leaveTable,
    discard: (id) => {
      const next = new Map(now.current.edits);
      if (next.delete(id)) put(next);
      setProblems((current) => new Map([...current].filter(([each]) => each !== id)));
    },
  };
}
