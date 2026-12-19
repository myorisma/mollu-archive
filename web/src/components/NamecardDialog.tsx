import { type FormEvent, type RefObject, useId, useRef, useState } from 'react';
import type { Me, UpdateMeRequest } from '../api';
import { Dialog } from './Dialog';
import { useGameButton } from './GameButton';
import { IgField } from './IgField';
import { Segments } from './list/FilterPanel';

type Background = Me['namecardBackground'];
type LineMode = Me['namecardLineMode'];

/** The same limit as the server's `Namecard.LINE_LENGTH`, in code points. */
export const LINE_MAX_LENGTH = 40;

/** The backgrounds in the order of the dialog (direction.md 5.10b); 당번 학생 only with a 당번. */
const BACKGROUNDS: readonly { value: Background; label: string }[] = [
  { value: 'sky', label: '맑은 하늘' },
  { value: 'sunset', label: '노을' },
  { value: 'night', label: '밤하늘' },
  { value: 'triangles', label: '삼각 무늬' },
  { value: 'plate', label: '작전 명판' },
  { value: 'student', label: '당번 학생' },
];

/** The line under the swatches while the 당번 학생 swatch can only look like the sky (5.10b). */
export const NO_PICTURE = '당번 학생 그림이 아직 없어 맑은 하늘로 보입니다.';

const LINE_MODES: readonly { value: LineMode; label: string }[] = [
  { value: 'hidden', label: '표시 안 함' },
  { value: 'official', label: '공식 대사' },
  { value: 'custom', label: '직접 쓰기' },
];

/** The length the server counts: white space at both ends dropped, NFC, then code points. */
export function lineLength(raw: string): number {
  return [...raw.trim().normalize('NFC')].length;
}

/**
 * The 명함 꾸미기 dialog (direction.md 5.10b): the 배경 swatches and the 대표 대사 toggle.
 * 저장 is never off (51.4): an own line the rule refuses keeps the dialog with the reason under the
 * field. [save] sends the request and answers null once it is saved, else the sentence to show.
 * [portrait] is the 당번's upper-body picture, or null (the swatch then draws the sky).
 */
export function NamecardDialog({
  me,
  portrait,
  returnFocus,
  save,
  onClose,
}: {
  me: Me;
  portrait: string | null;
  returnFocus: RefObject<HTMLButtonElement | null>;
  save: (request: UpdateMeRequest) => Promise<string | null>;
  onClose: () => void;
}) {
  const hasDuty = me.dutyStudentId != null;
  const lineId = useId();
  const hintId = useId();
  const problemId = useId();
  const noteId = useId();
  const field = useRef<HTMLInputElement>(null);
  const [background, setBackground] = useState<Background>(
    me.namecardBackground === 'student' && !hasDuty ? 'sky' : me.namecardBackground,
  );
  const [mode, setMode] = useState<LineMode>(me.namecardLineMode);
  const [line, setLine] = useState(me.namecardLine ?? '');
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const okLook = useGameButton('ok', { small: true });
  const subLook = useGameButton('sub', { small: true });

  const note =
    mode !== 'official'
      ? null
      : !hasDuty
        ? '당번 학생을 선택하면 공식 대사가 보입니다.'
        : !me.officialLine
          ? '이 학생은 공식 대사가 없습니다.'
          : null;

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const length = lineLength(line);
    if (mode === 'custom' && (length < 1 || length > LINE_MAX_LENGTH)) {
      setProblem(`앞뒤 공백을 뺀 1~${LINE_MAX_LENGTH}자로 입력해 주세요.`);
      field.current?.focus();
      return;
    }
    const request: UpdateMeRequest = {};
    if (background !== me.namecardBackground) request.namecardBackground = background;
    if (mode !== me.namecardLineMode) request.namecardLineMode = mode;
    if (mode === 'custom' && line !== (me.namecardLine ?? '')) request.namecardLine = line;
    if (Object.keys(request).length === 0) {
      onClose();
      return;
    }
    setBusy(true);
    setFailure(null);
    const failed = await save(request);
    setBusy(false);
    if (failed === null) onClose();
    else setFailure(failed);
  }

  const close = () => {
    if (!busy) onClose();
  };

  return (
    <Dialog
      title="명함 꾸미기"
      onClose={close}
      className="namecard-dialog"
      returnFocus={returnFocus}
      backdropClose={false}
    >
      <form onSubmit={onSubmit}>
        <div className="dialog-body namecard-dialog-body">
          <BackgroundPicker
            value={background}
            hasDuty={hasDuty}
            portrait={portrait}
            onChange={setBackground}
          />
          <div className="field namecard-line-modes">
            <Segments
              label="대표 대사"
              value={mode}
              options={LINE_MODES}
              describedBy={note ? noteId : undefined}
              onChange={(next) => {
                setMode(next);
                setProblem(null);
              }}
            />
            {note && (
              <p id={noteId} className="hint">
                {note}
              </p>
            )}
            {mode === 'custom' && (
              <>
                <label htmlFor={lineId} className="visually-hidden">
                  직접 쓰는 대표 대사
                </label>
                <IgField
                  ref={field}
                  id={lineId}
                  type="text"
                  value={line}
                  readOnly={busy}
                  spellCheck={false}
                  autoComplete="off"
                  aria-invalid={problem !== null || undefined}
                  aria-describedby={problem ? `${problemId} ${hintId}` : hintId}
                  onChange={(event) => {
                    setLine(event.target.value);
                    setProblem(null);
                  }}
                />
                {problem && (
                  <p id={problemId} role="alert" className="hint error">
                    {problem}
                  </p>
                )}
                <p id={hintId} className="hint">
                  {`명함에 따옴표로 보입니다. (${lineLength(line)}/${LINE_MAX_LENGTH}자)`}
                </p>
              </>
            )}
          </div>
        </div>
        {failure && (
          <p role="alert" className="error dialog-error">
            {failure}
          </p>
        )}
        <p className="dialog-actions">
          <button type="button" className={subLook.className} style={subLook.style} onClick={close}>
            취소
          </button>
          <button type="submit" className={okLook.className} style={okLook.style}>
            {busy ? '저장하는 중' : '저장'}
          </button>
        </p>
      </form>
    </Dialog>
  );
}

/** The 배경 radio group: native radios drawn as swatches, so the arrow keys move the choice. */
function BackgroundPicker({
  value,
  hasDuty,
  portrait,
  onChange,
}: {
  value: Background;
  hasDuty: boolean;
  portrait: string | null;
  onChange: (value: Background) => void;
}) {
  const name = useId();
  const labelId = `${name}-label`;
  const reasonId = `${name}-reason`;
  // The 당번 has no picture yet: the swatch stays a choice (it holds for when one comes) but looks
  // like the sky, so a line says why.
  const noPicture = hasDuty && portrait === null;
  return (
    <div className="field">
      <span id={labelId} className="field-label">
        배경
      </span>
      <div className="namecard-swatches" role="radiogroup" aria-labelledby={labelId}>
        {BACKGROUNDS.filter((option) => option.value !== 'student' || hasDuty).map((option) => {
          const picked = option.value === value;
          // The 당번 student's picture missing: the swatch is the sky, as the band is.
          const look = option.value === 'student' && portrait === null ? 'sky' : option.value;
          return (
            <label
              key={option.value}
              className={picked ? 'namecard-swatch is-picked' : 'namecard-swatch'}
            >
              <input
                type="radio"
                className="choice-input"
                name={name}
                checked={picked}
                aria-describedby={option.value === 'student' && noPicture ? reasonId : undefined}
                onChange={() => onChange(option.value)}
              />
              <span className={`namecard-sample is-${look}`} aria-hidden="true">
                {look === 'student' && portrait && (
                  <img className="namecard-picture" src={portrait} alt="" />
                )}
              </span>
              <span className="namecard-swatch-name">{option.label}</span>
              {picked && (
                <span className="namecard-swatch-check" aria-hidden="true">
                  ✓
                </span>
              )}
            </label>
          );
        })}
      </div>
      {noPicture && (
        <p id={reasonId} className="hint">
          {NO_PICTURE}
        </p>
      )}
    </div>
  );
}
