import { type FocusEvent, useEffect, useId, useRef } from 'react';
import type { MyStudent, Student } from '../../api';
import {
  type FormProblems,
  offReason,
  SPEC_COLUMNS,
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
 * the focus leaves a row, 1.5 s after the last leave; a row with a value out of range waits, its
 * cell marked and its sentence under the table (98.2). "저장했습니다." only after a save with no error. Leaving the view saves what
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
  // One sentence per wrong cell under the table, in table order (98.2); the cell keeps its edge.
  const errors = students.flatMap((student) => {
    const found = problems.get(student.id);
    if (found === undefined || !owned.has(student.id)) return [];
    return [...SPEC_COLUMNS, DATE_COLUMN].flatMap(({ path, head }) => {
      const problem = found[path];
      return problem
        ? [
            {
              id: errorId(headId, student.id, path),
              text: `${student.name} ${head}: ${problem.text}`,
            },
          ]
        : [];
    });
  });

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
                    {column.path === 'weaponLevel' ? (
                      // On two lines (98.2): the column is as narrow as its cells.
                      <>
                        <span className="mys-head-line">전무</span>{' '}
                        <span className="mys-head-line">레벨</span>
                      </>
                    ) : (
                      <NumText text={column.head} />
                    )}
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
                  errorIds={headId}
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
      {/* Always there, so a sentence that comes is read out; empty, it takes no room. */}
      <div role="alert" className="mys-table-errors">
        {errors.map((error) => (
          <p key={error.id} id={error.id}>
            {error.text}
          </p>
        ))}
      </div>
    </>
  );
}

/** 모집한 날 as a column for the error sentences. */
const DATE_COLUMN = { path: 'date', head: '모집한 날' } as const;

/** The id of a wrong cell's sentence under the table. */
function errorId(table: string, student: number, key: SpecPath | 'date'): string {
  return `${table}-${student}-${key}-error`;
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
  errorIds,
  student,
  form,
  problems,
  onChange,
  onLeave,
}: {
  /** The table's prefix of the sentence ids under it. */
  errorIds: string;
  student: Student;
  form: SpecForm;
  problems: FormProblems;
  onChange: (form: SpecForm) => void;
  onLeave: () => void;
}) {
  const row = useRef<HTMLTableRowElement>(null);
  const name = student.name;

  // The focus left the row (not to another cell of it): the changed rows go after the delay.
  const blur = (event: FocusEvent<HTMLTableRowElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) onLeave();
  };

  /** The wrong cell's sentence under the table. */
  const describedBy = (key: SpecPath | 'date') =>
    problems[key] ? errorId(errorIds, student.id, key) : undefined;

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
                  aria-describedby={describedBy(column.path)}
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
            aria-describedby={describedBy('date')}
            onChange={(event) => onChange({ ...form, date: event.target.value })}
          />
        </span>
      </td>
    </tr>
  );
}
