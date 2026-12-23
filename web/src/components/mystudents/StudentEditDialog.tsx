import { type FormEvent, type KeyboardEvent, type RefObject, useId, useRef, useState } from 'react';
import {
  type MyStudent,
  type MyStudents,
  removeMyStudents,
  type Student,
  saveMyStudents,
} from '../../api';
import { errorMessage } from '../../errorMessages';
import {
  DATE_PROBLEM,
  type FormProblems,
  keptProblems,
  offReason,
  readForm,
  SPEC_GROUPS,
  type SpecColumn,
  type SpecForm,
  specForm,
  withoutGaps,
} from '../../myStudents';
import { starPress, weaponOff, weaponPress } from '../../myStudentsPicks';
import { useMediaQuery } from '../../navRail';
import type { SpecPath } from '../../tactic/spec';
import { storage } from '../../theme';
import { Dialog } from '../Dialog';
import { useSprites } from '../editor/StarPicker';
import { useGameButton } from '../GameButton';
import { IgField } from '../IgField';
import { StudentFace, useFace } from '../StudentFace';
import { RemoveConfirm } from './RemoveConfirm';

/** 「레벨·스킬·장비 더 보기」 is remembered per device (84.5, AI pick). */
export const MORE_STORAGE_KEY = 'mollu-archive.my-students-more';

/** The rows behind 「더 보기」 (84.5): 기본 (레벨, 인연), 스킬, 장비, 능력 개방; 전무 레벨 is up top. */
const FOLD_GROUPS: readonly { head: string; columns: readonly SpecColumn[] }[] = [
  {
    head: '기본',
    columns: [
      { path: 'level', head: '레벨', name: '레벨' },
      { path: 'bondRank', head: '인연', name: '인연 랭크' },
    ],
  },
  ...SPEC_GROUPS.slice(2),
];

/** Letters from which the head name steps down from lg to sm (하나에(크리스마스) at 320). */
const LONG_NAME = 8;
const WEAPON_LEVEL: SpecColumn = { path: 'weaponLevel', head: '레벨', name: '전무 레벨' };
const FOLDED = new Set<string>([
  ...FOLD_GROUPS.flatMap((group) => group.columns.map((column) => column.path)),
  'date',
]);

function readMore(): boolean {
  try {
    return storage()?.getItem(MORE_STORAGE_KEY) === 'open';
  } catch {
    return false;
  }
}

/**
 * A student's compact popup (direction.md 84.5): the face and the name, 성급 and 전무 as stars with
 * 전무 레벨, and 「레벨·스킬·장비 더 보기」 for the other values and 모집한 날. 저장 sends every value,
 * the folded ones too. Opened by the add of a grey card ([added]) it says so under the name, and
 * 「내 학생에서 빼기」 undoes the add at once; otherwise it asks first.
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
  onRemoved: (list: MyStudents) => void;
  onClose: () => void;
}) {
  const ids = useId();
  const [form, setForm] = useState<SpecForm>(() => specForm(mine));
  const [problems, setProblems] = useState<FormProblems>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState<'save' | 'remove' | null>(null);
  const [more, setMoreState] = useState(readMore);
  const [asking, setAsking] = useState(false);
  const removeButton = useRef<HTMLButtonElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const final = useGameButton('final', { small: true });
  const sub = useGameButton('sub', { small: true });
  const face = useFace(student.imageUrl);
  const phone = useMediaQuery('(width < 40rem)');
  const name = student.name;

  const setMore = (open: boolean) => {
    setMoreState(open);
    try {
      storage()?.setItem(MORE_STORAGE_KEY, open ? 'open' : 'shut');
    } catch {
      // Not remembered: the popup keeps it.
    }
  };

  const close = () => {
    if (busy || asking) return false;
    onClose();
  };

  async function save(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const read = readForm(form, student.hasUniqueItem);
    if (!read.ok) {
      setProblems(read.problems);
      setFailure('수정할 곳이 있어 저장하지 못했습니다.');
      // A wrong value behind the fold opens it, and its field takes the focus.
      const first = Object.keys(read.problems).find((at) => FOLDED.has(at));
      const wrongUp = Object.keys(read.problems).some((at) => !FOLDED.has(at));
      if (first !== undefined && !wrongUp) {
        setMore(true);
        requestAnimationFrame(() =>
          body.current?.querySelector<HTMLElement>(`[data-path="${first}"] input`)?.focus(),
        );
      }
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

  const removeNow = async () => {
    const list = await removeMyStudents([student.id]);
    onRemoved(list);
    onClose();
  };

  /** Right after the add nothing was written yet: the add is undone at once (84.5). */
  async function undoAdd() {
    if (busy) return;
    setBusy('remove');
    setFailure(null);
    try {
      await removeNow();
    } catch (error) {
      setFailure(errorMessage(error, '빼지 못했습니다.'));
      setBusy(null);
    }
  }

  const change = (next: SpecForm) => {
    setForm(next);
    setProblems(keptProblems(problems, form, next, student.hasUniqueItem));
  };

  const field = (column: SpecColumn, why: string | null, group: string) => {
    const id = `${ids}-${column.path}`;
    const problem = problems[column.path];
    return (
      <div key={column.path} className="mys-dialog-field" data-path={column.path}>
        <label htmlFor={id} className="mys-field-name">
          {column.head}
          {column.name !== column.head && (
            <>
              {' '}
              <span className="visually-hidden">{column.name}</span>
            </>
          )}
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
            [problem && `${id}-error`, why && `${id}-why`].filter(Boolean).join(' ') || undefined
          }
          onChange={(event) =>
            change({ ...form, texts: { ...form.texts, [column.path]: event.target.value } })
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
        {problem && phone && (
          <span id={`${id}-error`} hidden>
            {problem.named ? problem.text : `${group} ${column.head}: ${problem.text}`}
          </span>
        )}
      </div>
    );
  };

  /** On a phone a row's errors go under the row, named (67.3). */
  const rowErrors = (group: string, columns: readonly SpecColumn[]) =>
    phone &&
    columns.map(({ path, head }) => {
      const problem = problems[path];
      return (
        problem && (
          <span key={path} className="field-error" aria-hidden="true">
            {problem.named ? problem.text : `${group} ${head}: ${problem.text}`}
          </span>
        )
      );
    });

  const weaponWhy = weaponOff(form);
  const star = form.star === '' ? 0 : form.star.startsWith('w') ? 5 : Number(form.star);
  const weapon = form.star.startsWith('w') ? Number(form.star.slice(1)) : 0;

  return (
    <>
      <Dialog
        title={
          <>
            {face.src === null ? (
              <span className="mys-pop-face" aria-hidden="true" />
            ) : (
              <StudentFace face={face} size={44} className="mys-pop-face" />
            )}
            {/* A long name steps down a size, whole on one line (rules.md, names never wrap). */}
            <span
              id={`${ids}-name`}
              className={[...name].length >= LONG_NAME ? 'mys-pop-name is-long' : 'mys-pop-name'}
              title={name}
            >
              {name}
            </span>
          </>
        }
        nameId={`${ids}-name`}
        closeButton
        onClose={close}
        className="mys-dialog mys-pop"
        initialFocus='.mys-pop-star [role="radio"][tabindex="0"]'
        returnFocus={returnFocus}
        backdropClose={false}
      >
        <form onSubmit={save} noValidate>
          <div ref={body} className="dialog-body mys-dialog-body">
            {added && <p className="mys-pop-added">보유로 추가했습니다</p>}
            <div className="mys-pop-row">
              <span className="mys-pop-head" aria-hidden="true">
                성급
              </span>
              <StarRow
                label="성급"
                className="mys-pop-star"
                kind="star"
                count={5}
                value={star}
                off={null}
                onPress={(n) => change(starPress(form, n))}
              />
            </div>
            <div className="mys-pop-row">
              <span className="mys-pop-head" aria-hidden="true">
                전무
              </span>
              <StarRow
                label="전무"
                className="mys-pop-weapon"
                kind="weapon"
                count={4}
                value={weapon}
                off={star === 5 ? null : '5성부터 입력할 수 있습니다.'}
                onPress={(n) => change(weaponPress(form, n))}
              />
              <div className="mys-pop-level">{field(WEAPON_LEVEL, weaponWhy, '전무')}</div>
              {rowErrors('전무', [WEAPON_LEVEL])}
            </div>
            <button
              type="button"
              className="text-action mys-pop-more"
              aria-expanded={more}
              aria-controls={`${ids}-more`}
              onClick={() => setMore(!more)}
            >
              {more ? '접기' : '레벨·스킬·장비 더 보기'}
              <span aria-hidden="true">{more ? ' ▴' : ' ▾'}</span>
            </button>
            <div id={`${ids}-more`} className="mys-pop-fold" hidden={!more}>
              {FOLD_GROUPS.map((group) => (
                <fieldset key={group.head} className="mys-pop-row mys-dialog-group">
                  <legend className="mys-pop-head">{group.head}</legend>
                  <div className="mys-dialog-fields">
                    {group.columns.map((column) =>
                      field(
                        column,
                        offReason(form, column.path as SpecPath, student.hasUniqueItem),
                        group.head,
                      ),
                    )}
                  </div>
                  {rowErrors(group.head, group.columns)}
                </fieldset>
              ))}
              <div className="mys-pop-row" data-path="date">
                <label htmlFor={`${ids}-date`} className="mys-pop-head">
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
                <p id={`${ids}-date-hint`} className="visually-hidden">
                  YYYY-MM-DD 형식입니다. 비워 둘 수 있습니다.
                </p>
              </div>
            </div>
          </div>
          {failure && (
            <p role="alert" className="error dialog-error">
              {failure}
            </p>
          )}
          <p className="dialog-actions mys-dialog-actions">
            <button
              ref={removeButton}
              type="button"
              className="text-action text-action-danger mys-remove"
              aria-disabled={busy !== null || undefined}
              onClick={() => {
                if (added) void undoAdd();
                else if (!busy) setAsking(true);
              }}
            >
              내 학생에서 빼기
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
      {asking && (
        <RemoveConfirm
          names={[name]}
          confirm="빼기"
          run={removeNow}
          onCancel={() => setAsking(false)}
          returnFocus={removeButton}
        />
      )}
    </>
  );
}

/**
 * A row of stars as a radio group (84.5): a press on the nth sets n, arrows move and pick, as the
 * editor's star picker. [off] says why it cannot be set now: drawn off, `aria-disabled`.
 */
function StarRow({
  label,
  className,
  kind,
  count,
  value,
  off,
  onPress,
}: {
  label: string;
  className: string;
  kind: 'star' | 'weapon';
  count: number;
  value: number;
  off: string | null;
  onPress: (n: number) => void;
}) {
  const sprites = useSprites();
  const whyId = useId();
  const stars = useRef<(HTMLButtonElement | null)[]>([]);
  const tabStop = Math.max(value, 1) - 1;
  const sprite = kind === 'weapon' ? sprites.weapon : sprites.star;

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const at = Number((event.target as HTMLElement).dataset.at ?? tabStop);
    const to: Record<string, number> = {
      ArrowRight: (at + 1) % count,
      ArrowDown: (at + 1) % count,
      ArrowLeft: (at + count - 1) % count,
      ArrowUp: (at + count - 1) % count,
      Home: 0,
      End: count - 1,
    };
    if (!(event.key in to)) return;
    event.preventDefault();
    stars.current[to[event.key]]?.focus();
    // A move picks, but never lowers by pressing the set star again.
    if (off === null && to[event.key] + 1 !== value) onPress(to[event.key] + 1);
  }

  return (
    <div
      role="radiogroup"
      aria-label={label}
      aria-disabled={off !== null || undefined}
      aria-describedby={off === null ? undefined : whyId}
      className={`star-pick mys-pop-stars ${className}`}
      style={sprites.style}
      onKeyDown={onKeyDown}
    >
      <span className="star-pick-line">
        {Array.from({ length: count }, (_, at) => (
          // biome-ignore lint/a11y/useSemanticElements: a press on the set 전무 star lowers it, which a native radio cannot do
          <button
            // biome-ignore lint/suspicious/noArrayIndexKey: the stars are alike and never move
            key={at}
            ref={(element) => {
              stars.current[at] = element;
            }}
            type="button"
            role="radio"
            className={[
              'star-pick-s',
              kind === 'weapon' ? 'is-weapon' : 'is-star',
              sprite && 'is-sprite',
              at < value && 'is-on',
            ]
              .filter(Boolean)
              .join(' ')}
            aria-checked={at + 1 === value}
            aria-label={kind === 'weapon' ? `전무 ${at + 1}` : `${at + 1}성`}
            aria-disabled={off !== null || undefined}
            tabIndex={at === tabStop ? 0 : -1}
            data-at={at}
            onClick={() => {
              if (off === null) onPress(at + 1);
            }}
          >
            <i aria-hidden="true" />
          </button>
        ))}
      </span>
      {off && (
        <span id={whyId} hidden>
          {off}
        </span>
      )}
    </div>
  );
}
