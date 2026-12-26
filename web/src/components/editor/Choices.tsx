import { type CSSProperties, type ReactNode, useId } from 'react';
import type { TogglePart } from '../TogglePlate';

export type Choice<T extends string> = {
  value: T;
  label: string;
  /** A game icon before the name (step 11d, direction.md 2.5), hidden from screen readers. */
  icon?: ReactNode;
  /** Why it cannot be picked; it stays in the list, off (direction.md 5.2, plan 4.2). */
  off?: boolean;
  /** An armor type's part of a plate. */
  type?: TogglePart<T>['type'];
};

/**
 * A row of choice boxes for one value (direction.md 5.8, the "보스 정보" screen): radio buttons
 * drawn as 44px boxes, the picked one in the picked chip's look. One that cannot be picked is not
 * left out: it is off (`aria-disabled`, dashed), a press does nothing, and [why] under the row says
 * why. With [plate] the row is the joined toggle plate (direction.md 51.2c): the same radios as
 * the parts of one leaned plate. While [locked] (the form is on its way) every radio is
 * `aria-disabled` and a press does nothing; the look stays, as busy is written, not dimmed (51.4).
 */
export function Choices<T extends string>({
  legend,
  name,
  choices,
  value,
  onChange,
  why,
  className,
  plate = false,
  locked = false,
  error = null,
}: {
  legend: ReactNode;
  name: string;
  choices: readonly Choice<T>[];
  value: T | null;
  onChange: (value: T) => void;
  why?: string | null;
  className?: string;
  plate?: boolean;
  locked?: boolean;
  /** What is wrong with the row (nothing picked where a pick is needed), under it (51.4). */
  error?: string | null;
}) {
  const whyId = useId();
  const errorId = useId();
  const describedBy = [why ? whyId : null, error ? errorId : null].filter(Boolean).join(' ');
  const box = plate ? 'segment' : 'choice';
  const items = choices.map((choice) => (
    <label
      key={choice.value}
      className={[
        box,
        choice.type && `is-type type-${choice.type}`,
        choice.value === value && 'is-on',
        choice.off && 'is-off',
      ]
        .filter(Boolean)
        .join(' ')}
    >
      <input
        type="radio"
        className="choice-input"
        name={name}
        value={choice.value}
        checked={choice.value === value}
        aria-disabled={choice.off || locked || undefined}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
        onChange={() => {
          if (!choice.off && !locked) onChange(choice.value);
        }}
      />
      {choice.icon}
      {choice.label}
    </label>
  ));
  return (
    <div className={className}>
      <fieldset className="choices" aria-describedby={describedBy || undefined}>
        <legend>{legend}</legend>
        {plate ? (
          <span
            className="segments toggle-segments is-plate"
            style={{ '--columns': choices.length } as CSSProperties}
          >
            {items}
          </span>
        ) : (
          items
        )}
      </fieldset>
      {why && (
        <p id={whyId} className="choice-why">
          {why}
        </p>
      )}
      {error && (
        <p id={errorId} className="hint error">
          {error}
        </p>
      )}
    </div>
  );
}
