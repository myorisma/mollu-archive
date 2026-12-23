import { type FocusEvent, useEffect, useId, useRef } from 'react';
import type { MyStudent, Student } from '../../api';
import {
  type FormProblems,
  offReason,
  SPEC_GROUPS,
  type SpecForm,
  specForm,
  withoutGaps,
  withStar,
} from '../../myStudents';
import type { SpecPath } from '../../tactic/spec';
import { StarPicker } from '../editor/StarPicker';
import { NumText } from '../NumText';
import { StudentFace, useFace } from '../StudentFace';
import { TableScroll } from '../TableScroll';
import type { TableEdits } from './tableEdits';

/**
 * The 표 view (direction.md 67.2): the editor's 성장 표 as one long table of the owned students
 * that match, plus 모집한 날. The changed rows are saved together in one `PUT /me/students` when
 * the focus leaves a row, 1.5 s after the last leave; a row with a value out of range waits with
 * its message at the cell. "저장했습니다." only after a save with no error. Leaving the view saves what
 * waits at once (tableEdits.ts).
 */
export function StudentsTable({
  students,
  owned,
  table,
}: {
  /** The rows shown, filtered and sorted. */
  students: readonly Student[];
  owned: ReadonlyMap<number, MyStudent>;
  table: TableEdits;
}) {
  const headId = useId();
  const { edits, problems, leaveTable } = table;
  useEffect(() => leaveTable, [leaveTable]);

  return (
    <>
      <h2 id={headId} className="visually-hidden">
        보유 학생 성장 표
      </h2>
      <TableScroll className="growth-scroll" labelledBy={headId} sticky="thead .growth-who">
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
                  onChange={(next) => table.change(student.id, next)}
                  onLeave={table.leaveRow}
                />
              );
            })}
          </tbody>
        </table>
      </TableScroll>
    </>
  );
}

/** A student's 28px face and whole name on one line. */
export function FaceAndName({ student }: { student: Student }) {
  const face = useFace(student.imageUrl);
  return (
    <span className="growth-who-in">
      {face.src === null ? (
        // No picture: the card's stand-in keeps its place, so the names start on one line.
        <span className="spec-face mys-no-face" aria-hidden="true">
          <span className="portrait-shape">
            <span />
          </span>
        </span>
      ) : (
        <StudentFace face={face} size={28} className="spec-face" formNo={student.formNo} />
      )}
      <span className="mys-table-name" title={student.name}>
        {student.name}
      </span>
    </span>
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
  problems: FormProblems;
  onChange: (form: SpecForm) => void;
  onLeave: () => void;
}) {
  const ids = useId();
  const row = useRef<HTMLTableRowElement>(null);
  const name = student.name;

  // The focus left the row (not to another cell of it): the changed rows go after the delay.
  const blur = (event: FocusEvent<HTMLTableRowElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) onLeave();
  };

  const error = (key: SpecPath | 'date') =>
    problems[key] ? (
      <span id={`${ids}-${key}-error`} className="field-error growth-error">
        {problems[key].text}
      </span>
    ) : null;

  return (
    <tr ref={row} onBlur={blur}>
      <th scope="row" className="growth-who">
        <FaceAndName student={student} />
      </th>
      <td className="growth-group">
        <StarPicker
          label={`${name} 성급`}
          value={form.star}
          shut={false}
          invalid={false}
          focusKey={`mys-table-star-${student.id}`}
          onPick={(choice) => {
            onChange(withStar(form, choice));
            // A press that left the focus outside the row: no focus will leave it.
            if (!row.current?.contains(document.activeElement)) onLeave();
          }}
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
              <span className="mys-cell">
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
                    onChange({
                      ...form,
                      texts: { ...form.texts, [column.path]: event.target.value },
                    })
                  }
                  onBlur={() => {
                    const closed = withoutGaps(form);
                    if (closed !== form) onChange(closed);
                  }}
                />
              </span>
              {error(column.path)}
            </td>
          );
        }),
      )}
      <td className="growth-group">
        <span className="mys-cell">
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
        </span>
        {error('date')}
      </td>
    </tr>
  );
}
