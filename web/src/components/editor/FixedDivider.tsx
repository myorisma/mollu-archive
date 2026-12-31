import { useId, useState } from 'react';
import type { Party, StartHp } from '../../api';
import { freeText, readStartHp } from '../../tactic/editor/cover';
import { setClearTime, setStartHp } from '../../tactic/editor/edit';
import { partyName } from '../../tactic/format';
import { shownScore } from '../../tactic/score';
import { NumText } from '../NumText';
import { errorsAt, FieldErrors, useEditor } from './EditorContext';

/**
 * A divider fixed at an end of a party's steps (direction.md 32.3): drawn as a divider with its
 * fields in the middle and a lock in the drag handles' column, never moved or deleted. Not a step,
 * so it lives outside the steps list; the steps box puts one above the list and may put one below.
 */
function FixedDivider({
  title,
  lead,
  children,
  below,
  className,
}: {
  title: string;
  /** Read-only words before the title: the last party's score (38.5). */
  lead?: React.ReactNode;
  /** One more class on the divider. */
  className?: string;
  /** The fields, in the divider's middle. */
  children: React.ReactNode;
  /** Lines under the divider: a hint, the errors. */
  below?: React.ReactNode;
}) {
  const titleId = useId();
  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset's legend cannot be a grid item in the divider's middle
    <div
      className={className ? `fixed-divider ${className}` : 'fixed-divider'}
      role="group"
      aria-labelledby={titleId}
    >
      <LockMark />
      <span className="fixed-divider-body">
        {lead}
        <span id={titleId} className="fixed-divider-title">
          {title}
        </span>
        {children}
      </span>
      {below}
    </div>
  );
}

/** The lock of a fixed line, in the drag handles' column (Q20, 38.5). */
function LockMark() {
  return (
    <span className="fixed-divider-lock" title="고정: 옮기거나 지울 수 없음" aria-hidden="true">
      <svg
        width="14"
        height="14"
        viewBox="0 0 16 16"
        fill="none"
        stroke="currentColor"
        aria-hidden="true"
      >
        <rect x="3" y="7" width="10" height="7" rx="1.5" strokeWidth="1.6" />
        <path d="M5.5 7V5a2.5 2.5 0 015 0v2" strokeWidth="1.6" />
      </svg>
    </span>
  );
}

/** The data-focus key of a party's clear time field: where "고칠 곳" goes for it (38.5). */
export const clearTimeFocus = (party: number) => `clear-time-${party}`;

/**
 * The closing line under a party's steps (38.5 "From 2026-12-28"): a fixed input line for this
 * party's clear time, free text, and on the last party the tactic's score before it, read only (it
 * is typed in 택틱 정보). It shows on every party, also with an empty list, as 시작 체력 does.
 */
export function ClearTimeDivider({
  index,
  party,
  last,
}: {
  index: number;
  party: Party;
  last: boolean;
}) {
  const { content, edit, errors } = useEditor();
  const hintId = useId();
  const errorsId = useId();
  const score = last ? shownScore(content.score) : null;
  const timeErrors = errorsAt(
    errors,
    (field) => field.area === 'party' && field.party === index && field.field === 'clearTime',
  );
  return (
    <div className="steps-closing">
      <FixedDivider
        title="클리어 타임"
        className="clear-time-divider"
        lead={
          score !== null && (
            <span className="clear-time-score">
              점수 <NumText text={score} />
            </span>
          )
        }
        below={
          <>
            <FieldErrors texts={timeErrors} id={errorsId} />
            <p id={hintId} className="hint clear-time-hint">
              {last
                ? '이 파티의 클리어 타임을 자유롭게 입력합니다. 점수는 택틱 정보에서 고치고, 마지막 파티에만 보여요.'
                : '이 파티의 클리어 타임을 자유롭게 입력합니다. 예: 0:52.300, 약 1분'}
            </p>
          </>
        }
      >
        <input
          className={
            timeErrors.length > 0
              ? 'start-hp-input clear-time-input num is-wanted'
              : 'start-hp-input clear-time-input num'
          }
          data-focus={clearTimeFocus(index)}
          aria-label={`${partyName(party, index)} 클리어 타임`}
          placeholder="0:00.000"
          value={party.clearTime ?? ''}
          aria-invalid={timeErrors.length > 0 || undefined}
          aria-describedby={timeErrors.length > 0 ? `${errorsId} ${hintId}` : hintId}
          onChange={(event) =>
            edit((now) => setClearTime(now, index, freeText(event.target.value)))
          }
        />
      </FixedDivider>
    </div>
  );
}

/** The data-focus key of a 시작 체력 input: where "고칠 곳" goes for its party (PR 128 review). */
export const startHpFocus = (party: number, part: 'bars' | 'man') => `start-hp-${party}-${part}`;

/**
 * The boss's HP when the party goes in (spec 6.3): the number of HP bars (줄) and the HP in ten
 * thousands (만), "[111]줄 / [1000]만", as the steps' locked first divider (H3, Q20 가). Both are
 * required to save a party with a student (Q17); an empty one is then drawn red (Q28 가).
 */
export function StartHpDivider({ index, party }: { index: number; party: Party }) {
  const { edit, errors } = useEditor();
  const barsId = useId();
  const manId = useId();
  const hintId = useId();
  const errorsId = useId();
  // The typed text, with the value it wrote (of): an undo, or another party in this panel after
  // one, changes the value, and the field shows the document again.
  const [typed, setTyped] = useState<Record<'bars' | 'man', { text: string; of: number | null }>>();
  const stored = (part: 'bars' | 'man') => party.startHp?.[part] ?? null;
  const shown = (part: 'bars' | 'man') =>
    typed && typed[part].of === stored(part) ? typed[part].text : numberText(stored(part));
  const barsText = shown('bars');
  const manText = shown('man');
  const wrong = readStartHp(barsText) === undefined || readStartHp(manText) === undefined;
  const required = party.members.length > 0;
  const hpErrors = errorsAt(
    errors,
    (field) => field.area === 'party' && field.party === index && field.field === 'startHp',
  );
  const describedBy =
    [wrong && hintId, hpErrors.length > 0 && errorsId].filter(Boolean).join(' ') || undefined;

  function store(nextBars: string, nextMan: string) {
    const bars = readStartHp(nextBars);
    const man = readStartHp(nextMan);
    if (bars === undefined || man === undefined) {
      setTyped({
        bars: { text: nextBars, of: stored('bars') },
        man: { text: nextMan, of: stored('man') },
      });
      return;
    }
    const startHp: StartHp = {};
    if (bars !== null) startHp.bars = bars;
    if (man !== null) startHp.man = man;
    setTyped({ bars: { text: nextBars, of: bars }, man: { text: nextMan, of: man } });
    edit((now) => setStartHp(now, index, bars === null && man === null ? null : startHp));
  }

  const cell = (id: string, part: 'bars' | 'man', text: string, other: string) => (
    <input
      // Red while it is a required empty cell or unreadable (Q28 가); the other cell may be fine.
      className={
        readStartHp(text) === undefined || (required && text.trim() === '')
          ? 'start-hp-input is-wanted'
          : 'start-hp-input'
      }
      id={id}
      data-focus={startHpFocus(index, part)}
      inputMode="decimal"
      value={text}
      aria-invalid={readStartHp(text) === undefined || hpErrors.length > 0 || undefined}
      aria-required={required || undefined}
      aria-describedby={describedBy}
      onChange={(event) =>
        part === 'bars' ? store(event.target.value, other) : store(other, event.target.value)
      }
    />
  );

  return (
    <FixedDivider
      title="시작 체력"
      below={
        <>
          {wrong && (
            <p id={hintId} className="hint error">
              0 이상의 숫자를 입력해 주세요. 소수점 아래는 세 자리까지입니다.
            </p>
          )}
          <FieldErrors texts={hpErrors} id={errorsId} />
        </>
      }
    >
      <span className="start-hp-inputs">
        {cell(barsId, 'bars', barsText, manText)}
        <label htmlFor={barsId}>줄</label>
        <span aria-hidden="true">/</span>
        {cell(manId, 'man', manText, barsText)}
        <label htmlFor={manId}>만</label>
      </span>
    </FixedDivider>
  );
}

/** A stored number as the field shows it, or an empty field. */
function numberText(value: number | null | undefined): string {
  return value == null ? '' : String(value);
}
