import { useState } from 'react';

/**
 * The joined stepper (direction.md 68.18): one leaned `ig-sub` plate split in three, − | value | +,
 * the joined toggle plate of rules.md 9. One press is one step; typing and the arrow keys work too,
 * Enter or leaving the field commits. At a limit its part stays focusable, `aria-disabled`, its
 * symbol `--sub-off`, never dashed. The range is read out, not drawn. The caller labels the value
 * with a `<label htmlFor={id}>`; [label] also names the − and + parts.
 */
export function Stepper({
  id,
  label,
  inner,
  value,
  min,
  max,
  onChange,
  describedBy,
  small = false,
}: {
  /** The value field's id, for the caller's `<label htmlFor>`. */
  id: string;
  label: string;
  /** A mark inside the value before the number: "T" for a tier. */
  inner?: string;
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
  describedBy?: string;
  /** 30px instead of 36px (68.18: the tiers and 능력 개방). */
  small?: boolean;
}) {
  const [text, setText] = useState<string | null>(null);
  const clamp = (n: number) => Math.min(max, Math.max(min, n));
  const commit = (typed: string) => {
    if (/^\d+$/.test(typed)) onChange(clamp(Number(typed)));
    setText(null);
  };
  const shown = text ?? String(value);
  const atMin = value <= min;
  const atMax = value >= max;
  return (
    <>
      <span className={small ? 'segments is-plate stepper is-small' : 'segments is-plate stepper'}>
        <button
          type="button"
          className="segment"
          aria-label={`${label} 낮추기`}
          aria-disabled={atMin}
          onClick={() => atMin || onChange(clamp(value - 1))}
        >
          <StepMark />
        </button>
        <span className="segment stepper-value">
          {inner && <span aria-hidden="true">{inner}</span>}
          <input
            id={id}
            className="stepper-input"
            inputMode="numeric"
            autoComplete="off"
            maxLength={3}
            aria-describedby={[`${id}-range`, describedBy].filter(Boolean).join(' ')}
            value={shown}
            onChange={(event) => setText(event.target.value.replace(/\D/g, ''))}
            onBlur={(event) => commit(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') commit(shown);
              else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
                event.preventDefault();
                setText(null);
                onChange(clamp(value + (event.key === 'ArrowUp' ? 1 : -1)));
              }
            }}
          />
        </span>
        <button
          type="button"
          className="segment"
          aria-label={`${label} 높이기`}
          aria-disabled={atMax}
          onClick={() => atMax || onChange(clamp(value + 1))}
        >
          <StepMark plus />
        </button>
      </span>
      <span id={`${id}-range`} className="visually-hidden">
        {min}부터 {max}까지
      </span>
    </>
  );
}

/**
 * The − or + of a stepper end (68.18): 2px bars centred by layout, not a glyph (a glyph sits off
 * centre), and a press area 44px high round the drawn part (rules.md 2).
 */
function StepMark({ plus = false }: { plus?: boolean }) {
  return (
    <>
      <span className={plus ? 'stepper-mark is-plus' : 'stepper-mark'} aria-hidden="true" />
      <span className="stepper-hit" aria-hidden="true" />
    </>
  );
}
