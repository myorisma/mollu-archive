import { type FocusEvent, useCallback, useEffect, useId, useRef, useState } from 'react';
import { type MyStudent, type MyStudents, type Student, saveMyStudents } from '../../api';
import { errorMessage } from '../../errorMessages';
import {
  formChanged,
  offReason,
  ownedMap,
  readForm,
  SPEC_GROUPS,
  type SpecForm,
  specForm,
  withStar,
} from '../../myStudents';
import type { SpecPath } from '../../tactic/spec';
import { StarPicker } from '../editor/StarPicker';
import { NumText } from '../NumText';
import { StudentFace, useFace } from '../StudentFace';
import { useToast } from '../Toast';

/** How long after focus leaves a changed row the changed rows are saved (67.2). */
export const ROW_SAVE_DELAY_MS = 1500;

type Problems = Partial<Record<SpecPath | 'date', string>>;

/**
 * The 표 view (direction.md 67.2): the editor's 성장 표 as one long table of the owned students
 * that match, plus 모집한 날. The changed rows are saved together in one `PUT /me/students` when
 * the focus leaves a row, 1.5 s after the last leave; a row with a value out of range waits with
 * its message at the cell. "저장했습니다." only after a save with no error. Leaving the view saves
 * what waits at once.
 */
export function StudentsTable({
  students,
  every,
  owned,
  onSaved,
  onSaving,
}: {
  /** The rows shown, filtered and sorted. */
  students: readonly Student[];
  /** Every student: a row typed into and then filtered away is still saved. */
  every: readonly Student[];
  owned: ReadonlyMap<number, MyStudent>;
  onSaved: (list: MyStudents) => void;
  /** Each save as it goes out: the page holds card presses until it ends. */
  onSaving: (request: Promise<unknown>) => void;
}) {
  const toast = useToast();
  const headId = useId();
  // The rows typed into and not saved yet, by student ID.
  const [edits, setEdits] = useState<ReadonlyMap<number, SpecForm>>(new Map());
  const [problems, setProblems] = useState<ReadonlyMap<number, Problems>>(new Map());
  const latest = useRef({ edits, owned, every, onSaved, onSaving, toast });
  latest.current = { edits, owned, every, onSaved, onSaving, toast };
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const saving = useRef(false);
  // A flush came while a save was out: it runs again once that save ends.
  const pending = useRef(false);
  // The view is going: what cannot be saved is said in a toast, the cells are gone.
  const leaving = useRef(false);

  const flush = useCallback(async () => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
    if (saving.current) {
      pending.current = true;
      return;
    }
    pending.current = false;
    const now = latest.current;
    const byId = new Map(now.every.map((student) => [student.id, student]));
    const sent: { id: number; form: SpecForm }[] = [];
    const body = [];
    const found = new Map<number, Problems>();
    for (const [id, form] of now.edits) {
      const mine = now.owned.get(id);
      const student = byId.get(id);
      if (mine === undefined || student === undefined) continue;
      const read = readForm(form, student.hasUniqueItem);
      if (!read.ok) {
        found.set(id, read.problems);
        continue;
      }
      if (!formChanged(form, mine, student.hasUniqueItem)) continue;
      sent.push({ id, form });
      body.push({ studentId: id, spec: read.spec, recruitedOn: read.recruitedOn });
    }
    setProblems(found);
    if (leaving.current && found.size > 0)
      now.toast('error', `값을 고칠 학생 ${found.size}명은 저장하지 못했습니다.`);
    if (body.length === 0) return;
    saving.current = true;
    try {
      const request = saveMyStudents(body);
      now.onSaving(request);
      const list = await request;
      now.onSaved(list);
      // A row typed into again while it was on its way stays to be saved.
      const unsent = (current: ReadonlyMap<number, SpecForm>) => {
        const next = new Map(current);
        for (const { id, form } of sent) if (next.get(id) === form) next.delete(id);
        return next;
      };
      setEdits(unsent);
      // Gone from the screen, nothing renders to bring these up to date for the next flush.
      if (leaving.current) {
        const last = latest.current;
        latest.current = { ...last, edits: unsent(last.edits), owned: ownedMap(list.students) };
      }
      now.toast('done', '저장했습니다.');
    } catch (error) {
      now.toast('error', errorMessage(error, '저장하지 못했습니다.'));
    } finally {
      saving.current = false;
    }
    // A row left (or typed into again) while this save was out is saved in turn.
    if (pending.current && leaving.current) void flush();
    else if (pending.current && timer.current === null)
      timer.current = setTimeout(() => void flush(), ROW_SAVE_DELAY_MS);
  }, []);

  // Leaving the view (or the page) sends what waits at once.
  useEffect(() => {
    leaving.current = false;
    return () => {
      leaving.current = true;
      if (latest.current.edits.size > 0) void flush();
    };
  }, [flush]);

  const schedule = () => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), ROW_SAVE_DELAY_MS);
  };

  const change = (id: number, next: SpecForm) =>
    setEdits((current) => new Map(current).set(id, next));

  return (
    <>
      <h2 id={headId} className="visually-hidden">
        보유 학생 성장 표
      </h2>
      {/* biome-ignore lint/a11y/useSemanticElements: a scroll box for the wide table */}
      <div
        className="growth-scroll mys-table-scroll"
        role="group"
        aria-labelledby={headId}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: the keyboard's way to scroll the table
        tabIndex={0}
      >
        <table className="growth-table mys-table">
          <thead>
            <tr>
              <th scope="col" rowSpan={2} className="growth-who">
                학생
              </th>
              <th scope="col" rowSpan={2} className="growth-group">
                성급
              </th>
              {SPEC_GROUPS.map((group) => (
                <th
                  key={group.head}
                  scope="colgroup"
                  colSpan={group.columns.length}
                  className="growth-group"
                >
                  {group.head}
                </th>
              ))}
              <th scope="col" rowSpan={2} className="growth-group">
                모집한 날
              </th>
            </tr>
            <tr>
              {SPEC_GROUPS.flatMap((group) =>
                group.columns.map((column, at) => (
                  <th
                    key={column.path}
                    scope="col"
                    className={at === 0 ? 'growth-group' : undefined}
                  >
                    <NumText text={column.head} />
                  </th>
                )),
              )}
            </tr>
          </thead>
          <tbody>
            {students.map((student) => {
              const mine = owned.get(student.id);
              if (mine === undefined) return null;
              return (
                <Row
                  key={student.id}
                  student={student}
                  form={edits.get(student.id) ?? specForm(mine)}
                  problems={problems.get(student.id) ?? {}}
                  onChange={(next) => change(student.id, next)}
                  onLeave={schedule}
                />
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}

function Row({
  student,
  form,
  problems,
  onChange,
  onLeave,
}: {
  student: Student;
  form: SpecForm;
  problems: Problems;
  onChange: (form: SpecForm) => void;
  onLeave: () => void;
}) {
  const face = useFace(student.imageUrl);
  const ids = useId();
  const name = student.name;

  // The focus left the row (not to another cell of it): the changed rows go after the delay.
  const blur = (event: FocusEvent<HTMLTableRowElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) onLeave();
  };

  const error = (key: SpecPath | 'date') =>
    problems[key] ? (
      <span id={`${ids}-${key}-error`} className="field-error growth-error">
        {problems[key]}
      </span>
    ) : null;

  return (
    <tr onBlur={blur}>
      <th scope="row" className="growth-who">
        <span className="growth-who-in">
          <StudentFace face={face} size={28} className="spec-face" formNo={student.formNo} />
          <span className="mys-table-name" title={name}>
            {name}
          </span>
        </span>
      </th>
      <td className="growth-group">
        <StarPicker
          label={`${name} 성급`}
          value={form.star}
          shut={false}
          invalid={false}
          focusKey={`mys-table-star-${student.id}`}
          onPick={(choice) => onChange(withStar(form, choice))}
        />
      </td>
      {SPEC_GROUPS.flatMap((group) =>
        group.columns.map((column, at) => {
          const why = offReason(form, column.path, student.hasUniqueItem);
          const none = column.path === 'uniqueItemTier' && !student.hasUniqueItem;
          const wrong = problems[column.path] !== undefined;
          return (
            <td
              key={column.path}
              className={
                [at === 0 && 'growth-group', why && !none && 'is-off', none && 'is-none']
                  .filter(Boolean)
                  .join(' ') || undefined
              }
            >
              <input
                className="growth-input"
                inputMode="numeric"
                autoComplete="off"
                maxLength={3}
                placeholder={none ? undefined : '–'}
                aria-label={`${name} ${column.name}`}
                value={why === null ? (form.texts[column.path] ?? '') : ''}
                readOnly={why !== null}
                aria-disabled={why !== null || undefined}
                aria-invalid={wrong || undefined}
                aria-describedby={wrong ? `${ids}-${column.path}-error` : undefined}
                title={why ?? undefined}
                onChange={(event) =>
                  onChange({ ...form, texts: { ...form.texts, [column.path]: event.target.value } })
                }
              />
              {error(column.path)}
            </td>
          );
        }),
      )}
      <td className="growth-group">
        <input
          className="growth-input mys-table-date"
          autoComplete="off"
          spellCheck={false}
          inputMode="numeric"
          maxLength={10}
          placeholder="YYYY-MM-DD"
          aria-label={`${name} 모집한 날 YYYY-MM-DD`}
          value={form.date}
          aria-invalid={problems.date ? true : undefined}
          aria-describedby={problems.date ? `${ids}-date-error` : undefined}
          onChange={(event) => onChange({ ...form, date: event.target.value })}
        />
        {error('date')}
      </td>
    </tr>
  );
}
