import { useId, useState } from 'react';
import type { Timing } from '../../api';
import { readCost, readTimeRemaining, timeProblem } from '../../tactic/editor/cover';
import { COST_RANGE_TEXT } from '../../tactic/editor/fieldErrors';
import { IgField } from '../IgField';
import { FieldErrors } from './EditorContext';

/** The four kinds one picks; picking none is "없음" (plan 4.12 detail 3, provisional). */
type Kind = 'cost' | 'timeRemaining' | 'auto' | 'immediate';

const KINDS: readonly { kind: Kind; label: string }[] = [
  { kind: 'cost', label: '코스트' },
  { kind: 'timeRemaining', label: '시간' },
  { kind: 'auto', label: 'Auto' },
  { kind: 'immediate', label: '즉시' },
];

function textOf(timing: Timing): string {
  if (timing.type === 'cost') return String(timing.value);
  if (timing.type === 'timeRemaining') return timing.value;
  return '';
}

/**
 * A card's timing (plan step 8, 4.12 detail 3; direction.md 5.8 "시점"), in one part so it is easy
 * to change once it has been tried: the kind first, then for the cost and the time a value
 * field. The content takes a cost or a time once its value reads; until then the kind is picked
 * here only and the field says what to write. The picked kind pressed again goes back to none
 * (T7). The parent keys it by the card, so another card starts from its own timing. [errors] are
 * the sentences the rules or the last save say about the timing (a cost over the cap): the cost
 * field says them in place of its hint, another kind under it. [focusKey] is the value field's.
 */
export function TimingInput({
  timing,
  errors,
  focusKey,
  onChange,
}: {
  timing: Timing;
  errors: readonly string[];
  focusKey: string;
  onChange: (timing: Timing) => void;
}) {
  const name = useId();
  const valueId = useId();
  const hintId = useId();
  // The picked kind and typed text, with the timing they left (of): once the timing is another
  // (an undo), the input shows the timing again.
  const [local, setLocal] = useState<{ kind: Kind | null; text: string; of: Timing }>();
  const fresh = local && local.of.type === timing.type && textOf(local.of) === textOf(timing);
  const kind = fresh ? local.kind : timing.type === 'none' ? null : timing.type;
  const text = fresh ? local.text : textOf(timing);

  function send(next: Timing) {
    onChange(next);
    return next;
  }

  function pick(next: Kind) {
    if (next === 'auto' || next === 'immediate') {
      setLocal({ kind: next, text, of: send({ type: next }) });
      return;
    }
    // A value typed for the other kind does not carry over: "6.5" is no time.
    const carried = next === timing.type ? textOf(timing) : '';
    setLocal({
      kind: next,
      text: carried,
      of: next === timing.type ? timing : store(next, carried),
    });
  }

  function clear() {
    setLocal({ kind: null, text: '', of: send({ type: 'none' }) });
  }

  /** The timing after [value] is typed for [at]: the old one while it does not read. */
  function store(at: Kind, value: string): Timing {
    if (at === 'cost') {
      const cost = readCost(value);
      if (cost !== undefined) return send({ type: 'cost', value: cost });
    } else if (at === 'timeRemaining') {
      const time = readTimeRemaining(value);
      if (time !== undefined) return send({ type: 'timeRemaining', value: time });
    }
    return timing;
  }

  const needsValue = kind === 'cost' || kind === 'timeRemaining';
  const wrong =
    needsValue &&
    text !== '' &&
    (kind === 'cost' ? readCost(text) === undefined : readTimeRemaining(text) === undefined);
  // What the typed text reads as, when that is not what is typed (design standard 48.3).
  const reading =
    kind === 'cost'
      ? readCost(text)?.toString()
      : kind === 'timeRemaining'
        ? readTimeRemaining(text)
        : undefined;
  const preview = reading !== undefined && text.trim() !== reading ? `→ ${reading}` : null;
  const pending = needsValue && (text === '' || wrong) && timing.type !== kind;
  // An emptied value is not stored: the band keeps the old one, so say so.
  const kept = needsValue && text === '' && timing.type === kind;

  let hint: string;
  if (kind === null) hint = "고르지 않으면 '없음'(빈 밴드)입니다.";
  else if (kind === 'cost')
    hint = !wrong
      ? '코스트를 숫자로 입력합니다. 예: 6.5'
      : // A number all the same (-1, 6.1234): the range says what is wrong with it.
        Number.isFinite(Number(text.trim()))
        ? COST_RANGE_TEXT
        : '6.5처럼 숫자로 입력해 주세요.';
  else if (kind === 'timeRemaining')
    hint = !wrong
      ? '3:30, 330, 3분 30초처럼 편하게 입력하세요.'
      : timeProblem(text) === 'seconds'
        ? '초는 59까지입니다. 1분 30초는 1:30, 130 또는 90초로 입력하세요.'
        : '시간으로 읽을 수 없습니다. 3:30이나 330처럼 입력하세요.';
  else if (kind === 'auto') hint = '자동 전투에 맡기는 때입니다.';
  else hint = '앞 카드 바로 뒤입니다.';
  // The errors are the cost's: said at the cost field, or under another kind's.
  const atField = kind === 'cost' ? errors : [];
  const invalid = wrong || atField.length > 0;
  if (!wrong && atField.length > 0) hint = atField.join(' ');

  return (
    <fieldset className="timing-editor" aria-describedby={hintId}>
      <legend className="small-label">시점</legend>
      <span className="segments toggle-segments is-plate" role="radiogroup" aria-label="시점 종류">
        {KINDS.map((each) => (
          <label key={each.kind} className={each.kind === kind ? 'segment is-on' : 'segment'}>
            <input
              type="radio"
              className="choice-input"
              name={name}
              checked={each.kind === kind}
              onChange={() => pick(each.kind)}
              // A checked radio fires no change: its click alone tells the press again (T7), and
              // Space on it fires not even that, so the keyboard's press again is its keydown.
              onClick={() => {
                if (each.kind === kind) clear();
              }}
              onKeyDown={(event) => {
                if (event.key !== ' ' || each.kind !== kind) return;
                event.preventDefault();
                clear();
              }}
            />
            {each.label}
          </label>
        ))}
      </span>
      {needsValue && (
        <span className="timing-value-field">
          <label htmlFor={valueId} className="visually-hidden">
            {kind === 'cost' ? '코스트 값' : '남은 시간 값'}
          </label>
          <IgField
            id={valueId}
            className="timing-value-box"
            data-focus={focusKey}
            inputMode="decimal"
            value={text}
            placeholder={kind === 'cost' ? '6.5' : '3:30'}
            aria-invalid={invalid || undefined}
            aria-describedby={hintId}
            onChange={(event) =>
              setLocal({ kind, text: event.target.value, of: store(kind, event.target.value) })
            }
            onBlur={() => {
              // A reading value goes back in the stored form; one that does not read stays.
              if (reading !== undefined && text !== reading)
                setLocal((now) => now && { ...now, text: reading });
            }}
          />
        </span>
      )}
      <p id={hintId} className={invalid ? 'hint error timing-hint' : 'hint timing-hint'}>
        {preview && <span className="timing-reading">{preview} </span>}
        {hint}
        {pending && !wrong ? ' 값을 입력하면 밴드에 들어갑니다.' : ''}
        {kept && ` 비워 두면 밴드의 값(${textOf(timing)})은 그대로입니다.`}
        {/* How to clear, while there is something to clear (T7). */}
        {kind !== null && ' 고른 것을 다시 누르면 없음이 됩니다.'}
      </p>
      {kind !== 'cost' && <FieldErrors texts={errors} />}
    </fieldset>
  );
}
