import { type ReactNode, useId } from 'react';

export type Choice<T extends string> = {
  value: T;
  label: string;
  /** A game icon before the name (step 11d, direction.md 2.5), hidden from screen readers. */
  icon?: ReactNode;
  /** Why it cannot be picked; it stays in the list, off (direction.md 5.2, plan 4.2). */
  off?: boolean;
};

/**
 * A row of choice boxes for one value (direction.md 5.8, the "보스 정보" screen): radio buttons
 * drawn as 44px boxes, the picked one in the picked chip's look. One that cannot be picked is not
 * left out: it is off (`aria-disabled`, dashed), a press does nothing, and [why] under the row says
 * why. With [words] the row is a word toggle in the field look (direction.md 51.2): the same radios
 * as pills on a field track.
 */
export function Choices<T extends string>({
  legend,
  name,
  choices,
  value,
  onChange,
  why,
  className,
  words = false,
  error = null,
}: {
  legend: ReactNode;
  name: string;
  choices: readonly Choice<T>[];
  value: T | null;
  onChange: (value: T) => void;
  why?: string | null;
  className?: string;
  words?: boolean;
  /** What is wrong with the row (nothing picked where a pick is needed), under it (51.4). */
  error?: string | null;
}) {
  const whyId = useId();
  const errorId = useId();
  const describedBy = [why ? whyId : null, error ? errorId : null].filter(Boolean).join(' ');
  const box = words ? 'segment' : 'choice';
  const items = choices.map((choice) => (
    <label
      key={choice.value}
      className={`${box}${choice.value === value ? ' is-on' : ''}${choice.off ? ' is-off' : ''}`}
    >
      <input
        type="radio"
        className="choice-input"
        name={name}
        value={choice.value}
        checked={choice.value === value}
        aria-disabled={choice.off || undefined}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
        onChange={() => {
          if (!choice.off) onChange(choice.value);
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
        {words ? <span className="segments is-words">{items}</span> : items}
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
