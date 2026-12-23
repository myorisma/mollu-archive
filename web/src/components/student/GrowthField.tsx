import { useId, useState } from 'react';

/**
 * A growth number (direction.md 68.18): the joined plate of rules.md 9 split in three, − | value | +.
 * One press is one step; typing and the arrow keys work too, Enter or leaving the field commits. At
 * a limit its part stays focusable, `aria-disabled`, its symbol muted. The range is read out, not
 * drawn.
 */
export function GrowthField({
  label,
  labelHidden = false,
  inner,
  value,
  min,
  max,
  onChange,
  describedBy,
  small = false,
}: {
  label: string;
  labelHidden?: boolean;
  /** A mark inside the value before the number: "T" for a tier. */
  inner?: string;
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
  describedBy?: string;
  /** The tiers' and 능력 개방's size: 30px (44px under 40rem, as every one). */
  small?: boolean;
}) {
  const id = useId();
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
    <span className={small ? 'sd-field is-small' : 'sd-field'}>
      <label htmlFor={id} className={labelHidden ? 'visually-hidden' : 'sd-field-label'}>
        {label}
      </label>
      <span className="segments is-plate sd-step">
        <button
          type="button"
          className="segment"
          aria-label={`${label} 낮추기`}
          aria-disabled={atMin}
          onClick={() => atMin || onChange(clamp(value - 1))}
        >
          <StepMark />
        </button>
        <span className="segment sd-step-value">
          {inner && <span aria-hidden="true">{inner}</span>}
          <input
            id={id}
            className="sd-step-input"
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
    </span>
  );
}

/**
 * The − or + of a stepper end (68.18): drawn bars centred by layout, not a glyph (a glyph sits off
 * centre), and a press area 44px high round a 30px part (rules.md 2).
 */
function StepMark({ plus = false }: { plus?: boolean }) {
  return (
    <>
      <span className={plus ? 'sd-step-mark is-plus' : 'sd-step-mark'} aria-hidden="true" />
      <span className="sd-step-hit" aria-hidden="true" />
    </>
  );
}
