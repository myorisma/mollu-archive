import { type FormEvent, type RefObject, useId, useState } from 'react';
import {
  ApiError,
  type MyStudent,
  type MyStudents,
  removeMyStudent,
  type Student,
  saveMyStudents,
} from '../../api';
import { errorMessage } from '../../errorMessages';
import {
  DATE_PROBLEM,
  DIALOG_ROWS,
  type FormProblems,
  keptProblems,
  offReason,
  readForm,
  type SpecForm,
  specForm,
  withoutGaps,
  withStar,
} from '../../myStudents';
import { useMediaQuery } from '../../navRail';
import { Dialog } from '../Dialog';
import { StarPicker } from '../editor/StarPicker';
import { useGameButton } from '../GameButton';
import { IgField } from '../IgField';

/**
 * A student's edit dialog (direction.md 67.3): the editor's 성장 표 row as a form, then 모집한 날
 * (YYYY-MM-DD, may be empty), 저장, 취소 and a danger text action that takes the student out. Opened
 * by the add of a grey card ([added]) the action reads "추가 취소" and undoes that add. On a phone a
 * wrong value is told under its group's row, as its column is too narrow for it, with its name in
 * front where the sentence does not name it.
 */
export function StudentEditDialog({
  student,
  mine,
  added,
  returnFocus,
  onSaved,
  onRemoved,
  onClose,
}: {
  student: Student;
  mine: MyStudent;
  added: boolean;
  returnFocus: RefObject<HTMLElement | null>;
  onSaved: (list: MyStudents) => void;
  onRemoved: (studentId: number) => void;
  onClose: () => void;
}) {
  const ids = useId();
  const [form, setForm] = useState<SpecForm>(() => specForm(mine));
  const [problems, setProblems] = useState<FormProblems>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState<'save' | 'remove' | null>(null);
  const final = useGameButton('final', { small: true });
  const sub = useGameButton('sub', { small: true });
  const label = student.name;
  const phone = useMediaQuery('(width < 40rem)');

  const close = () => {
    if (busy) return false;
    onClose();
  };

  async function save(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const read = readForm(form, student.hasUniqueItem);
    if (!read.ok) {
      setProblems(read.problems);
      setFailure('수정할 곳이 있어 저장하지 못했습니다.');
      return;
    }
    setBusy('save');
    setFailure(null);
    try {
      const list = await saveMyStudents([
        { studentId: student.id, spec: read.spec, recruitedOn: read.recruitedOn },
      ]);
      onSaved(list);
      onClose();
    } catch (error) {
      setFailure(errorMessage(error, '저장하지 못했습니다.'));
      setBusy(null);
    }
  }

  async function remove() {
    if (busy) return;
    setBusy('remove');
    setFailure(null);
    try {
      await removeMyStudent(student.id).catch((error: unknown) => {
        // Taken out already, in another tab.
        if (!(error instanceof ApiError && error.code === 'myStudentNotFound')) throw error;
      });
      onRemoved(student.id);
      onClose();
    } catch (error) {
      setFailure(errorMessage(error, added ? '추가를 취소하지 못했습니다.' : '빼지 못했습니다.'));
      setBusy(null);
    }
  }

  const change = (next: SpecForm) => {
    setForm(next);
    setProblems(keptProblems(problems, form, next, student.hasUniqueItem));
  };

  return (
    <Dialog
      title={label}
      onClose={close}
      className="mys-dialog"
      // The star as it is, not the first radio: Enter there would pick 1성.
      initialFocus='.star-chip, [role="radio"][tabindex="0"]'
      returnFocus={returnFocus}
      backdropClose={false}
    >
      <form onSubmit={save} noValidate>
        <div className="dialog-body mys-dialog-body">
          <div className="mys-dialog-star">
            <span className="mys-field-label" id={`${ids}-star`}>
              성급
            </span>
            <StarPicker
              label={`${label} 성급`}
              value={form.star}
              shut={false}
              invalid={false}
              focusKey={`mys-star-${student.id}`}
              onPick={(choice) => change(withStar(form, choice))}
            />
          </div>
          {DIALOG_ROWS.map((groups) => (
            <div
              key={groups[0].head}
              className={groups.length > 1 ? 'mys-dialog-row is-pair' : 'mys-dialog-row'}
            >
              {groups.map((group) => (
                <fieldset key={group.head} className="mys-dialog-group">
                  <legend className="mys-field-label">{group.head}</legend>
                  <div className="mys-dialog-fields">
                    {group.columns.map((column) => {
                      const id = `${ids}-${column.path}`;
                      const why = offReason(form, column.path, student.hasUniqueItem);
                      const problem = problems[column.path];
                      return (
                        <div key={column.path} className="mys-dialog-field">
                          <label htmlFor={id} className="mys-field-name">
                            {column.head} <span className="visually-hidden">{column.name}</span>
                          </label>
                          <IgField
                            id={id}
                            className="mys-number"
                            inputMode="numeric"
                            autoComplete="off"
                            maxLength={3}
                            placeholder="–"
                            value={why === null ? (form.texts[column.path] ?? '') : ''}
                            readOnly={why !== null || busy !== null}
                            aria-disabled={why !== null || undefined}
                            aria-invalid={problem ? true : undefined}
                            aria-describedby={
                              [problem && `${id}-error`, why && `${id}-why`]
                                .filter(Boolean)
                                .join(' ') || undefined
                            }
                            onChange={(event) =>
                              change({
                                ...form,
                                texts: { ...form.texts, [column.path]: event.target.value },
                              })
                            }
                            onBlur={() => change(withoutGaps(form))}
                          />
                          {why && (
                            <span id={`${id}-why`} hidden>
                              {why}
                            </span>
                          )}
                          {problem && !phone && (
                            <span id={`${id}-error`} className="field-error">
                              {problem.text}
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </fieldset>
              ))}
              {phone &&
                groups.flatMap((group) =>
                  group.columns.map(({ path, head }) => {
                    const problem = problems[path];
                    return (
                      problem && (
                        <span key={path} id={`${ids}-${path}-error`} className="field-error">
                          {problem.named ? problem.text : `${group.head} ${head}: ${problem.text}`}
                        </span>
                      )
                    );
                  }),
                )}
            </div>
          ))}
          <div className="mys-dialog-date">
            <label htmlFor={`${ids}-date`} className="mys-field-label">
              모집한 날
            </label>
            <IgField
              id={`${ids}-date`}
              className="mys-date"
              autoComplete="off"
              spellCheck={false}
              inputMode="numeric"
              placeholder="YYYY-MM-DD"
              value={form.date}
              readOnly={busy !== null}
              aria-invalid={problems.date ? true : undefined}
              aria-describedby={
                problems.date ? `${ids}-date-error ${ids}-date-hint` : `${ids}-date-hint`
              }
              onChange={(event) => change({ ...form, date: event.target.value })}
            />
            {problems.date && (
              <p id={`${ids}-date-error`} className="hint error">
                {DATE_PROBLEM}
              </p>
            )}
            <p id={`${ids}-date-hint`} className="hint">
              YYYY-MM-DD 형식입니다. 비워 둘 수 있습니다.
            </p>
          </div>
        </div>
        {failure && (
          <p role="alert" className="error dialog-error">
            {failure}
          </p>
        )}
        <p className="dialog-actions mys-dialog-actions">
          <button
            type="button"
            className="text-action text-action-danger mys-remove"
            aria-disabled={busy !== null || undefined}
            onClick={remove}
          >
            {added ? '추가 취소' : '내 학생에서 빼기'}
          </button>
          <button type="button" className={sub.className} style={sub.style} onClick={close}>
            취소
          </button>
          <button type="submit" className={final.className} style={final.style}>
            {busy === 'save' ? '저장하는 중' : '저장'}
          </button>
        </p>
      </form>
    </Dialog>
  );
}
