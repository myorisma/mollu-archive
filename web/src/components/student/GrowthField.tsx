import { useId, useState } from 'react';

/**
 * A growth number (direction.md 68.12): the list pager's button (.pager-item) for − and +, around
 * the tactic editor's growth field (.growth-input). One press is one step; typing and the arrow
 * keys work too, Enter or leaving the field commits. The range is read out, not drawn.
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
  /** A mark inside the field before the number: "T" for a tier. */
  inner?: string;
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
  describedBy?: string;
  /** The 장비 tier's size: 26px (36px under 40rem). */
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
  return (
    <span className={small ? 'sd-field is-small' : 'sd-field'}>
      <label htmlFor={id} className={labelHidden ? 'visually-hidden' : 'sd-field-label'}>
        {label}
      </label>
      <span className="sd-field-box">
        <button
          type="button"
          className="pager-item sd-field-step"
          aria-label={`${label} 낮추기`}
          aria-disabled={value <= min || undefined}
          onClick={() => onChange(clamp(value - 1))}
        >
          −
        </button>
        {inner && (
          <span className="sd-field-inner" aria-hidden="true">
            {inner}
          </span>
        )}
        <input
          id={id}
          className="growth-input"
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
        <button
          type="button"
          className="pager-item sd-field-step"
          aria-label={`${label} 높이기`}
          aria-disabled={value >= max || undefined}
          onClick={() => onChange(clamp(value + 1))}
        >
          +
        </button>
        <span id={`${id}-range`} className="visually-hidden">
          {min}부터 {max}까지
        </span>
      </span>
    </span>
  );
}
